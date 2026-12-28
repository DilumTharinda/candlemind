import { Hono } from "hono";

import { type AuthVariables, requireAuth } from "../../middleware/auth";
import {
  Confirm2FARequestSchema,
  Disable2FARequestSchema,
  Enable2FARequestSchema,
  MfaPreferenceUpdateSchema,
  MfaSendEmailOtpSchema,
  Verify2FARequestSchema,
} from "../../schemas/auth";
import { decryptSecret, encryptSecret } from "../../services/auth/crypto";
import { createAuthRepository } from "../../services/auth/repository";
import { verifyTwoFactorChallengeToken } from "../../services/auth/tokens";
import { generateTotpSetup, verifyTotpCode } from "../../services/auth/totp";
import type { Env } from "../../types/env";
import {
  clearMfaChallengeCookie,
  createAndSendEmailOtp,
  getEnabledMfaMethods,
  getEncryptionSecret,
  issueSessionTokens,
  readMfaChallengeCookie,
  selectRequiredMfaMethod,
  sendSecurityNotificationEmail,
  setRefreshCookie,
  toUserProfile,
  verifyEmailOtpForUser,
} from "./helpers";

export const twoFactorRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

// Reads HttpOnly OAuth MFA challenge cookie (keeps tokens out of URL query strings)
twoFactorRoutes.get("/mfa/challenge", async (c) => {
  const token = readMfaChallengeCookie(c);
  if (!token) {
    return c.json(
      {
        error: {
          code: "NO_MFA_CHALLENGE",
          message: "No active verification session found.",
        },
      },
      404
    );
  }
  const jwtSecret = c.env?.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error("JWT_SECRET is not configured");
  }
  try {
    const payload = await verifyTwoFactorChallengeToken(token, jwtSecret);
    return c.json(
      {
        two_factor_token: token,
        selected_method: payload.method,
        two_factor_method: payload.method,
        available_methods: payload.allowed_methods,
      },
      200
    );
  } catch {
    clearMfaChallengeCookie(c);
    return c.json(
      {
        error: {
          code: "INVALID_2FA_TOKEN",
          message: "Your verification session expired. Please sign in again.",
        },
      },
      401
    );
  }
});

// Sends an Email OTP on demand when a multi-MFA user switches to Email OTP at login
twoFactorRoutes.post("/mfa/send-email-otp", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      400
    );
  }

  const parsed = MfaSendEmailOtpSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: { code: "VALIDATION_ERROR", message: "Two-factor token is required." } },
      400
    );
  }

  const jwtSecret = c.env?.JWT_SECRET;
  if (!jwtSecret) throw new Error("JWT_SECRET is not configured");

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
          message: "Your verification session has expired. Please sign in again.",
        },
      },
      401
    );
  }

  if (!challenge.allowed_methods.includes("email_otp")) {
    return c.json(
      {
        error: {
          code: "METHOD_NOT_ENABLED",
          message: "Email OTP is not enabled on this account.",
        },
      },
      403
    );
  }

  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(challenge.sub);
  if (!user) {
    return c.json(
      { error: { code: "USER_NOT_FOUND", message: "Account not found." } },
      404
    );
  }

  const { delivered } = await createAndSendEmailOtp(
    user,
    "2fa_login",
    c.env,
    repo
  );

  return c.json(
    {
      email_delivered: delivered,
      message: delivered
        ? "We sent a 6-digit verification code to your email."
        : "A 6-digit verification code has been generated (check server console in local dev).",
    },
    200
  );
});

