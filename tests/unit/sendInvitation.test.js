import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

// Mutable state shared with the module mocks below.
const state = { existing: null, createError: null };
const writes = [];

mock.module("../../src/repositories/invitationRepository.js", {
  namedExports: {
    findUniqueInvitation: async () => state.existing,
    sendInvitation: async (data) => {
      if (state.createError) throw state.createError;
      writes.push(data);
      return { id: "inv-1", ...data };
    },
    findInvitationById: async () => null,
    acceptInvitation: async () => {},
    getInvitationByUserEmail: async () => [],
    findInvitationsByGymId: async () => [],
    countInvitationsByStatus: async () => [],
  },
});
mock.module("../../src/repositories/gymMembershipRepository.js", {
  namedExports: {
    findMembershipByUserId: async () => null,
    createMembership: async () => {},
  },
});
mock.module("../../src/repositories/userRepository.js", {
  namedExports: {
    findById: async () => null,
    findManyByEmails: async () => [],
  },
});

const { sendInvitation } = await import("../../src/controllers/invitationController.js");

const send = async () => {
  const res = {
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  await sendInvitation({ body: { email: "invitee@example.com", gym_id: "gym-1" } }, res);
  return res;
};

beforeEach(() => {
  writes.length = 0;
  state.existing = null;
  state.createError = null;
});

test("a new invitation gets 201", async () => {
  const res = await send();

  assert.equal(res.statusCode, 201);
  assert.equal(writes.length, 1);
});

test("a duplicate invitation gets 409 with a stable code and nothing is written", async () => {
  state.existing = { id: "inv-1" };

  const res = await send();

  assert.equal(res.statusCode, 409);
  assert.deepEqual(res.body, {
    message: "Error enviando invitación",
    success: false,
    error: "Este usuario ya ha sido invitado a este gimnasio",
    code: "INVITATION_ALREADY_EXISTS",
  });
  assert.deepEqual(writes, []);
});

test("any other failure still gets 500 with its message", async () => {
  state.createError = new Error("boom");

  const res = await send();

  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    message: "Error enviando invitación",
    success: false,
    error: "boom",
  });
});
