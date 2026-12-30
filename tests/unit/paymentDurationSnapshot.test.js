import { test, mock } from "node:test";
import assert from "node:assert/strict";

const created = [];
const state = { payments: [] };

mock.module("../../src/repositories/gymPaymentRepository.js", {
  namedExports: {
    createPaymentWithMembershipUpdate: async (payment) => {
      created.push(payment);
      return { payment, membership: {} };
    },
    findByUserId: async () => ({ payments: state.payments, total: state.payments.length }),
  },
});
mock.module("../../src/repositories/gymPlanRepository.js", {
  namedExports: {
    findById: async () => ({
      id: "p1",
      gym_id: "g1",
      name: "Monthly",
      price: 90000,
      currency: "COP",
      duration_value: 1,
      duration_unit: "MONTH",
      is_active: true,
    }),
  },
});
mock.module("../../src/repositories/gymMembershipRepository.js", {
  namedExports: {
    findMembershipByUserId: async () => ({ id: "m1", gym_id: "g1", end_date: null }),
  },
});

const { assignPlan } = await import("../../src/services/gymPaymentService.js");
const { listMyPayments } = await import("../../src/controllers/gymPaymentController.js");

const listDurations = async (payments) => {
  state.payments = payments;
  let body;
  const res = {
    status: () => res,
    json: (value) => {
      body = value;
      return res;
    },
  };
  await listMyPayments({ query: {}, user: { userId: "u1" } }, res);
  return body.data.map((payment) => payment.duration);
};

const currentPlan = { duration_value: 3, duration_unit: "MONTH" };

test("assignPlan snapshots the plan duration on the payment", async () => {
  await assignPlan("g1", "u1", { planId: "p1" });

  assert.equal(created[0].duration_value, 1);
  assert.equal(created[0].duration_unit, "MONTH");
});

test("billing history returns the snapshot, not the current plan duration", async () => {
  const durations = await listDurations([
    { duration_value: 1, duration_unit: "MONTH", gym_plans: currentPlan },
  ]);

  assert.deepEqual(durations, [{ value: 1, unit: "MONTH" }]);
});

test("payments without a snapshot fall back to the plan, or null", async () => {
  const durations = await listDurations([
    { duration_value: null, duration_unit: null, gym_plans: currentPlan },
    { duration_value: null, duration_unit: null, gym_plans: null },
  ]);

  assert.deepEqual(durations, [{ value: 3, unit: "MONTH" }, null]);
});
