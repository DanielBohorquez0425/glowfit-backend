import crypto from "crypto";
import jwt from "jsonwebtoken";

const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_KEYS_URL = "https://appleid.apple.com/auth/keys";
const APPLE_TOKEN_URL = "https://appleid.apple.com/auth/token";
const APPLE_REVOKE_URL = "https://appleid.apple.com/auth/revoke";

const KEYS_TTL_MS = 60 * 60 * 1000;
// An unknown kid triggers a refetch, but never more than once a minute,
// so a flood of forged tokens cannot turn into a flood of requests to Apple.
const KEYS_MIN_REFETCH_MS = 60 * 1000;

let keysCache = { keys: [], fetchedAt: 0 };

const fetchKeys = async () => {
  let response;
  try {
    response = await fetch(APPLE_KEYS_URL);
  } catch {
    throw new Error("APPLE_KEYS_UNAVAILABLE");
  }
  if (!response.ok) {
    throw new Error("APPLE_KEYS_UNAVAILABLE");
  }
  const { keys } = await response.json();
  if (!Array.isArray(keys)) {
    throw new Error("APPLE_KEYS_UNAVAILABLE");
  }
  keysCache = { keys, fetchedAt: Date.now() };
  return keys;
};

const findKey = async (kid) => {
  const age = Date.now() - keysCache.fetchedAt;
  const cached = keysCache.keys.find((key) => key.kid === kid);
  if (cached && age < KEYS_TTL_MS) return cached;
  if (!cached && age < KEYS_MIN_REFETCH_MS) return undefined;
  return (await fetchKeys()).find((key) => key.kid === kid);
};

// Validates signature (Apple's public keys), issuer, audience and expiry.
export const verifyIdentityToken = async (identityToken, clientId) => {
  const decoded = jwt.decode(identityToken, { complete: true });
  if (!decoded || decoded.header.alg !== "RS256" || !decoded.header.kid) {
    throw new Error("INVALID_APPLE_TOKEN");
  }

  const jwk = await findKey(decoded.header.kid);
  if (!jwk) {
    throw new Error("INVALID_APPLE_TOKEN");
  }

  try {
    const publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" });
    return jwt.verify(identityToken, publicKey, {
      algorithms: ["RS256"],
      issuer: APPLE_ISSUER,
      audience: clientId,
    });
  } catch {
    throw new Error("INVALID_APPLE_TOKEN");
  }
};

export const isRevocationConfigured = () =>
  Boolean(process.env.APPLE_TEAM_ID && process.env.APPLE_KEY_ID && process.env.APPLE_PRIVATE_KEY);

// Apple authenticates server-to-server calls with a short-lived JWT signed with the .p8 key.
const buildClientSecret = (clientId) =>
  jwt.sign({}, process.env.APPLE_PRIVATE_KEY.replace(/\\n/g, "\n"), {
    algorithm: "ES256",
    keyid: process.env.APPLE_KEY_ID,
    issuer: process.env.APPLE_TEAM_ID,
    audience: APPLE_ISSUER,
    subject: clientId,
    expiresIn: "5m",
  });

const postForm = (url, fields) =>
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields).toString(),
  });

// The authorizationCode is single-use and short-lived; the refresh token it yields is what revocation needs.
export const exchangeAuthorizationCode = async (authorizationCode, clientId) => {
  const response = await postForm(APPLE_TOKEN_URL, {
    grant_type: "authorization_code",
    code: authorizationCode,
    client_id: clientId,
    client_secret: buildClientSecret(clientId),
  });
  if (!response.ok) {
    throw new Error("APPLE_TOKEN_EXCHANGE_FAILED");
  }
  const { refresh_token, id_token } = await response.json();
  const sub = jwt.decode(id_token)?.sub;
  if (typeof refresh_token !== "string" || typeof sub !== "string") {
    throw new Error("APPLE_TOKEN_EXCHANGE_FAILED");
  }
  return { refreshToken: refresh_token, sub };
};

export const revokeRefreshToken = async (refreshToken, clientId) => {
  const response = await postForm(APPLE_REVOKE_URL, {
    token: refreshToken,
    token_type_hint: "refresh_token",
    client_id: clientId,
    client_secret: buildClientSecret(clientId),
  });
  if (!response.ok) {
    throw new Error("APPLE_REVOKE_FAILED");
  }
};