twoFactorRoutes.patch("/mfa/preference", requireAuth, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      400
    );
  }

  const parsed = MfaPreferenceUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: { code: "VALIDATION_ERROR", message: "Invalid MFA preference." } },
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

  const passkeys = await repo.listUserPasskeys(user.id).catch(() => []);
  const enabledMethods = getEnabledMfaMethods(user, passkeys.length);
  const pref = parsed.data.preferred_method;

  if (pref !== "auto" && !enabledMethods.includes(pref)) {
    return c.json(
      {
        error: {
          code: "METHOD_NOT_ENABLED",
          message: "Enable that MFA method before setting it as your login default.",
        },
      },
      400
    );
  }

  const primaryMethod =
    enabledMethods.length > 0
      ? selectRequiredMfaMethod(enabledMethods, pref)
      : null;

  const updated = await repo.updateUserMfaState(user.id, {
    mfa_methods: enabledMethods,
    mfa_preferred_method: pref,
    two_factor_enabled: enabledMethods.length > 0,
    two_factor_method: primaryMethod,
  });

  return c.json(
    {
      message:
        pref === "auto"
          ? "Login MFA policy set to Automatic (strongest enabled method)."
          : `Default login MFA method updated to ${pref.replace("_", " ")}.`,
      user: toUserProfile(updated, passkeys.length),
    },
    200
  );
});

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

    const passkeys = await repo.listUserPasskeys(user.id).catch(() => []);
    const existingMethods = getEnabledMfaMethods(user, passkeys.length);
    // Preserve any already-enabled methods while staging the new TOTP secret
    await repo.updateUserMfaState(user.id, {
      mfa_methods: existingMethods,
      two_factor_enabled: existingMethods.length > 0,
      two_factor_method:
        existingMethods.length > 0
          ? selectRequiredMfaMethod(existingMethods, user.mfa_preferred_method)
          : null,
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

  // method === "email_otp" — do not wipe existing TOTP / Passkey methods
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
        ? "We sent a 6-digit code to your email. Enter it below to enable Email OTP."
        : "A 6-digit verification code has been generated (check your server console in local dev). Enter it below to enable Email OTP.",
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

  const passkeys = await repo.listUserPasskeys(user.id).catch(() => []);
  const methodsSet = new Set(getEnabledMfaMethods(user, passkeys.length));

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

    methodsSet.add("totp");
    const nextMethods = Array.from(methodsSet);
    const updated = await repo.updateUserMfaState(user.id, {
      mfa_methods: nextMethods,
      two_factor_enabled: true,
      two_factor_method: selectRequiredMfaMethod(
        nextMethods,
        user.mfa_preferred_method
      ),
      two_factor_secret: user.two_factor_secret,
    });

    await sendSecurityNotificationEmail(
      user.email,
      "Authenticator App MFA Enabled",
      "Google Authenticator (TOTP) has been enabled on your CandleMind account.",
      c.env
    );

    return c.json(
      {
        message: "Authenticator App (TOTP) MFA is now enabled.",
        user: toUserProfile(updated, passkeys.length),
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
          code: check.locked
            ? "OTP_LOCKED"
            : check.expired
              ? "OTP_EXPIRED"
              : "INVALID_2FA_CODE",
          message: check.locked
            ? "Too many incorrect attempts. Please request a new code."
            : check.expired
              ? "That code has expired. Please request a new code."
              : "That 6-digit code is incorrect. Please try again.",
        },
      },
      401
    );
  }

  methodsSet.add("email_otp");
  const nextMethods = Array.from(methodsSet);
  const updated = await repo.updateUserMfaState(user.id, {
    mfa_methods: nextMethods,
    two_factor_enabled: true,
    two_factor_method: selectRequiredMfaMethod(
      nextMethods,
      user.mfa_preferred_method
    ),
    // Keep any existing TOTP secret intact!
    two_factor_secret: user.two_factor_secret,
  });

  await sendSecurityNotificationEmail(
    user.email,
    "Email OTP MFA Enabled",
    "Email OTP multi-factor authentication has been enabled on your CandleMind account.",
    c.env
  );

  return c.json(
    {
      message: "Email OTP MFA is now enabled.",
      user: toUserProfile(updated, passkeys.length),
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
  const passkeys = user ? await repo.listUserPasskeys(user.id).catch(() => []) : [];
  const enabledMethods = user ? getEnabledMfaMethods(user, passkeys.length) : [];
  if (!user || enabledMethods.length === 0) {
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

  const activeMethod = parsed.data.method ?? challenge.method;
  if (
    activeMethod === "passkey" ||
    !challenge.allowed_methods.includes(activeMethod) ||
    !enabledMethods.includes(activeMethod)
  ) {
    return c.json(
      {
        error: {
          code: "INVALID_2FA_METHOD",
          message: "That verification method is not available for this sign-in.",
        },
      },
      400
    );
  }

  if (activeMethod === "totp") {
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
            code: check.locked
              ? "OTP_LOCKED"
              : check.expired
                ? "OTP_EXPIRED"
                : "INVALID_2FA_CODE",
            message: check.locked
              ? "Too many incorrect attempts. Please request a new code."
              : check.expired
                ? "That code has expired. Please request a new code."
                : "That 6-digit code is incorrect. Please try again.",
          },
        },
        401
      );
    }
  }

  const tokens = await issueSessionTokens(user, c.env, repo);
  clearMfaChallengeCookie(c);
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

  const passkeys = await repo.listUserPasskeys(user.id).catch(() => []);
  const enabledMethods = getEnabledMfaMethods(user, passkeys.length);
  const targetMethod =
    parsed.data.method ??
    (enabledMethods.includes("totp")
      ? "totp"
      : enabledMethods.includes("email_otp")
        ? "email_otp"
        : null);

  if (!targetMethod || !enabledMethods.includes(targetMethod)) {
    return c.json(
      {
        message: "That MFA method is already disabled.",
        user: toUserProfile(user, passkeys.length),
      },
      200
    );
  }

  if (targetMethod === "email_otp" && parsed.data.send_email_code) {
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
          message: "Please enter your 6-digit verification code to disable this method.",
        },
      },
      400
    );
  }

  if (targetMethod === "totp" && user.two_factor_secret) {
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
  } else if (targetMethod === "email_otp") {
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
            code: check.locked
              ? "OTP_LOCKED"
              : check.expired
                ? "OTP_EXPIRED"
                : "INVALID_2FA_CODE",
            message: check.locked
              ? "Too many incorrect attempts. Please request a new code."
              : check.expired
                ? "That code has expired. Please request a new one."
                : "That 6-digit code is incorrect.",
          },
        },
        401
      );
    }
  }

  const nextMethods = enabledMethods.filter((m) => m !== targetMethod);
  const nextPreferred =
    user.mfa_preferred_method === targetMethod
      ? "auto"
      : user.mfa_preferred_method ?? "auto";

  const updated = await repo.updateUserMfaState(user.id, {
    mfa_methods: nextMethods,
    mfa_preferred_method: nextPreferred,
    two_factor_enabled: nextMethods.length > 0,
    two_factor_method:
      nextMethods.length > 0
        ? selectRequiredMfaMethod(nextMethods, nextPreferred)
        : null,
    two_factor_secret:
      targetMethod === "totp" ? null : user.two_factor_secret,
  });

  await sendSecurityNotificationEmail(
    user.email,
    `${targetMethod === "totp" ? "Authenticator App" : "Email OTP"} MFA Disabled`,
    `${targetMethod === "totp" ? "Google Authenticator (TOTP)" : "Email OTP"} has been disabled on your CandleMind account.`,
    c.env
  );

  return c.json(
    {
      message: `${targetMethod === "totp" ? "Authenticator App" : "Email OTP"} has been disabled.`,
      user: toUserProfile(updated, passkeys.length),
    },
    200
  );
});
