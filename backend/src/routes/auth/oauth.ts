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
  issueSessionTokens,
  resolveFrontendUrl,
  setRefreshCookie,
} from "./helpers";
export const oauthRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();
oauthRoutes.get("/google", async (c) => {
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

oauthRoutes.get("/google/callback", async (c) => {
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

