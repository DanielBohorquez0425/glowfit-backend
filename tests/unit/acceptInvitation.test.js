import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

// Mutable state shared with the module mocks below.
const state = { invitation: null, users: {} };
const writes = [];

mock.module("../../src/repositories/invitationRepository.js", {
  namedExports: {
    findInvitationById: async () => state.invitation,
    acceptInvitation: async (id) => {
      writes.push({ accept: id });
      return { id, status: "ACCEPTED" };
    },
    findUniqueInvitation: async () => null,
    sendInvitation: async () => {},
    getInvitationByUserEmail: async () => [],
    findInvitationsByGymId: async () => [],
    countInvitationsByStatus: async () => [],
  },
});
mock.module("../../src/repositories/gymMembershipRepository.js", {
  namedExports: {
    findMembershipByUserId: async () => null,
    createMembership: async (data) => {
      writes.push({ membership: data });
      return data;
    },
  },
});
mock.module("../../src/repositories/userRepository.js", {
  namedExports: {
    findById: async (id) => state.users[id] ?? null,
    findByEmail: async (email) =>
      Object.values(state.users).find((u) => u.email === email) ?? null,
    findManyByEmails: async () => [],
  },
});

const { acceptInvitation } = await import("../../src/controllers/invitationController.js");

const accept = async (userId) => {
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
  const email = state.users[userId]?.email;
  await acceptInvitation({ params: { id: "inv-1" }, user: { userId, email } }, res);
  return res;
};

beforeEach(() => {
  writes.length = 0;
  state.invitation = { id: "inv-1", email: "invitee@example.com", gym_id: "gym-1", status: "PENDING" };
  state.users = {
    invitee: { id: "invitee", email: "invitee@example.com" },
    intruder: { id: "intruder", email: "intruder@example.com" },
  };
});

test("another authenticated user gets 403 and nothing is written", async () => {
  const res = await accept("intruder");

  assert.equal(res.statusCode, 403);
  assert.deepEqual(writes, []);
});

test("another user gets 403, not the status, on a processed invitation", async () => {
  state.invitation.status = "ACCEPTED";

  const res = await accept("intruder");

  assert.equal(res.statusCode, 403);
  assert.deepEqual(writes, []);
});

test("the invitee accepts and gets the membership", async () => {
  const res = await accept("invitee");

  assert.equal(res.statusCode, 200);
  assert.equal(writes.length, 2);
  assert.equal(res.body.data.membership.user_id, "invitee");
});

test("the invitee email match ignores case", async () => {
  state.invitation.email = "Invitee@Example.com";

  const res = await accept("invitee");

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.membership.user_id, "invitee");
});
