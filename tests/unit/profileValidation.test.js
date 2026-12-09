import { test } from "node:test";
import assert from "node:assert/strict";
import { validateProfileUpdate } from "../../src/utils/profileValidation.js";

test("accepts the shipped request shape (user_training_days.create + goal_id)", () => {
  const { data, errors } = validateProfileUpdate({
    weight: 70.5,
    height: 175,
    goal_id: 2,
    level: "advanced",
    user_training_days: { create: [{ day_id: 1 }, { day_id: 3 }] },
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(data.goals, { connect: { id: 2 } });
  assert.deepEqual(data.user_training_days, { create: [{ day_id: 1 }, { day_id: 3 }] });
  assert.equal(data.weight, 70.5);
});

test("accepts training_days: [1,3,5] and maps it to the Prisma shape", () => {
  const { data, errors } = validateProfileUpdate({ training_days: [1, 3, 5] });
  assert.deepEqual(errors, []);
  assert.deepEqual(data.user_training_days, {
    create: [{ day_id: 1 }, { day_id: 3 }, { day_id: 5 }],
  });
});

test("rejects both training day forms, duplicates and out-of-range days", () => {
  assert.equal(
    validateProfileUpdate({ training_days: [1], user_training_days: { create: [] } }).errors.length,
    1,
  );
  assert.equal(validateProfileUpdate({ training_days: [1, 1] }).errors[0].field, "training_days");
  assert.equal(validateProfileUpdate({ training_days: [0, 8] }).errors.length, 1);
  assert.equal(
    validateProfileUpdate({ user_training_days: { create: [{ day_id: "1" }] } }).errors.length,
    1,
  );
});

test("unknown keys are errors, read-only echoes are ignored", () => {
  const unknown = validateProfileUpdate({ token_version: 5, weight: 70 });
  assert.equal(unknown.errors[0].field, "token_version");

  const echoed = validateProfileUpdate({ id: "x", email: "a@b.c", role: "ADMIN", bmi: 20, weight: 70 });
  assert.deepEqual(echoed.errors, []);
  assert.deepEqual(echoed.data, { weight: 70 });
});

test("validates ranges, enums, types and dates", () => {
  const { errors } = validateProfileUpdate({
    weight: 5,
    height: "170",
    level: "pro",
    has_disability: "yes",
    date_of_birth: "not-a-date",
    goal_id: 1.5,
  });
  assert.deepEqual(
    errors.map((e) => e.field).sort(),
    ["date_of_birth", "goal_id", "has_disability", "height", "level", "weight"],
  );
  assert.equal(validateProfileUpdate({ date_of_birth: "2999-01-01" }).errors.length, 1);
});

test("date_of_birth becomes a Date; disability_description accepts null", () => {
  const { data, errors } = validateProfileUpdate({
    date_of_birth: "1995-04-20",
    disability_description: null,
    has_disability: false,
  });
  assert.deepEqual(errors, []);
  assert.ok(data.date_of_birth instanceof Date);
  assert.equal(data.disability_description, null);
});

test("client_date: accepted within +-1 day of the UTC date, never persisted", () => {
  const now = new Date("2026-03-10T23:30:00Z");
  for (const value of ["2026-03-09", "2026-03-10", "2026-03-11"]) {
    const { data, errors, clientDate } = validateProfileUpdate({ weight: 70, client_date: value }, now);
    assert.deepEqual(errors, []);
    assert.equal(clientDate.toISOString(), `${value}T00:00:00.000Z`);
    assert.deepEqual(data, { weight: 70 });
  }
});

test("client_date: rejects far dates, bad formats and impossible dates", () => {
  const now = new Date("2026-03-10T12:00:00Z");
  for (const value of ["2026-03-12", "2026-03-08", "10-03-2026", "2026-02-30", 20260310, null]) {
    const { errors } = validateProfileUpdate({ client_date: value }, now);
    assert.equal(errors[0]?.field, "client_date", String(value));
  }
});
