import { fetchWithTimeout } from "../../lib/http";
import { TtlCache } from "../../lib/ttlCache";
import type { Env } from "../../types/env";
import { fetchAggregatedNews } from "../news";

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export interface OrderBookSummaryDto {
  symbol: string;
  exchange: string;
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
}

function round(val: number, d = 4): number {
  const f = 10 ** d;
  return Math.round(val * f) / f;
}

function toDash(symbol: string): string {
  const clean = symbol.trim().toUpperCase();
  if (clean.includes("/")) return clean.replace("/", "-");
  if (clean.includes("-")) return clean;
  if (clean.endsWith("USDT") && clean.length > 4) {
    return `${clean.slice(0, -4)}-USDT`;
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

export async function fetchOrderBookSummary(
  symbol: string
): Promise<OrderBookSummaryDto | null> {
  const dash = toDash(symbol);
  const cached = orderBookCache.get(dash);
  if (cached !== undefined) {
    return cached;
  }

  // 1. KuCoin public order book (no Cloudflare geo-block)
  try {
    const res = await fetchWithTimeout(
      `https://api.kucoin.com/api/v1/market/orderbook/level2_20?symbol=${encodeURIComponent(dash)}`,
      { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
      6_000
    );
    if (res.ok) {
      const json = (await res.json()) as {
        data?: { bids?: Array<[string, string]>; asks?: Array<[string, string]> };
      };
      const bids = json.data?.bids ?? [];
      const asks = json.data?.asks ?? [];
      if (bids.length > 0 && asks.length > 0) {
        const result = summarizeBook(symbol, "KuCoin", bids, asks);
        orderBookCache.set(dash, result, ORDER_BOOK_CACHE_TTL_MS);
        return result;
      }
    }
  } catch {
    // fall through to OKX
  }

  // 2. OKX public order book
  try {
    const res = await fetchWithTimeout(
      `https://www.okx.com/api/v5/market/books?instId=${encodeURIComponent(dash)}&sz=20`,
      { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
      6_000
    );
    if (res.ok) {
      const json = (await res.json()) as {
        data?: Array<{
          bids?: Array<[string, string]>;
          asks?: Array<[string, string]>;
        }>;
      };
      const book = json.data?.[0];
      if (book?.bids?.length && book?.asks?.length) {
        const result = summarizeBook(symbol, "OKX", book.bids, book.asks);
        orderBookCache.set(dash, result, ORDER_BOOK_CACHE_TTL_MS);
        return result;
      }
    }
  } catch {
    // ignore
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

function summarizeBook(
  symbol: string,
  exchange: string,
  bids: Array<[string, string]>,
  asks: Array<[string, string]>
): OrderBookSummaryDto {
  const bestBid = Number(bids[0][0]);
  const bestAsk = Number(asks[0][0]);
  const spreadPercent =
    bestBid > 0 ? round(((bestAsk - bestBid) / bestBid) * 100, 4) : 0;

  const bidLevels: number[] = [];
  let bidVolUsd = 0;
  let topBidWall: { price: number; sizeUsd: number } | null = null;
  for (const [pStr, sStr] of bids) {
    const p = Number(pStr);
    const usd = p * Number(sStr);
    bidLevels.push(usd);
    bidVolUsd += usd;
    if (!topBidWall || usd > topBidWall.sizeUsd) {
      topBidWall = { price: round(p, 4), sizeUsd: Math.round(usd) };
    }
  }

  const askLevels: number[] = [];
  let askVolUsd = 0;
  let topAskWall: { price: number; sizeUsd: number } | null = null;
  for (const [pStr, sStr] of asks) {
    const p = Number(pStr);
    const usd = p * Number(sStr);
    askLevels.push(usd);
    askVolUsd += usd;
    if (!topAskWall || usd > topAskWall.sizeUsd) {
      topAskWall = { price: round(p, 4), sizeUsd: Math.round(usd) };
    }
  }

  const total = bidVolUsd + askVolUsd || 1;
  const bidRatioPercent = round((bidVolUsd / total) * 100, 1);

  // Anti-spoof filter: cap any single resting order level that exceeds 35% of its side's total visible book
  const bidCap = Math.max(1, bidVolUsd * 0.35);
  const askCap = Math.max(1, askVolUsd * 0.35);
  let spoofWallFiltered = false;
  const filteredBidVol = bidLevels.reduce((s, v) => {
    if (v > bidCap && bidLevels.length >= 5) {
      spoofWallFiltered = true;
      return s + bidCap;
    }
    return s + v;
  }, 0);
  const filteredAskVol = askLevels.reduce((s, v) => {
    if (v > askCap && askLevels.length >= 5) {
      spoofWallFiltered = true;
      return s + askCap;
    }
    return s + v;
  }, 0);
  const instantFilteredRatio =
    ((filteredBidVol || 1) / ((filteredBidVol + filteredAskVol) || 2)) * 100;

  // Smooth with rolling 15-minute memory buffer so 1-second flashes don't whipsaw imbalance
  const key = symbol.toUpperCase();
  const now = Date.now();
  const prev = (rollingBookHistory.get(key) ?? []).filter(
    (x) => now - x.ts <= 15 * 60 * 1000
  );
  prev.push({ ts: now, ratio: instantFilteredRatio });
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
    exchange,
    bestBid: round(bestBid, 4),
    bestAsk: round(bestAsk, 4),
    spreadPercent,
    bidVolumeUsd: Math.round(bidVolUsd),
    askVolumeUsd: Math.round(askVolUsd),
    bidRatioPercent,
    smoothedBidRatioPercent,
    spoofWallFiltered,
    dataQuality: "measured",
    imbalance,
    topBidWall,
    topAskWall,
  };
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
  const swapInst = `${dash}-SWAP`;

  try {
    const [fundRes, oiRes, tickerRes, oiHistRes, lsRatioRes] =
      await Promise.allSettled([
        fetchWithTimeout(
          `https://www.okx.com/api/v5/public/funding-rate?instId=${encodeURIComponent(swapInst)}`,
          { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
          6_000
        ),
        fetchWithTimeout(
          `https://www.okx.com/api/v5/public/open-interest?instType=SWAP&instId=${encodeURIComponent(swapInst)}`,
          { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
          6_000
        ),
        fetchWithTimeout(
          `https://www.okx.com/api/v5/market/ticker?instId=${encodeURIComponent(swapInst)}`,
          { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
          6_000
        ),
        fetchWithTimeout(
          `https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=${encodeURIComponent(baseCcy)}&period=1H`,
          { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
          6_000
        ),
        fetchWithTimeout(
          `https://www.okx.com/api/v5/rubik/stat/contracts/long-short-account-ratio?ccy=${encodeURIComponent(baseCcy)}&period=1H`,
          { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
          6_000
        ),
      ]);

    let fundingRatePercent: number | null = null;
    if (fundRes.status === "fulfilled" && fundRes.value.ok) {
      const fJson = (await fundRes.value.json()) as {
        data?: Array<{ fundingRate?: string }>;
      };
      const raw = Number(fJson.data?.[0]?.fundingRate);
      if (!Number.isNaN(raw)) fundingRatePercent = round(raw * 100, 4);
    }

    let markPrice: number | null = null;
    let priceChange24hPercent: number | null = null;
    if (tickerRes.status === "fulfilled" && tickerRes.value.ok) {
      const tJson = (await tickerRes.value.json()) as {
        data?: Array<{ last?: string; open24h?: string }>;
      };
      const p = Number(tJson.data?.[0]?.last);
      const o24 = Number(tJson.data?.[0]?.open24h);
      if (!Number.isNaN(p) && p > 0) {
        markPrice = round(p, 4);
        if (!Number.isNaN(o24) && o24 > 0) {
          priceChange24hPercent = round(((p - o24) / o24) * 100, 2);
        }
      }
    }

    let openInterestUsd: number | null = null;
    if (oiRes.status === "fulfilled" && oiRes.value.ok) {
      const oJson = (await oiRes.value.json()) as {
        data?: Array<{ oiUsd?: string; oiCcy?: string }>;
      };
      const usd = Number(oJson.data?.[0]?.oiUsd);
      if (!Number.isNaN(usd) && usd > 0) {
        openInterestUsd = Math.round(usd);
      } else {
        const ccy = Number(oJson.data?.[0]?.oiCcy);
        if (!Number.isNaN(ccy) && markPrice) {
          openInterestUsd = Math.round(ccy * markPrice);
        }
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
        // OKX rubik returns newest first: [ts, oiUsd, volUsd]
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

    if (
      fundingRatePercent !== null ||
      openInterestUsd !== null ||
      markPrice !== null
    ) {
      const result: DerivativesMetricsDto = {
        symbol,
        exchange: "OKX Perp",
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

export async function fetchSupportingMarketData(
  symbol: string,
  env?: Env
): Promise<SupportingMarketDataDto> {
  const [orderBook, derivatives, fearGreed, macro] = await Promise.all([
    fetchOrderBookSummary(symbol),
    fetchDerivativesMetrics(symbol),
    fetchFearAndGreedIndex(),
    fetchMacroAndOnChain(env),
  ]);

  return {
    symbol,
    updatedAt: new Date().toISOString(),
    orderBook,
    derivatives,
    fearGreed,
    macro,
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
  symbol: string
): Promise<LiquidationHeatmapDto> {
  const [book, deriv] = await Promise.all([
    fetchOrderBookSummary(symbol),
    fetchDerivativesMetrics(symbol),
  ]);
  const price = deriv?.markPrice ?? book?.bestBid ?? 0;
  return buildLiquidationHeatmap(
    symbol,
    price,
    deriv?.openInterestUsd ?? null,
    deriv?.fundingRatePercent ?? null
  );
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
