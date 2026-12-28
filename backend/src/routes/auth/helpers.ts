import type { Context } from "hono";

import type { AuthVariables } from "../../middleware/auth";
import { createRateLimiter } from "../../middleware/rateLimit";
import type {
  AuthTokenResponse,
  MfaMethod,
  MfaPreference,
  UserProfile,
} from "../../schemas/auth";
import {
  EMAIL_OTP_TTL_SECONDS,
  PASSWORD_RESET_OTP_TTL_SECONDS,
  generateEmailOtpCode,
  sendEmailOtp,
  type EmailOtpPurpose,
} from "../../services/auth/emailOtp";
import type {
  AuthRepository,
  UserRecord,
} from "../../services/auth/repository";
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_TOKEN_TTL_SECONDS,
  TWO_FACTOR_CHALLENGE_TTL_SECONDS,
  generateRefreshToken,
  hashToken,
  signAccessToken,
} from "../../services/auth/tokens";
import {
  hasEmailProviderConfigured,
  sendTransactionalEmail,
} from "../../services/notifications/emailProvider";
import type { Env } from "../../types/env";

const MFA_PRIORITY: MfaMethod[] = ["passkey", "totp", "email_otp"];
export const MAX_OTP_ATTEMPTS = 5;

export function getEnabledMfaMethods(
  user: UserRecord,
  passkeyCount?: number
): MfaMethod[] {
  const set = new Set<MfaMethod>();
  if (Array.isArray(user.mfa_methods)) {
    for (const m of user.mfa_methods) {
      if (m === "passkey" || m === "totp" || m === "email_otp") {
        set.add(m);
      }
    }
  }
  // Backwards compatibility for legacy single-method users
  if (
    user.two_factor_enabled &&
    (user.two_factor_method === "totp" ||
      user.two_factor_method === "email_otp" ||
      user.two_factor_method === "passkey")
  ) {
    set.add(user.two_factor_method);
  }
  if (typeof passkeyCount === "number") {
    if (passkeyCount > 0) set.add("passkey");
    else set.delete("passkey");
  }
  return MFA_PRIORITY.filter((m) => set.has(m));
}

export function selectRequiredMfaMethod(
  enabledMethods: MfaMethod[],
  preferred?: string | null
): MfaMethod | null {
  if (enabledMethods.length === 0) return null;
  if (
    preferred &&
    preferred !== "auto" &&
    enabledMethods.includes(preferred as MfaMethod)
  ) {
    return preferred as MfaMethod;
  }
  for (const candidate of MFA_PRIORITY) {
    if (enabledMethods.includes(candidate)) return candidate;
  }
  return enabledMethods[0] ?? null;
}

export function normalizeMfaPreference(value?: string | null): MfaPreference {
  if (
    value === "passkey" ||
    value === "totp" ||
    value === "email_otp" ||
    value === "auto"
  ) {
    return value;
  }
  return "auto";
}

export function toUserProfile(
  user: UserRecord,
  passkeyCount?: number
): UserProfile {
  const methods = getEnabledMfaMethods(user, passkeyCount);
  const preferred = normalizeMfaPreference(user.mfa_preferred_method);
  const primaryMethod =
    methods.length > 0 ? selectRequiredMfaMethod(methods, preferred) : null;

  return {
    id: user.id,
    email: user.email,
    auth_provider: user.auth_provider,
    is_verified: user.is_verified,
    has_password: Boolean(user.password_hash),
    two_factor_enabled: methods.length > 0,
    two_factor_method: primaryMethod,
    mfa_methods: methods,
    mfa_preferred_method: preferred,
    created_at: user.created_at,
  };
}

let warnedEncryptionFallback = false;

