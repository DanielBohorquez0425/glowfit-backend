import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

// Mutable state shared with the module mocks below.
const state = { repo: {}, apple: {} };
const calls = { link: [], create: [], increment: [], setToken: [], exchange: [], revoke: [], verify: [] };

const repoFn = (name) => async (...args) => state.repo[name](...args);

mock.module("../../src/repositories/userRepository.js", {
  namedExports: {
    findById: repoFn("findById"),
    findByEmailWithMembership: repoFn("findByEmailWithMembership"),
    findManyByEmailInsensitiveIncludingDeleted: repoFn("findManyByEmailInsensitiveIncludingDeleted"),
    findByAppleIdIncludingDeleted: repoFn("findByAppleIdIncludingDeleted"),
    findByAppleIdWithMembership: repoFn("findByAppleIdWithMembership"),
    findAppleCredentials: repoFn("findAppleCredentials"),
    linkAppleId: repoFn("linkAppleId"),
    setAppleRefreshToken: repoFn("setAppleRefreshToken"),
    softDelete: repoFn("softDelete"),
    create: repoFn("create"),
    incrementTokenVersion: repoFn("incrementTokenVersion"),
  },
});
mock.module("../../src/repositories/gymMembershipRepository.js", { namedExports: {} });
mock.module("../../src/services/dailyfitService.js", { namedExports: {} });
mock.module("../../src/services/streakService.js", { namedExports: {} });
mock.module("../../src/services/emailService.js", {
  namedExports: { sendPasswordResetCode: async () => {}, sendPasswordSetupEmail: async () => {} },
});
mock.module("../../src/utils/jwtUtils.js", {
  namedExports: { generateAccessToken: (id, email, tv) => `token:${id}:${email}:${tv}` },
});
mock.module("../../src/services/appleAuthService.js", {
  namedExports: {
    verifyIdentityToken: async (...args) => {
      calls.verify.push(args);
      return state.apple.verify(...args);
    },
    isRevocationConfigured: () => state.apple.configured,
    exchangeAuthorizationCode: async (...args) => {
      calls.exchange.push(args);
      return state.apple.exchange(...args);
    },
    revokeRefreshToken: async (...args) => {
      calls.revoke.push(args);
      return state.apple.revoke(...args);
    },
  },
});

const { appleLogin, deleteUser } = await import("../../src/services/userService.js");

const appleUser = { id: "u1", email: "ana@example.com", name: "Ana", gym_membership: null };
const goodPayload = { sub: "a-123", email: "Ana@Example.com", email_verified: "true", aud: "com.example.app" };

beforeEach(() => {
  process.env.APPLE_CLIENT_ID = "com.example.app";
  for (const key of Object.keys(calls)) calls[key] = [];
  state.apple = {
    configured: false,
    verify: async () => goodPayload,
    exchange: async () => ({ refreshToken: "r-tok", sub: "a-123" }),
    revoke: async () => {},
  };
  state.repo = {
    findById: async () => ({ id: "u1" }),
    findManyByEmailInsensitiveIncludingDeleted: async () => [],
    findByAppleIdIncludingDeleted: async () => null,
    findByAppleIdWithMembership: async () => null,
    findAppleCredentials: async () => ({ apple_id: null, apple_refresh_token: null }),
    linkAppleId: async (...args) => calls.link.push(args),
    setAppleRefreshToken: async (...args) => calls.setToken.push(args),
    softDelete: async (id) => ({ id, deleted_at: new Date() }),
    create: async (data) => calls.create.push(data),
    incrementTokenVersion: async (id) => {
      calls.increment.push(id);
      return 7;
    },
  };
  mock.method(console, "error", () => {});
  mock.method(console, "warn", () => {});
});

// Simulates "first login creates/links the user, then it is found by apple_id".
const userAppearsAfterCreate = () => {
  let found = false;
  state.repo.create = async (data) => {
    calls.create.push(data);
    found = true;
  };
  state.repo.linkAppleId = async (...args) => {
    calls.link.push(args);
    found = true;
  };
  state.repo.findByAppleIdWithMembership = async () => (found ? appleUser : null);
  state.repo.findByAppleIdIncludingDeleted = async () => (found ? { id: "u1", deleted_at: null } : null);
};

test("fails with APPLE_CLIENT_ID_NOT_CONFIGURED when the audience is not configured", async () => {
  delete process.env.APPLE_CLIENT_ID;
  await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: "APPLE_CLIENT_ID_NOT_CONFIGURED" });
  assert.equal(calls.verify.length, 0);
});

