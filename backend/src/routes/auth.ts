import { Hono, type Context } from "hono";

import { type AuthVariables, requireAuth } from "../middleware/auth";
import { createRateLimiter } from "../middleware/rateLimit";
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
} from "../schemas/auth";
import { decryptSecret, encryptSecret } from "../services/auth/crypto";
import {
  EMAIL_OTP_TTL_SECONDS,
  generateEmailOtpCode,
  sendEmailOtp,
} from "../services/auth/emailOtp";
import {
  buildGoogleAuthUrl,
  exchangeGoogleCodeForUser,
  resolveGoogleRedirectUri,
} from "../services/auth/googleOAuth";
import { hashPassword, verifyPassword } from "../services/auth/password";
import {
  type AuthRepository,
  type UserRecord,
  createAuthRepository,
} from "../services/auth/repository";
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
} from "../services/auth/tokens";
import { generateTotpSetup, verifyTotpCode } from "../services/auth/totp";
import type { Env } from "../types/env";

function toUserProfile(user: UserRecord): UserProfile {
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

function getEncryptionSecret(env?: Env): string {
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

const REFRESH_COOKIE_NAME = "cm_refresh_token";

function setRefreshCookie(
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

function clearRefreshCookie(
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

function readRefreshCookie(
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

function resolveFrontendUrl(requestUrl: string, env?: Env): string {
  if (env?.FRONTEND_URL) {
    return env.FRONTEND_URL.replace(/\/$/, "");
  }
  const url = new URL(requestUrl);
  return url.origin;
}

async function issueSessionTokens(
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

async function createAndSendEmailOtp(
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

async function verifyEmailOtpForUser(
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

const authStrictLimiter = createRateLimiter({
  keyPrefix: "auth-strict",
  maxRequests: 15,
  windowMs: 5 * 60_000,
});

const authRefreshLimiter = createRateLimiter({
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

authRoute.post("/signup", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = SignupRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid signup details.",
        },
      },
      400
    );
  }

  const { email, password } = parsed.data;
  const repo = createAuthRepository(c.env);

  const existing = await repo.findUserByEmail(email);
  if (existing) {
    return c.json(
      {
        error: {
          code: "EMAIL_ALREADY_EXISTS",
          message: "An account with this email already exists.",
        },
      },
      409
    );
  }

  const passwordHash = await hashPassword(password);
  const user = await repo.createUser({
    email,
    password_hash: passwordHash,
    auth_provider: "email",
  });

  const tokens = await issueSessionTokens(user, c.env, repo);
  setRefreshCookie(c, tokens.refresh_token);
  return c.json(tokens, 201);
});

authRoute.post("/login", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = LoginRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid login details.",
        },
      },
      400
    );
  }

  const { email, password } = parsed.data;
  const repo = createAuthRepository(c.env);
  const user = await repo.findUserByEmail(email);

  const valid = user ? await verifyPassword(password, user.password_hash) : false;
  if (!user || !valid) {
    return c.json(
      {
        error: {
          code: "INVALID_CREDENTIALS",
          message: "Incorrect email or password.",
        },
      },
      401
    );
  }

  if (
    user.two_factor_enabled &&
    (user.two_factor_method === "totp" || user.two_factor_method === "email_otp")
  ) {
    const jwtSecret = c.env?.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error("JWT_SECRET is not configured");
    }

    if (user.two_factor_method === "email_otp") {
      await createAndSendEmailOtp(user, "2fa_login", c.env, repo);
    }

    const challengeToken = await signTwoFactorChallengeToken(
      { sub: user.id, email: user.email, method: user.two_factor_method },
      jwtSecret
    );

    const response: TwoFactorChallengeResponse = {
      requires_2fa: true,
      two_factor_method: user.two_factor_method,
      two_factor_token: challengeToken,
      message:
        user.two_factor_method === "totp"
          ? "Enter the 6-digit code from your authenticator app."
          : "We sent a 6-digit verification code to your email.",
    };

    return c.json(response, 200);
  }

  const tokens = await issueSessionTokens(user, c.env, repo);
  setRefreshCookie(c, tokens.refresh_token);
  return c.json(tokens, 200);
});

