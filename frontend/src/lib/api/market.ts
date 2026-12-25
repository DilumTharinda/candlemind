import { request } from "../apiClient";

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

