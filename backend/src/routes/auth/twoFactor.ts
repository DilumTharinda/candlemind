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
  createAndSendEmailOtp,
  getEncryptionSecret,
  issueSessionTokens,
  setRefreshCookie,
  toUserProfile,
  verifyEmailOtpForUser,
} from "./helpers";
export const twoFactorRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();
twoFactorRoutes.post("/2fa/enable", requireAuth, async (c) => {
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

twoFactorRoutes.post("/2fa/confirm", requireAuth, async (c) => {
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

twoFactorRoutes.post("/2fa/verify", async (c) => {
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

twoFactorRoutes.post("/2fa/disable", requireAuth, async (c) => {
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
