import { test, mock, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import jwt from "jsonwebtoken";

const CLIENT_ID = "com.example.app";

const rsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const otherRsa = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...rsa.publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };

const ec = crypto.generateKeyPairSync("ec", { namedCurve: "P-256" });
const ecPem = ec.privateKey.export({ type: "pkcs8", format: "pem" });

const calls = [];
let keysResponse;

const originalFetch = globalThis.fetch;
const installFetch = (handler) => {
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return handler(String(url), options);
  };
};
const jsonResponse = (body, ok = true) => ({ ok, status: ok ? 200 : 400, json: async () => body });

const sign = (claims = {}, { key = rsa.privateKey, kid = "k1", algorithm = "RS256" } = {}) =>
  jwt.sign(
    { sub: "apple-sub", email: "ana@example.com", ...claims },
    key,
    { algorithm, keyid: kid, issuer: "https://appleid.apple.com", audience: CLIENT_ID, expiresIn: "5m" },
  );

// Each test imports a fresh module copy so the in-memory key cache starts empty.
let importCount = 0;
const load = async () => import(`../../src/services/appleAuthService.js?v=${importCount++}`);

beforeEach(() => {
  calls.length = 0;
  keysResponse = () => jsonResponse({ keys: [jwk] });
  installFetch((url) => keysResponse(url));
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  delete process.env.APPLE_TEAM_ID;
  delete process.env.APPLE_KEY_ID;
  delete process.env.APPLE_PRIVATE_KEY;
});

test("verifyIdentityToken returns the payload of a valid Apple token", async () => {
  const { verifyIdentityToken } = await load();
  const payload = await verifyIdentityToken(sign(), CLIENT_ID);
  assert.equal(payload.sub, "apple-sub");
  assert.equal(payload.email, "ana@example.com");
});

test("verifyIdentityToken caches Apple public keys between calls", async () => {
  const { verifyIdentityToken } = await load();
  await verifyIdentityToken(sign(), CLIENT_ID);
  await verifyIdentityToken(sign(), CLIENT_ID);
  assert.equal(calls.length, 1);
});

for (const [label, token] of [
  ["wrong audience", () => jwt.sign({ sub: "s" }, rsa.privateKey, { algorithm: "RS256", keyid: "k1", issuer: "https://appleid.apple.com", audience: "other.app", expiresIn: "5m" })],
  ["wrong issuer", () => jwt.sign({ sub: "s" }, rsa.privateKey, { algorithm: "RS256", keyid: "k1", issuer: "https://evil.example.com", audience: CLIENT_ID, expiresIn: "5m" })],
  ["expired", () => jwt.sign({ sub: "s" }, rsa.privateKey, { algorithm: "RS256", keyid: "k1", issuer: "https://appleid.apple.com", audience: CLIENT_ID, expiresIn: -10 })],
  ["signed with another key", () => sign({}, { key: otherRsa.privateKey })],
  ["unknown kid", () => sign({}, { kid: "nope" })],
  ["not a JWT", () => "garbage"],
  ["HS256 signed with the public key as secret", () => jwt.sign({ sub: "s" }, "secret", { algorithm: "HS256", keyid: "k1", issuer: "https://appleid.apple.com", audience: CLIENT_ID })],
]) {
  test(`verifyIdentityToken rejects ${label}`, async () => {
    const { verifyIdentityToken } = await load();
    await assert.rejects(() => verifyIdentityToken(token(), CLIENT_ID), { message: "INVALID_APPLE_TOKEN" });
  });
}

test("verifyIdentityToken surfaces APPLE_KEYS_UNAVAILABLE when Apple keys cannot be fetched", async () => {
  keysResponse = () => jsonResponse({}, false);
  const { verifyIdentityToken } = await load();
  await assert.rejects(() => verifyIdentityToken(sign(), CLIENT_ID), { message: "APPLE_KEYS_UNAVAILABLE" });
});

test("isRevocationConfigured is false until team, key id and private key are set", async () => {
  const { isRevocationConfigured } = await load();
  assert.equal(isRevocationConfigured(), false);
  process.env.APPLE_TEAM_ID = "TEAM";
  process.env.APPLE_KEY_ID = "KEY";
  assert.equal(isRevocationConfigured(), false);
  process.env.APPLE_PRIVATE_KEY = ecPem;
  assert.equal(isRevocationConfigured(), true);
});

const configureRevocation = () => {
  process.env.APPLE_TEAM_ID = "TEAM";
  process.env.APPLE_KEY_ID = "KEY";
  // Env files often carry the PEM on one line with literal \n sequences.
  process.env.APPLE_PRIVATE_KEY = ecPem.replace(/\n/g, "\\n");
};

test("exchangeAuthorizationCode posts the code with a signed client secret and returns the refresh token", async () => {
  configureRevocation();
  installFetch(() => jsonResponse({ refresh_token: "r-tok", id_token: jwt.sign({ sub: "apple-sub" }, "x") }));
  const { exchangeAuthorizationCode } = await load();

  const result = await exchangeAuthorizationCode("the-code", CLIENT_ID);

  assert.deepEqual(result, { refreshToken: "r-tok", sub: "apple-sub" });
  const { url, options } = calls[0];
  assert.equal(url, "https://appleid.apple.com/auth/token");
  const form = new URLSearchParams(options.body);
  assert.equal(form.get("grant_type"), "authorization_code");
  assert.equal(form.get("code"), "the-code");
  assert.equal(form.get("client_id"), CLIENT_ID);
  const secret = jwt.verify(form.get("client_secret"), ec.publicKey, { algorithms: ["ES256"], audience: "https://appleid.apple.com", issuer: "TEAM", subject: CLIENT_ID });
  assert.ok(secret);
});

test("exchangeAuthorizationCode throws when Apple rejects the code", async () => {
  configureRevocation();
  installFetch(() => jsonResponse({ error: "invalid_grant" }, false));
  const { exchangeAuthorizationCode } = await load();
  await assert.rejects(() => exchangeAuthorizationCode("bad", CLIENT_ID), { message: "APPLE_TOKEN_EXCHANGE_FAILED" });
});

test("revokeRefreshToken posts the token with its type hint", async () => {
  configureRevocation();
  installFetch(() => ({ ok: true, status: 200 }));
  const { revokeRefreshToken } = await load();

  await revokeRefreshToken("r-tok", CLIENT_ID);

  const { url, options } = calls[0];
  assert.equal(url, "https://appleid.apple.com/auth/revoke");
  const form = new URLSearchParams(options.body);
  assert.equal(form.get("token"), "r-tok");
  assert.equal(form.get("token_type_hint"), "refresh_token");
  assert.equal(form.get("client_id"), CLIENT_ID);
});

test("revokeRefreshToken throws when Apple rejects the request", async () => {
  configureRevocation();
  installFetch(() => ({ ok: false, status: 400 }));
  const { revokeRefreshToken } = await load();
  await assert.rejects(() => revokeRefreshToken("r-tok", CLIENT_ID), { message: "APPLE_REVOKE_FAILED" });
});
