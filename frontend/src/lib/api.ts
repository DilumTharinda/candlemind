export interface HealthStatus {
  status: string;
  service: string;
  version: string;
  environment: string;
  database: string;
  timescaledb_enabled: boolean;
  timestamp: string;
}

export interface UserProfile {
  id: string;
  email: string;
  auth_provider: string;
  is_verified: boolean;
  two_factor_enabled: boolean;
  two_factor_method: "totp" | "email_otp" | null;
  created_at: string;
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

interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
  };
}

export class ApiError extends Error {
  code: string;
  status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_URL ?? "").replace(/\/$/, "");

export function getGoogleAuthUrl(): string {
  return `${API_BASE_URL}/api/v1/auth/google`;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    let message = "Something went wrong. Please try again.";
    let code = "REQUEST_FAILED";
    try {
      const body = (await response.json()) as ApiErrorBody;
      if (body.error?.message) message = body.error.message;
      if (body.error?.code) code = body.error.code;
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(message, code, response.status);
  }

  return response.json() as Promise<T>;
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

// --- Market Data & Watchlist (Phase 4) ---

export type MarketCategory =
  | "spot"
  | "futures"
  | "margin"
  | "stocks"
  | "indices"
  | "forex"
  | "commodities"
  | "etfs"
  | "bonds";

export interface MarketSymbolInfo {
  symbol: string;
  market: MarketCategory;
  exchange: string;
  base: string;
  quote: string;
  name: string;
  price: string | null;
  change_24h_percent: string | null;
  volume_24h: string | null;
}

export interface MarketCandleDto {
  timestamp: string;
  time: number;
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export interface WatchlistItem {
  id: string;
  user_id: string;
  symbol: string;
  added_at: string;
}

export function fetchMarketSymbols(
  market: MarketCategory | "all" = "all",
  q?: string
): Promise<{
  symbols: MarketSymbolInfo[];
  categories: MarketCategory[];
  timeframes: string[];
}> {
  const params = new URLSearchParams({ market });
  if (q && q.trim()) params.set("q", q.trim());
  return request(`/api/v1/market/symbols?${params.toString()}`);
}

export function fetchMarketCandles(
  symbol: string,
  timeframe: string,
  limit = 1000,
  market: MarketCategory = "spot",
  endTime?: number
): Promise<{
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  count: number;
  candles: MarketCandleDto[];
}> {
  const params = new URLSearchParams({
    symbol,
    market,
    timeframe,
    limit: String(limit),
  });
  if (endTime) params.set("endTime", String(endTime));
  return request(`/api/v1/market/candles?${params.toString()}`);
}

export function fetchWatchlist(
  accessToken: string
): Promise<{ items: WatchlistItem[] }> {
  return request<{ items: WatchlistItem[] }>("/api/v1/watchlist", {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function addWatchlistSymbol(
  accessToken: string,
  symbol: string
): Promise<{ item: WatchlistItem }> {
  return request<{ item: WatchlistItem }>("/api/v1/watchlist", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify({ symbol }),
  });
}

export function removeWatchlistSymbol(
  accessToken: string,
  symbol: string
): Promise<{ removed: string }> {
  const slug = symbol.replace("/", "-");
  return request<{ removed: string }>(`/api/v1/watchlist/${slug}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}
