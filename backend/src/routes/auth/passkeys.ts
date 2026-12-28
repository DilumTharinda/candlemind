import { Hono } from "hono";

import { type AuthVariables, requireAuth } from "../../middleware/auth";
import {
  PasskeyMfaOptionsSchema,
  PasskeyMfaVerifySchema,
  PasskeyRegisterVerifySchema,
} from "../../schemas/auth";
import { createAuthRepository } from "../../services/auth/repository";
import { verifyTwoFactorChallengeToken } from "../../services/auth/tokens";
import {
  WEBAUTHN_CHALLENGE_TTL_SECONDS,
  generateWebAuthnChallenge,
  resolveRpContext,
  verifyPasskeyAssertion,
  verifyPasskeyRegistration,
} from "../../services/auth/webauthn";
import type { Env } from "../../types/env";
import {
  clearMfaChallengeCookie,
  getEnabledMfaMethods,
  issueSessionTokens,
  selectRequiredMfaMethod,
  sendSecurityNotificationEmail,
  setRefreshCookie,
  toUserProfile,
} from "./helpers";

export const passkeyRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

passkeyRoutes.get("/passkeys", requireAuth, async (c) => {
  const authUser = c.get("authUser");
  const repo = createAuthRepository(c.env);
  const rows = await repo.listUserPasskeys(authUser.id);
  return c.json(
    {
      passkeys: rows.map((p) => ({
        id: p.id,
        device_name: p.device_name,
        backed_up: p.backed_up,
        last_used_at: p.last_used_at,
        created_at: p.created_at,
      })),
    },
    200
  );
});

passkeyRoutes.post("/passkeys/register/options", requireAuth, async (c) => {
  const authUser = c.get("authUser");
  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(authUser.id);
  if (!user) {
    return c.json(
      { error: { code: "USER_NOT_FOUND", message: "Account not found." } },
      404
    );
  }

  const existing = await repo.listUserPasskeys(user.id).catch(() => []);
  const challenge = generateWebAuthnChallenge();
  const expiresAt = new Date(
    Date.now() + WEBAUTHN_CHALLENGE_TTL_SECONDS * 1000
  ).toISOString();

  await repo.storeMfaChallenge({
    user_id: user.id,
    challenge,
    purpose: "passkey_register",
    expires_at: expiresAt,
  });

  const { rpId } = resolveRpContext(c.req.url, c.env);
  return c.json(
    {
      challenge,
      rp: { name: "CandleMind", id: rpId },
      user: {
        id: user.id,
        name: user.email,
        displayName: user.email.split("@")[0] || user.email,
      },
      pubKeyCredParams: [
        { type: "public-key", alg: -7 }, // ES256 (P-256)
        { type: "public-key", alg: -257 }, // RS256
      ],
      timeout: 60_000,
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
      attestation: "none",
      excludeCredentials: existing.map((p) => ({
        id: p.credential_id,
        type: "public-key",
        transports: p.transports,
      })),
    },
    200
  );
});

passkeyRoutes.post("/passkeys/register/verify", requireAuth, async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      400
    );
  }

  const parsed = PasskeyRegisterVerifySchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: parsed.error.issues[0]?.message ?? "Invalid passkey payload.",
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

  const consumed = await repo.consumeMfaChallenge(
    parsed.data.challenge,
    "passkey_register"
  );
  if (!consumed || consumed.user_id !== user.id) {
    return c.json(
      {
        error: {
          code: "INVALID_CHALLENGE",
          message: "Passkey registration challenge expired. Please try again.",
        },
      },
      400
    );
  }

  const duplicate = await repo.findPasskeyByCredentialId(
    parsed.data.credential_id
  );
  if (duplicate) {
    return c.json(
      {
        error: {
          code: "PASSKEY_EXISTS",
          message: "This passkey is already registered.",
        },
      },
      409
    );
  }

  const { rpId, expectedOrigins } = resolveRpContext(c.req.url, c.env);
  let verified;
  try {
    verified = await verifyPasskeyRegistration({
      clientDataJSON: parsed.data.client_data_json,
      authenticatorData: parsed.data.authenticator_data,
      publicKeySpki: parsed.data.public_key,
      publicKeyAlgorithm: parsed.data.algorithm,
      expectedChallenge: parsed.data.challenge,
      expectedOrigins,
      expectedRpId: rpId,
    });
  } catch (err) {
    return c.json(
      {
        error: {
          code: "PASSKEY_VERIFY_FAILED",
          message:
            err instanceof Error
              ? err.message
              : "Could not verify passkey registration.",
        },
      },
      400
    );
  }

  const created = await repo.createUserPasskey({
    user_id: user.id,
    credential_id: parsed.data.credential_id,
    public_key: parsed.data.public_key,
    algorithm: parsed.data.algorithm,
    counter: verified.counter,
    transports: parsed.data.transports ?? [],
    device_name: parsed.data.device_name?.trim() || "Passkey",
    backed_up: verified.backedUp,
  });

  const allPasskeys = await repo.listUserPasskeys(user.id);
  const methods = getEnabledMfaMethods(user, allPasskeys.length);
  const updated = await repo.updateUserMfaState(user.id, {
    mfa_methods: methods,
    two_factor_enabled: true,
    two_factor_method: selectRequiredMfaMethod(
      methods,
      user.mfa_preferred_method
    ),
  });

  await sendSecurityNotificationEmail(
    user.email,
    "New Passkey Added",
    `A new passkey ("${created.device_name}") was added to your CandleMind account.`,
    c.env
  );

  return c.json(
    {
      message: `Passkey "${created.device_name}" registered and enabled for MFA.`,
      passkey: {
        id: created.id,
        device_name: created.device_name,
        backed_up: created.backed_up,
        last_used_at: created.last_used_at,
        created_at: created.created_at,
      },
      user: toUserProfile(updated, allPasskeys.length),
    },
    201
  );
});