test("verifies the token against the configured client id", async () => {
  state.repo.findByAppleIdIncludingDeleted = async () => ({ id: "u1", deleted_at: null });
  state.repo.findByAppleIdWithMembership = async () => appleUser;
  await appleLogin({ identityToken: "tok" });
  assert.deepEqual(calls.verify, [["tok", "com.example.app"]]);
});

for (const code of ["INVALID_APPLE_TOKEN", "APPLE_KEYS_UNAVAILABLE"]) {
  test(`propagates ${code} from token verification`, async () => {
    state.apple.verify = async () => {
      throw new Error(code);
    };
    await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: code });
    assert.equal(calls.create.length, 0);
  });
}

test("rejects a token whose email is not verified", async () => {
  state.apple.verify = async () => ({ ...goodPayload, email_verified: "false" });
  await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: "APPLE_EMAIL_NOT_VERIFIED" });
  assert.equal(calls.create.length, 0);
});

test("rejects a token without a sub", async () => {
  state.apple.verify = async () => ({ ...goodPayload, sub: undefined });
  await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: "INVALID_APPLE_TOKEN" });
});

test("logs in an existing Apple user without creating or linking", async () => {
  state.repo.findByAppleIdIncludingDeleted = async () => ({ id: "u1", deleted_at: null });
  state.repo.findByAppleIdWithMembership = async () => appleUser;

  const result = await appleLogin({ identityToken: "tok" });

  assert.equal(result.accessToken, "token:u1:ana@example.com:7");
  assert.equal(result.user.email, "ana@example.com");
  assert.equal("password" in result.user, false);
  assert.equal(calls.create.length, 0);
  assert.equal(calls.link.length, 0);
});

test("existing Apple users do not need an email in the token", async () => {
  state.apple.verify = async () => ({ sub: "a-123" });
  state.repo.findByAppleIdIncludingDeleted = async () => ({ id: "u1", deleted_at: null });
  state.repo.findByAppleIdWithMembership = async () => appleUser;
  const result = await appleLogin({ identityToken: "tok" });
  assert.equal(result.accessToken, "token:u1:ana@example.com:7");
});

test("creates a new user from the verified token email and the client full name", async () => {
  userAppearsAfterCreate();
  await appleLogin({ identityToken: "tok", fullName: { givenName: "Ana", familyName: "Lopez" } });
  assert.deepEqual(calls.create, [
    { email: "ana@example.com", apple_id: "a-123", name: "Ana", last_name: "Lopez", password: null },
  ]);
});

test("creates a new user without a name when the client sends none", async () => {
  userAppearsAfterCreate();
  await appleLogin({ identityToken: "tok" });
  assert.equal(calls.create[0].name, null);
  assert.equal(calls.create[0].last_name, null);
});

test("ignores non-string name parts", async () => {
  userAppearsAfterCreate();
  await appleLogin({ identityToken: "tok", fullName: { givenName: { x: 1 }, familyName: 5 } });
  assert.equal(calls.create[0].name, null);
  assert.equal(calls.create[0].last_name, null);
});

test("links an existing email account and clears its password", async () => {
  state.repo.findManyByEmailInsensitiveIncludingDeleted = async () => [{ id: "u1", deleted_at: null }];
  userAppearsAfterCreate();
  await appleLogin({ identityToken: "tok" });
  assert.deepEqual(calls.link, [["u1", { apple_id: "a-123", password: null }]]);
  assert.equal(calls.create.length, 0);
});

test("fails with APPLE_ACCOUNT_CONFLICT when several accounts share the email", async () => {
  state.repo.findManyByEmailInsensitiveIncludingDeleted = async () => [{ id: "u1" }, { id: "u2" }];
  await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: "APPLE_ACCOUNT_CONFLICT" });
});

test("a soft-deleted account found by email cannot log in", async () => {
  state.repo.findManyByEmailInsensitiveIncludingDeleted = async () => [{ id: "u1", deleted_at: new Date() }];
  await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: "Credenciales inválidas" });
  assert.equal(calls.link.length, 0);
});

test("a soft-deleted account found by apple_id cannot log in", async () => {
  state.repo.findByAppleIdIncludingDeleted = async () => ({ id: "u1", deleted_at: new Date() });
  await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: "Credenciales inválidas" });
});