export function getEncryptionSecret(env?: Env): string {
  if (
    env?.EXCHANGE_KEY_ENCRYPTION_SECRET &&
    env.EXCHANGE_KEY_ENCRYPTION_SECRET.length >= 16
  ) {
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
export const MFA_CHALLENGE_COOKIE_NAME = "cm_mfa_challenge";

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
  c.header("Set-Cookie", attrs.join("; "), { append: true });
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
  c.header("Set-Cookie", attrs.join("; "), { append: true });
}

export function setMfaChallengeCookie(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>,
  challengeToken: string
): void {
  const isSecure = c.req.url.startsWith("https://");
  const attrs = [
    `${MFA_CHALLENGE_COOKIE_NAME}=${encodeURIComponent(challengeToken)}`,
    "HttpOnly",
    "Path=/api/v1/auth",
    `Max-Age=${TWO_FACTOR_CHALLENGE_TTL_SECONDS}`,
    isSecure ? "SameSite=None" : "SameSite=Lax",
    ...(isSecure ? ["Secure"] : []),
  ];
  c.header("Set-Cookie", attrs.join("; "), { append: true });
}

export function clearMfaChallengeCookie(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>
): void {
  const isSecure = c.req.url.startsWith("https://");
  const attrs = [
    `${MFA_CHALLENGE_COOKIE_NAME}=`,
    "HttpOnly",
    "Path=/api/v1/auth",
    "Max-Age=0",
    isSecure ? "SameSite=None" : "SameSite=Lax",
    ...(isSecure ? ["Secure"] : []),
  ];
  c.header("Set-Cookie", attrs.join("; "), { append: true });
}

function readCookieByName(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>,
  targetName: string
): string | null {
  const cookieHeader = c.req.header("Cookie");
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    if (name === targetName) {
      const val = part.slice(idx + 1).trim();
      return val ? decodeURIComponent(val) : null;
    }
  }
  return null;
}

export function readRefreshCookie(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>
): string | null {
  return readCookieByName(c, REFRESH_COOKIE_NAME);
}

export function readMfaChallengeCookie(
  c: Context<{ Bindings: Env; Variables: AuthVariables }>
): string | null {
  return readCookieByName(c, MFA_CHALLENGE_COOKIE_NAME);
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

  const passkeys = await repo.listUserPasskeys(user.id).catch(() => []);

  return {
    access_token: accessToken,
    refresh_token: refreshToken,
    token_type: "bearer",
    expires_in: ACCESS_TOKEN_TTL_SECONDS,
    user: toUserProfile(user, passkeys.length),
  };
}

export async function createAndSendEmailOtp(
  user: UserRecord,
  purpose: EmailOtpPurpose,
  env: Env,
  repo: AuthRepository
): Promise<{ delivered: boolean }> {
  const code = generateEmailOtpCode();
  const codeHash = await hashToken(code);
  const ttlSeconds =
    purpose === "password_reset"
      ? PASSWORD_RESET_OTP_TTL_SECONDS
      : EMAIL_OTP_TTL_SECONDS;
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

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
  purpose: EmailOtpPurpose,
  repo: AuthRepository
): Promise<{ valid: boolean; expired?: boolean; locked?: boolean }> {
  const latest = await repo.findLatestEmailOtp(userId, purpose);
  if (!latest) return { valid: false };

  if (new Date(latest.expires_at).getTime() <= Date.now()) {
    await repo.deleteEmailOtpsForUser(userId, purpose);
    return { valid: false, expired: true };
  }

  if ((latest.attempts ?? 0) >= MAX_OTP_ATTEMPTS) {
    await repo.deleteEmailOtpsForUser(userId, purpose);
    return { valid: false, locked: true };
  }

  const inputHash = await hashToken(code);
  if (inputHash !== latest.code_hash) {
    const nextAttempts = await repo.incrementEmailOtpAttempts(latest.id);
    if (nextAttempts >= MAX_OTP_ATTEMPTS) {
      await repo.deleteEmailOtpsForUser(userId, purpose);
      return { valid: false, locked: true };
    }
    return { valid: false };
  }

  await repo.deleteEmailOtpsForUser(userId, purpose);
  return { valid: true };
}

export async function sendSecurityNotificationEmail(
  email: string,
  subject: string,
  message: string,
  env?: Env
): Promise<void> {
  if (hasEmailProviderConfigured(env) === "console") {
    console.info(`[CandleMind Security Notice] To: ${email} | ${subject}`);
    return;
  }
  try {
    await sendTransactionalEmail({
      to: email,
      subject: `[CandleMind] ${subject}`,
      text: `${message}\n\nIf you did not perform this action, please reset your password immediately and review your active MFA methods in Account & Security.`,
      env,
    });
  } catch (err) {
    console.warn("Security notification email warning:", err);
  }
}

export const authStrictLimiter = createRateLimiter({
  keyPrefix: "auth-strict",
  maxRequests: 15,
  windowMs: 5 * 60_000,
});
