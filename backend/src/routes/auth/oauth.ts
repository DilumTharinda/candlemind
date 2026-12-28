import { Hono } from "hono";

import { type AuthVariables } from "../../middleware/auth";
import {
  buildGoogleAuthUrl,
  exchangeGoogleCodeForUser,
  resolveGoogleRedirectUri,
} from "../../services/auth/googleOAuth";
import { createAuthRepository } from "../../services/auth/repository";
import {
  signOAuthStateToken,
  signTwoFactorChallengeToken,
  verifyOAuthStateToken,
} from "../../services/auth/tokens";
import type { Env } from "../../types/env";
import {
  createAndSendEmailOtp,
  getEnabledMfaMethods,
  issueSessionTokens,
  resolveFrontendUrl,
  selectRequiredMfaMethod,
  setMfaChallengeCookie,
  setRefreshCookie,
} from "./helpers";

export const oauthRoutes = new Hono<{
  Bindings: Env;
  Variables: AuthVariables;
}>();

oauthRoutes.get("/google", async (c) => {
  const clientId = c.env?.GOOGLE_OAUTH_CLIENT_ID;
  const jwtSecret = c.env?.JWT_SECRET;
  const frontendUrl = resolveFrontendUrl(c.req.url, c.env);

  if (!clientId || !c.env?.GOOGLE_OAUTH_CLIENT_SECRET || !jwtSecret) {
    return c.redirect(
      `${frontendUrl}/login?error=${encodeURIComponent("Google sign-in is not configured on this server.")}`,
      302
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

    const passkeys = await repo.listUserPasskeys(user.id).catch(() => []);
    const enabledMethods = getEnabledMfaMethods(user, passkeys.length);
    const selectedMethod = selectRequiredMfaMethod(
      enabledMethods,
      user.mfa_preferred_method
    );

    if (selectedMethod) {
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

      // Deliver MFA challenge strictly via HttpOnly cookie (never in URL query string)
      setMfaChallengeCookie(c, challengeToken);
      return c.redirect(`${frontendUrl}/login?mfa=1`, 302);
    }

    const tokens = await issueSessionTokens(user, c.env, repo);
    setRefreshCookie(c, tokens.refresh_token);
    // Zero tokens in URL hash — AuthCallbackPage exchanges the HttpOnly cookie via POST /auth/refresh
    return c.redirect(`${frontendUrl}/auth/callback`, 302);
  } catch (err) {
    console.error("Google OAuth callback error:", err);
    return c.redirect(
      `${frontendUrl}/login?error=${encodeURIComponent("Could not complete Google sign-in. Please try again.")}`,
      302
    );
  }
});
