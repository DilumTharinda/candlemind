import { fetchWithTimeout } from "../../lib/http";
import { TtlCache } from "../../lib/ttlCache";
import type { Env } from "../../types/env";
import { fetchAggregatedNews } from "../news";
import {
  fetchCmcLiquidations,
  fetchCmcTopListings,
} from "../coinmarketcap/client";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface OrderBookSummaryDto {
  symbol: string;
  exchange: string;
  exchanges?: string[];
  venueCount?: number;
  venueAgreement?: "strong" | "mixed" | "single";
  perExchange?: Array<{
    exchange: string;
    bidRatioPercent: number;
    totalDepthUsd: number;
  }>;
  bestBid: number;
  bestAsk: number;
  spreadPercent: number;
  bidVolumeUsd: number;
  askVolumeUsd: number;
  bidRatioPercent: number;
  /** Anti-spoof smoothed bid ratio after capping single outlier whale walls & blending recent snapshots */
  smoothedBidRatioPercent?: number;
  spoofWallFiltered?: boolean;
  dataQuality?: "measured";
  imbalance: "buy_pressure" | "sell_pressure" | "balanced";
  topBidWall: { price: number; sizeUsd: number } | null;
  topAskWall: { price: number; sizeUsd: number } | null;
}

export type OiPriceRegime =
  | "new_longs_entering"
  | "new_shorts_building"
  | "short_covering_squeeze"
  | "long_liquidation_flush"
  | "neutral_positioning";

export type FundingExtremeState =
  | "crowded_longs_squeeze_risk"
  | "crowded_shorts_squeeze_fuel"
  | "normal";

export interface DerivativesMetricsDto {
  symbol: string;
  exchange: string;
  exchanges?: string[];
  venueCount?: number;
  fundingSpreadPercent?: number | null;
  perExchange?: Array<{
    exchange: string;
    fundingRatePercent: number | null;
    openInterestUsd: number | null;
  }>;
  fundingRatePercent: number | null;
  fundingBias: "longs_paying" | "shorts_paying" | "neutral";
  fundingExtreme?: FundingExtremeState;
  openInterestUsd: number | null;
  oiChange4hPercent?: number | null;
  oiChange24hPercent?: number | null;
  priceChange24hPercent?: number | null;
  oiPriceRegime?: OiPriceRegime;
  longShortAccountRatio?: number | null;
  markPrice: number | null;
  dataQuality?: "measured";
}

export interface FearGreedDto {
  value: number;
  classification: string;
  updatedAt: string;
  history7d: Array<{ value: number; classification: string; date: string }>;
}

export interface MacroOnChainDto {
  btcDominance: number | null;
  ethDominance: number | null;
  totalMarketCapUsd: number | null;
  marketCapChange24h: number | null;
  dxy: { price: number; changePercent: number } | null;
  sp500: { price: number; changePercent: number } | null;
  oil: { price: number; changePercent: number } | null;
  onChainBtc: {
    source: string;
    mempoolTxCount: number | null;
    fastestFeeSatVb: number | null;
    blockHeight: number | null;
  };
}

export interface LiquidationCluster {
  price: number;
  side: "long_liquidations" | "short_liquidations";
  leverage: string;
  estimatedVolumeUsd: number;
  intensity: number; // 0 to 100
}

