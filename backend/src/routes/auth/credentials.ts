import { Hono } from "hono";

import { type AuthVariables, requireAuth } from "../../middleware/auth";
import {
  ChangePasswordRequestSchema,
  ForgotPasswordRequestSchema,
  LoginRequestSchema,
  LogoutRequestSchema,
  RefreshRequestSchema,
  ResetPasswordRequestSchema,
  SignupRequestSchema,
  type TwoFactorChallengeResponse,
} from "../../schemas/auth";
import { hashPassword, verifyPassword } from "../../services/auth/password";
import { createAuthRepository } from "../../services/auth/repository";
import {
  hashToken,
  signTwoFactorChallengeToken,
} from "../../services/auth/tokens";
import type { Env } from "../../types/env";
import {
  authStrictLimiter,
  clearMfaChallengeCookie,
  clearRefreshCookie,
  createAndSendEmailOtp,
  getEnabledMfaMethods,
  issueSessionTokens,
  readRefreshCookie,
  selectRequiredMfaMethod,
  sendSecurityNotificationEmail,
  setRefreshCookie,
  verifyEmailOtpForUser,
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

  const passkeys = await repo.listUserPasskeys(user.id).catch(() => []);
  const enabledMethods = getEnabledMfaMethods(user, passkeys.length);
  const selectedMethod = selectRequiredMfaMethod(
    enabledMethods,
    user.mfa_preferred_method
  );

  if (selectedMethod) {
    const jwtSecret = c.env?.JWT_SECRET;
    if (!jwtSecret) {
      throw new Error("JWT_SECRET is not configured");
    }

    // Only send an Email OTP right away if the system selected email_otp
    if (selectedMethod === "email_otp") {
      await createAndSendEmailOtp(user, "2fa_login", c.env, repo);
    }

    const challengeToken = await signTwoFactorChallengeToken(
      {
        sub: user.id,
        email: user.email,
        method: selectedMethod,
        allowed_methods: enabledMethods,
      },
      jwtSecret
    );

    const messageMap = {
      passkey: "Verify with your passkey (fingerprint, Face ID, or security key).",
      totp: "Enter the 6-digit code from your authenticator app.",
      email_otp: "We sent a 6-digit verification code to your email.",
    } as const;

    const response: TwoFactorChallengeResponse = {
      requires_2fa: true,
      two_factor_method: selectedMethod,
      selected_method: selectedMethod,
      available_methods: enabledMethods,
      two_factor_token: challengeToken,
      message: messageMap[selectedMethod],
    };

    return c.json(response, 200);
  }

  const tokens = await issueSessionTokens(user, c.env, repo);
  setRefreshCookie(c, tokens.refresh_token);
  return c.json(tokens, 200);
});

credentialsRoutes.post("/forgot-password", authStrictLimiter, async (c) => {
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

  const parsed = ForgotPasswordRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Please enter a valid email.",
        },
      },
      400
    );
  }

  const genericMessage =
    "If an account exists for that email address, a 6-digit password reset code has been sent.";

  const repo = createAuthRepository(c.env);
  const user = await repo.findUserByEmail(parsed.data.email);
  if (user) {
    try {
      await createAndSendEmailOtp(user, "password_reset", c.env, repo);
    } catch (err) {
      // Log internally, never leak account existence or email errors on public forgot-password
      console.warn("Forgot password OTP delivery warning:", err);
    }
  }

  return c.json({ message: genericMessage }, 200);
});

credentialsRoutes.post("/reset-password", authStrictLimiter, async (c) => {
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

  const parsed = ResetPasswordRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid password reset details.",
        },
      },
      400
    );
  }

  const repo = createAuthRepository(c.env);
  const user = await repo.findUserByEmail(parsed.data.email);
  if (!user) {
    return c.json(
      {
        error: {
          code: "INVALID_RESET_CODE",
          message: "Invalid or expired reset code. Please try again.",
        },
      },
      400
    );
  }

  const check = await verifyEmailOtpForUser(
    user.id,
    parsed.data.code,
    "password_reset",
    repo
  );
  if (!check.valid) {
    return c.json(
      {
        error: {
          code: check.locked
            ? "OTP_LOCKED"
            : check.expired
              ? "OTP_EXPIRED"
              : "INVALID_RESET_CODE",
          message: check.locked
            ? "Too many incorrect attempts. Please request a new reset code."
            : check.expired
              ? "That reset code has expired. Please request a new one."
              : "Invalid or expired reset code. Please try again.",
        },
      },
      400
    );
  }

  const newHash = await hashPassword(parsed.data.new_password);
  await repo.updateUserPassword(user.id, newHash);
  await repo.deleteAllRefreshTokensForUser(user.id);
  clearRefreshCookie(c);
  clearMfaChallengeCookie(c);

  await sendSecurityNotificationEmail(
    user.email,
    "Password Reset Completed",
    "Your CandleMind password was just reset and all existing sessions have been signed out for your security.",
    c.env
  );

  return c.json(
    {
      message:
        "Password reset successfully. All previous sessions have been signed out. Please log in with your new password.",
    },
    200
  );
});

