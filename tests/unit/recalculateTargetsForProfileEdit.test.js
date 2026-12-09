import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const day = (offset) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + offset));
};

const state = { logs: [], profile: null };
const updates = [];
const streakCalls = [];

mock.module("../../src/config/prismaClient.js", {
  namedExports: {},
  defaultExport: { $transaction: async (fn) => fn({}) },
});
mock.module("../../src/repositories/dailyfitRepository.js", {
  namedExports: {
    findProfileForTargets: async () => state.profile,
    upsertTargets: async (userId, computed) => ({
      ...computed,
      created_at: new Date(0),
      updated_at: new Date(0),
    }),
    findLogsFromDate: async (userId, from) => {
      state.from = from;
      return state.logs;
    },
    updateDailyLogTargets: async (id, targets, status) => {
      updates.push({ id, targets, status });
      return { id, status, log_date: state.logs.find((l) => l.id === id).log_date };
    },
  },
});
mock.module("../../src/services/streakService.js", {
  namedExports: { registerActivity: async (userId) => streakCalls.push(userId) },
});

const { recalculateTargetsForProfileEdit } = await import("../../src/services/dailyfitService.js");

const log = (id, offset, consumed) => ({
  id,
  log_date: day(offset),
  consumed_calories: consumed.calories,
  consumed_protein_g: consumed.protein_g,
  consumed_fat_g: consumed.fat_g,
  consumed_carbs_g: consumed.carbs_g,
});

beforeEach(() => {
  updates.length = 0;
  streakCalls.length = 0;
  state.profile = {
    weight: 70,
    height: 175,
    date_of_birth: new Date("1995-01-01"),
    gender: "male",
    goal_id: 3,
    trainingDaysCount: 3,
  };
  state.logs = [];
});

test("applies new targets to today's and future logs and recomputes status", async () => {
  state.logs = [
    log("today", 0, { calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0 }),
    log("future", 2, { calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0 }),
  ];
  const result = await recalculateTargetsForProfileEdit("u1");

  assert.equal(state.from.getTime(), day(0).getTime());
  assert.deepEqual(updates.map((u) => u.id), ["today", "future"]);
  assert.equal(updates[0].targets.calories, result.calories);
  assert.equal(updates[0].status, "NONE");
});

test("a log that now meets every new target becomes COMPLETED and registers the streak", async () => {
  const first = await recalculateTargetsForProfileEdit("u1");
  updates.length = 0;
  state.logs = [
    log("today", 0, {
      calories: first.calories,
      protein_g: first.protein_g,
      fat_g: first.fat_g,
      carbs_g: first.carbs_g,
    }),
  ];
  await recalculateTargetsForProfileEdit("u1");
  assert.equal(updates[0].status, "COMPLETED");
  assert.deepEqual(streakCalls, ["u1"]);
});

test("returns null and touches no logs when the profile is incomplete", async () => {
  state.profile = { ...state.profile, weight: null };
  state.logs = [log("today", 0, { calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0 })];
  assert.equal(await recalculateTargetsForProfileEdit("u1"), null);
  assert.equal(updates.length, 0);
});

test("uses clientDate as today: earlier logs stay frozen, the client's local day is updated", async () => {
  state.logs = [log("local-today", 0, { calories: 0, protein_g: 0, fat_g: 0, carbs_g: 0 })];
  await recalculateTargetsForProfileEdit("u1", day(-1));
  assert.equal(state.from.getTime(), day(-1).getTime());
});