export interface LiquidationHeatmapDto {
  symbol: string;
  currentPrice: number;
  openInterestUsd: number | null;
  fundingRatePercent: number | null;
  liquidations24hTotalUsd?: number | null;
  liquidations24hLongUsd?: number | null;
  liquidations24hShortUsd?: number | null;
  liquidationSource?: "coinmarketcap" | "estimated" | null;
  cmcVolume24hUsd?: number | null;
  cmcMarketCapUsd?: number | null;
  disclaimer: string;
  clusters: LiquidationCluster[];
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

export interface SupportingMarketDataDto {
  symbol: string;
  updatedAt: string;
  orderBook: OrderBookSummaryDto | null;
  derivatives: DerivativesMetricsDto | null;
  fearGreed: FearGreedDto | null;
  macro: MacroOnChainDto;
  cmcLiquidations?: {
    total24hUsd: number | null;
    long24hUsd: number | null;
    short24hUsd: number | null;
    source: "coinmarketcap" | "estimated";
  } | null;
  cmcTokenomics?: {
    rank: number | null;
    marketCapUsd: number | null;
    fdvUsd: number | null;
    volume24hUsd: number | null;
    volToMcapPct: number | null;
    dilutionRisk: "low" | "moderate" | "high" | null;
  } | null;
  equityFundamentals?: {
    peRatio: number | null;
    eps: number | null;
    dividendYieldPct: number | null;
    week52High: number | null;
    week52Low: number | null;
    week52PositionPct: number | null;
    sector: string | null;
    exchangeName: string | null;
  } | null;
}

function round(val: number, d = 4): number {
  const f = 10 ** d;
  return Math.round(val * f) / f;
}

function toDash(symbol: string): string {
  const clean = symbol.trim().toUpperCase().split(":")[0];
  if (clean.includes("/")) {
    const [base, quote] = clean.split("/");
    return `${base}-${quote === "USD" ? "USDT" : quote}`;
  }
  if (clean.includes("-")) {
    const [base, quote] = clean.split("-");
    return `${base}-${quote === "USD" ? "USDT" : quote}`;
  }
  if (clean.endsWith("USDT") && clean.length > 4) {
    return `${clean.slice(0, -4)}-USDT`;
  }
  if (clean.endsWith("USD") && clean.length > 3) {
    return `${clean.slice(0, -3)}-USDT`;
  }
  return `${clean}-USDT`;
}

// Short-lived in-memory caches so Screener and AI Analysis read the exact same live snapshot
// and avoid burning Cloudflare Workers' 50-subrequest budget on duplicate calls.
const ORDER_BOOK_CACHE_TTL_MS = 60_000;
const DERIVATIVES_CACHE_TTL_MS = 60_000;
const NULL_SUPPORTING_CACHE_TTL_MS = 20_000;
const FEAR_GREED_CACHE_TTL_MS = 5 * 60_000;
const MACRO_ONCHAIN_CACHE_TTL_MS = 2 * 60_000;

const orderBookCache = new TtlCache<string, OrderBookSummaryDto | null>(150);
const derivativesCache = new TtlCache<string, DerivativesMetricsDto | null>(150);
let fearGreedCache: { expiresAt: number; value: FearGreedDto | null } | null =
  null;
let macroOnChainCache: { expiresAt: number; value: MacroOnChainDto } | null =
  null;

function medianNum(values: number[]): number | null {
  const valid = values
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  if (valid.length === 0) return null;
  const mid = Math.floor(valid.length / 2);
  return valid.length % 2 === 1
    ? valid[mid]
    : (valid[mid - 1] + valid[mid]) / 2;
}

export interface RawOrderBookVenue {
  exchange: string;
  bids: Array<[string, string]>;
  asks: Array<[string, string]>;
}

export interface RawDerivativesVenue {
  exchange: string;
  fundingRatePercent: number | null;
  openInterestUsd: number | null;
  markPrice: number | null;
  priceChange24hPercent?: number | null;
}

export function aggregateOrderBooks(
  symbol: string,
  books: RawOrderBookVenue[]
): OrderBookSummaryDto {
  const parsed = books
    .filter((b) => b.bids.length > 0 && b.asks.length > 0)
    .map((b) => {
      const bestBid = Number(b.bids[0][0]);
      const bestAsk = Number(b.asks[0][0]);
      const spreadPercent =
        bestBid > 0 ? ((bestAsk - bestBid) / bestBid) * 100 : 0;

      const bidLevels: number[] = [];
      let bidVolUsd = 0;
      let topBidWall: { price: number; sizeUsd: number } | null = null;
      for (const [pStr, sStr] of b.bids) {
        const p = Number(pStr);
        const usd = p * Number(sStr);
        if (!Number.isFinite(p) || !Number.isFinite(usd) || usd <= 0) continue;
        bidLevels.push(usd);
        bidVolUsd += usd;
        if (!topBidWall || usd > topBidWall.sizeUsd) {
          topBidWall = { price: round(p, 4), sizeUsd: Math.round(usd) };
        }
      }

      const askLevels: number[] = [];
      let askVolUsd = 0;
      let topAskWall: { price: number; sizeUsd: number } | null = null;
      for (const [pStr, sStr] of b.asks) {
        const p = Number(pStr);
        const usd = p * Number(sStr);
        if (!Number.isFinite(p) || !Number.isFinite(usd) || usd <= 0) continue;
        askLevels.push(usd);
        askVolUsd += usd;
        if (!topAskWall || usd > topAskWall.sizeUsd) {
          topAskWall = { price: round(p, 4), sizeUsd: Math.round(usd) };
        }
      }

      // Per-venue anti-spoof cap: cap any single resting level exceeding 35% of that side
      const bidCap = Math.max(1, bidVolUsd * 0.35);
      const askCap = Math.max(1, askVolUsd * 0.35);
      let spoofFiltered = false;
      const filteredBidVol = bidLevels.reduce((s, v) => {
        if (v > bidCap && bidLevels.length >= 5) {
          spoofFiltered = true;
          return s + bidCap;
        }
        return s + v;
      }, 0);
      const filteredAskVol = askLevels.reduce((s, v) => {
        if (v > askCap && askLevels.length >= 5) {
          spoofFiltered = true;
          return s + askCap;
        }
        return s + v;
      }, 0);

      const rawTotal = bidVolUsd + askVolUsd;
      const filteredTotal = filteredBidVol + filteredAskVol;
      const filteredBidRatio =
        filteredTotal > 0 ? (filteredBidVol / filteredTotal) * 100 : 50;

      return {
        exchange: b.exchange,
        bestBid,
        bestAsk,
        spreadPercent,
        bidVolUsd,
        askVolUsd,
        filteredBidVol,
        filteredAskVol,
        rawTotal,
        filteredTotal,
        bidRatioPercent: round(
          rawTotal > 0 ? (bidVolUsd / rawTotal) * 100 : 50,
          1
        ),
        filteredBidRatio,
        spoofFiltered,
        topBidWall,
        topAskWall,
      };
    })
    .filter((v) => v.bestBid > 0 && v.bestAsk > 0 && v.rawTotal > 0);

  const count = parsed.length;
  const totalBidVolUsd = parsed.reduce((s, v) => s + v.bidVolUsd, 0);
  const totalAskVolUsd = parsed.reduce((s, v) => s + v.askVolUsd, 0);
  const totalRawUsd = totalBidVolUsd + totalAskVolUsd || 1;

  // Depth-weighted anti-spoof ratio across all responding venues
  const totalFilteredUsd =
    parsed.reduce((s, v) => s + v.filteredTotal, 0) || 1;
  const weightedFilteredRatio =
    parsed.reduce(
      (s, v) => s + v.filteredBidRatio * (v.filteredTotal / totalFilteredUsd),
      0
    );
  const bidRatioPercent = round((totalBidVolUsd / totalRawUsd) * 100, 1);

  const medBid = medianNum(parsed.map((v) => v.bestBid)) ?? parsed[0].bestBid;
  const medAsk = medianNum(parsed.map((v) => v.bestAsk)) ?? parsed[0].bestAsk;
  const avgSpread = round(
    parsed.reduce((s, v) => s + v.spreadPercent, 0) / count,
    4
  );

  let topBidWall: { price: number; sizeUsd: number } | null = null;
  let topAskWall: { price: number; sizeUsd: number } | null = null;
  for (const v of parsed) {
    if (v.topBidWall && (!topBidWall || v.topBidWall.sizeUsd > topBidWall.sizeUsd)) {
      topBidWall = v.topBidWall;
    }
    if (v.topAskWall && (!topAskWall || v.topAskWall.sizeUsd > topAskWall.sizeUsd)) {
      topAskWall = v.topAskWall;
    }
  }

  // Venue directional consensus
  let venueAgreement: OrderBookSummaryDto["venueAgreement"] = "single";
  if (count > 1) {
    const bullVotes = parsed.filter((v) => v.filteredBidRatio >= 52).length;
    const bearVotes = parsed.filter((v) => v.filteredBidRatio <= 48).length;
    const balancedVotes = count - bullVotes - bearVotes;
    const maxVotes = Math.max(bullVotes, bearVotes, balancedVotes);
    venueAgreement = maxVotes / count >= 0.7 ? "strong" : "mixed";
  }

  // Smooth with rolling 15-minute memory buffer so 1-second flashes don't whipsaw imbalance
  const key = symbol.toUpperCase();
  const now = Date.now();
  const prev = (rollingBookHistory.get(key) ?? []).filter(
    (x) => now - x.ts <= 15 * 60 * 1000
  );
  prev.push({ ts: now, ratio: weightedFilteredRatio });
  const trimmed = prev.slice(-4);
  rollingBookHistory.set(key, trimmed, 15 * 60 * 1000, now);
  const smoothedBidRatioPercent = round(
    trimmed.reduce((s, x) => s + x.ratio, 0) / trimmed.length,
    1
  );

  const imbalance: OrderBookSummaryDto["imbalance"] =
    smoothedBidRatioPercent >= 56
      ? "buy_pressure"
      : smoothedBidRatioPercent <= 44
        ? "sell_pressure"
        : "balanced";

  return {
    symbol,
    exchange: count > 1 ? `${count}-Exchange Avg` : parsed[0].exchange,
    exchanges: parsed.map((v) => v.exchange),
    venueCount: count,
    venueAgreement,
    perExchange: parsed
      .sort((a, b) => b.rawTotal - a.rawTotal)
      .map((v) => ({
        exchange: v.exchange,
        bidRatioPercent: round(v.filteredBidRatio, 1),
        totalDepthUsd: Math.round(v.rawTotal),
      })),
    bestBid: round(medBid, 4),
    bestAsk: round(medAsk, 4),
    spreadPercent: avgSpread,
    bidVolumeUsd: Math.round(totalBidVolUsd),
    askVolumeUsd: Math.round(totalAskVolUsd),
    bidRatioPercent,
    smoothedBidRatioPercent,
    spoofWallFiltered: parsed.some((v) => v.spoofFiltered),
    dataQuality: "measured",
    imbalance,
    topBidWall,
    topAskWall,
  };
}

export function aggregateDerivativesVenues(
  symbol: string,
  venues: RawDerivativesVenue[],
  extras?: {
    oiChange4hPercent?: number | null;
    oiChange24hPercent?: number | null;
    longShortAccountRatio?: number | null;
  }
): DerivativesMetricsDto {
  const count = venues.length;
  const oiValues = venues
    .map((v) => v.openInterestUsd)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
  const openInterestUsd =
    oiValues.length > 0 ? Math.round(oiValues.reduce((s, v) => s + v, 0)) : null;

  const fundingVenues = venues.filter(
    (v): v is RawDerivativesVenue & { fundingRatePercent: number } =>
      typeof v.fundingRatePercent === "number" && Number.isFinite(v.fundingRatePercent)
  );
  let fundingRatePercent: number | null = null;
  let fundingSpreadPercent: number | null = null;
  if (fundingVenues.length > 0) {
    const weighted = fundingVenues.filter(
      (v) => typeof v.openInterestUsd === "number" && v.openInterestUsd > 0
    );
    if (weighted.length > 0) {
      const totalW = weighted.reduce((s, v) => s + (v.openInterestUsd ?? 0), 0);
      fundingRatePercent = round(
        weighted.reduce(
          (s, v) => s + v.fundingRatePercent * ((v.openInterestUsd ?? 0) / totalW),
          0
        ),
        4
      );
    } else {
      fundingRatePercent = round(
        fundingVenues.reduce((s, v) => s + v.fundingRatePercent, 0) /
          fundingVenues.length,
        4
      );
    }
    if (fundingVenues.length >= 2) {
      const fVals = fundingVenues.map((v) => v.fundingRatePercent);
      fundingSpreadPercent = round(Math.max(...fVals) - Math.min(...fVals), 4);
    }
  }

  const markPrices = venues
    .map((v) => v.markPrice)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v > 0);
  const medMark = medianNum(markPrices);
  const markPrice = medMark !== null ? round(medMark, 4) : null;

