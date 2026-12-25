import { Hono, type Context } from "hono";

import { type AuthVariables, requireAuth } from "../../middleware/auth";
import { createRateLimiter } from "../../middleware/rateLimit";
import {
  type AuthTokenResponse,
  Confirm2FARequestSchema,
  Disable2FARequestSchema,
  Enable2FARequestSchema,
  LoginRequestSchema,
  LogoutRequestSchema,
  RefreshRequestSchema,
  SignupRequestSchema,
  type TwoFactorChallengeResponse,
  type UserProfile,
  Verify2FARequestSchema,
} from "../../schemas/auth";
import { decryptSecret, encryptSecret } from "../../services/auth/crypto";
import {
  EMAIL_OTP_TTL_SECONDS,
  generateEmailOtpCode,
  sendEmailOtp,
} from "../../services/auth/emailOtp";
import {
  buildGoogleAuthUrl,
  exchangeGoogleCodeForUser,
  resolveGoogleRedirectUri,
} from "../../services/auth/googleOAuth";
import { hashPassword, verifyPassword } from "../../services/auth/password";
import {
  type AuthRepository,
  type UserRecord,
  createAuthRepository,
} from "../../services/auth/repository";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  generateRefreshToken,
  hashToken,
  signAccessToken,
  signOAuthStateToken,
  signTwoFactorChallengeToken,
  verifyOAuthStateToken,
  verifyTwoFactorChallengeToken,
} from "../../services/auth/tokens";
import { generateTotpSetup, verifyTotpCode } from "../../services/auth/totp";
import type { Env } from "../../types/env";


export function toUserProfile(user: UserRecord): UserProfile {
  return {
    id: user.id,
    email: user.email,
    auth_provider: user.auth_provider,
    is_verified: user.is_verified,
    two_factor_enabled: user.two_factor_enabled,
    two_factor_method: user.two_factor_method,
    created_at: user.created_at,
  };
}

let warnedEncryptionFallback = false;

export function getEncryptionSecret(env?: Env): string {
  if (env?.EXCHANGE_KEY_ENCRYPTION_SECRET && env.EXCHANGE_KEY_ENCRYPTION_SECRET.length >= 16) {
    return env.EXCHANGE_KEY_ENCRYPTION_SECRET;
  }
  const secret = env?.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("Encryption secret is not configured");
  }
  if (!warnedEncryptionFallback) {
    warnedEncryptionFallback = true;
    console.warn(
      "[security] EXCHANGE_KEY_ENCRYPTION_SECRET is not set; falling back to JWT_SECRET. Configure a dedicated 32+ char secret in production."
    );
  }
  return secret;
}

export const REFRESH_COOKIE_NAME = "cm_refresh_token";

export function setRefreshCookie(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>,
  refreshToken: string
): void {
  const isSecure = c.req.url.startsWith("https://");
  const attrs = [
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}`,
    "HttpOnly",
    "Path=/api/v1/auth",
    `Max-Age=${REFRESH_TOKEN_TTL_SECONDS}`,
    isSecure ? "SameSite=None" : "SameSite=Lax",
    ...(isSecure ? ["Secure"] : []),
  ];
  c.header("Set-Cookie", attrs.join("; "));
}

export function clearRefreshCookie(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>
): void {
  const isSecure = c.req.url.startsWith("https://");
  const attrs = [
    `${REFRESH_COOKIE_NAME}=`,
    "HttpOnly",
    "Path=/api/v1/auth",
    "Max-Age=0",
    isSecure ? "SameSite=None" : "SameSite=Lax",
    ...(isSecure ? ["Secure"] : []),
  ];
  c.header("Set-Cookie", attrs.join("; "));
}

export function readRefreshCookie(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>
): string | null {
  const cookieHeader = c.req.header("Cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === REFRESH_COOKIE_NAME) {
      const val = part.slice(idx + 1).trim();
      return val ? decodeURIComponent(val) : null;
    }
  }
  return null;
}

export function resolveFrontendUrl(requestUrl: string, env?: Env): string {
  if (env?.FRONTEND_URL) {
    return env.FRONTEND_URL.replace(/\/$/, "");
  }
  const url = new URL(requestUrl);
  return url.origin;
}

export async function issueSessionTokens(
  user: UserRecord,
  env: Env,
  repo: AuthRepository
): Promise<AuthTokenResponse> {
  const jwtSecret = env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET is not configured");
  }

  const accessToken = await signAccessToken(
    { sub: user.id, email: user.email },
    jwtSecret
  );
  const refreshToken = generateRefreshToken();
  const tokenHash = await hashToken(refreshToken);
  const expiresAt = new Date(
    Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000
  ).toISOString();

  await repo.storeRefreshToken({
    user_id: user.id,
    token_hash: tokenHash,
    expires_at: expiresAt,
  });

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    user: toUserProfile(user),
  };
}

export async function createAndSendEmailOtp(
  user: UserRecord,
  purpose: "2fa_setup" | "2fa_login" | "2fa_disable",
  env: Env,
  repo: AuthRepository
): Promise<{ delivered: boolean }> {
  const code = generateEmailOtpCode();
  const codeHash = await hashToken(code);
  const expiresAt = new Date(
    Date.now() + EMAIL_OTP_TTL_SECONDS * 1000
  ).toISOString();

  await repo.deleteEmailOtpsForUser(user.id, purpose);
  await repo.storeEmailOtp({
    user_id: user.id,
    code_hash: codeHash,
    purpose,
    expires_at: expiresAt,
  });

  return sendEmailOtp(user.email, code, purpose, env);
}

export async function verifyEmailOtpForUser(
  userId: string,
  code: string,
  purpose: "2fa_setup" | "2fa_login" | "2fa_disable",
  repo: AuthRepository
): Promise<{ valid: boolean; expired?: boolean }> {
  const latest = await repo.findLatestEmailOtp(userId, purpose);
  if (!latest) return { valid: false };

  if (new Date(latest.expires_at).getTime() <= Date.now()) {
    await repo.deleteEmailOtpsForUser(userId, purpose);
    return { valid: false, expired: true };
  }

  const inputHash = await hashToken(code);
  if (inputHash !== latest.code_hash) {
    return { valid: false };
  }

  await repo.deleteEmailOtpsForUser(userId, purpose);
  return { valid: true };
}

export const authRoute = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

export const authStrictLimiter = createRateLimiter({
  keyPrefix: "auth-strict",
  maxRequests: 15,
  windowMs: 5 * 60_000,
});

export const authRefreshLimiter = createRateLimiter({
  keyPrefix: "auth-refresh",
  maxRequests: 40,
  windowMs: 5 * 60_000,
});

authRoute.use("/signup", authStrictLimiter);
authRoute.use("/login", authStrictLimiter);
authRoute.use("/2fa/verify", authStrictLimiter);
authRoute.use("/2fa/confirm", authStrictLimiter);
authRoute.use("/2fa/disable", authStrictLimiter);
authRoute.use("/refresh", authRefreshLimiter);
