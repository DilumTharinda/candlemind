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

export type NewsRetentionDays = 7 | 14 | 30;
export type DashboardHeroCategory =
  | "crypto"
  | "stocks"
  | "oil"
  | "forex_indices";

export const DASHBOARD_SECTION_KEYS = [
  "kpi_cards",
  "predictions_watchlist",
  "top_coins",
  "top_shares",
  "news_section",
  "oil_commodities",
  "forex_indices",
] as const;

export type DashboardSectionKey = (typeof DASHBOARD_SECTION_KEYS)[number];

export interface DashboardConfigDto {
  show_kpi_cards: boolean;
  show_live_hero_chart: boolean;
  show_top_coins: boolean;
  show_top_shares: boolean;
  show_oil_commodities: boolean;
  show_forex_indices: boolean;
  show_news_carousel: boolean;
  show_recent_predictions: boolean;
  show_watchlist: boolean;
  default_hero_category: DashboardHeroCategory;
  news_auto_rotate: boolean;
  news_rotate_seconds: number;
  section_order: DashboardSectionKey[];
}

export const DEFAULT_DASHBOARD_CONFIG: DashboardConfigDto = {
  show_kpi_cards: true,
  show_live_hero_chart: true,
  show_top_coins: true,
  show_top_shares: true,
  show_oil_commodities: true,
  show_forex_indices: true,
  show_news_carousel: true,
  show_recent_predictions: true,
  show_watchlist: true,
  default_hero_category: "crypto",
  news_auto_rotate: true,
  news_rotate_seconds: 6,
  section_order: [...DASHBOARD_SECTION_KEYS],
};

export function normalizeDashboardSectionOrder(
  order?: DashboardSectionKey[]
): DashboardSectionKey[] {
  const valid = (order ?? []).filter((k): k is DashboardSectionKey =>
    (DASHBOARD_SECTION_KEYS as readonly string[]).includes(k)
  );
  const missing = DASHBOARD_SECTION_KEYS.filter((k) => !valid.includes(k));
  return [...valid, ...missing];
}

const LOCAL_DASHBOARD_CONFIG_KEY = "candlemind_dashboard_config_v1";

export function readLocalDashboardConfig(): DashboardConfigDto {
  try {
    const raw = localStorage.getItem(LOCAL_DASHBOARD_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_DASHBOARD_CONFIG };
    const parsed = JSON.parse(raw) as Partial<DashboardConfigDto>;
    return {
      ...DEFAULT_DASHBOARD_CONFIG,
      ...parsed,
      section_order: normalizeDashboardSectionOrder(parsed.section_order),
    };
  } catch {
    return { ...DEFAULT_DASHBOARD_CONFIG };
  }
}

