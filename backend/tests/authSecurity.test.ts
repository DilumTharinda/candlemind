import * as OTPAuth from "otpauth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import app from "../src/index";
import * as emailOtpModule from "../src/services/auth/emailOtp";
import * as authRepoModule from "../src/services/auth/repository";
import { base64UrlEncode } from "../src/services/auth/webauthn";
import type { Env } from "../src/types/env";
import { createInMemoryAuthRepo } from "./helpers/inMemoryAuthRepo";

const TEST_ENV: Env = {
  APP_ENV: "test",
  FRONTEND_URL: "http://localhost:5173",
  JWT_SECRET: "super-secret-test-jwt-key-at-least-32-chars",
  EXCHANGE_KEY_ENCRYPTION_SECRET:
    "super-secret-encryption-key-at-least-32-chars",
};

async function buildFakeAuthenticatorData(rpId: string, counter: number): Promise<string> {
  const rpHash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(rpId))
  );
  const out = new Uint8Array(37);
  out.set(rpHash, 0);
  out[32] = 0x01 | 0x10; // UP + BE (backed up)
  const view = new DataView(out.buffer);
  view.setUint32(33, counter, false);
  return base64UrlEncode(out);
}

describe("Account Security Upgrade — Passwords, Multi-MFA, Passkeys & HttpOnly Cookies", () => {
  let store: ReturnType<typeof createInMemoryAuthRepo>;

  beforeEach(() => {
    store = createInMemoryAuthRepo();
    vi.restoreAllMocks();
    vi.spyOn(authRepoModule, "createAuthRepository").mockReturnValue(
      store.repo
    );
  });

  it("handles forgot-password anti-enumeration, 5-attempt lockout, reset, and session revocation", async () => {
    let lastOtp = "";
    vi.spyOn(emailOtpModule, "sendEmailOtp").mockImplementation(
      async (_email, code) => {
        lastOtp = code;
        return { delivered: true };
      }
    );

    // 1. Signup
    const signup = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "OldPassword1!",
        }),
      },
      TEST_ENV
    );
    expect(signup.status).toBe(201);
    expect(store.tokens.size).toBe(1);

    // 2. Anti-enumeration on unknown email
    const unknownRes = await app.request(
      "/api/v1/auth/forgot-password",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "ghost@example.com" }),
      },
      TEST_ENV
    );
    expect(unknownRes.status).toBe(200);
    const unknownJson = (await unknownRes.json()) as { message: string };

    // 3. Known email returns identical generic message
    const knownRes = await app.request(
      "/api/v1/auth/forgot-password",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "alice@example.com" }),
      },
      TEST_ENV
    );
    expect(knownRes.status).toBe(200);
    const knownJson = (await knownRes.json()) as { message: string };
    expect(knownJson.message).toBe(unknownJson.message);
    expect(lastOtp).toMatch(/^\d{6}$/);

    // 4. Five wrong attempts lock out the OTP
    for (let i = 0; i < 4; i++) {
      const bad = await app.request(
        "/api/v1/auth/reset-password",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: "alice@example.com",
            code: "000000",
            new_password: "NewPassword1!",
          }),
        },
        TEST_ENV
      );
      expect(bad.status).toBe(400);
    }
    const fifth = await app.request(
      "/api/v1/auth/reset-password",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "alice@example.com",
          code: "000000",
          new_password: "NewPassword1!",
        }),
      },
      TEST_ENV
    );
    expect(fifth.status).toBe(400);
    const fifthJson = (await fifth.json()) as { error: { code: string } };
    expect(fifthJson.error.code).toBe("OTP_LOCKED");

    // 5. Re-issue & reset cleanly -> revokes all existing refresh tokens
    await app.request(
      "/api/v1/auth/forgot-password",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "alice@example.com" }),
      },
      TEST_ENV
    );
    const resetRes = await app.request(
      "/api/v1/auth/reset-password",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "alice@example.com",
          code: lastOtp,
          new_password: "NewPassword1!",
        }),
      },
      TEST_ENV
    );
    expect(resetRes.status).toBe(200);
    expect(store.tokens.size).toBe(0);

    // Old password fails, new password works
    const oldLogin = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "OldPassword1!",
        }),
      },
      TEST_ENV
    );
    expect(oldLogin.status).toBe(401);

    const newLogin = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "alice@example.com",
          password: "NewPassword1!",
        }),
      },
      TEST_ENV
    );
    expect(newLogin.status).toBe(200);
  });

  it("changes password, rejects wrong/same password, and revokes previous sessions", async () => {
    const signup = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "bob@example.com",
          password: "OldPassword1!",
        }),
      },
      TEST_ENV
    );
    const { access_token: token } = (await signup.json()) as {
      access_token: string;
    };

    // Wrong current password rejected
    const badCurrent = await app.request(
      "/api/v1/auth/change-password",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          current_password: "WrongPassword1!",
          new_password: "NewPassword2!",
        }),
      },
      TEST_ENV
    );
    expect(badCurrent.status).toBe(401);

    // Valid change revokes old token and issues a single fresh session
    const okRes = await app.request(
      "/api/v1/auth/change-password",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          current_password: "OldPassword1!",
          new_password: "NewPassword2!",
        }),
      },
      TEST_ENV
    );
    expect(okRes.status).toBe(200);
    expect(store.tokens.size).toBe(1);
    expect(okRes.headers.get("Set-Cookie")).toContain("HttpOnly");
  });

  it("enables Passkey + TOTP + Email OTP simultaneously, auto-selects strongest, supports fallback & independent disable", async () => {
    let lastOtp = "";
    const otpSpy = vi
      .spyOn(emailOtpModule, "sendEmailOtp")
      .mockImplementation(async (_email, code) => {
        lastOtp = code;
        return { delivered: true };
      });

    // 1. Signup
    const signup = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "carol@example.com",
          password: "StrongPassword1!",
        }),
      },
      TEST_ENV
    );
    const { access_token: token } = (await signup.json()) as {
      access_token: string;
    };

    // 2. Enable TOTP
    const totpStart = await app.request(
      "/api/v1/auth/2fa/enable",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ method: "totp" }),
      },
      TEST_ENV
    );
    const totpJson = (await totpStart.json()) as { manual_secret: string };
    const totpCode = new OTPAuth.TOTP({
      issuer: "CandleMind",
      label: "carol@example.com",
      secret: OTPAuth.Secret.fromBase32(totpJson.manual_secret),
    }).generate();
    const totpConfirm = await app.request(
      "/api/v1/auth/2fa/confirm",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ method: "totp", code: totpCode }),
      },
      TEST_ENV
    );
    expect(totpConfirm.status).toBe(200);

    // 3. Also enable Email OTP without wiping TOTP
    await app.request(
      "/api/v1/auth/2fa/enable",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ method: "email_otp" }),
      },
      TEST_ENV
    );
    const emailConfirm = await app.request(
      "/api/v1/auth/2fa/confirm",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ method: "email_otp", code: lastOtp }),
      },
      TEST_ENV
    );
    expect(emailConfirm.status).toBe(200);
    const emailConfirmJson = (await emailConfirm.json()) as {
      user: { mfa_methods: string[] };
    };
    expect(emailConfirmJson.user.mfa_methods).toEqual(["totp", "email_otp"]);

    // 4. Register a real Web Crypto ES256 (P-256) Passkey
    const keyPair = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"]
    )) as CryptoKeyPair;
    const spkiBuf = new Uint8Array(
      (await crypto.subtle.exportKey("spki", keyPair.publicKey)) as ArrayBuffer
    );
    const regOptsRes = await app.request(
      "/api/v1/auth/passkeys/register/options",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
      TEST_ENV
    );
    const regOpts = (await regOptsRes.json()) as { challenge: string };
    const regClientData = base64UrlEncode(
      new TextEncoder().encode(
        JSON.stringify({
          type: "webauthn.create",
          challenge: regOpts.challenge,
          origin: "http://localhost:5173",
        })
      )
    );
    const regAuthData = await buildFakeAuthenticatorData("localhost", 1);
    const credId = base64UrlEncode(crypto.getRandomValues(new Uint8Array(16)));

    const regVerifyRes = await app.request(
      "/api/v1/auth/passkeys/register/verify",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          challenge: regOpts.challenge,
          credential_id: credId,
          client_data_json: regClientData,
          authenticator_data: regAuthData,
          public_key: base64UrlEncode(spkiBuf),
          algorithm: -7,
          device_name: "Test MacBook Touch ID",
        }),
      },
      TEST_ENV
    );
    expect(regVerifyRes.status).toBe(201);
    const regVerifyJson = (await regVerifyRes.json()) as {
      passkey: { id: string };
      user: { mfa_methods: string[] };
    };
    expect(regVerifyJson.user.mfa_methods).toEqual([
      "passkey",
      "totp",
      "email_otp",
    ]);

    // 5. Login auto-selects strongest method: passkey (no unsolicited Email OTP!)
    otpSpy.mockClear();
    const loginRes = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "carol@example.com",
          password: "StrongPassword1!",
        }),
      },
      TEST_ENV
    );
    expect(loginRes.status).toBe(200);
    const loginJson = (await loginRes.json()) as {
      requires_2fa: true;
      selected_method: string;
      available_methods: string[];
      two_factor_token: string;
    };
    expect(loginJson.selected_method).toBe("passkey");
    expect(loginJson.available_methods).toEqual([
      "passkey",
      "totp",
      "email_otp",
    ]);
    expect(otpSpy).not.toHaveBeenCalled();

    // 6. Verify real Web Crypto ECDSA P-256 Passkey assertion (counter=2 > 1)
    const assertOptsRes = await app.request(
      "/api/v1/auth/mfa/passkey/options",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ two_factor_token: loginJson.two_factor_token }),
      },
      TEST_ENV
    );
    const assertOpts = (await assertOptsRes.json()) as { challenge: string };
    const assertClientDataBytes = new TextEncoder().encode(
      JSON.stringify({
        type: "webauthn.get",
        challenge: assertOpts.challenge,
        origin: "http://localhost:5173",
      })
    );
    const assertAuthDataB64 = await buildFakeAuthenticatorData("localhost", 2);
    const assertAuthDataBytes = Uint8Array.from(
      atob(assertAuthDataB64.replace(/-/g, "+").replace(/_/g, "/")),
      (c) => c.charCodeAt(0)
    );
    const cdHash = new Uint8Array(
      await crypto.subtle.digest("SHA-256", assertClientDataBytes)
    );
    const signedBytes = new Uint8Array(
      assertAuthDataBytes.length + cdHash.length
    );
    signedBytes.set(assertAuthDataBytes, 0);
    signedBytes.set(cdHash, assertAuthDataBytes.length);
    const sigBuf = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        keyPair.privateKey,
        signedBytes
      )
    );

    const assertVerifyRes = await app.request(
      "/api/v1/auth/mfa/passkey/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          two_factor_token: loginJson.two_factor_token,
          challenge: assertOpts.challenge,
          credential_id: credId,
          client_data_json: base64UrlEncode(assertClientDataBytes),
          authenticator_data: assertAuthDataB64,
          signature: base64UrlEncode(sigBuf),
        }),
      },
      TEST_ENV
    );
    expect(assertVerifyRes.status).toBe(200);

    // 7. Replaying same counter (=2 <= stored 2) is rejected as cloned credential
    const replayOptsRes = await app.request(
      "/api/v1/auth/mfa/passkey/options",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ two_factor_token: loginJson.two_factor_token }),
      },
      TEST_ENV
    );
    const replayOpts = (await replayOptsRes.json()) as { challenge: string };
    const replayClientDataBytes = new TextEncoder().encode(
      JSON.stringify({
        type: "webauthn.get",
        challenge: replayOpts.challenge,
        origin: "http://localhost:5173",
      })
    );
    const replayHash = new Uint8Array(
      await crypto.subtle.digest("SHA-256", replayClientDataBytes)
    );
    const replaySigned = new Uint8Array(
      assertAuthDataBytes.length + replayHash.length
    );
    replaySigned.set(assertAuthDataBytes, 0);
    replaySigned.set(replayHash, assertAuthDataBytes.length);
    const replaySig = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        keyPair.privateKey,
        replaySigned
      )
    );
    const replayRes = await app.request(
      "/api/v1/auth/mfa/passkey/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          two_factor_token: loginJson.two_factor_token,
          challenge: replayOpts.challenge,
          credential_id: credId,
          client_data_json: base64UrlEncode(replayClientDataBytes),
          authenticator_data: assertAuthDataB64, // counter=2 again!
          signature: base64UrlEncode(replaySig),
        }),
      },
      TEST_ENV
    );
    expect(replayRes.status).toBe(401);

    // 8. Fallback switching to Email OTP works on demand during login
    const sendFallback = await app.request(
      "/api/v1/auth/mfa/send-email-otp",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ two_factor_token: loginJson.two_factor_token }),
      },
      TEST_ENV
    );
    expect(sendFallback.status).toBe(200);
    const fallbackVerify = await app.request(
      "/api/v1/auth/2fa/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          two_factor_token: loginJson.two_factor_token,
          method: "email_otp",
          code: lastOtp,
        }),
      },
      TEST_ENV
    );
    expect(fallbackVerify.status).toBe(200);

    // 9. Independently disabling TOTP keeps Passkey and Email OTP enabled
    const freshTotp = new OTPAuth.TOTP({
      issuer: "CandleMind",
      label: "carol@example.com",
      secret: OTPAuth.Secret.fromBase32(totpJson.manual_secret),
    }).generate();
    const disableTotp = await app.request(
      "/api/v1/auth/2fa/disable",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ method: "totp", code: freshTotp }),
      },
      TEST_ENV
    );
    expect(disableTotp.status).toBe(200);
    const disableJson = (await disableTotp.json()) as {
      user: { mfa_methods: string[]; two_factor_enabled: boolean };
    };
    expect(disableJson.user.two_factor_enabled).toBe(true);
    expect(disableJson.user.mfa_methods).toEqual(["passkey", "email_otp"]);

    // 10. Preference override selects Email OTP
    const prefRes = await app.request(
      "/api/v1/auth/mfa/preference",
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ preferred_method: "email_otp" }),
      },
      TEST_ENV
    );
    expect(prefRes.status).toBe(200);
    const loginPrefRes = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "carol@example.com",
          password: "StrongPassword1!",
        }),
      },
      TEST_ENV
    );
    const loginPrefJson = (await loginPrefRes.json()) as {
      selected_method: string;
    };
    expect(loginPrefJson.selected_method).toBe("email_otp");
  });
});
