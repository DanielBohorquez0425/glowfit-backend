import { test, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";

const state = { appleLogin: async () => ({}) };
const calls = [];

mock.module("../../src/services/userService.js", {
  namedExports: {
    appleLogin: async (...args) => {
      calls.push(args);
      return state.appleLogin(...args);
    },
  },
});

const { appleLogin } = await import("../../src/controllers/userController.js");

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

const run = async (body) => {
  const res = fakeRes();
  await appleLogin({ body }, res);
  return res;
};

beforeEach(() => {
  calls.length = 0;
  state.appleLogin = async () => ({ user: {}, accessToken: "t" });
  mock.method(console, "error", () => {});
});

for (const [label, body] of [
  ["missing identityToken", {}],
  ["empty identityToken", { identityToken: "" }],
  ["non-string identityToken", { identityToken: 123 }],
  ["non-string authorizationCode", { identityToken: "tok", authorizationCode: 5 }],
  ["string fullName", { identityToken: "tok", fullName: "Ana Lopez" }],
  ["array fullName", { identityToken: "tok", fullName: ["Ana"] }],
]) {
  test(`400 for ${label}`, async () => {
    const res = await run(body);
    assert.equal(res.statusCode, 400);
    assert.equal(calls.length, 0);
  });
}

test("200 returns the service result and forwards only the supported fields", async () => {
  const res = await run({
    identityToken: "tok",
    authorizationCode: "code",
    fullName: { givenName: "Ana", familyName: "Lopez" },
    email: "ignored@example.com",
  });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body, { user: {}, accessToken: "t" });
  assert.deepEqual(calls, [
    [{ identityToken: "tok", authorizationCode: "code", fullName: { givenName: "Ana", familyName: "Lopez" } }],
  ]);
});

test("200 when only identityToken is sent", async () => {
  const res = await run({ identityToken: "tok" });
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls, [[{ identityToken: "tok", authorizationCode: undefined, fullName: undefined }]]);
});

for (const code of ["INVALID_APPLE_TOKEN", "APPLE_EMAIL_NOT_VERIFIED", "Credenciales inválidas"]) {
  test(`401 for ${code}`, async () => {
    state.appleLogin = async () => {
      throw new Error(code);
    };
    const res = await run({ identityToken: "tok" });
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.error, code);
  });
}

test("400 for APPLE_EMAIL_REQUIRED", async () => {
  state.appleLogin = async () => {
    throw new Error("APPLE_EMAIL_REQUIRED");
  };
  const res = await run({ identityToken: "tok" });
  assert.equal(res.statusCode, 400);
});

test("409 for APPLE_ACCOUNT_CONFLICT", async () => {
  state.appleLogin = async () => {
    throw new Error("APPLE_ACCOUNT_CONFLICT");
  };
  const res = await run({ identityToken: "tok" });
  assert.equal(res.statusCode, 409);
});

test("503 when Apple public keys are unavailable", async () => {
  state.appleLogin = async () => {
    throw new Error("APPLE_KEYS_UNAVAILABLE");
  };
  const res = await run({ identityToken: "tok" });
  assert.equal(res.statusCode, 503);
});

for (const code of ["APPLE_CLIENT_ID_NOT_CONFIGURED", "something unexpected"]) {
  test(`500 for ${code} without leaking the message`, async () => {
    state.appleLogin = async () => {
      throw new Error(code);
    };
    const res = await run({ identityToken: "tok" });
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, "Error interno del servidor");
  });
}
