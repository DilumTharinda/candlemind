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

// --- Technical Signals & Multi-Timeframe Alignment (Phase 5) ---

export interface SmcOrderBlockDto {
  type: "bullish" | "bearish";
  top: number;
  bottom: number;
  time: number;
  mitigated: boolean;
}

export interface SmcFvgDto {
  type: "bullish" | "bearish";
  top: number;
  bottom: number;
  time: number;
  filled: boolean;
}

export interface TechnicalSignalsDto {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  analyzedAt: string;
  barsAnalyzed: number;
  disclaimer: string;
  summary: {
    rating: "strong_buy" | "buy" | "neutral" | "sell" | "strong_sell";
    score: number;
    bias: "bullish" | "bearish" | "neutral";
    headline: string;
  };
  indicators: {
    lastPrice: number;
    oscillators: {
      rsi14: number | null;
      adx14: number | null;
      macd: { crossover: "bullish" | "bearish" | "none" };
    };
    divergences: Array<{
      indicator: "rsi" | "macd";
      type: string;
      bias: "bullish" | "bearish";
      description: string;
    }>;
    regime: {
      regime: string;
      atrPercent: number | null;
      squeeze: boolean;
      highVolatilityWarning: boolean;
      summary: string;
    };
    rating: {
      overall: string;
      score: number;
      buyVotes: number;
      neutralVotes: number;
      sellVotes: number;
      movingAverages: string;
      oscillators: string;
    };
  };
  patterns: Array<{
    name: string;
    category: "candlestick" | "chart";
    bias: "bullish" | "bearish" | "neutral";
    confidence: number;
    description: string;
  }>;
  smc: {
    marketStructure: "bullish" | "bearish" | "ranging";
    wyckoffPhase: string;
    lastEvent: {
      type: "BOS" | "CHoCH";
      bias: "bullish" | "bearish";
      level: number;
      description: string;
    } | null;
    orderBlocks: SmcOrderBlockDto[];
    fairValueGaps: SmcFvgDto[];
    supportResistanceZones: Array<{
      type: "support" | "resistance";
      price: number;
      touches: number;
      strength: "strong" | "moderate";
    }>;
  };
  fibonacci: {
    direction: "uptrend" | "downtrend";
    goldenPocket: {
      top: number;
      bottom: number;
      inGoldenPocket: boolean;
    };
  } | null;
  tradeFraming: {
    long: {
      entry: number;
      stopLoss: number;
      target1: number;
      target2: number;
      riskReward1: number;
      riskReward2: number;
      invalidationBasis: string;
    };
    short: {
      entry: number;
      stopLoss: number;
      target1: number;
      target2: number;
      riskReward1: number;
      riskReward2: number;
      invalidationBasis: string;
    };
  };
}

export interface MtfAlignmentDto {
  symbol: string;
  market: MarketCategory;
  overallBias: "bullish" | "bearish" | "mixed";
  confluenceScore: number;
  timeframes: Array<{
    timeframe: string;
    rating: string;
    score: number;
    bias: "bullish" | "bearish" | "neutral";
    rsi14: number | null;
    marketStructure: "bullish" | "bearish" | "ranging";
  }>;
}

export function fetchMarketSignals(
  symbol: string,
  timeframe: string,
  market: MarketCategory = "spot"
): Promise<TechnicalSignalsDto> {
  const params = new URLSearchParams({ symbol, timeframe, market });
  return request<TechnicalSignalsDto>(
    `/api/v1/market/signals?${params.toString()}`
  );
}

export function fetchMtfAlignment(
  symbol: string,
  market: MarketCategory = "spot"
): Promise<MtfAlignmentDto> {
  const params = new URLSearchParams({ symbol, market });
  return request<MtfAlignmentDto>(
    `/api/v1/market/mtf-alignment?${params.toString()}`
  );
}

// --- News & Supporting Data Sources (Phase 6: FR-26 to FR-36) ---

export interface NewsArticleDto {
  id: string;
  source: string;
  publisher: string;
  title: string;
  summary: string;
  url: string;
  image_url: string | null;
  published_at: string;
  sentiment_score: number;
  sentiment_label: "bullish" | "bearish" | "neutral";
  related_symbols: string[];
  is_listing_event: boolean;
  listing_type: "listing" | "delisting" | null;
}

export interface SupportingMarketDataDto {
  symbol: string;
  updatedAt: string;
  orderBook: {
    symbol: string;
    exchange: string;
    bestBid: number;
    bestAsk: number;
    spreadPercent: number;
    bidVolumeUsd: number;
    askVolumeUsd: number;
    bidRatioPercent: number;
    imbalance: "buy_pressure" | "sell_pressure" | "balanced";
    topBidWall: { price: number; sizeUsd: number } | null;
    topAskWall: { price: number; sizeUsd: number } | null;
  } | null;
  derivatives: {
    symbol: string;
    exchange: string;
    fundingRatePercent: number | null;
    fundingBias: "longs_paying" | "shorts_paying" | "neutral";
    openInterestUsd: number | null;
    markPrice: number | null;
  } | null;
  fearGreed: {
    value: number;
    classification: string;
    updatedAt: string;
    history7d: Array<{ value: number; classification: string; date: string }>;
  } | null;
  macro: {
    btcDominance: number | null;
    ethDominance: number | null;
    totalMarketCapUsd: number | null;
    marketCapChange24h: number | null;
    dxy: { price: number; changePercent: number } | null;
    sp500: { price: number; changePercent: number } | null;
    onChainBtc: {
      source: string;
      mempoolTxCount: number | null;
      fastestFeeSatVb: number | null;
      blockHeight: number | null;
    };
  };
}

