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


import {
  clearRefreshCookie,
  createAndSendEmailOtp,
  issueSessionTokens,
  readRefreshCookie,
  setRefreshCookie,
  toUserProfile,
} from "./helpers";
export const credentialsRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();
credentialsRoutes.post("/signup", async (c) => {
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

credentialsRoutes.post("/login", async (c) => {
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

credentialsRoutes.post("/refresh", async (c) => {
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

credentialsRoutes.post("/logout", requireAuth, async (c) => {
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