authRoute.post("/refresh", async (c) => {
  let body: unknown = {};
  try {
    body = await c.req.json();
  } catch {
    body = {};
  }

  const cookieToken = readRefreshCookie(c);
  const bodyObj =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const candidateToken =
    typeof bodyObj.refresh_token === "string" && bodyObj.refresh_token.trim()
      ? bodyObj.refresh_token
      : cookieToken ?? "";

  const parsed = RefreshRequestSchema.safeParse({
    refresh_token: candidateToken,
  });
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Refresh token is required.",
        },
      },
      400
    );
  }

  const repo = createAuthRepository(c.env);
  const tokenHash = await hashToken(parsed.data.refresh_token);
  const stored = await repo.findRefreshTokenByHash(tokenHash);

  if (!stored) {
    return c.json(
      {
        error: {
          code: "INVALID_REFRESH_TOKEN",
          message: "Your session is no longer valid. Please sign in again.",
        },
      },
      401
    );
  }

  await repo.deleteRefreshTokenByHash(tokenHash);

  if (new Date(stored.expires_at).getTime() <= Date.now()) {
    return c.json(
      {
        error: {
          code: "REFRESH_TOKEN_EXPIRED",
          message: "Your session has expired. Please sign in again.",
        },
      },
      401
    );
  }

  const user = await repo.findUserById(stored.user_id);
  if (!user) {
    return c.json(
      {
        error: {
          code: "USER_NOT_FOUND",
          message: "Account not found. Please sign in again.",
        },
      },
      401
    );
  }

  const tokens = await issueSessionTokens(user, c.env, repo);
  setRefreshCookie(c, tokens.refresh_token);
  return c.json(tokens, 200);
});

authRoute.post("/logout", requireAuth, async (c) => {
  let body: unknown = {};
  try {
    body = await c.req.json();
  } catch {
    body = {};
  }

  const cookieToken = readRefreshCookie(c);
  const bodyObj =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};
  const candidateToken =
    typeof bodyObj.refresh_token === "string" && bodyObj.refresh_token.trim()
      ? bodyObj.refresh_token
      : cookieToken ?? "";

  const parsed = LogoutRequestSchema.safeParse({
    refresh_token: candidateToken,
  });
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Refresh token is required.",
        },
      },
      400
    );
  }

  const repo = createAuthRepository(c.env);
  const tokenHash = await hashToken(parsed.data.refresh_token);
  await repo.deleteRefreshTokenByHash(tokenHash);
  clearRefreshCookie(c);

  return c.json({ message: "Signed out successfully." }, 200);
});

// --- Google OAuth 2.0 (FR-2) ---

authRoute.get("/google", async (c) => {
  const clientId = c.env?.GOOGLE_OAUTH_CLIENT_ID;
  const jwtSecret = c.env?.JWT_SECRET;

  if (!clientId || !jwtSecret) {
    return c.json(
      {
        error: {
          code: "OAUTH_NOT_CONFIGURED",
          message: "Google Sign-In is not configured on this server yet.",
        },
      },
      503
    );
  }

  const state = await signOAuthStateToken(jwtSecret);
  const redirectUri = resolveGoogleRedirectUri(c.req.url, c.env);
  const authUrl = buildGoogleAuthUrl(clientId, redirectUri, state);

  return c.redirect(authUrl, 302);
});

authRoute.get("/google/callback", async (c) => {
  const frontendUrl = resolveFrontendUrl(c.req.url, c.env);
  const code = c.req.query("code");
  const state = c.req.query("state");
  const oauthError = c.req.query("error");

  if (oauthError || !code || !state) {
    return c.redirect(
      `${frontendUrl}/login?error=${encodeURIComponent("Google sign-in was cancelled or failed.")}`,
      302
    );
  }

  const jwtSecret = c.env?.JWT_SECRET;
  if (!jwtSecret) {
    return c.redirect(
      `${frontendUrl}/login?error=${encodeURIComponent("Server authentication is not configured.")}`,
      302
    );
  }

  const stateValid = await verifyOAuthStateToken(state, jwtSecret);
  if (!stateValid) {
    return c.redirect(
      `${frontendUrl}/login?error=${encodeURIComponent("Invalid or expired Google sign-in state. Please try again.")}`,
      302
    );
  }

  try {
    const redirectUri = resolveGoogleRedirectUri(c.req.url, c.env);
    const googleUser = await exchangeGoogleCodeForUser(
      code,
      redirectUri,
      c.env
    );
    const repo = createAuthRepository(c.env);

    let user = await repo.findUserByGoogleId(googleUser.sub);
    if (!user) {
      const existingByEmail = await repo.findUserByEmail(googleUser.email);
      if (existingByEmail) {
        user = await repo.linkGoogleAccount(existingByEmail.id, googleUser.sub);
      } else {
        user = await repo.createUser({
          email: googleUser.email,
          password_hash: null,
          auth_provider: "google",
          google_id: googleUser.sub,
          is_verified: googleUser.email_verified,
        });
      }
    }

    if (
      user.two_factor_enabled &&
      (user.two_factor_method === "totp" ||
        user.two_factor_method === "email_otp")
    ) {
      if (user.two_factor_method === "email_otp") {
        await createAndSendEmailOtp(user, "2fa_login", c.env, repo);
      }

      const challengeToken = await signTwoFactorChallengeToken(
        { sub: user.id, email: user.email, method: user.two_factor_method },
        jwtSecret
      );

      const params = new URLSearchParams({
        two_factor_token: challengeToken,
        method: user.two_factor_method,
      });
      return c.redirect(`${frontendUrl}/login?${params.toString()}`, 302);
    }

    const tokens = await issueSessionTokens(user, c.env, repo);
    setRefreshCookie(c, tokens.refresh_token);
    const hashParams = new URLSearchParams({
      refresh_token: tokens.refresh_token,
    });
    return c.redirect(
      `${frontendUrl}/auth/callback#${hashParams.toString()}`,
      302
    );
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    return c.redirect(
      `${frontendUrl}/login?error=${encodeURIComponent("Could not complete Google sign-in. Please try again.")}`,
      302
    );
  }
});