export function writeLocalDashboardConfig(cfg: DashboardConfigDto): void {
  try {
    localStorage.setItem(LOCAL_DASHBOARD_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export interface UserPreferencesDto {
  user_id: string;
  preferred_ai_model: string;
  default_min_rr: number;
  default_market: MarketCategory;
  default_exchange: string;
  default_timeframe: string;
  news_retention_days: NewsRetentionDays;
  candles_retention_days: number;
  risk_account_balance: number;
  risk_per_trade_percent: number;
  daily_loss_limit_percent: number;
  theme: "dark" | "light" | "system";
  timezone: string;
  chart_auto_zoom_ai: boolean;
  show_entry_checklist: boolean;
  email_alerts_enabled: boolean;
  alert_default_proximity_pct: number;
  notify_on_tp_sl_hit: boolean;
  dashboard_config: DashboardConfigDto;
  updated_at: string;
}

export interface StorageStatsDto {
  stored_news_count: number;
  expired_news_count: number;
  oldest_news_at: string | null;
  preferences_table_ready: boolean;
}

export interface CleanupNewsResultDto {
  deleted_news_count: number;
  deleted_candles_count: number;
  deleted_expired_otps_count?: number;
  deleted_expired_tokens_count?: number;
  deleted_triggered_alerts_count?: number;
  retention_days: number;
  cutoff_iso: string;
}

export function fetchUserPreferences(
  accessToken: string
): Promise<{ preferences: UserPreferencesDto; storage: StorageStatsDto }> {
  return request<{ preferences: UserPreferencesDto; storage: StorageStatsDto }>(
    "/api/v1/users/preferences",
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function saveUserPreferences(
  accessToken: string,
  payload: Partial<Omit<UserPreferencesDto, "user_id" | "updated_at">>
): Promise<{ preferences: UserPreferencesDto; storage: StorageStatsDto }> {
  return request<{ preferences: UserPreferencesDto; storage: StorageStatsDto }>(
    "/api/v1/users/preferences",
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    }
  );
}

export function triggerOldNewsCleanup(
  accessToken: string
): Promise<{ cleanup: CleanupNewsResultDto; storage: StorageStatsDto }> {
  return request<{ cleanup: CleanupNewsResultDto; storage: StorageStatsDto }>(
    "/api/v1/users/preferences/cleanup-news",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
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
  exchange_id?: string;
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

export interface DashboardAssetItemDto {
  symbol: string;
  name: string;
  market: MarketCategory;
  exchange: string;
  price: number | null;
  change_24h_percent: number | null;
  sparkline: number[];
}

export interface DashboardMarketOverviewDto {
  updated_at: string;
  categories: {
    crypto: DashboardAssetItemDto[];
    stocks: DashboardAssetItemDto[];
    oil: DashboardAssetItemDto[];
    forex_indices: DashboardAssetItemDto[];
  };
}

export function fetchDashboardMarketOverview(): Promise<DashboardMarketOverviewDto> {
  return request<DashboardMarketOverviewDto>(
    "/api/v1/market/dashboard-overview"
  );
}

export function fetchMarketSymbols(
  market: MarketCategory | "all" = "all",
  q?: string,
  exchange?: string
): Promise<{
  symbols: MarketSymbolInfo[];
  categories: MarketCategory[];
  timeframes: string[];
}> {
  const params = new URLSearchParams({ market });
  if (q && q.trim()) params.set("q", q.trim());
  if (exchange && exchange.trim() && exchange !== "all" && exchange !== "auto") {
    params.set("exchange", exchange.trim().toLowerCase());
  }
  return request(`/api/v1/market/symbols?${params.toString()}`);
}

export function fetchMarketCandles(
  symbol: string,
  timeframe: string,
  limit = 1000,
  market: MarketCategory = "spot",
  endTime?: number,
  exchange?: string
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
  if (exchange && exchange.trim() && exchange !== "auto") {
    params.set("exchange", exchange.trim().toLowerCase());
  }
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
  market: MarketCategory = "spot",
  exchange?: string
): Promise<TechnicalSignalsDto> {
  const params = new URLSearchParams({ symbol, timeframe, market });
  if (exchange && exchange.trim() && exchange !== "auto") {
    params.set("exchange", exchange.trim().toLowerCase());
  }
  return request<TechnicalSignalsDto>(
    `/api/v1/market/signals?${params.toString()}`
  );
}

export function fetchMtfAlignment(
  symbol: string,
  market: MarketCategory = "spot",
  exchange?: string
): Promise<MtfAlignmentDto> {
  const params = new URLSearchParams({ symbol, market });
  if (exchange && exchange.trim() && exchange !== "auto") {
    params.set("exchange", exchange.trim().toLowerCase());
  }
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
    smoothedBidRatioPercent?: number;
    spoofWallFiltered?: boolean;
    dataQuality?: "measured";
    imbalance: "buy_pressure" | "sell_pressure" | "balanced";
    topBidWall: { price: number; sizeUsd: number } | null;
    topAskWall: { price: number; sizeUsd: number } | null;
  } | null;
  derivatives: {
    symbol: string;
    exchange: string;
    fundingRatePercent: number | null;
    fundingBias: "longs_paying" | "shorts_paying" | "neutral";
    fundingExtreme?: "crowded_longs_squeeze_risk" | "crowded_shorts_squeeze_fuel" | "normal";
    openInterestUsd: number | null;
    oiChange4hPercent?: number | null;
    oiChange24hPercent?: number | null;
    priceChange24hPercent?: number | null;
    oiPriceRegime?:
      | "new_longs_entering"
      | "new_shorts_building"
      | "short_covering_squeeze"
      | "long_liquidation_flush"
      | "neutral_positioning";
    longShortAccountRatio?: number | null;
    markPrice: number | null;
    dataQuality?: "measured";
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
  hit?: boolean;
  hit_at?: string | null;
}

export interface AgentStepDto {
  agent: string;
  verdict:
    | "bullish"
    | "bearish"
    | "neutral"
    | "caution"
    | "approved"
    | "rejected";
  score: number | null;
  summary: string;
  highlights: string[];
}

export interface MtfAgreementSummary {
  aligned: boolean;
  agreementLevel: "strong" | "moderate" | "conflicting";
  alignedCount: number;
  totalTimeframes: number;
  timeframes: Array<{ timeframe: string; bias: string; rating: string }>;
  warning: string | null;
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
  mtf_agreement?: MtfAgreementSummary | null;
  agent_steps?: AgentStepDto[];
  engine_version?: string;
  calibrated_confidence?: number;
  scoring_mode?: "trend_following" | "mean_reversion" | "neutral_chop" | null;
  entry_zone?: {
    low: number;
    high: number;
    mode: "market" | "wait_for_retest";
    basis: string;
  } | null;
  time_horizon_hours?: number | null;
  scenario?: {
    baseCase: string;
    invalidationCase: string;
  } | null;
  why_this_might_fail?: string[];
  model_health?: {
    status: "warm" | "neutral" | "cold";
    recentSampleCount: number;
    recentWinRatePercent: number | null;
    recentAvgR: number | null;
    consecutiveLosses?: number;
    recentNetR?: number | null;
    recommendedSizeMultiplier?: number;
    warning: string | null;
  } | null;
  execution_plan?: {
    tp1AllocationPercent: number;
    tp2AllocationPercent: number;
    moveStopToBreakEvenAtTp1: boolean;
    trailMethod: string;
    entryTrigger: string;
    target1Basis: string;
    target2Basis: string;
    summary: string;
    entryConfirmation?: {
      setupStyle: "support_retest" | "break_and_retest" | "trendline_break";
      label: string;
      retestLevel: number;
      confirmationPrice: number;
      trendline: {
        p1: { time: number; price: number };
        p2: { time: number; price: number };
        breakoutPrice: number;
      } | null;
      checklist: string[];
    };
  } | null;
  ai_risk_review?: {
    decision: "approve" | "downgrade" | "veto";
    confidence_adjustment: number;
    event_flags: string[];
    priced_in_assessment:
      | "unpriced_catalyst"
      | "partially_priced_in"
      | "largely_priced_in"
      | "no_major_catalyst";
    rationale: string;
    applied_confidence_delta: number;
    veto_applied: boolean;
  } | null;
  risk_management?: {
    defaultAccountEquityUsd: number;
    riskPercentPerTrade: number;
    effectiveRiskPercent: number;
    sizeMultiplier: number;
    riskAmountUsd: number;
    stopDistancePercent: number;
    positionUnits: number;
    positionNotionalUsd: number;
    suggestedMaxLeverage: number;
    dailyLossCapR: number;
    weeklyLossCapR: number;
    summary: string;
  } | null;
  trader_context?: {
    htfGate: {
      allowed: boolean;
      htfBias: "bullish" | "bearish" | "neutral";
      isCounterTrendReversal: boolean;
      confidencePenalty: number;
      reason: string | null;
    } | null;
    session: {
      session: string;
      label: string;
      liquidityQuality: "prime_killzone" | "standard" | "thin_liquidity";
      convictionThresholdDelta: number;
      note: string | null;
    };
    eventGate: {
      status: "clear" | "caution" | "blackout_guard";
      detectedEvents: string[];
      convictionThresholdDelta: number;
      warning: string | null;
    };
    crossAsset: {
      alignment: "tailwind" | "neutral" | "headwind" | "severe_headwind";
      scoreAdjustment: number;
      summary: string | null;
    };
    dealingRangeZone: "discount" | "premium" | "equilibrium" | null;
    oiPriceRegime: string | null;
    fundingExtreme: string | null;
  } | null;
  cached?: boolean;
  precheck_reason?: string | null;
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
    dataQuality?: "measured" | "modeled";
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

export const DEFAULT_AI_MODELS: AiModelOption[] = [
  {
    id: "gemini-4-neon",
    name: "Gemini 4 Neon",
    provider: "Google Gemini",
    tier: "Flagship",
    speed: "Balanced",
    description:
      "Frontier intelligence with efficient execution for deep multi-factor market synthesis and risk review.",
  },
  {
    id: "gemini-4-carbon",
    name: "Gemini 4 Carbon",
    provider: "Google Gemini",
    tier: "Flagship",
    speed: "Balanced",
    description:
      "Highest-tier deep reasoning model for complex institutional market structure and macro synthesis.",
  },
  {
    id: "gemini-helium",
    name: "Gemini Helium",
    provider: "Google Gemini",
    tier: "Free Tier",
    speed: "Fast",
    description:
      "Free-tier next-generation model balancing fast response times with sharp institutional market reasoning.",
  },
  {
    id: "gemini-3.8-flash",
    name: "Gemini 3.8 Flash",
    provider: "Google Gemini",
    tier: "Free Tier",
    speed: "Fast",
    description:
      "Free-tier Flash model delivering rapid technical, SMC, and news synthesis with high accuracy.",
  },
  {
    id: "gemini-3.5-flash-lite",
    name: "Gemini 3.5 Flash-Lite",
    provider: "Google Gemini",
    tier: "Free-Tier Recommended",
    speed: "Fastest",
    description:
      "Default model. Ultra-low latency and generous free-tier quotas with structured market synthesis.",
  },
  {
    id: "gemini-3.5-flash",
    name: "Gemini 3.5 Flash",
    provider: "Google Gemini",
    tier: "Balanced",
    speed: "Balanced",
    description:
      "Balanced reasoning model kept available for compatibility and nuanced chat follow-ups.",
  },
];

export function analyzePrediction(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    minRiskReward?: number;
    model?: string;
    exchange?: string;
    forceRefresh?: boolean;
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
    model?: string;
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

// --- Phase 8: Multi-Agent Screener, Why-Not & Persistent Chat Threads ---

export interface PersistedChatMessageDto {
  id: string;
  prediction_id: string;
  role: "user" | "assistant";
  content: string;
  model_used: string | null;
  revised_prediction_id: string | null;
  created_at: string;
}

export function fetchPredictionChatHistory(
  accessToken: string,
  predictionId: string
): Promise<{
  prediction_id: string;
  count: number;
  messages: PersistedChatMessageDto[];
}> {
  return request(`/api/v1/predictions/${encodeURIComponent(predictionId)}/chat`, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function sendSavedPredictionChat(
  accessToken: string,
  predictionId: string,
  payload: { message: string; minRiskReward?: number; model?: string }
): Promise<{
  reply: string;
  model_used: string;
  revised_prediction: PredictionDto | null;
  messages: PersistedChatMessageDto[];
}> {
  return request(`/api/v1/predictions/${encodeURIComponent(predictionId)}/chat`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function clearSavedPredictionChat(
  accessToken: string,
  predictionId: string
): Promise<{ cleared: boolean; prediction_id: string }> {
  return request(`/api/v1/predictions/${encodeURIComponent(predictionId)}/chat`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export interface ScreenerCandidateDto {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  selected: boolean;
  tier?: "top_pick" | "watchlist" | "avoid";
  direction: "long" | "short" | "no_trade";
  price: number;
  composite_score: number;
  setup_quality?: number;
  confidence: number;
  technical_score: number;
  technical_rating: string;
  scoring_mode?: "trend_following" | "mean_reversion" | "neutral_chop";
  market_structure: string;
  wyckoff_phase: string;
  regime: string;
  relative_strength_pct?: number | null;
  volume_ratio?: number;
  trend_efficiency?: number;
  entry_price: number;
  entry_zone?: {
    low: number;
    high: number;
    mode: "market" | "wait_for_retest";
    basis: string;
  } | null;
  time_horizon_hours?: number | null;
  stop_loss: number | null;
  target1: number | null;
  target2: number | null;
  risk_reward_1: number | null;
  risk_reward_2: number | null;
  expected_r?: number | null;
  correlation_with_leader?: {
    symbol: string;
    correlation: number;
    is_high_correlation_clone: boolean;
  } | null;
  execution_plan?: {
    tp1AllocationPercent: number;
    tp2AllocationPercent: number;
    moveStopToBreakEvenAtTp1: boolean;
    trailMethod: string;
    entryTrigger: string;
    target1Basis: string;
    target2Basis: string;
    summary: string;
    entryConfirmation?: {
      setupStyle: "support_retest" | "break_and_retest" | "trendline_break";
      label: string;
      retestLevel: number;
      confirmationPrice: number;
      trendline: {
        p1: { time: number; price: number };
        p2: { time: number; price: number };
        breakoutPrice: number;
      } | null;
      checklist: string[];
    };
  } | null;
  oi_price_regime?: string | null;
  trigger_condition?: string | null;
  mtf_agreement: MtfAgreementSummary | null;
  risk_warnings: string[];
  why_not_reasons: string[];
}

export interface ScreenerResponseDto {
  market: MarketCategory;
  timeframe: string;
  min_risk_reward: number;
  benchmark_symbol?: string | null;
  scanned_at: string;
  scanned_count: number;
  cached?: boolean;
  macro_summary: {
    score: number;
    war_geopolitical_risk: "high" | "moderate" | "low";
    oil_impact: "bullish" | "bearish" | "neutral";
    finance_policy_bias: "bullish" | "bearish" | "neutral";
    stock_market_bias: "bullish" | "bearish" | "neutral";
  };
  top_picks: ScreenerCandidateDto[];
  watchlist?: ScreenerCandidateDto[];
  not_selected: ScreenerCandidateDto[];
  disclaimer: string;
}

export interface WhyNotResponseDto {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  min_risk_reward: number;
  selected: boolean;
  direction: "long" | "short" | "no_trade";
  price: number;
  composite_score: number;
  confidence: number;
  why_not_reasons: string[];
  plain_english_summary: string;
  mtf_agreement: MtfAgreementSummary | null;
  agent_steps: AgentStepDto[];
  model_used: string;
  disclaimer: string;
}

export function fetchBestCoinsScreener(
  accessToken: string,
  options: {
    market: MarketCategory | "watchlist";
    timeframe: string;
    minRiskReward?: number;
    exchange?: string;
    forceRefresh?: boolean;
  }
): Promise<ScreenerResponseDto> {
  const params = new URLSearchParams({
    market: options.market,
    timeframe: options.timeframe,
  });
  if (options.minRiskReward) {
    params.set("minRiskReward", String(options.minRiskReward));
  }
  if (options.exchange && options.exchange !== "auto" && options.exchange !== "all") {
    params.set("exchange", options.exchange);
  }
  if (options.forceRefresh) {
    params.set("forceRefresh", "1");
  }
  return request<ScreenerResponseDto>(
    `/api/v1/predictions/best-coins?${params.toString()}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function fetchWhyNotExplanation(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    minRiskReward?: number;
    exchange?: string;
  }
): Promise<WhyNotResponseDto> {
  return request<WhyNotResponseDto>("/api/v1/predictions/why-not", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

// --- Phase 9: Track Record, Post-Outcome Review & Proximity Alerts (FR-41 to FR-44, FR-24) ---

export interface PredictionOutcomeDto {
  outcome_status: "hit_tp" | "hit_sl" | "expired";
  hit_stop_loss: boolean;
  highest_target_hit: number;
  closed_price: number | null;
  realized_r: number | null;
  closed_at: string;
  ai_review_text: string | null;
}

export interface TrackRecordEntryDto extends PredictionDto {
  outcome: PredictionOutcomeDto | null;
}

export interface TrackRecordStatsDto {
  total_predictions: number;
  closed_count: number;
  active_count: number;
  wins: number;
  losses: number;
  expired_count: number;
  no_trade_count: number;
  win_rate_percent: number;
  avg_realized_r: number;
}

export interface TrackRecordResponseDto {
  stats: TrackRecordStatsDto;
  count: number;
  entries: TrackRecordEntryDto[];
}

export function fetchTrackRecord(
  accessToken: string,
  options?: { status?: string; symbol?: string; limit?: number }
): Promise<TrackRecordResponseDto> {
  const params = new URLSearchParams();
  if (options?.status) params.set("status", options.status);
  if (options?.symbol) params.set("symbol", options.symbol);
  if (options?.limit) params.set("limit", String(options.limit));
  return request<TrackRecordResponseDto>(
    `/api/v1/predictions/history?${params.toString()}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function evaluatePredictions(
  accessToken: string
): Promise<{ evaluated: number; closed: number; updated_ids: string[] }> {
  return request("/api/v1/predictions/evaluate", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function requestPredictionReview(
  accessToken: string,
  predictionId: string
): Promise<{ ai_review_text: string }> {
  return request(
    `/api/v1/predictions/${encodeURIComponent(predictionId)}/review`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export type AlertCondition =
  | "price_near_sl"
  | "price_near_target"
  | "price_above"
  | "price_below";

export interface AlertDto {
  id: string;
  prediction_id: string | null;
  symbol: string;
  market: MarketCategory;
  condition: AlertCondition;
  target_price: number;
  proximity_percent: number;
  is_triggered: boolean;
  triggered_at: string | null;
  message: string | null;
  created_at: string;
}

export function fetchAlerts(
  accessToken: string
): Promise<{ count: number; triggered_count: number; alerts: AlertDto[] }> {
  return request("/api/v1/alerts", {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function createAlert(
  accessToken: string,
  payload: {
    symbol: string;
    market: MarketCategory;
    condition: AlertCondition;
    target_price: number;
    proximity_percent?: number;
    prediction_id?: string | null;
  }
): Promise<{ alert: AlertDto }> {
  return request("/api/v1/alerts", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
    body: JSON.stringify(payload),
  });
}

export function deleteAlert(
  accessToken: string,
  id: string
): Promise<{ deleted: boolean; id: string }> {
  return request(`/api/v1/alerts/${encodeURIComponent(id)}`, {
    method: "DELETE",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

export function checkAlerts(accessToken: string): Promise<{
  checked: number;
  triggered: number;
  triggered_ids: string[];
  alerts: AlertDto[];
}> {
  return request("/api/v1/alerts/check", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });
}

// --- Phase A Accuracy Lab: Historical Replay Backtest & Calibration ---

export interface BacktestStatsBucket {
  label: string;
  trades: number;
  wins: number;
  losses: number;
  expired: number;
  winRatePercent: number;
  avgRealizedR: number;
  expectancyR: number;
  grossExpectancyR?: number;
}

export interface BacktestReportDto {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  barsTested: number;
  signalsEvaluated: number;
  skippedNoTrade: number;
  costAssumptions?: {
    enabled: boolean;
    feeBpsPerSide: number;
    slippageBpsPerSide: number;
    fundingBpsPer8h: number;
    avgCostDragR: number;
  };
  overall: {
    trades: number;
    wins: number;
    losses: number;
    expired: number;
    winRatePercent: number;
    avgRealizedR: number;
    expectancyR: number;
    grossExpectancyR?: number;
    profitFactor: number;
    maxDrawdownR: number;
  };
  walkForward?: {
    splitRatio: string;
    inSample: BacktestStatsBucket;
    outOfSample: BacktestStatsBucket;
    baselineOutOfSampleExpectancyR: number;
    beatsBaselineOutOfSample: boolean;
    overfitWarning: boolean;
  };
  baselineEmaTrend: {
    trades: number;
    winRatePercent: number;
    avgRealizedR: number;
    expectancyR: number;
  };
  byRegime: BacktestStatsBucket[];
  bySetupType?: BacktestStatsBucket[];
  calibrationBands: Array<{
    band: string;
    trades: number;
    avgPredictedConfidence: number;
    actualWinRatePercent: number;
    calibrationGap: number;
  }>;
  disclaimer: string;
}

export function fetchBacktestReport(
  accessToken: string,
  options: {
    symbol: string;
    market: MarketCategory;
    timeframe: string;
    minRiskReward?: number;
  }
): Promise<BacktestReportDto> {
  const params = new URLSearchParams({
    symbol: options.symbol,
    market: options.market,
    timeframe: options.timeframe,
    minRiskReward: String(options.minRiskReward ?? 1.5),
  });
  return request<BacktestReportDto>(
    `/api/v1/predictions/backtest?${params.toString()}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}
