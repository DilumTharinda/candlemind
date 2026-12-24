import { fetchWithTimeout } from "../../lib/http";
import type { Env } from "../../types/env";

export interface GoogleUserInfo {
  sub: string;
  email: string;
  email_verified: boolean;
}

export function buildGoogleAuthUrl(
  clientId: string,
  redirectUri: string,
  state: string
): string {
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
    state,
  });

  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export function resolveGoogleRedirectUri(requestUrl: string, env?: Env): string {
  if (env?.GOOGLE_OAUTH_REDIRECT_URI) {
    return env.GOOGLE_OAUTH_REDIRECT_URI;
  }
  const url = new URL(requestUrl);
  return `${url.origin}/api/v1/auth/google/callback`;
}

export async function exchangeGoogleCodeForUser(
  code: string,
  redirectUri: string,
  env?: Env
): Promise<GoogleUserInfo> {
  const clientId = env?.GOOGLE_OAUTH_CLIENT_ID;
  const clientSecret = env?.GOOGLE_OAUTH_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("Google OAuth is not configured on the server");
  }

  const tokenRes = await fetchWithTimeout(
    "https://oauth2.googleapis.com/token",
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }).toString(),
    },
    10_000
  );

  if (!tokenRes.ok) {
    throw new Error("Failed to exchange Google authorization code");
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new Error("Google token response missing access_token");
  }

  const userRes = await fetchWithTimeout(
    "https://openidconnect.googleapis.com/v1/userinfo",
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    },
    10_000
  );

  if (!userRes.ok) {
    throw new Error("Failed to fetch Google user profile");
  }

  const profile = (await userRes.json()) as Partial<GoogleUserInfo>;
  if (!profile.sub || !profile.email) {
    throw new Error("Google profile missing required fields");
  }

  return {
    sub: profile.sub,
    email: profile.email.trim().toLowerCase(),
    email_verified: Boolean(profile.email_verified),
  };
}