// --- Two-Factor Authentication (FR-3) ---

authRoute.post("/2fa/enable", requireAuth, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = Enable2FARequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Please choose either 'totp' or 'email_otp'.",
        },
      },
      400
    );
  }

  const authUser = c.get("authUser");
  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(authUser.id);
  if (!user) {
    return c.json(
      { error: { code: "USER_NOT_FOUND", message: "Account not found." } },
      404
    );
  }

  if (parsed.data.method === "totp") {
    const setup = generateTotpSetup(user.email);
    const encryptedSecret = await encryptSecret(
      setup.secretBase32,
      getEncryptionSecret(c.env)
    );

    await repo.updateUserTwoFactor(user.id, {
      two_factor_enabled: false,
      two_factor_method: "totp",
      two_factor_secret: encryptedSecret,
    });

    return c.json(
      {
        method: "totp",
        otpauth_uri: setup.otpauthUri,
        manual_secret: setup.secretBase32,
        message:
          "Scan the QR code in your authenticator app, then enter the 6-digit code to finish setup.",
      },
      200
    );
  }

  // method === "email_otp"
  await repo.updateUserTwoFactor(user.id, {
    two_factor_enabled: false,
    two_factor_method: "email_otp",
    two_factor_secret: null,
  });

  const { delivered } = await createAndSendEmailOtp(
    user,
    "2fa_setup",
    c.env,
    repo
  );

  return c.json(
    {
      method: "email_otp",
      email_delivered: delivered,
      message: delivered
        ? "We sent a 6-digit code to your email. Enter it below to enable 2FA."
        : "A 6-digit verification code has been generated (check your server console in local dev). Enter it below to enable 2FA.",
    },
    200
  );
});

authRoute.post("/2fa/confirm", requireAuth, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = Confirm2FARequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid verification code.",
        },
      },
      400
    );
  }

  const authUser = c.get("authUser");
  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(authUser.id);
  if (!user) {
    return c.json(
      { error: { code: "USER_NOT_FOUND", message: "Account not found." } },
      404
    );
  }

  if (parsed.data.method === "totp") {
    if (!user.two_factor_secret) {
      return c.json(
        {
          error: {
            code: "TWO_FACTOR_NOT_STARTED",
            message: "Please start authenticator setup first.",
          },
        },
        400
      );
    }

    const secretBase32 = await decryptSecret(
      user.two_factor_secret,
      getEncryptionSecret(c.env)
    );
    const isValid = verifyTotpCode(secretBase32, parsed.data.code, user.email);
    if (!isValid) {
      return c.json(
        {
          error: {
            code: "INVALID_2FA_CODE",
            message: "That 6-digit code is incorrect. Please try again.",
          },
        },
        401
      );
    }

    const updated = await repo.updateUserTwoFactor(user.id, {
      two_factor_enabled: true,
      two_factor_method: "totp",
      two_factor_secret: user.two_factor_secret,
    });

    return c.json(
      {
        message: "Two-Factor Authentication (Authenticator App) is now enabled.",
        user: toUserProfile(updated),
      },
      200
    );
  }

  // method === "email_otp"
  const check = await verifyEmailOtpForUser(
    user.id,
    parsed.data.code,
    "2fa_setup",
    repo
  );
  if (!check.valid) {
    return c.json(
      {
        error: {
          code: check.expired ? "OTP_EXPIRED" : "INVALID_2FA_CODE",
          message: check.expired
            ? "That code has expired. Please request a new code."
            : "That 6-digit code is incorrect. Please try again.",
        },
      },
      401
    );
  }

  const updated = await repo.updateUserTwoFactor(user.id, {
    two_factor_enabled: true,
    two_factor_method: "email_otp",
    two_factor_secret: null,
  });

  return c.json(
    {
      message: "Two-Factor Authentication (Email OTP) is now enabled.",
      user: toUserProfile(updated),
    },
    200
  );
});