credentialsRoutes.post(
  "/change-password/send-code",
  requireAuth,
  async (c) => {
    const authUser = c.get("authUser");
    const repo = createAuthRepository(c.env);
    const user = await repo.findUserById(authUser.id);
    if (!user) {
      return c.json(
        { error: { code: "USER_NOT_FOUND", message: "Account not found." } },
        404
      );
    }

    const { delivered } = await createAndSendEmailOtp(
      user,
      "password_set",
      c.env,
      repo
    );

    return c.json(
      {
        code_sent: true,
        email_delivered: delivered,
        message: delivered
          ? "We sent a 6-digit verification code to your email."
          : "A 6-digit verification code has been generated (check server console in local dev).",
      },
      200
    );
  }
);

credentialsRoutes.post("/change-password", requireAuth, async (c) => {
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

  const parsed = ChangePasswordRequestSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid password change details.",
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

  if (user.password_hash) {
    if (!parsed.data.current_password) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Please enter your current password.",
          },
        },
        400
      );
    }
    const ok = await verifyPassword(
      parsed.data.current_password,
      user.password_hash
    );
    if (!ok) {
      return c.json(
        {
          error: {
            code: "INVALID_PASSWORD",
            message: "Your current password is incorrect.",
          },
        },
        401
      );
    }
    const isSame = await verifyPassword(
      parsed.data.new_password,
      user.password_hash
    );
    if (isSame) {
      return c.json(
        {
          error: {
            code: "SAME_PASSWORD",
            message: "Your new password must be different from your current password.",
          },
        },
        400
      );
    }
  } else {
    // Google-only account setting a password for the first time requires Email OTP verification
    if (!parsed.data.email_code) {
      return c.json(
        {
          error: {
            code: "VALIDATION_ERROR",
            message: "Please enter the 6-digit email verification code first.",
          },
        },
        400
      );
    }
    const check = await verifyEmailOtpForUser(
      user.id,
      parsed.data.email_code,
      "password_set",
      repo
    );
    if (!check.valid) {
      return c.json(
        {
          error: {
            code: check.locked
              ? "OTP_LOCKED"
              : check.expired
                ? "OTP_EXPIRED"
                : "INVALID_CODE",
            message: check.locked
              ? "Too many incorrect attempts. Please request a new code."
              : check.expired
                ? "That code has expired. Please request a new code."
                : "That 6-digit code is incorrect.",
          },
        },
        401
      );
    }
  }

  const newHash = await hashPassword(parsed.data.new_password);
  const updatedUser = await repo.updateUserPassword(user.id, newHash);
  // Revoke all old refresh sessions, then issue a fresh session for this browser
  await repo.deleteAllRefreshTokensForUser(user.id);
  const freshTokens = await issueSessionTokens(updatedUser, c.env, repo);
  setRefreshCookie(c, freshTokens.refresh_token);

  await sendSecurityNotificationEmail(
    user.email,
    user.password_hash ? "Password Changed" : "Account Password Set",
    "Your CandleMind account password was updated and all other active sessions were signed out.",
    c.env
  );

  return c.json(
    {
      ...freshTokens,
      message: user.password_hash
        ? "Password updated successfully. All other devices have been signed out."
        : "Password set successfully. You can now sign in with email and password too.",
    },
    200
  );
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
    clearRefreshCookie(c);
    clearMfaChallengeCookie(c);
    return c.json({ message: "Signed out successfully." }, 200);
  }

  const repo = createAuthRepository(c.env);
  const tokenHash = await hashToken(parsed.data.refresh_token);
  await repo.deleteRefreshTokenByHash(tokenHash);
  clearRefreshCookie(c);
  clearMfaChallengeCookie(c);

  return c.json({ message: "Signed out successfully." }, 200);
});
