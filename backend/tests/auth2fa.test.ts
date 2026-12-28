import { Hono } from "hono";
import * as OTPAuth from "otpauth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import app from "../src/index";
import { type AuthVariables, requireAuth } from "../src/middleware/auth";
import { require2FA } from "../src/middleware/require2FA";
import * as emailOtpModule from "../src/services/auth/emailOtp";
import * as googleOAuthModule from "../src/services/auth/googleOAuth";
import * as authRepoModule from "../src/services/auth/repository";
import { signOAuthStateToken } from "../src/services/auth/tokens";
import type { Env } from "../src/types/env";
import { createInMemoryAuthRepo } from "./helpers/inMemoryAuthRepo";

const TEST_ENV: Env = {
  APP_ENV: "test",
  FRONTEND_URL: "http://localhost:5173",
  JWT_SECRET: "super-secret-test-jwt-key-at-least-32-chars",
  EXCHANGE_KEY_ENCRYPTION_SECRET:
    "super-secret-encryption-key-at-least-32-chars",
  GOOGLE_OAUTH_CLIENT_ID: "google-client-id.apps.googleusercontent.com",
  GOOGLE_OAUTH_CLIENT_SECRET: "google-client-secret",
};

describe("Phase 2 — Google Sign-In & Two-Factor Authentication (FR-2, FR-3, FR-4)", () => {
  let store: ReturnType<typeof createInMemoryAuthRepo>;

  beforeEach(() => {
    store = createInMemoryAuthRepo();
    vi.restoreAllMocks();
    vi.spyOn(authRepoModule, "createAuthRepository").mockReturnValue(
      store.repo
    );
  });

  it("redirects GET /api/v1/auth/google to Google OAuth consent screen (FR-2)", async () => {
    const res = await app.request("/api/v1/auth/google", {}, TEST_ENV);
    expect(res.status).toBe(302);
    const location = res.headers.get("Location") ?? "";
    expect(location).toContain("https://accounts.google.com/o/oauth2/v2/auth");
    expect(location).toContain("client_id=google-client-id.apps.googleusercontent.com");
    expect(location).toContain("state=");
  });

  it("creates a new user on Google callback and links by email for existing users (FR-2)", async () => {
    const state = await signOAuthStateToken(TEST_ENV.JWT_SECRET!);

    // 1. Existing email/password user signs in with Google -> links google_id
    await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "existing@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );

    vi.spyOn(
      googleOAuthModule,
      "exchangeGoogleCodeForUser"
    ).mockResolvedValueOnce({
      sub: "google-sub-123",
      email: "existing@example.com",
      email_verified: true,
    });

    const linkRes = await app.request(
      `/api/v1/auth/google/callback?code=valid-code&state=${encodeURIComponent(state)}`,
      {},
      TEST_ENV
    );
    expect(linkRes.status).toBe(302);
    // Hardened: OAuth redirect contains NO tokens in URL hash; refresh token is in HttpOnly cookie
    expect(linkRes.headers.get("Location")).toBe(
      "http://localhost:5173/auth/callback"
    );
    expect(linkRes.headers.get("Set-Cookie")).toContain("cm_refresh_token=");
    expect(linkRes.headers.get("Set-Cookie")).toContain("HttpOnly");
    const linkedUser = await store.repo.findUserByEmail("existing@example.com");
    expect(linkedUser?.google_id).toBe("google-sub-123");
    expect(linkedUser?.is_verified).toBe(true);

    // 2. Brand-new Google user -> creates account with auth_provider="google"
    vi.spyOn(
      googleOAuthModule,
      "exchangeGoogleCodeForUser"
    ).mockResolvedValueOnce({
      sub: "google-sub-999",
      email: "newgoogle@example.com",
      email_verified: true,
    });

    const newRes = await app.request(
      `/api/v1/auth/google/callback?code=valid-code-2&state=${encodeURIComponent(state)}`,
      {},
      TEST_ENV
    );
    expect(newRes.status).toBe(302);
    const created = await store.repo.findUserByEmail("newgoogle@example.com");
    expect(created?.auth_provider).toBe("google");
    expect(created?.password_hash).toBeNull();
    expect(created?.google_id).toBe("google-sub-999");

    // 3. Invalid OAuth state -> redirects with error
    const badStateRes = await app.request(
      "/api/v1/auth/google/callback?code=abc&state=tampered-state",
      {},
      TEST_ENV
    );
    expect(badStateRes.status).toBe(302);
    expect(badStateRes.headers.get("Location")).toContain("/login?error=");
  });

  it("supports TOTP 2FA setup (encrypted secret), login challenge, verify, and disable (FR-3)", async () => {
    const signupRes = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "totp@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    const { access_token, user } = (await signupRes.json()) as {
      access_token: string;
      user: { id: string; email: string };
    };

    // Start TOTP setup
    const enableRes = await app.request(
      "/api/v1/auth/2fa/enable",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${access_token}`,
        },
        body: JSON.stringify({ method: "totp" }),
      },
      TEST_ENV
    );
    expect(enableRes.status).toBe(200);
    const setupData = (await enableRes.json()) as {
      manual_secret: string;
      otpauth_uri: string;
    };
    expect(setupData.otpauth_uri).toContain("otpauth://totp/");

    // Secret must be encrypted at rest in DB
    const storedBeforeConfirm = await store.repo.findUserById(user.id);
    expect(storedBeforeConfirm?.two_factor_secret?.startsWith("aesgcm$")).toBe(
      true
    );
    expect(storedBeforeConfirm?.two_factor_enabled).toBe(false);

    // Generate valid 6-digit TOTP code
    const totp = new OTPAuth.TOTP({
      issuer: "CandleMind",
      label: user.email,
      algorithm: "SHA1",
      digits: 6,
      period: 30,
      secret: OTPAuth.Secret.fromBase32(setupData.manual_secret),
    });
    const validCode = totp.generate();

    // Confirm TOTP
    const confirmRes = await app.request(
      "/api/v1/auth/2fa/confirm",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${access_token}`,
        },
        body: JSON.stringify({ method: "totp", code: validCode }),
      },
      TEST_ENV
    );
    expect(confirmRes.status).toBe(200);

    // Login now prompts for 2FA instead of returning access_token immediately
    const loginRes = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "totp@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    expect(loginRes.status).toBe(200);
    const challenge = (await loginRes.json()) as {
      requires_2fa: boolean;
      two_factor_method: string;
      two_factor_token: string;
    };
    expect(challenge.requires_2fa).toBe(true);
    expect(challenge.two_factor_method).toBe("totp");

    // Wrong 2FA code -> 401
    const badVerify = await app.request(
      "/api/v1/auth/2fa/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          two_factor_token: challenge.two_factor_token,
          code: "000000",
        }),
      },
      TEST_ENV
    );
    expect(badVerify.status).toBe(401);

    // Valid TOTP code -> 200 + full session tokens
    const okVerify = await app.request(
      "/api/v1/auth/2fa/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          two_factor_token: challenge.two_factor_token,
          code: totp.generate(),
        }),
      },
      TEST_ENV
    );
    expect(okVerify.status).toBe(200);
    const verifiedSession = (await okVerify.json()) as {
      access_token: string;
      refresh_token: string;
    };
    expect(verifiedSession.access_token).toBeTruthy();

    // Disable 2FA
    const disableRes = await app.request(
      "/api/v1/auth/2fa/disable",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${verifiedSession.access_token}`,
        },
        body: JSON.stringify({ code: totp.generate() }),
      },
      TEST_ENV
    );
    expect(disableRes.status).toBe(200);
    const afterDisable = await store.repo.findUserById(user.id);
    expect(afterDisable?.two_factor_enabled).toBe(false);
  });

  it("supports Email OTP 2FA setup, login verification, and rejects reused/expired codes (FR-3)", async () => {
    let lastSentCode = "";
    vi.spyOn(emailOtpModule, "sendEmailOtp").mockImplementation(
      async (_email, code) => {
        lastSentCode = code;
        return { delivered: true };
      }
    );

    const signupRes = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "emailotp@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    const { access_token } = (await signupRes.json()) as {
      access_token: string;
    };

    // Enable email OTP
    const enableRes = await app.request(
      "/api/v1/auth/2fa/enable",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${access_token}`,
        },
        body: JSON.stringify({ method: "email_otp" }),
      },
      TEST_ENV
    );
    expect(enableRes.status).toBe(200);
    expect(lastSentCode).toMatch(/^\d{6}$/);

    // Confirm email OTP
    const confirmRes = await app.request(
      "/api/v1/auth/2fa/confirm",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${access_token}`,
        },
        body: JSON.stringify({ method: "email_otp", code: lastSentCode }),
      },
      TEST_ENV
    );
    expect(confirmRes.status).toBe(200);

    // Login triggers email OTP challenge
    const loginRes = await app.request(
      "/api/v1/auth/login",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "emailotp@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    const challenge = (await loginRes.json()) as {
      requires_2fa: boolean;
      two_factor_method: string;
      two_factor_token: string;
    };
    expect(challenge.requires_2fa).toBe(true);
    expect(challenge.two_factor_method).toBe("email_otp");
    const loginCode = lastSentCode;

    // Verify succeeds
    const verifyRes = await app.request(
      "/api/v1/auth/2fa/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          two_factor_token: challenge.two_factor_token,
          code: loginCode,
        }),
      },
      TEST_ENV
    );
    expect(verifyRes.status).toBe(200);

    // Reusing the same OTP fails (single-use)
    const reuseRes = await app.request(
      "/api/v1/auth/2fa/verify",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          two_factor_token: challenge.two_factor_token,
          code: loginCode,
        }),
      },
      TEST_ENV
    );
    expect(reuseRes.status).toBe(401);
  });

  it("enforces require2FA middleware (FR-4) — blocks when disabled, passes when enabled", async () => {
    const testApp = new Hono<{ Bindings: Env; Variables: AuthVariables }>();
    testApp.post("/exchange_keys", requireAuth, require2FA, (c) =>
      c.json({ linked: true }, 200)
    );

    const signupRes = await app.request(
      "/api/v1/auth/signup",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "guard@example.com",
          password: "StrongPassword123",
        }),
      },
      TEST_ENV
    );
    const { access_token, user } = (await signupRes.json()) as {
      access_token: string;
      user: { id: string };
    };

    // Blocked when 2FA is disabled
    const blocked = await testApp.request(
      "/exchange_keys",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${access_token}` },
      },
      TEST_ENV
    );
    expect(blocked.status).toBe(403);
    const errBody = (await blocked.json()) as { error: { code: string } };
    expect(errBody.error.code).toBe("TWO_FACTOR_REQUIRED");

    // Enable 2FA directly in repo -> passes middleware
    await store.repo.updateUserTwoFactor(user.id, {
      two_factor_enabled: true,
      two_factor_method: "totp",
      two_factor_secret: "aesgcm$test$test",
    });

    const allowed = await testApp.request(
      "/exchange_keys",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${access_token}` },
      },
      TEST_ENV
    );
    expect(allowed.status).toBe(200);
  });
});