passkeyRoutes.delete("/passkeys/:id", requireAuth, async (c) => {
  const authUser = c.get("authUser");
  const passkeyId = c.req.param("id");
  const repo = createAuthRepository(c.env);
  const user = await repo.findUserById(authUser.id);
  if (!user) {
    return c.json(
      { error: { code: "USER_NOT_FOUND", message: "Account not found." } },
      404
    );
  }

  const deleted = await repo.deleteUserPasskey(user.id, passkeyId);
  if (!deleted) {
    return c.json(
      { error: { code: "NOT_FOUND", message: "Passkey not found." } },
      404
    );
  }

  const remaining = await repo.listUserPasskeys(user.id);
  const nextMethods = getEnabledMfaMethods(user, remaining.length);
  const nextPreferred =
    remaining.length === 0 && user.mfa_preferred_method === "passkey"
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
  });

  return c.json(
    {
      message: "Passkey removed.",
      user: toUserProfile(updated, remaining.length),
    },
    200
  );
});

// Login-time Passkey assertion challenge & verification
passkeyRoutes.post("/mfa/passkey/options", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      400
    );
  }

  const parsed = PasskeyMfaOptionsSchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { error: { code: "VALIDATION_ERROR", message: "Two-factor token is required." } },
      400
    );
  }

  const jwtSecret = c.env?.JWT_SECRET;
  if (!jwtSecret) throw new Error("JWT_SECRET is not configured");

  let tokenPayload;
  try {
    tokenPayload = await verifyTwoFactorChallengeToken(
      parsed.data.two_factor_token,
      jwtSecret
    );
  } catch {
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

  if (!tokenPayload.allowed_methods.includes("passkey")) {
    return c.json(
      {
        error: {
          code: "METHOD_NOT_ENABLED",
          message: "Passkeys are not enabled on this account.",
        },
      },
      403
    );
  }

  const repo = createAuthRepository(c.env);
  const passkeys = await repo.listUserPasskeys(tokenPayload.sub);
  if (passkeys.length === 0) {
    return c.json(
      {
        error: {
          code: "NO_PASSKEYS",
          message: "No passkeys found for this account.",
        },
      },
      404
    );
  }

  const challenge = generateWebAuthnChallenge();
  await repo.storeMfaChallenge({
    user_id: tokenPayload.sub,
    challenge,
    purpose: "passkey_login",
    expires_at: new Date(
      Date.now() + WEBAUTHN_CHALLENGE_TTL_SECONDS * 1000
    ).toISOString(),
  });

  const { rpId } = resolveRpContext(c.req.url, c.env);
  return c.json(
    {
      challenge,
      rpId,
      timeout: 60_000,
      userVerification: "preferred",
      allowCredentials: passkeys.map((p) => ({
        id: p.credential_id,
        type: "public-key",
        transports: p.transports,
      })),
    },
    200
  );
});

passkeyRoutes.post("/mfa/passkey/verify", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      { error: { code: "INVALID_JSON", message: "Request body must be valid JSON." } },
      400
    );
  }

  const parsed = PasskeyMfaVerifySchema.safeParse(body);
  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ?? "Invalid passkey assertion.",
        },
      },
      400
    );
  }

  const jwtSecret = c.env?.JWT_SECRET;
  if (!jwtSecret) throw new Error("JWT_SECRET is not configured");

  let tokenPayload;
  try {
    tokenPayload = await verifyTwoFactorChallengeToken(
      parsed.data.two_factor_token,
      jwtSecret
    );
  } catch {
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

  const repo = createAuthRepository(c.env);
  const consumed = await repo.consumeMfaChallenge(
    parsed.data.challenge,
    "passkey_login"
  );
  if (!consumed || consumed.user_id !== tokenPayload.sub) {
    return c.json(
      {
        error: {
          code: "INVALID_CHALLENGE",
          message: "Passkey verification challenge expired. Please try again.",
        },
      },
      401
    );
  }

  const passkey = await repo.findPasskeyByCredentialId(
    parsed.data.credential_id
  );
  if (!passkey || passkey.user_id !== tokenPayload.sub) {
    return c.json(
      {
        error: {
          code: "INVALID_PASSKEY",
          message: "Passkey not recognized for this account.",
        },
      },
      401
    );
  }

  const { rpId, expectedOrigins } = resolveRpContext(c.req.url, c.env);
  let verified;
  try {
    verified = await verifyPasskeyAssertion({
      clientDataJSON: parsed.data.client_data_json,
      authenticatorData: parsed.data.authenticator_data,
      signature: parsed.data.signature,
      publicKeySpki: passkey.public_key,
      publicKeyAlgorithm: passkey.algorithm,
      storedCounter: passkey.counter,
      expectedChallenge: parsed.data.challenge,
      expectedOrigins,
      expectedRpId: rpId,
    });
  } catch (err) {
    return c.json(
      {
        error: {
          code: "PASSKEY_VERIFY_FAILED",
          message:
            err instanceof Error
              ? err.message
              : "Passkey verification failed.",
        },
      },
      401
    );
  }

  await repo.updatePasskeyUsage(passkey.id, verified.newCounter);
  const user = await repo.findUserById(tokenPayload.sub);
  if (!user) {
    return c.json(
      { error: { code: "USER_NOT_FOUND", message: "Account not found." } },
      401
    );
  }

  const tokens = await issueSessionTokens(user, c.env, repo);
  clearMfaChallengeCookie(c);
  setRefreshCookie(c, tokens.refresh_token);
  return c.json(tokens, 200);
});
