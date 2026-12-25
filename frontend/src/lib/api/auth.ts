import { API_BASE_URL, request } from "../apiClient";

export interface HealthStatus {
  status: string;
  service: string;
  version: string;
  environment: string;
  database: string;
  timescaledb_enabled: boolean;
  timestamp: string;
}

export interface AiModelOption {
  id: string;
  name: string;
  provider: string;
  tier: string;
  speed: string;
  description: string;
}

export interface UserProfile {
  id: string;
  email: string;
  auth_provider: string;
  is_verified: boolean;
  two_factor_enabled: boolean;
  two_factor_method: "totp" | "email_otp" | null;
  preferred_ai_model?: string;
  default_min_rr?: number;
  available_models?: AiModelOption[];
  created_at: string;
}

export function updateUserPreferences(
  accessToken: string,
  payload: { preferred_ai_model?: string; default_min_rr?: number }
): Promise<UserProfile> {
  return request<UserProfile>("/api/v1/users/me", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}


export interface AuthTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
  user: UserProfile;
}

export interface TwoFactorChallengeResponse {
  requires_2fa: true;
  two_factor_method: "totp" | "email_otp";
  two_factor_token: string;
  message: string;
}

export type LoginResponse = AuthTokenResponse | TwoFactorChallengeResponse;

export interface Enable2FATotpResponse {
  method: "totp";
  otpauth_uri: string;
  manual_secret: string;
  message: string;
}

export interface Enable2FAEmailResponse {
  method: "email_otp";
  email_delivered: boolean;
  message: string;
}

export type Enable2FAResponse = Enable2FATotpResponse | Enable2FAEmailResponse;

export function getGoogleAuthUrl(): string {
  return `${API_BASE_URL}/api/v1/auth/google`;
}

export function fetchHealth(): Promise<HealthStatus> {
  return request<HealthStatus>("/api/v1/health", { cache: "no-store" });
}

export function signupUser(
  email: string,
  password: string
): Promise<AuthTokenResponse> {
  return request<AuthTokenResponse>("/api/v1/auth/signup", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function loginUser(
  email: string,
  password: string
): Promise<LoginResponse> {
  return request<LoginResponse>("/api/v1/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function verifyTwoFactorLogin(
  twoFactorToken: string,
  code: string
): Promise<AuthTokenResponse> {
  return request<AuthTokenResponse>("/api/v1/auth/2fa/verify", {
    method: "POST",
    body: JSON.stringify({ two_factor_token: twoFactorToken, code }),
  });
}

export function enableTwoFactor(
  accessToken: string,
  method: "totp" | "email_otp"
): Promise<Enable2FAResponse> {
  return request<Enable2FAResponse>("/api/v1/auth/2fa/enable", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ method }),
  });
}

export function confirmTwoFactor(
  accessToken: string,
  method: "totp" | "email_otp",
  code: string
): Promise<{ message: string; user: UserProfile }> {
  return request<{ message: string; user: UserProfile }>(
    "/api/v1/auth/2fa/confirm",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ method, code }),
    }
  );
}

export function disableTwoFactor(
  accessToken: string,
  payload: { code?: string; send_email_code?: boolean }
): Promise<{
  message: string;
  user?: UserProfile;
  code_sent?: boolean;
}> {
  return request<{ message: string; user?: UserProfile; code_sent?: boolean }>(
    "/api/v1/auth/2fa/disable",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    }
  );
}

export function refreshSession(
  refreshToken: string
): Promise<AuthTokenResponse> {
  return request<AuthTokenResponse>("/api/v1/auth/refresh", {
    method: "POST",
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
}

export function logoutUser(
  accessToken: string,
  refreshToken: string
): Promise<{ message: string }> {
  return request<{ message: string }>("/api/v1/auth/logout", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
}

export function fetchCurrentUser(accessToken: string): Promise<UserProfile> {
  return request<UserProfile>("/api/v1/users/me", {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