export interface LiquidationHeatmapDto {
  symbol: string;
  currentPrice: number;
  openInterestUsd: number | null;
  fundingRatePercent: number | null;
  disclaimer: string;
  clusters: Array<{
    price: number;
    side: "long_liquidations" | "short_liquidations";
    leverage: string;
    estimatedVolumeUsd: number;
    intensity: number;
  }>;
}

export interface CommunityOpinionDto {
  symbol: string;
  bullishPercent: number;
  bearishPercent: number;
  neutralPercent: number;
  overallMood: "bullish" | "bearish" | "neutral";
  summary: string;
  components: {
    fearGreedValue: number | null;
    newsBullishPercent: number;
    newsArticleCount: number;
    fundingBias: string;
  };
}

export function fetchNewsFeed(options?: {
  symbol?: string;
  sentiment?: "all" | "bullish" | "bearish" | "neutral";
  limit?: number;
}): Promise<{ count: number; sources: string[]; articles: NewsArticleDto[] }> {
  const params = new URLSearchParams();
  if (options?.symbol) params.set("symbol", options.symbol);
  if (options?.sentiment) params.set("sentiment", options.sentiment);
  if (options?.limit) params.set("limit", String(options.limit));
  return request(`/api/v1/news?${params.toString()}`);
}

export function fetchListingNews(
  limit = 20
): Promise<{ count: number; sources: string[]; articles: NewsArticleDto[] }> {
  return request(`/api/v1/news/listings?limit=${limit}`);
}

export function fetchSupportingMarketData(
  symbol = "BTC/USDT"
): Promise<SupportingMarketDataDto> {
  return request(
    `/api/v1/market/supporting?symbol=${encodeURIComponent(symbol)}`
  );
}

export function fetchLiquidationHeatmap(
  symbol = "BTC/USDT"
): Promise<LiquidationHeatmapDto> {
  return request(`/api/v1/market/heatmap?symbol=${encodeURIComponent(symbol)}`);
}

export function fetchCommunityOpinion(
  symbol = "BTC/USDT"
): Promise<CommunityOpinionDto> {
  return request(
    `/api/v1/market/community-opinion?symbol=${encodeURIComponent(symbol)}`
  );
}

// --- Phase 7: AI Prediction Engine MVP (FR-11 to FR-15, FR-17 to FR-21) ---

export interface PredictionTargetDto {
  target_index: number;
  label: string;
  price: number;
  risk_reward: number;
}

export interface PredictionDto {
  id: string;
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  direction: "long" | "short" | "no_trade";
  entry_price: number;
  stop_loss: number | null;
  risk_reward: number | null;
  confidence: number;
  status: "active" | "skipped_low_rr" | "hit_tp" | "hit_sl" | "expired";
  model_used: string;
  headline: string;
  explanation: string;
  invalidation_basis: string | null;
  no_trade_reason: string | null;
  risk_warnings: string[];
  key_factors: {
    bullish: string[];
    bearish: string[];
  };
  targets: PredictionTargetDto[];
  mtf_alignment: {
    overallBias: "bullish" | "bearish" | "mixed";
    confluenceScore: number;
  } | null;
  technical_summary: {
    rating: string;
    score: number;
    marketStructure: string;
    wyckoffPhase: string;
    regime: string;
  } | null;
  sources_used?: Array<{
    name: string;
    category: "market_data" | "indicators" | "news" | "fundamentals";
    detail: string;
    url?: string | null;
  }>;
  chart_tools?: {
    orderBlocks: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      mitigated: boolean;
    }>;
    fairValueGaps: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      filled: boolean;
    }>;
    supportResistance: Array<{
      type: "support" | "resistance";
      price: number;
      strength: string;
    }>;
  } | null;
  disclaimer: string;
  created_at: string;
}

export function analyzePrediction(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    minRiskReward?: number;
  }
): Promise<{ prediction: PredictionDto }> {
  return request<{ prediction: PredictionDto }>("/api/v1/predictions/analyze", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function fetchUserPredictions(
  accessToken: string,
  limit = 10
): Promise<{ count: number; predictions: PredictionDto[] }> {
  return request<{ count: number; predictions: PredictionDto[] }>(
    `/api/v1/predictions?limit=${limit}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function deleteUserPrediction(
  accessToken: string,
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return request<{ deleted: boolean; id: string }>(
    `/api/v1/predictions/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export interface ChatMessageDto {
  id: string;
  role: "user" | "assistant";
  content: string;
  revised?: boolean;
}

export function sendPredictionChat(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    message: string;
    minRiskReward?: number;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
    activePrediction?: PredictionDto | null;
  }
): Promise<{
  reply: string;
  model_used: string;
  revised_prediction: PredictionDto | null;
}> {
  return request("/api/v1/predictions/chat", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}
