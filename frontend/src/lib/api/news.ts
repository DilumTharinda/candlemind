import { request } from "../apiClient";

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