authRoute.post("/2fa/verify", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = Verify2FARequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid verification input.",
        },
      },
      400
    );
  }

  const jwtSecret = c.env?.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET is not configured");
  }

  let challenge;
  try {
    challenge = await verifyTwoFactorChallengeToken(
      parsed.data.two_factor_token,
      jwtSecret
    );
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_2FA_TOKEN",
          message:
            "Your verification session has expired. Please sign in again.",
        },
      },
      401
    );
  }

  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(challenge.sub);
  if (!user || !user.two_factor_enabled) {
    return c.json(
      {
        error: {
          code: "INVALID_2FA_TOKEN",
          message: "Unable to verify two-factor login. Please sign in again.",
        },
      },
      401
    );
  }

  if (challenge.method === "totp") {
    if (!user.two_factor_secret) {
      return c.json(
        {
          error: {
            code: "INVALID_2FA_CODE",
            message: "Authenticator setup is incomplete.",
          },
        },
        401
      );
    }

    const secretBase32 = await decryptSecret(
      user.two_factor_secret,
      getEncryptionSecret(c.env)
    );
    const isValid = verifyTotpCode(secretBase32, parsed.data.code, user.email);
    if (!isValid) {
      return c.json(
        {
          error: {
            code: "INVALID_2FA_CODE",
            message: "That 6-digit code is incorrect. Please try again.",
          },
        },
        401
      );
    }
  } else {
    const check = await verifyEmailOtpForUser(
      user.id,
      parsed.data.code,
      "2fa_login",
      repo
    );
    if (!check.valid) {
      return c.json(
        {
          error: {
            code: check.expired ? "OTP_EXPIRED" : "INVALID_2FA_CODE",
            message: check.expired
              ? "That code has expired. Please sign in again to request a new code."
              : "That 6-digit code is incorrect. Please try again.",
          },
        },
        401
      );
    }
  }

  const tokens = await issueSessionTokens(user, c.env, repo);
  setRefreshCookie(c, tokens.refresh_token);
  return c.json(tokens, 200);
});

authRoute.post("/2fa/disable", requireAuth, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON.",
        },
      },
      400
    );
  }

  const parsed = Disable2FARequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid request payload.",
        },
      },
      400
    );
  }

  const authUser = c.get("authUser");
  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(authUser.id);
  if (!user) {
    return c.json(
      { error: { code: "USER_NOT_FOUND", message: "Account not found." } },
      404
    );
  }

  if (!user.two_factor_enabled) {
    return c.json(
      {
        message: "Two-Factor Authentication is already disabled.",
        user: toUserProfile(user),
      },
      200
    );
  }

  if (user.two_factor_method === "email_otp" && parsed.data.send_email_code) {
    const { delivered } = await createAndSendEmailOtp(
      user,
      "2fa_disable",
      c.env,
      repo
    );
    return c.json(
      {
        code_sent: true,
        email_delivered: delivered,
        message: delivered
          ? "We sent a 6-digit confirmation code to your email."
          : "A 6-digit confirmation code has been generated (check server console in local dev).",
      },
      200
    );
  }

  if (!parsed.data.code) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Please enter your 6-digit verification code to disable 2FA.",
        },
      },
      400
    );
  }

  if (user.two_factor_method === "totp" && user.two_factor_secret) {
    const secretBase32 = await decryptSecret(
      user.two_factor_secret,
      getEncryptionSecret(c.env)
    );
    const isValid = verifyTotpCode(secretBase32, parsed.data.code, user.email);
    if (!isValid) {
      return c.json(
        {
          error: {
            code: "INVALID_2FA_CODE",
            message: "That 6-digit code is incorrect.",
          },
        },
        401
      );
    }
  } else if (user.two_factor_method === "email_otp") {
    const check = await verifyEmailOtpForUser(
      user.id,
      parsed.data.code,
      "2fa_disable",
      repo
    );
    if (!check.valid) {
      return c.json(
        {
          error: {
            code: check.expired ? "OTP_EXPIRED" : "INVALID_2FA_CODE",
            message: check.expired
              ? "That code has expired. Please request a new one."
              : "That 6-digit code is incorrect.",
          },
        },
        401
      );
    }
  }

  const updated = await repo.updateUserTwoFactor(user.id, {
    two_factor_enabled: false,
    two_factor_method: null,
    two_factor_secret: null,
  });

  return c.json(
    {
      message: "Two-Factor Authentication has been disabled.",
      user: toUserProfile(updated),
    },
    200
  );
});
