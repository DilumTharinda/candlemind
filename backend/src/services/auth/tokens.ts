import { SignJWT, jwtVerify } from "jose";
import type { MfaMethod } from "../../schemas/auth";

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
export const TWO_FACTOR_CHALLENGE_TTL_SECONDS = 5 * 60; // 5 minutes
export const OAUTH_STATE_TTL_SECONDS = 10 * 60; // 10 minutes

const JWT_ISSUER = "candlemind";
const VALID_MFA_METHODS = new Set<string>(["passkey", "totp", "email_otp"]);

export interface AccessTokenPayload {
  sub: string;
  email: string;
}

export interface TwoFactorChallengePayload {
  sub: string;
  email: string;
  method: MfaMethod;
  allowed_methods: MfaMethod[];
}

function getSecretKey(secret: string): Uint8Array {
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET must be configured (at least 16 characters)");
  }
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  payload: AccessTokenPayload,
  secret: string,
  ttlSeconds: number = ACCESS_TOKEN_TTL_SECONDS
): Promise<string> {
  return new SignJWT({ email: payload.email, purpose: "access" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuer(JWT_ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(getSecretKey(secret));
}

export async function verifyAccessToken(
  token: string,
  secret: string
): Promise<AccessTokenPayload> {
  const { payload } = await jwtVerify(token, getSecretKey(secret), {
    issuer: JWT_ISSUER,
  });

  if (
    typeof payload.sub !== "string" ||
    typeof payload.email !== "string" ||
    (payload.purpose !== undefined && payload.purpose !== "access")
  ) {
    throw new Error("Invalid access token payload");
  }

  return { sub: payload.sub, email: payload.email };
}

export async function signTwoFactorChallengeToken(
  payload: {
    sub: string;
    email: string;
    method: MfaMethod;
    allowed_methods?: MfaMethod[];
  },
  secret: string,
  ttlSeconds: number = TWO_FACTOR_CHALLENGE_TTL_SECONDS
): Promise<string> {
  const allowed =
    payload.allowed_methods && payload.allowed_methods.length > 0
      ? payload.allowed_methods
      : [payload.method];
  return new SignJWT({
    email: payload.email,
    method: payload.method,
    allowed_methods: allowed,
    purpose: "2fa_challenge",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuer(JWT_ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(getSecretKey(secret));
}

export async function verifyTwoFactorChallengeToken(
  token: string,
  secret: string
): Promise<TwoFactorChallengePayload> {
  const { payload } = await jwtVerify(token, getSecretKey(secret), {
    issuer: JWT_ISSUER,
  });

  const method = payload.method;
  if (
    payload.purpose !== "2fa_challenge" ||
    typeof payload.sub !== "string" ||
    typeof payload.email !== "string" ||
    typeof method !== "string" ||
    !VALID_MFA_METHODS.has(method)
  ) {
    throw new Error("Invalid two-factor challenge token");
  }

  const rawAllowed = Array.isArray(payload.allowed_methods)
    ? payload.allowed_methods.filter(
        (m): m is MfaMethod =>
          typeof m === "string" && VALID_MFA_METHODS.has(m)
      )
    : [];

  return {
    sub: payload.sub,
    email: payload.email,
    method: method as MfaMethod,
    allowed_methods:
      rawAllowed.length > 0 ? rawAllowed : [method as MfaMethod],
  };
}

export async function signOAuthStateToken(
  secret: string,
  ttlSeconds: number = OAUTH_STATE_TTL_SECONDS
): Promise<string> {
  const nonce = generateRefreshToken();
  return new SignJWT({ nonce, purpose: "google_oauth_state" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer(JWT_ISSUER)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(getSecretKey(secret));
}

export async function verifyOAuthStateToken(
  state: string,
  secret: string
): Promise<boolean> {
  try {
    const { payload } = await jwtVerify(state, getSecretKey(secret), {
      issuer: JWT_ISSUER,
    });
    return payload.purpose === "google_oauth_state";
  } catch {
    return false;
  }
}

export function generateRefreshToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(token)
  );
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