  const chgVals = venues
    .map((v) => v.priceChange24hPercent)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const medChg = medianNum(chgVals);
  const priceChange24hPercent = medChg !== null ? round(medChg, 2) : null;

  const oiChange4hPercent = extras?.oiChange4hPercent ?? null;
  const oiChange24hPercent = extras?.oiChange24hPercent ?? null;
  const longShortAccountRatio = extras?.longShortAccountRatio ?? null;

  const fundingBias: DerivativesMetricsDto["fundingBias"] =
    fundingRatePercent === null
      ? "neutral"
      : fundingRatePercent >= 0.005
        ? "longs_paying"
        : fundingRatePercent <= -0.005
          ? "shorts_paying"
          : "neutral";
  const fundingExtreme = classifyFundingExtreme(fundingRatePercent);
  const oiPriceRegime = classifyOiPriceRegime(
    oiChange24hPercent ?? oiChange4hPercent,
    priceChange24hPercent
  );

  return {
    symbol,
    exchange: count > 1 ? `${count}-Exchange Composite` : venues[0].exchange,
    exchanges: venues.map((v) => v.exchange),
    venueCount: count,
    fundingSpreadPercent,
    perExchange: [...venues]
      .sort((a, b) => (b.openInterestUsd ?? 0) - (a.openInterestUsd ?? 0))
      .map((v) => ({
        exchange: v.exchange,
        fundingRatePercent: v.fundingRatePercent,
        openInterestUsd: v.openInterestUsd,
      })),
    fundingRatePercent,
    fundingBias,
    fundingExtreme,
    openInterestUsd,
    oiChange4hPercent,
    oiChange24hPercent,
    priceChange24hPercent,
    oiPriceRegime,
    longShortAccountRatio,
    markPrice,
    dataQuality: "measured",
  };
}

