import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const state = {
  goalExists: true,
  recalculated: { calories: 2000 },
  stored: { calories: 1900 },
};
const repoCalls = [];

mock.module("../../src/repositories/userRepository.js", {
  namedExports: {
    goalExists: async () => state.goalExists,
    findById: async () => ({ weight: 70, height: 170 }),
    update: async (id, data) => {
      repoCalls.push([id, data]);
      return { id };
    },
  },
});
mock.module("google-auth-library", { namedExports: { OAuth2Client: class {} } });
mock.module("../../src/config/prismaClient.js", { namedExports: {}, defaultExport: {} });
mock.module("../../src/repositories/gymMembershipRepository.js", { namedExports: {} });
mock.module("../../src/services/streakService.js", { namedExports: {} });
mock.module("../../src/services/emailService.js", {
  namedExports: { sendPasswordResetCode: async () => {}, sendPasswordSetupEmail: async () => {} },
});
mock.module("../../src/utils/jwtUtils.js", { namedExports: { generateAccessToken: () => "t" } });
mock.module("../../src/services/dailyfitService.js", {
  namedExports: {
    getStoredTargets: async () => state.stored,
    recalculateTargetsForProfileEdit: async () => state.recalculated,
  },
});

const { updateUser } = await import("../../src/services/userService.js");

beforeEach(() => {
  repoCalls.length = 0;
  state.goalExists = true;
  state.recalculated = { calories: 2000 };
});

test("recalculates and returns nutrition_targets when a nutrition input changes", async () => {
  const result = await updateUser("u1", { weight: 80 });
  assert.equal(result.nutrition_targets_status, "RECALCULATED");
  assert.deepEqual(result.nutrition_targets, { calories: 2000 });
  assert.equal(typeof repoCalls[0][1].bmi, "number");
});

test("INCOMPLETE_PROFILE with null targets when recompute is not possible", async () => {
  state.recalculated = null;
  const result = await updateUser("u1", { height: 180 });
  assert.equal(result.nutrition_targets, null);
  assert.equal(result.nutrition_targets_status, "INCOMPLETE_PROFILE");
});

test("UNCHANGED returns stored targets when no nutrition input is touched", async () => {
  const result = await updateUser("u1", { name: "Ana" });
  assert.equal(result.nutrition_targets_status, "UNCHANGED");
  assert.deepEqual(result.nutrition_targets, { calories: 1900 });
});

test("GOAL_NOT_FOUND before writing anything", async () => {
  state.goalExists = false;
  await assert.rejects(() => updateUser("u1", { goals: { connect: { id: 99 } } }), {
    message: "GOAL_NOT_FOUND",
  });
  assert.equal(repoCalls.length, 0);
});
