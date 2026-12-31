import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const state = { rows: [], counts: [] };
const calls = { findMany: [], groupBy: [] };

// The real controller, service and repository run; only Prisma is faked.
mock.module("../../src/config/prismaClient.js", {
  defaultExport: {
    gym_invitations: {
      findMany: async (args) => {
        calls.findMany.push(args);
        return state.rows;
      },
      groupBy: async (args) => {
        calls.groupBy.push(args);
        return state.counts;
      },
    },
    user: { findMany: async () => [] },
  },
});

const { listGymInvitations } = await import("../../src/controllers/invitationController.js");

const run = async (query = {}) => {
  const res = { statusCode: 200, body: undefined };
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.body = body;
    return res;
  };
  await listGymInvitations({ params: { gymId: "g1" }, query }, res);
  return res;
};

beforeEach(() => {
  calls.findMany.length = 0;
  calls.groupBy.length = 0;
  state.rows = [{ id: "i1", email: "a@b.co", status: "PENDING", gym_id: "g1" }];
  state.counts = [
    { status: "PENDING", _count: { _all: 23 } },
    { status: "ACCEPTED", _count: { _all: 4 } },
  ];
});

test("defaults to page 1 and limit 10", async () => {
  const res = await run();
  assert.equal(res.statusCode, 200);
  assert.equal(calls.findMany[0].skip, 0);
  assert.equal(calls.findMany[0].take, 10);
  assert.deepEqual(res.body.data.pagination, { page: 1, limit: 10, total: 27, totalPages: 3 });
  assert.equal(res.body.data.invitations.length, 1);
});

test("page and limit translate to skip and take", async () => {
  const res = await run({ page: "3", limit: "5" });
  assert.equal(calls.findMany[0].skip, 10);
  assert.equal(calls.findMany[0].take, 5);
  assert.deepEqual(res.body.data.pagination, { page: 3, limit: 5, total: 27, totalPages: 6 });
});

test("orders by created_at desc, then id desc", async () => {
  await run();
  assert.deepEqual(calls.findMany[0].orderBy, [{ created_at: "desc" }, { id: "desc" }]);
});

test("total respects the status filter while summary covers every status", async () => {
  const res = await run({ status: "pending" });
  assert.deepEqual(calls.findMany[0].where, { gym_id: "g1", status: "PENDING" });
  assert.deepEqual(calls.groupBy[0].where, { gym_id: "g1" });
  assert.deepEqual(res.body.data.pagination, { page: 1, limit: 10, total: 23, totalPages: 3 });
  assert.deepEqual(res.body.data.summary, { total: 27, pending: 23, accepted: 4, rejected: 0 });
});

test("a status with no invitations has total 0 and totalPages 0", async () => {
  state.rows = [];
  const res = await run({ status: "REJECTED" });
  assert.deepEqual(res.body.data.pagination, { page: 1, limit: 10, total: 0, totalPages: 0 });
});

test("a page past the end returns an empty list with the real totals", async () => {
  state.rows = [];
  const res = await run({ page: "9" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.data.invitations, []);
  assert.deepEqual(res.body.data.pagination, { page: 9, limit: 10, total: 27, totalPages: 3 });
});

test("accepts the maximum limit of 100", async () => {
  const res = await run({ limit: "100" });
  assert.equal(res.statusCode, 200);
  assert.equal(calls.findMany[0].take, 100);
});

for (const query of [
  { status: "BOGUS" },
  { limit: "101" },
  { limit: "0" },
  { limit: "2.5" },
  { limit: "abc" },
  { limit: "" },
  { page: "0" },
  { page: "-1" },
  { page: "1.5" },
  { page: "abc" },
  { page: "" },
  { page: ["1", "2"] },
  { page: "1e30" },
]) {
  test(`400 without querying for ${JSON.stringify(query)}`, async () => {
    const res = await run(query);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.success, false);
    assert.equal(calls.findMany.length, 0);
  });
}