test("a new user without an email in the token fails with APPLE_EMAIL_REQUIRED", async () => {
  state.apple.verify = async () => ({ sub: "a-123" });
  await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: "APPLE_EMAIL_REQUIRED" });
  assert.equal(calls.create.length, 0);
});

test("recovers from a concurrent first login (P2002) by reading the created user", async () => {
  let created = false;
  state.repo.create = async () => {
    created = true;
    throw Object.assign(new Error("unique"), { code: "P2002" });
  };
  state.repo.findByAppleIdWithMembership = async () => (created ? appleUser : null);
  state.repo.findByAppleIdIncludingDeleted = async () => (created ? { id: "u1", deleted_at: null } : null);
  const result = await appleLogin({ identityToken: "tok" });
  assert.equal(result.accessToken, "token:u1:ana@example.com:7");
});

test("rethrows unexpected create errors", async () => {
  state.repo.create = async () => {
    throw new Error("db down");
  };
  await assert.rejects(() => appleLogin({ identityToken: "tok" }), { message: "db down" });
});

// --- authorizationCode / refresh token storage ---

const existingUser = () => {
  state.repo.findByAppleIdIncludingDeleted = async () => ({ id: "u1", deleted_at: null });
  state.repo.findByAppleIdWithMembership = async () => appleUser;
};

test("stores the Apple refresh token when an authorizationCode is sent and revocation is configured", async () => {
  existingUser();
  state.apple.configured = true;
  await appleLogin({ identityToken: "tok", authorizationCode: "code-1" });
  assert.deepEqual(calls.exchange, [["code-1", "com.example.app"]]);
  assert.deepEqual(calls.setToken, [["u1", "r-tok"]]);
});

test("does not exchange the code when revocation is not configured", async () => {
  existingUser();
  await appleLogin({ identityToken: "tok", authorizationCode: "code-1" });
  assert.equal(calls.exchange.length, 0);
  assert.equal(calls.setToken.length, 0);
});

test("does not exchange anything when no authorizationCode is sent", async () => {
  existingUser();
  state.apple.configured = true;
  await appleLogin({ identityToken: "tok" });
  assert.equal(calls.exchange.length, 0);
});

test("does not store a refresh token that belongs to a different Apple subject", async () => {
  existingUser();
  state.apple.configured = true;
  state.apple.exchange = async () => ({ refreshToken: "r-tok", sub: "someone-else" });
  await appleLogin({ identityToken: "tok", authorizationCode: "code-1" });
  assert.equal(calls.setToken.length, 0);
});

test("login still succeeds when the code exchange fails", async () => {
  existingUser();
  state.apple.configured = true;
  state.apple.exchange = async () => {
    throw new Error("APPLE_TOKEN_EXCHANGE_FAILED");
  };
  const result = await appleLogin({ identityToken: "tok", authorizationCode: "code-1" });
  assert.equal(result.accessToken, "token:u1:ana@example.com:7");
  assert.equal(calls.setToken.length, 0);
});

// --- revocation on account deletion ---

const withAppleCredentials = (token = "r-tok") => {
  state.repo.findAppleCredentials = async () => ({ apple_id: "a-123", apple_refresh_token: token });
};

test("deleteUser revokes the Apple token and clears it", async () => {
  state.apple.configured = true;
  withAppleCredentials();
  const result = await deleteUser("u1", "u1");
  assert.equal(result.id, "u1");
  assert.deepEqual(calls.revoke, [["r-tok", "com.example.app"]]);
  assert.deepEqual(calls.setToken, [["u1", null]]);
});

test("deleteUser does not touch Apple for users without an Apple refresh token", async () => {
  state.apple.configured = true;
  await deleteUser("u1", "u1");
  assert.equal(calls.revoke.length, 0);
});

test("deleteUser skips revocation and warns when Apple credentials are not configured", async () => {
  withAppleCredentials();
  const result = await deleteUser("u1", "u1");
  assert.equal(result.id, "u1");
  assert.equal(calls.revoke.length, 0);
  assert.equal(calls.setToken.length, 0);
});

test("deleteUser still deletes the account when revocation fails and keeps the token", async () => {
  state.apple.configured = true;
  withAppleCredentials();
  state.apple.revoke = async () => {
    throw new Error("APPLE_REVOKE_FAILED");
  };
  const result = await deleteUser("u1", "u1");
  assert.equal(result.id, "u1");
  assert.equal(calls.setToken.length, 0);
});
