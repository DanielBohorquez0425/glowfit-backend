import { test, mock, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.JWT_SECRET = "test-secret";

const DAY = 24 * 60 * 60 * 1000;
const ago = (days) => new Date(Date.now() - days * DAY);
const ahead = (days) => new Date(Date.now() + days * DAY);

const state = { rows: [], membership: null };
const writes = [];

// Real routes, middleware, controller, service and repositories; only Prisma is faked.
mock.module("../../src/config/prismaClient.js", {
  defaultExport: {
    gym_invitations: {
      findUnique: async ({ where }) => {
        if (where.id === "not-a-uuid") {
          throw Object.assign(new Error("Error creating UUID"), { code: "P2023" });
        }
        if (where.email_gym_id) return null;
        return state.rows.find((row) => row.id === where.id) ?? null;
      },
      findMany: async () => state.rows,
      groupBy: async () => [{ status: "PENDING", _count: { _all: state.rows.length } }],
      create: async ({ data }) => {
        writes.push({ create: data });
        return { id: "new", ...data };
      },
      update: async ({ where, data }) => {
        writes.push({ update: where.id, data });
        return { ...state.rows.find((row) => row.id === where.id), ...data };
      },
    },
    gym_memberships: {
      findUnique: async ({ where }) => (where.user_id === "admin" ? state.membership : null),
      create: async ({ data }) => {
        writes.push({ membership: data });
        return data;
      },
    },
    user: {
      findFirst: async () => ({ id: "invitee", email: "invitee@example.com", token_version: 1, role: "ADMIN" }),
      findUnique: async () => ({ id: "invitee", email: "invitee@example.com" }),
      findMany: async () => [],
    },
  },
});

const { default: express } = await import("express");
const { default: router } = await import("../../src/routes/invitationRoutes.js");
const { generateAccessToken } = await import("../../src/utils/jwtUtils.js");

let server;
let base;

before(async () => {
  const app = express();
  app.use(express.json());
  app.use("/invitations", router);
  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  base = `http://127.0.0.1:${server.address().port}/invitations`;
});

after(() => server.close());

const call = async (method, path, { userId = "admin", body } = {}) => {
  const token = userId && generateAccessToken(userId, "invitee@example.com", 1);
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

const row = (overrides = {}) => ({
  id: "inv-1",
  email: "invitee@example.com",
  gym_id: "gym-1",
  status: "PENDING",
  created_at: ago(1),
  updated_at: ago(1),
  expires_at: null,
  ...overrides,
});

const assertInSevenDays = (value) => {
  const diff = new Date(value).getTime() - ahead(7).getTime();
  assert.ok(Math.abs(diff) < 10_000, `expected ~7 days from now, got ${value}`);
};

beforeEach(() => {
  writes.length = 0;
  state.rows = [row()];
  state.membership = { gym_id: "gym-1", active_role: "GYM_ADMIN" };
});

test("send stores an expiry 7 days ahead", async () => {
  const res = await call("POST", "/send", { body: { email: "a@b.co", gym_id: "gym-1" } });
  assert.equal(res.status, 201);
  assertInSevenDays(writes[0].create.expires_at);
});

test("list exposes the effective expiry and is_expired", async () => {
  const stored = ahead(2);
  const created = ago(8);
  state.rows = [
    row({ id: "legacy-old", created_at: created }),
    row({ id: "legacy-new", created_at: ago(6) }),
    row({ id: "renewed", created_at: ago(30), expires_at: stored }),
    row({ id: "lapsed", expires_at: ago(1) }),
    row({ id: "accepted", status: "ACCEPTED", created_at: ago(30) }),
  ];
  const res = await call("GET", "/gym/gym-1");
  assert.equal(res.status, 200);
  const byId = Object.fromEntries(res.body.data.invitations.map((inv) => [inv.id, inv]));
  assert.equal(byId["legacy-old"].expires_at, new Date(created.getTime() + 7 * DAY).toISOString());
  assert.equal(byId.renewed.expires_at, stored.toISOString());
  assert.deepEqual(
    Object.values(byId).map((inv) => [inv.id, inv.is_expired]),
    [
      ["legacy-old", true],
      ["legacy-new", false],
      ["renewed", false],
      ["lapsed", true],
      ["accepted", false],
    ],
  );
});

test("resend renews an expired pending invitation for 7 more days", async () => {
  state.rows = [row({ created_at: ago(20) })];
  const res = await call("POST", "/gym/gym-1/inv-1/resend");
  assert.equal(res.status, 200);
  assert.equal(res.body.success, true);
  assert.equal(res.body.data.id, "inv-1");
  assert.equal(res.body.data.is_expired, false);
  assert.equal(res.body.data.is_registered, false);
  assertInSevenDays(res.body.data.expires_at);
  assert.equal(writes.length, 1);
  assert.deepEqual(Object.keys(writes[0].data), ["expires_at"]);
});

for (const [name, overrides] of [
  ["not expired yet", {}],
  ["accepted", { status: "ACCEPTED", created_at: ago(20) }],
  ["rejected", { status: "REJECTED", created_at: ago(20) }],
]) {
  test(`resend is 409 when the invitation is ${name}`, async () => {
    state.rows = [row(overrides)];
    const res = await call("POST", "/gym/gym-1/inv-1/resend");
    assert.equal(res.status, 409);
    assert.equal(writes.length, 0);
  });
}

for (const [name, path] of [
  ["belongs to another gym", "/gym/gym-1/other/resend"],
  ["does not exist", "/gym/gym-1/missing/resend"],
  ["has a malformed id", "/gym/gym-1/not-a-uuid/resend"],
]) {
  test(`resend is 404 when the invitation ${name}`, async () => {
    state.rows = [row({ id: "other", gym_id: "gym-2", created_at: ago(20) })];
    const res = await call("POST", path);
    assert.equal(res.status, 404);
    assert.equal(writes.length, 0);
  });
}

test("resend requires a token", async () => {
  const res = await call("POST", "/gym/gym-1/inv-1/resend", { userId: null });
  assert.equal(res.status, 401);
});

for (const [name, membership] of [
  ["a non admin of the gym", { gym_id: "gym-1", active_role: "MEMBER" }],
  ["an admin of another gym", { gym_id: "gym-2", active_role: "GYM_ADMIN" }],
]) {
  test(`resend is 403 for ${name}`, async () => {
    state.rows = [row({ created_at: ago(20) })];
    state.membership = membership;
    const res = await call("POST", "/gym/gym-1/inv-1/resend");
    assert.equal(res.status, 403);
    assert.equal(writes.length, 0);
  });
}

test("accepting an expired invitation is rejected with nothing written", async () => {
  state.rows = [row({ created_at: ago(8) })];
  const res = await call("PATCH", "/inv-1/accepted", { userId: "invitee" });
  assert.equal(res.status, 410);
  assert.equal(writes.length, 0);
});

test("accepting a renewed invitation still works", async () => {
  state.rows = [row({ created_at: ago(30), expires_at: ahead(1) })];
  const res = await call("PATCH", "/inv-1/accepted", { userId: "invitee" });
  assert.equal(res.status, 200);
});

test("the user list omits only expired pending invitations", async () => {
  state.rows = [
    row({ id: "live" }),
    row({ id: "lapsed", created_at: ago(8) }),
    row({ id: "old-accepted", status: "ACCEPTED", created_at: ago(30) }),
  ];
  const res = await call("GET", "/user", { userId: "invitee" });
  assert.deepEqual(res.body.data.map((inv) => inv.id), ["live", "old-accepted"]);
});