export async function fetchOrderBookSummary(
  symbol: string
): Promise<OrderBookSummaryDto | null> {
  const dash = toDash(symbol);
  const cached = orderBookCache.get(dash);
  if (cached !== undefined) {
    return cached;
  }

  const compact = dash.replace("-", "");
  const under = dash.replace("-", "_");

  const results = await Promise.allSettled<RawOrderBookVenue | null>([
    // 1. Binance Spot Order Book
    (async () => {
      const res = await fetchWithTimeout(
        `https://api.binance.com/api/v3/depth?symbol=${encodeURIComponent(compact)}&limit=20`,
        { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
        3_500
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        bids?: Array<[string, string]>;
        asks?: Array<[string, string]>;
      };
      if (!json.bids?.length || !json.asks?.length) return null;
      return { exchange: "Binance", bids: json.bids, asks: json.asks };
    })(),
    // 2. OKX Spot Order Book
    (async () => {
      const res = await fetchWithTimeout(
        `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(dash)}&sz=20`,
        { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
        3_500
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        data?: Array<{
          bids?: Array<[string, string]>;
          asks?: Array<[string, string]>;
        }>;
      };
      const book = json.data?.[0];
      if (!book?.bids?.length || !book?.asks?.length) return null;
      return { exchange: "OKX", bids: book.bids, asks: book.asks };
    })(),
    // 3. Bybit Spot Order Book
    (async () => {
      const res = await fetchWithTimeout(
        `https://api.bybit.com/v5/market/orderbook?category=spot&symbol=${encodeURIComponent(compact)}&limit=20`,
        { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
        3_500
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        result?: { b?: Array<[string, string]>; a?: Array<[string, string]> };
      };
      const bids = json.result?.b ?? [];
      const asks = json.result?.a ?? [];
      if (!bids.length || !asks.length) return null;
      return { exchange: "Bybit", bids, asks };
    })(),
    // 4. KuCoin Spot Order Book
    (async () => {
      const res = await fetchWithTimeout(
        `https://api.kucoin.com/api/v1/market/orderbook/level2_20?symbol=${encodeURIComponent(dash)}`,
        { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
        3_500
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        data?: { bids?: Array<[string, string]>; asks?: Array<[string, string]> };
      };
      const bids = json.data?.bids ?? [];
      const asks = json.data?.asks ?? [];
      if (!bids.length || !asks.length) return null;
      return { exchange: "KuCoin", bids, asks };
    })(),
    // 5. Gate.io Spot Order Book
    (async () => {
      const res = await fetchWithTimeout(
        `https://api.gateio.ws/api/v4/spot/order_book?currency_pair=${encodeURIComponent(under)}&limit=20`,
        { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
        3_500
      );
      if (!res.ok) return null;
      const json = (await res.json()) as {
        bids?: Array<[string, string]>;
        asks?: Array<[string, string]>;
      };
      if (!json.bids?.length || !json.asks?.length) return null;
      return { exchange: "Gate.io", bids: json.bids, asks: json.asks };
    })(),
  ]);

  const collected: RawOrderBookVenue[] = [];
  for (const r of results) {
    if (r.status === "fulfilled" && r.value) {
      collected.push(r.value);
    }
  }

  if (collected.length > 0) {
    const result = aggregateOrderBooks(symbol, collected);
    orderBookCache.set(dash, result, ORDER_BOOK_CACHE_TTL_MS);
    return result;
  }

  orderBookCache.set(dash, null, NULL_SUPPORTING_CACHE_TTL_MS);
  return null;
}

// Rolling 15-minute order-book ratio cache per symbol to filter transient spoofed walls
const rollingBookHistory = new TtlCache<
  string,
  Array<{ ts: number; ratio: number }>
>(150);

export function classifyOiPriceRegime(
  oiChangePct: number | null | undefined,
  priceChangePct: number | null | undefined
): OiPriceRegime {
  if (
    oiChangePct === null ||
    oiChangePct === undefined ||
    priceChangePct === null ||
    priceChangePct === undefined ||
    !Number.isFinite(oiChangePct) ||
    !Number.isFinite(priceChangePct)
  ) {
    return "neutral_positioning";
  }
  if (oiChangePct >= 1.5 && priceChangePct >= 0.5) {
    return "new_longs_entering";
  }
  if (oiChangePct >= 1.5 && priceChangePct <= -0.5) {
    return "new_shorts_building";
  }
  if (oiChangePct <= -1.5 && priceChangePct >= 0.5) {
    return "short_covering_squeeze";
  }
  if (oiChangePct <= -1.5 && priceChangePct <= -0.5) {
    return "long_liquidation_flush";
  }
  return "neutral_positioning";
}

export function classifyFundingExtreme(
  fundingRatePercent: number | null | undefined
): FundingExtremeState {
  if (
    fundingRatePercent === null ||
    fundingRatePercent === undefined ||
    !Number.isFinite(fundingRatePercent)
  ) {
    return "normal";
  }
  if (fundingRatePercent >= 0.035) return "crowded_longs_squeeze_risk";
  if (fundingRatePercent <= -0.025) return "crowded_shorts_squeeze_fuel";
  return "normal";
}

export async function fetchDerivativesMetrics(
  symbol: string
): Promise<DerivativesMetricsDto | null> {
  const dash = toDash(symbol);
  const cached = derivativesCache.get(dash);
  if (cached !== undefined) {
    return cached;
  }

  const baseCcy = dash.split("-")[0] || "BTC";
  const compact = dash.replace("-", "");
  const under = dash.replace("-", "_");
  const swapInst = `${dash}-SWAP`;

  try {
    const [
      bybitRes,
      bitgetRes,
      gateRes,
      okxRes,
      binanceRes,
      oiHistRes,
      lsRatioRes,
    ] = await Promise.allSettled([
      // 1. Bybit Perp (1 call: funding, OI USD, mark price, 24h change)
      (async (): Promise<RawDerivativesVenue | null> => {
        const res = await fetchWithTimeout(
          `https://api.bybit.com/v5/market/tickers?category=linear&symbol=${encodeURIComponent(compact)}`,
          { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
          4_000
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          result?: {
            list?: Array<{
              fundingRate?: string;
              openInterestValue?: string;
              markPrice?: string;
              price24hPcnt?: string;
            }>;
          };
        };
        const d = j.result?.list?.[0];
        if (!d) return null;
        const fr = Number(d.fundingRate);
        const oi = Number(d.openInterestValue);
        const mp = Number(d.markPrice);
        const chg = Number(d.price24hPcnt);
        return {
          exchange: "Bybit Perp",
          fundingRatePercent: Number.isFinite(fr) ? round(fr * 100, 4) : null,
          openInterestUsd: Number.isFinite(oi) && oi > 0 ? Math.round(oi) : null,
          markPrice: Number.isFinite(mp) && mp > 0 ? round(mp, 4) : null,
          priceChange24hPercent: Number.isFinite(chg) ? round(chg * 100, 2) : null,
        };
      })(),
      // 2. Bitget Perp (1 call: funding, OI USD, mark price, 24h change)
      (async (): Promise<RawDerivativesVenue | null> => {
        const res = await fetchWithTimeout(
          `https://api.bitget.com/api/v2/mix/market/ticker?productType=USDT-FUTURES&symbol=${encodeURIComponent(compact)}`,
          { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
          4_000
        );
        if (!res.ok) return null;
        const j = (await res.json()) as {
          data?: Array<{
            fundingRate?: string;
            holdingAmount?: string;
            markPrice?: string;
            lastPr?: string;
            change24h?: string;
          }>;
        };
        const d = j.data?.[0];
        if (!d) return null;
        const fr = Number(d.fundingRate);
        const mp = Number(d.markPrice ?? d.lastPr);
        const holding = Number(d.holdingAmount);
        const oi =
          Number.isFinite(holding) && holding > 0 && Number.isFinite(mp) && mp > 0
            ? Math.round(holding * mp)
            : null;
        const chg = Number(d.change24h);
        return {
          exchange: "Bitget Perp",
          fundingRatePercent: Number.isFinite(fr) ? round(fr * 100, 4) : null,
          openInterestUsd: oi,
          markPrice: Number.isFinite(mp) && mp > 0 ? round(mp, 4) : null,
          priceChange24hPercent: Number.isFinite(chg) ? round(chg * 100, 2) : null,
        };
      })(),
      // 3. Gate.io Perp (1 call: funding, OI USD, mark price)
      (async (): Promise<RawDerivativesVenue | null> => {
        const res = await fetchWithTimeout(
          `https://api.gateio.ws/api/v4/futures/usdt/contracts/${encodeURIComponent(under)}`,
          { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
          4_000
        );
        if (!res.ok) return null;
        const d = (await res.json()) as {
          funding_rate?: string;
          position_size?: number | string;
          quanto_multiplier?: string;
          mark_price?: string;
        };
        if (!d) return null;
        const fr = Number(d.funding_rate);
        const mp = Number(d.mark_price);
        const pos = Number(d.position_size);
        const mult = Number(d.quanto_multiplier);
        const oi =
          Number.isFinite(pos) &&
          pos > 0 &&
          Number.isFinite(mult) &&
          mult > 0 &&
          Number.isFinite(mp) &&
          mp > 0
            ? Math.round(pos * mult * mp)
            : null;
        return {
          exchange: "Gate.io Perp",
          fundingRatePercent: Number.isFinite(fr) ? round(fr * 100, 4) : null,
          openInterestUsd: oi,
          markPrice: Number.isFinite(mp) && mp > 0 ? round(mp, 4) : null,
        };
      })(),
      // 4. OKX Perp (funding + OI + ticker)
      (async (): Promise<RawDerivativesVenue | null> => {
        const [fundR, oiR, tickR] = await Promise.allSettled([
          fetchWithTimeout(
            `https://www.okx.com/api/v5/public/funding-rate?instId=${encodeURIComponent(swapInst)}`,
            { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
            4_000
          ),
          fetchWithTimeout(
            `https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${encodeURIComponent(swapInst)}`,
            { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
            4_000
          ),
          fetchWithTimeout(
            `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(swapInst)}`,
            { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
            4_000
          ),
        ]);
        let fundingRatePercent: number | null = null;
        if (fundR.status === "fulfilled" && fundR.value.ok) {
          const fJson = (await fundR.value.json()) as {
            data?: Array<{ fundingRate?: string }>;
          };
          const raw = Number(fJson.data?.[0]?.fundingRate);
          if (Number.isFinite(raw)) fundingRatePercent = round(raw * 100, 4);
        }
        let markPrice: number | null = null;
        let priceChange24hPercent: number | null = null;
        if (tickR.status === "fulfilled" && tickR.value.ok) {
          const tJson = (await tickR.value.json()) as {
            data?: Array<{ last?: string; open24h?: string }>;
          };
          const p = Number(tJson.data?.[0]?.last);
          const o24 = Number(tJson.data?.[0]?.open24h);
          if (Number.isFinite(p) && p > 0) {
            markPrice = round(p, 4);
            if (Number.isFinite(o24) && o24 > 0) {
              priceChange24hPercent = round(((p - o24) / o24) * 100, 2);
            }
          }
        }
        let openInterestUsd: number | null = null;
        if (oiR.status === "fulfilled" && oiR.value.ok) {
          const oJson = (await oiR.value.json()) as {
            data?: Array<{ oiUsd?: string; oiCcy?: string }>;
          };
          const usd = Number(oJson.data?.[0]?.oiUsd);
          if (Number.isFinite(usd) && usd > 0) {
            openInterestUsd = Math.round(usd);
          } else {
            const ccy = Number(oJson.data?.[0]?.oiCcy);
            if (Number.isFinite(ccy) && markPrice) {
              openInterestUsd = Math.round(ccy * markPrice);
            }
          }
        }
        if (fundingRatePercent === null && openInterestUsd === null && markPrice === null) {
          return null;
        }
        return {
          exchange: "OKX Perp",
          fundingRatePercent,
          openInterestUsd,
          markPrice,
          priceChange24hPercent,
        };
      })(),
      // 5. Binance Futures (gracefully skipped if edge geo-blocked)
      (async (): Promise<RawDerivativesVenue | null> => {
        const [premR, oiR] = await Promise.allSettled([
          fetchWithTimeout(
            `https://fapi.binance.com/fapi/v1/premiumIndex?symbol=${encodeURIComponent(compact)}`,
            { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
            4_000
          ),
          fetchWithTimeout(
            `https://fapi.binance.com/fapi/v1/openInterest?symbol=${encodeURIComponent(compact)}`,
            { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
            4_000
          ),
        ]);
        let fundingRatePercent: number | null = null;
        let markPrice: number | null = null;
        if (premR.status === "fulfilled" && premR.value.ok) {
          const pJson = (await premR.value.json()) as {
            markPrice?: string;
            lastFundingRate?: string;
          };
          const fr = Number(pJson.lastFundingRate);
          const mp = Number(pJson.markPrice);
          if (Number.isFinite(fr)) fundingRatePercent = round(fr * 100, 4);
          if (Number.isFinite(mp) && mp > 0) markPrice = round(mp, 4);
        }
        let openInterestUsd: number | null = null;
        if (oiR.status === "fulfilled" && oiR.value.ok) {
          const oJson = (await oiR.value.json()) as { openInterest?: string };
          const oiBase = Number(oJson.openInterest);
          if (Number.isFinite(oiBase) && oiBase > 0 && markPrice) {
            openInterestUsd = Math.round(oiBase * markPrice);
          }
        }
        if (fundingRatePercent === null && openInterestUsd === null && markPrice === null) {
          return null;
        }
        return {
          exchange: "Binance Perp",
          fundingRatePercent,
          openInterestUsd,
          markPrice,
        };
      })(),
      // OKX Rubik 1H OI change & Long/Short account ratio
      fetchWithTimeout(
        `https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=${encodeURIComponent(baseCcy)}&period=1H`,
        { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
        4_000
      ),
      fetchWithTimeout(
        `https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=${encodeURIComponent(baseCcy)}&period=1H`,
        { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
        4_000
      ),
    ]);

    const venues: RawDerivativesVenue[] = [];
    for (const r of [bybitRes, bitgetRes, gateRes, okxRes, binanceRes]) {
      if (r.status === "fulfilled" && r.value) {
        venues.push(r.value);
      }
    }

    let oiChange4hPercent: number | null = null;
    let oiChange24hPercent: number | null = null;
    if (oiHistRes.status === "fulfilled" && oiHistRes.value.ok) {
      const hJson = (await oiHistRes.value.json()) as {
        data?: Array<[string, string, string]>;
      };
      const rows = hJson.data ?? [];
      if (rows.length >= 5) {
        const newestOi = Number(rows[0]?.[1]);
        const oi4hAgo = Number(rows[Math.min(4, rows.length - 1)]?.[1]);
        const oi24hAgo = Number(rows[Math.min(24, rows.length - 1)]?.[1]);
        if (newestOi > 0 && oi4hAgo > 0) {
          oiChange4hPercent = round(((newestOi - oi4hAgo) / oi4hAgo) * 100, 2);
        }
        if (newestOi > 0 && oi24hAgo > 0) {
          oiChange24hPercent = round(((newestOi - oi24hAgo) / oi24hAgo) * 100, 2);
        }
      }
    }

    let longShortAccountRatio: number | null = null;
    if (lsRatioRes.status === "fulfilled" && lsRatioRes.value.ok) {
      const lsJson = (await lsRatioRes.value.json()) as {
        data?: Array<[string, string]>;
      };
      const latestRatio = Number(lsJson.data?.[0]?.[1]);
      if (!Number.isNaN(latestRatio) && latestRatio > 0) {
        longShortAccountRatio = round(latestRatio, 2);
      }
    }

    if (venues.length > 0) {
      const result = aggregateDerivativesVenues(symbol, venues, {
        oiChange4hPercent,
        oiChange24hPercent,
        longShortAccountRatio,
      });
      derivativesCache.set(dash, result, DERIVATIVES_CACHE_TTL_MS);
      return result;
    }
  } catch {
    // ignore
  }

  derivativesCache.set(dash, null, NULL_SUPPORTING_CACHE_TTL_MS);
  return null;
}

export async function fetchFearAndGreedIndex(): Promise<FearGreedDto | null> {
  if (fearGreedCache && fearGreedCache.expiresAt > Date.now()) {
    return fearGreedCache.value;
  }
  try {
    const res = await fetchWithTimeout(
      "https://api.alternative.me/fng/?limit=7",
      { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
      6_000
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      data?: Array<{
        value: string;
        value_classification: string;
        timestamp: string;
      }>;
    };
    const items = json.data ?? [];
    if (items.length === 0) return null;
    const latest = items[0];
    const result: FearGreedDto = {
      value: Number(latest.value),
      classification: latest.value_classification,
      updatedAt: new Date(Number(latest.timestamp) * 1000).toISOString(),
      history7d: items.map((i) => ({
        value: Number(i.value),
        classification: i.value_classification,
        date: new Date(Number(i.timestamp) * 1000).toISOString().slice(0, 10),
      })),
    };
    fearGreedCache = {
      expiresAt: Date.now() + FEAR_GREED_CACHE_TTL_MS,
      value: result,
    };
    return result;
  } catch {
    return null;
  }
}

async function fetchYahooQuote(
  ticker: string
): Promise<{ price: number; changePercent: number } | null> {
  try {
    const res = await fetchWithTimeout(
      `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=1d&range=5d`,
      { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
      6_000
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: { regularMarketPrice?: number; chartPreviousClose?: number };
        }>;
      };
    };
    const meta = json.chart?.result?.[0]?.meta;
    const price = meta?.regularMarketPrice;
    const prev = meta?.chartPreviousClose;
    if (typeof price !== "number") return null;
    const changePercent =
      typeof prev === "number" && prev > 0
        ? round(((price - prev) / prev) * 100, 2)
        : 0;
    return { price: round(price, 2), changePercent };
  } catch {
    return null;
  }
}

export async function fetchMacroAndOnChain(
  env?: Env
): Promise<MacroOnChainDto> {
  if (macroOnChainCache && macroOnChainCache.expiresAt > Date.now()) {
    return macroOnChainCache.value;
  }
  const cgHeaders: Record<string, string> = {
    Accept: "application/json",
    "User-Agent": BROWSER_UA,
  };
  if (env?.COINGECKO_API_KEY) {
    cgHeaders["x-cg-demo-api-key"] = env.COINGECKO_API_KEY;
  }

  const [cgRes, dxy, sp500, oil, mempoolRes, feesRes, heightRes] =
    await Promise.allSettled([
      fetchWithTimeout(
        "https://api.coingecko.com/api/v3/global",
        { headers: cgHeaders },
        6_000
      ),
      fetchYahooQuote("DX-Y.NYB"),
      fetchYahooQuote("^GSPC"),
      fetchYahooQuote("CL=F"),
      fetchWithTimeout("https://mempool.space/api/mempool", {}, 6_000),
      fetchWithTimeout("https://mempool.space/api/v1/fees/recommended", {}, 6_000),
      fetchWithTimeout("https://mempool.space/api/blocks/tip/height", {}, 6_000),
    ]);

  let btcDominance: number | null = null;
  let ethDominance: number | null = null;
  let totalMarketCapUsd: number | null = null;
  let marketCapChange24h: number | null = null;

  if (cgRes.status === "fulfilled" && cgRes.value.ok) {
    try {
      const json = (await cgRes.value.json()) as {
        data?: {
          market_cap_percentage?: { btc?: number; eth?: number };
          total_market_cap?: { usd?: number };
          market_cap_change_percentage_24h_usd?: number;
        };
      };
      if (typeof json.data?.market_cap_percentage?.btc === "number") {
        btcDominance = round(json.data.market_cap_percentage.btc, 2);
      }
      if (typeof json.data?.market_cap_percentage?.eth === "number") {
        ethDominance = round(json.data.market_cap_percentage.eth, 2);
      }
      if (typeof json.data?.total_market_cap?.usd === "number") {
        totalMarketCapUsd = Math.round(json.data.total_market_cap.usd);
      }
      if (typeof json.data?.market_cap_change_percentage_24h_usd === "number") {
        marketCapChange24h = round(
          json.data.market_cap_change_percentage_24h_usd,
          2
        );
      }
    } catch {
      // ignore parse error
    }
  }

  let mempoolTxCount: number | null = null;
  if (mempoolRes.status === "fulfilled" && mempoolRes.value.ok) {
    try {
      const m = (await mempoolRes.value.json()) as { count?: number };
      if (typeof m.count === "number") mempoolTxCount = m.count;
    } catch {
      // ignore
    }
  }

  let fastestFeeSatVb: number | null = null;
  if (feesRes.status === "fulfilled" && feesRes.value.ok) {
    try {
      const f = (await feesRes.value.json()) as { fastestFee?: number };
      if (typeof f.fastestFee === "number") fastestFeeSatVb = f.fastestFee;
    } catch {
      // ignore
    }
  }

  let blockHeight: number | null = null;
  if (heightRes.status === "fulfilled" && heightRes.value.ok) {
    try {
      const h = Number(await heightRes.value.text());
      if (!Number.isNaN(h)) blockHeight = h;
    } catch {
      // ignore
    }
  }

  const result: MacroOnChainDto = {
    btcDominance,
    ethDominance,
    totalMarketCapUsd,
    marketCapChange24h,
    dxy: dxy.status === "fulfilled" ? dxy.value : null,
    sp500: sp500.status === "fulfilled" ? sp500.value : null,
    oil: oil.status === "fulfilled" ? oil.value : null,
    onChainBtc: {
      source: "Mempool.space",
      mempoolTxCount,
      fastestFeeSatVb,
      blockHeight,
    },
  };
  macroOnChainCache = {
    expiresAt: Date.now() + MACRO_ONCHAIN_CACHE_TTL_MS,
    value: result,
  };
  return result;
}

export async function fetchCmcSupportingExtras(
  symbol: string,
  env?: Env
): Promise<{
  cmcLiquidations: SupportingMarketDataDto["cmcLiquidations"];
  cmcTokenomics: SupportingMarketDataDto["cmcTokenomics"];
}> {
  const base = symbol.split("/")[0]?.split("-")[0]?.trim().toUpperCase() || symbol.trim().toUpperCase();
  const [liq, listings] = await Promise.all([
    fetchCmcLiquidations(base, env).catch(() => null),
    fetchCmcTopListings(env).catch(() => null),
  ]);
  const coin = listings?.get(base) ?? null;
  const cmcTokenomics: SupportingMarketDataDto["cmcTokenomics"] = coin
    ? (() => {
        const mcap = coin.marketCap;
        const fdv = coin.fdv;
        const vol = coin.volume24h;
        const volToMcapPct =
          vol !== null && mcap !== null && mcap > 0
            ? round((vol / mcap) * 100, 2)
            : null;
        const dilutionRisk: "low" | "moderate" | "high" | null =
          mcap !== null && fdv !== null && mcap > 0 && fdv > 0
            ? fdv / mcap >= 3
              ? "high"
              : fdv / mcap >= 1.6
                ? "moderate"
                : "low"
            : null;
        return {
          rank: coin.rank,
          marketCapUsd: mcap,
          fdvUsd: fdv,
          volume24hUsd: vol,
          volToMcapPct,
          dilutionRisk,
        };
      })()
    : null;

  return {
    cmcLiquidations: liq
      ? {
          total24hUsd: liq.total24hUsd,
          long24hUsd: liq.long24hUsd,
          short24hUsd: liq.short24hUsd,
          source: liq.source,
        }
      : null,
    cmcTokenomics,
  };
}

export async function fetchSupportingMarketData(
  symbol: string,
  env?: Env
): Promise<SupportingMarketDataDto> {
  const [orderBook, derivatives, fearGreed, macro, cmcExtras] = await Promise.all([
    fetchOrderBookSummary(symbol),
    fetchDerivativesMetrics(symbol),
    fetchFearAndGreedIndex(),
    fetchMacroAndOnChain(env),
    fetchCmcSupportingExtras(symbol, env).catch(() => ({
      cmcLiquidations: null,
      cmcTokenomics: null,
    })),
  ]);

  return {
    symbol,
    updatedAt: new Date().toISOString(),
    orderBook,
    derivatives,
    fearGreed,
    macro,
    cmcLiquidations: cmcExtras.cmcLiquidations,
    cmcTokenomics: cmcExtras.cmcTokenomics,
  };
}

export function buildLiquidationHeatmap(
  symbol: string,
  currentPrice: number,
  openInterestUsd: number | null,
  fundingRatePercent: number | null
): LiquidationHeatmapDto {
  const baseOi = openInterestUsd ?? 250_000_000;
  const fundingTilt =
    fundingRatePercent !== null
      ? Math.max(-0.25, Math.min(0.25, fundingRatePercent * 8))
      : 0;
  const longWeight = 0.5 + fundingTilt;
  const shortWeight = 0.5 - fundingTilt;

  const tiers: Array<{ lev: string; pct: number; share: number }> = [
    { lev: "100×", pct: 0.0095, share: 0.14 },
    { lev: "50×", pct: 0.019, share: 0.24 },
    { lev: "25×", pct: 0.038, share: 0.34 },
    { lev: "10×", pct: 0.095, share: 0.28 },
  ];

  const clusters: LiquidationCluster[] = [];

  // Short liquidations (above current price)
  for (const t of [...tiers].reverse()) {
    const est = Math.round(baseOi * shortWeight * t.share);
    clusters.push({
      price: round(currentPrice * (1 + t.pct), 2),
      side: "short_liquidations",
      leverage: t.lev,
      estimatedVolumeUsd: est,
      intensity: Math.min(100, Math.round(t.share * 240 * (shortWeight / 0.5))),
    });
  }

  // Long liquidations (below current price)
  for (const t of tiers) {
    const est = Math.round(baseOi * longWeight * t.share);
    clusters.push({
      price: round(currentPrice * (1 - t.pct), 2),
      side: "long_liquidations",
      leverage: t.lev,
      estimatedVolumeUsd: est,
      intensity: Math.min(100, Math.round(t.share * 240 * (longWeight / 0.5))),
    });
  }

  return {
    symbol,
    currentPrice: round(currentPrice, 2),
    openInterestUsd,
    fundingRatePercent,
    disclaimer:
      "Estimated leveraged liquidation clusters modeled from live price, open interest, and funding rate — decision support only.",
    clusters,
  };
}

export async function fetchLiquidationHeatmap(
  symbol: string,
  env?: Env
): Promise<LiquidationHeatmapDto> {
  const base = symbol.split("/")[0]?.trim().toUpperCase() || symbol;
  const [book, deriv, cmcLiq, cmcListings] = await Promise.all([
    fetchOrderBookSummary(symbol),
    fetchDerivativesMetrics(symbol),
    fetchCmcLiquidations(base, env).catch(() => null),
    fetchCmcTopListings(env).catch(() => null),
  ]);
  const cmcCoin = cmcListings?.get(base) ?? null;
  const price =
    deriv?.markPrice ?? book?.bestBid ?? cmcCoin?.price ?? 0;
  const effectiveOi =
    deriv?.openInterestUsd ??
    (cmcCoin?.volume24h && cmcCoin.volume24h > 0
      ? Math.round(cmcCoin.volume24h * 0.18)
      : null);
  const baseMap = buildLiquidationHeatmap(
    symbol,
    price,
    effectiveOi,
    deriv?.fundingRatePercent ?? null
  );
  return {
    ...baseMap,
    liquidations24hTotalUsd: cmcLiq?.total24hUsd ?? null,
    liquidations24hLongUsd: cmcLiq?.long24hUsd ?? null,
    liquidations24hShortUsd: cmcLiq?.short24hUsd ?? null,
    liquidationSource: cmcLiq?.source ?? "estimated",
    cmcVolume24hUsd: cmcCoin?.volume24h ?? null,
    cmcMarketCapUsd: cmcCoin?.marketCap ?? null,
  };
}

export async function fetchCommunityOpinion(
  symbol: string,
  env?: Env
): Promise<CommunityOpinionDto> {
  const [fng, newsRes, deriv] = await Promise.all([
    fetchFearAndGreedIndex(),
    fetchAggregatedNews({ env, symbol, limit: 20 }),
    fetchDerivativesMetrics(symbol),
  ]);

  const articles = newsRes.articles;
  const bullNews = articles.filter((a) => a.sentiment_label === "bullish").length;
  const bearNews = articles.filter((a) => a.sentiment_label === "bearish").length;
  const newsBullPct =
    articles.length > 0 ? Math.round((bullNews / articles.length) * 100) : 50;
  const newsBearPct =
    articles.length > 0 ? Math.round((bearNews / articles.length) * 100) : 30;

  const fngVal = fng?.value ?? 50;
  const fundingBoost =
    deriv?.fundingBias === "longs_paying"
      ? 8
      : deriv?.fundingBias === "shorts_paying"
        ? -8
        : 0;

  const rawBull = Math.round(fngVal * 0.55 + newsBullPct * 0.45 + fundingBoost);
  const bullishPercent = Math.max(5, Math.min(90, rawBull));
  const rawBear = Math.round(
    (100 - fngVal) * 0.45 + newsBearPct * 0.45 - fundingBoost
  );
  const bearishPercent = Math.max(
    5,
    Math.min(100 - bullishPercent, rawBear)
  );
  const neutralPercent = Math.max(0, 100 - bullishPercent - bearishPercent);

  const overallMood: CommunityOpinionDto["overallMood"] =
    bullishPercent >= bearishPercent + 10
      ? "bullish"
      : bearishPercent >= bullishPercent + 10
        ? "bearish"
        : "neutral";

  const summary =
    overallMood === "bullish"
      ? `Community & market sentiment leans bullish (${bullishPercent}%) with Fear & Greed at ${fngVal} (${fng?.classification ?? "Neutral"}).`
      : overallMood === "bearish"
        ? `Community & market sentiment leans cautious/bearish (${bearishPercent}%) with Fear & Greed at ${fngVal} (${fng?.classification ?? "Neutral"}).`
        : `Community sentiment is balanced (${bullishPercent}% bullish vs ${bearishPercent}% bearish).`;

  return {
    symbol,
    bullishPercent,
    bearishPercent,
    neutralPercent,
    overallMood,
    summary,
    components: {
      fearGreedValue: fng?.value ?? null,
      newsBullishPercent: newsBullPct,
      newsArticleCount: articles.length,
      fundingBias: deriv?.fundingBias ?? "neutral",
    },
  };
}
