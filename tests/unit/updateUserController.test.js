import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const state = { updateUser: async () => ({}) };
const calls = [];

mock.module("../../src/services/userService.js", {
  namedExports: {
    updateUser: async (...args) => {
      calls.push(args);
      return state.updateUser(...args);
    },
  },
});

const { updateUser } = await import("../../src/controllers/userController.js");

const fakeRes = () => {
  const res = { statusCode: 200, body: undefined };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  return res;
};

const run = async ({ tokenUser = "u1", id = "u1", body }) => {
  const res = fakeRes();
  await updateUser({ params: { id }, body, user: { userId: tokenUser } }, res);
  return res;
};

beforeEach(() => {
  calls.length = 0;
  state.updateUser = async () => ({ id: "u1" });
});

test("403 when editing another user, service not called", async () => {
  const res = await run({ tokenUser: "other", body: { weight: 70 } });
  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, "FORBIDDEN");
  assert.equal(calls.length, 0);
});

test("400 VALIDATION_ERROR with details on invalid or unknown fields", async () => {
  const res = await run({ body: { weight: 1, bogus: true } });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "VALIDATION_ERROR");
  assert.deepEqual(res.body.details.map((d) => d.field).sort(), ["bogus", "weight"]);
  assert.equal(calls.length, 0);
});

test("400 NO_VALID_FIELDS when only ignored fields are sent", async () => {
  const res = await run({ body: { email: "a@b.c", role: "ADMIN" } });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "NO_VALID_FIELDS");
});

test("400 when the goal does not exist", async () => {
  state.updateUser = async () => {
    throw new Error("GOAL_NOT_FOUND");
  };
  const res = await run({ body: { goal_id: 999 } });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.details[0].field, "goal_id");
});

test("200 returns the service result and passes validated data only", async () => {
  state.updateUser = async () => ({ id: "u1", nutrition_targets_status: "RECALCULATED" });
  const res = await run({ body: { weight: 72, role: "ADMIN" } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.nutrition_targets_status, "RECALCULATED");
  assert.deepEqual(calls[0], ["u1", { weight: 72 }, { clientDate: undefined }]);
});
