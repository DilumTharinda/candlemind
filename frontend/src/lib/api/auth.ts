import { API_BASE_URL, request } from "../apiClient";
import type {
  AssertionResult,
  RegistrationResult,
  ServerAuthenticationOptions,
  ServerRegistrationOptions,
} from "../webauthn";

export type MfaMethod = "passkey" | "totp" | "email_otp";
export type MfaPreference = "auto" | "passkey" | "totp" | "email_otp";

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
  has_password?: boolean;
  two_factor_enabled: boolean;
  two_factor_method: MfaMethod | null;
  mfa_methods?: MfaMethod[];
  mfa_preferred_method?: MfaPreference;
  preferred_ai_model?: string;
  default_min_rr?: number;
  available_models?: AiModelOption[];
  created_at: string;
}

export interface PasskeyItem {
  id: string;
  device_name: string;
  backed_up: boolean;
  last_used_at: string | null;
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
  two_factor_method: MfaMethod;
  selected_method?: MfaMethod;
  available_methods?: MfaMethod[];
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

export function forgotPasswordRequest(
  email: string
): Promise<{ message: string }> {
  return request<{ message: string }>("/api/v1/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function resetPasswordRequest(payload: {
  email: string;
  code: string;
  new_password: string;
}): Promise<{ message: string }> {
  return request<{ message: string }>("/api/v1/auth/reset-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function sendChangePasswordCode(
  accessToken: string
): Promise<{ code_sent: boolean; email_delivered: boolean; message: string }> {
  return request("/api/v1/auth/change-password/send-code", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function changePasswordRequest(
  accessToken: string,
  payload: {
    current_password?: string;
    email_code?: string;
    new_password: string;
  }
): Promise<AuthTokenResponse & { message: string }> {
  return request("/api/v1/auth/change-password", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function fetchPendingMfaChallenge(): Promise<{
  two_factor_token: string;
  two_factor_method: MfaMethod;
  selected_method: MfaMethod;
  available_methods: MfaMethod[];
}> {
  return request("/api/v1/auth/mfa/challenge", {
    method: "GET",
    cache: "no-store",
  });
}

export function sendMfaLoginEmailOtp(
  twoFactorToken: string
): Promise<{ email_delivered: boolean; message: string }> {
  return request("/api/v1/auth/mfa/send-email-otp", {
    method: "POST",
    body: JSON.stringify({ two_factor_token: twoFactorToken }),
  });
}

export function verifyTwoFactorLogin(
  twoFactorToken: string,
  code: string,
  method?: "totp" | "email_otp"
): Promise<AuthTokenResponse> {
  return request<AuthTokenResponse>("/api/v1/auth/2fa/verify", {
    method: "POST",
    body: JSON.stringify({ two_factor_token: twoFactorToken, code, method }),
  });
}

export function updateMfaPreference(
  accessToken: string,
  preferred_method: MfaPreference
): Promise<{ message: string; user: UserProfile }> {
  return request("/api/v1/auth/mfa/preference", {
    method: "PATCH",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ preferred_method }),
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
  payload: {
    method?: "totp" | "email_otp";
    code?: string;
    send_email_code?: boolean;
  }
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

export function listPasskeys(
  accessToken: string
): Promise<{ passkeys: PasskeyItem[] }> {
  return request("/api/v1/auth/passkeys", {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function fetchPasskeyRegisterOptions(
  accessToken: string
): Promise<ServerRegistrationOptions> {
  return request("/api/v1/auth/passkeys/register/options", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function verifyPasskeyRegister(
  accessToken: string,
  payload: RegistrationResult & { device_name?: string }
): Promise<{ message: string; passkey: PasskeyItem; user: UserProfile }> {
  return request("/api/v1/auth/passkeys/register/verify", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function deletePasskey(
  accessToken: string,
  passkeyId: string
): Promise<{ message: string; user: UserProfile }> {
  return request(`/api/v1/auth/passkeys/${encodeURIComponent(passkeyId)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function fetchPasskeyMfaOptions(
  twoFactorToken: string
): Promise<ServerAuthenticationOptions> {
  return request("/api/v1/auth/mfa/passkey/options", {
    method: "POST",
    body: JSON.stringify({ two_factor_token: twoFactorToken }),
  });
}

export function verifyPasskeyMfa(
  twoFactorToken: string,
  payload: AssertionResult
): Promise<AuthTokenResponse> {
  return request("/api/v1/auth/mfa/passkey/verify", {
    method: "POST",
    body: JSON.stringify({
      two_factor_token: twoFactorToken,
      ...payload,
    }),
  });
}

/**
 * Uses the server-set HttpOnly refresh cookie automatically via credentials: "include".
 * Never reads or persists refresh tokens in localStorage or JS-accessible cookies.
 */
export function refreshSession(): Promise<AuthTokenResponse> {
  return request<AuthTokenResponse>("/api/v1/auth/refresh", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export function logoutUser(
  accessToken: string
): Promise<{ message: string }> {
  return request<{ message: string }>("/api/v1/auth/logout", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({}),
  });
}

export function fetchCurrentUser(accessToken: string): Promise<UserProfile> {
  return request<UserProfile>("/api/v1/users/me", {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
