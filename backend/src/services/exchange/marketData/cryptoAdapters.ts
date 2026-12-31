import { createSupabaseAdminClient } from "../../../db/supabase";
import { TtlCache } from "../../../lib/ttlCache";
import type {
  CandleDto,
  MarketCategory,
  SymbolInfoDto,
  Timeframe,
} from "../../../schemas/market";
import type { Env } from "../../../types/env";


import {
  BINANCE_FUTURES_ENDPOINTS,
  BINANCE_SPOT_ENDPOINTS,
  BROWSER_USER_AGENT,
  extractCryptoBase,
  fetchJsonWithFallback,
  isHostBlocked,
  isUsdQuotedCryptoSymbol,
  markHostBlocked,
  toBinanceSymbol,
  toDashSymbol,
} from "./catalogs";
import { fetchYahooCandles } from "./yahooAdapter";
type BinanceKline = [
  number,
  string,
  string,
  string,
  string,
  string,
  number,
];

function mapTimeframeToKucoin(tf: Timeframe): {
  type: string;
  seconds: number;
} {
  switch (tf) {
    case "1m":
      return { type: "1min", seconds: 60 };
    case "3m":
      return { type: "3min", seconds: 180 };
    case "5m":
      return { type: "5min", seconds: 300 };
    case "15m":
      return { type: "15min", seconds: 900 };
    case "30m":
      return { type: "30min", seconds: 1800 };
    case "1h":
      return { type: "1hour", seconds: 3600 };
    case "2h":
      return { type: "2hour", seconds: 7200 };
    case "4h":
      return { type: "4hour", seconds: 14400 };
    case "6h":
      return { type: "6hour", seconds: 21600 };
    case "8h":
      return { type: "8hour", seconds: 28800 };
    case "12h":
      return { type: "12hour", seconds: 43200 };
    case "1d":
      return { type: "1day", seconds: 86400 };
    case "3d":
      return { type: "1day", seconds: 86400 };
    case "1w":
      return { type: "1week", seconds: 604800 };
    case "1M":
    case "3M":
    case "6M":
    case "12M":
      return { type: "1month", seconds: 2592000 };
  }
}

interface KucoinCandlesResponse {
  code?: string;
  data?: Array<[string, string, string, string, string, string, string]>;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchKucoinCandles(
  symbol: string,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const kucoinSym = toDashSymbol(symbol);
  const { type, seconds } = mapTimeframeToKucoin(timeframe);
  const endAt = endTime ?? Math.floor(Date.now() / 1000);
  const startAt = Math.max(0, endAt - seconds * Math.min(limit, 1500));
  const path = `/api/v1/market/candles?symbol=${encodeURIComponent(kucoinSym)}&type=${encodeURIComponent(type)}&startAt=${startAt}&endAt=${endAt}`;

  let res: KucoinCandlesResponse | null = null;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const candidate = await fetchJsonWithFallback<KucoinCandlesResponse>(
        ["https://api.kucoin.com"],
        path
      );
      if (candidate.code === "429000" && attempt === 1) {
        await sleepMs(350);
        continue;
      }
      res = candidate;
      break;
    } catch (err) {
      if (
        attempt === 1 &&
        err instanceof Error &&
        err.message.includes("HTTP 429")
      ) {
        await sleepMs(350);
        continue;
      }
      throw err;
    }
  }

  const rows = res?.data ?? [];
  if (rows.length === 0) {
    throw new Error(`KuCoin returned no candles (code=${res?.code ?? "none"})`);
  }

  // KuCoin returns newest-first: [timeSec, open, close, high, low, volume, turnover]
  return rows
    .map((k) => {
      const t = Number(k[0]);
      return {
        timestamp: new Date(t * 1000).toISOString(),
        time: t,
        open: k[1],
        high: k[3],
        low: k[4],
        close: k[2],
        volume: k[5],
      };
    })
    .sort((a, b) => a.time - b.time)
    .slice(-limit);
}

function mapTimeframeToGate(tf: Timeframe): string {
  switch (tf) {
    case "1m":
      return "1m";
    case "3m":
    case "5m":
      return "5m";
    case "15m":
      return "15m";
    case "30m":
      return "30m";
    case "1h":
    case "2h":
      return "1h";
    case "4h":
    case "6h":
      return "4h";
    case "8h":
    case "12h":
      return "8h";
    case "1d":
    case "3d":
      return "1d";
    case "1w":
      return "7d";
    case "1M":
    case "3M":
    case "6M":
    case "12M":
      return "30d";
  }
}

export async function fetchGateCandles(
  symbol: string,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const pair = toDashSymbol(symbol).replace("-", "_");
  const interval = mapTimeframeToGate(timeframe);
  const gateLimit = Math.min(limit, 1000);
  const toParam = endTime ? `&to=${endTime}` : "";

  // Gate.io returns oldest-first: [timeSec, quoteVol, close, high, low, open, baseVol, isClosed]
  const rows = await fetchJsonWithFallback<
    Array<[string, string, string, string, string, string, string?, string?]>
  >(
    ["https://api.gateio.ws"],
    `/api/v4/spot/candlesticks?currency_pair=${encodeURIComponent(pair)}&interval=${encodeURIComponent(interval)}&limit=${gateLimit}${toParam}`
  );

  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("Gate.io returned no candles");
  }

  return rows
    .map((k) => {
      const t = Number(k[0]);
      return {
        timestamp: new Date(t * 1000).toISOString(),
        time: t,
        open: k[5],
        high: k[3],
        low: k[4],
        close: k[2],
        volume: k[6] ?? k[1],
      };
    })
    .sort((a, b) => a.time - b.time)
    .slice(-limit);
}

function mapTimeframeToMexc(tf: Timeframe): string {
  switch (tf) {
    case "1m":
      return "1m";
    case "3m":
    case "5m":
      return "5m";
    case "15m":
      return "15m";
    case "30m":
      return "30m";
    case "1h":
    case "2h":
      return "60m";
    case "4h":
    case "6h":
    case "8h":
    case "12h":
      return "4h";
    case "1d":
    case "3d":
      return "1d";
    case "1w":
      return "1W";
    case "1M":
    case "3M":
    case "6M":
    case "12M":
      return "1M";
  }
}

export async function fetchMexcCandles(
  symbol: string,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const mexcSym = toBinanceSymbol(symbol);
  const interval = mapTimeframeToMexc(timeframe);
  const mexcLimit = Math.min(limit, 1000);
  const endParam = endTime ? `&endTime=${endTime * 1000}` : "";

  const raw = await fetchJsonWithFallback<BinanceKline[]>(
    ["https://api.mexc.com"],
    `/api/v3/klines?symbol=${encodeURIComponent(mexcSym)}&interval=${encodeURIComponent(interval)}&limit=${mexcLimit}${endParam}`
  );
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("MEXC returned no candles");
  }
  return raw
    .map((k) => {
      const openTimeMs = Number(k[0]);
      return {
        timestamp: new Date(openTimeMs).toISOString(),
        time: Math.floor(openTimeMs / 1000),
        open: k[1],
        high: k[2],
        low: k[3],
        close: k[4],
        volume: k[5],
      };
    })
    .sort((a, b) => a.time - b.time)
    .slice(-limit);
}

function mapTimeframeToKraken(tf: Timeframe): number {
  switch (tf) {
    case "1m":
      return 1;
    case "3m":
    case "5m":
      return 5;
    case "15m":
      return 15;
    case "30m":
      return 30;
    case "1h":
    case "2h":
      return 60;
    case "4h":
    case "6h":
    case "8h":
    case "12h":
      return 240;
    case "1d":
    case "3d":
      return 1440;
    case "1w":
      return 10080;
    case "1M":
    case "3M":
    case "6M":
    case "12M":
      return 21600;
  }
}

export async function fetchKrakenCandles(
  symbol: string,
  timeframe: Timeframe,
  limit: number
): Promise<CandleDto[]> {
  const flat = toBinanceSymbol(symbol);
  const interval = mapTimeframeToKraken(timeframe);

  const res = await fetchJsonWithFallback<{
    error?: string[];
    result?: Record<string, unknown>;
  }>(
    ["https://api.kraken.com"],
    `/0/public/OHLC?pair=${encodeURIComponent(flat)}&interval=${interval}`
  );

  if (Array.isArray(res.error) && res.error.length > 0) {
    throw new Error(`Kraken error: ${res.error[0]}`);
  }
  const resultObj = res.result ?? {};
  const pairKey = Object.keys(resultObj).find((k) => k !== "last");
  const rows = pairKey
    ? (resultObj[pairKey] as Array<
        [number, string, string, string, string, string, string, number]
      >)
    : [];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error("Kraken returned no candles");
  }

  return rows
    .map((k) => {
      const t = Number(k[0]);
      return {
        timestamp: new Date(t * 1000).toISOString(),
        time: t,
        open: String(k[1]),
        high: String(k[2]),
        low: String(k[3]),
        close: String(k[4]),
        volume: String(k[6]),
      };
    })
    .sort((a, b) => a.time - b.time)
    .slice(-limit);
}

function mapTimeframeToOkx(tf: Timeframe): string {
  switch (tf) {
    case "1m":
      return "1m";
    case "3m":
      return "3m";
    case "5m":
      return "5m";
    case "15m":
      return "15m";
    case "30m":
      return "30m";
    case "1h":
      return "1H";
    case "2h":
      return "2H";
    case "4h":
      return "4H";
    case "6h":
      return "6Hutc";
    case "8h":
      return "6Hutc";
    case "12h":
      return "12Hutc";
    case "1d":
      return "1Dutc";
    case "3d":
      return "3Dutc";
    case "1w":
      return "1Wutc";
    case "1M":
    case "3M":
    case "6M":
    case "12M":
      return "1Mutc";
  }
}

interface OkxCandlesResponse {
  code?: string;
  data?: Array<[string, string, string, string, string, string]>;
}

export async function fetchOkxCandles(
  symbol: string,
  market: "spot" | "futures" | "margin",
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const baseInst = toDashSymbol(symbol);
  const instId = market === "futures" ? `${baseInst}-SWAP` : baseInst;
  const bar = mapTimeframeToOkx(timeframe);
  const afterParam = endTime ? `&after=${endTime * 1000}` : "";
  const okxLimit = Math.min(limit, 300);

  const res = await fetchJsonWithFallback<OkxCandlesResponse>(
    ["https://www.okx.com"],
    `/api/v5/market/candles?instId=${encodeURIComponent(instId)}&bar=${encodeURIComponent(bar)}&limit=${okxLimit}${afterParam}`
  );

  const rows = res.data ?? [];
  if (rows.length === 0) {
    throw new Error("OKX returned no candles");
  }

  // OKX returns newest-first: [tsMs, open, high, low, close, vol]
  return rows
    .map((k) => {
      const ms = Number(k[0]);
      return {
        timestamp: new Date(ms).toISOString(),
        time: Math.floor(ms / 1000),
        open: k[1],
        high: k[2],
        low: k[3],
        close: k[4],
        volume: k[5],
      };
    })
    .sort((a, b) => a.time - b.time);
}

export async function fetchBinanceCandles(
  symbol: string,
  market: "spot" | "futures" | "margin",
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const binanceSymbol = toBinanceSymbol(symbol);
  const endpoints =
    market === "futures" ? BINANCE_FUTURES_ENDPOINTS : BINANCE_SPOT_ENDPOINTS;
  const apiPrefix = market === "futures" ? "/fapi/v1/klines" : "/api/v3/klines";
  const endParam = endTime ? `&endTime=${endTime * 1000}` : "";

  const raw = await fetchJsonWithFallback<BinanceKline[]>(
    endpoints,
    `${apiPrefix}?symbol=${encodeURIComponent(binanceSymbol)}&interval=${encodeURIComponent(timeframe)}&limit=${limit}${endParam}`
  );
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new Error("Binance returned no candles");
  }
  const mapped = raw.map((k) => {
    const openTimeMs = Number(k[0]);
    return {
      timestamp: new Date(openTimeMs).toISOString(),
      time: Math.floor(openTimeMs / 1000),
      open: k[1],
      high: k[2],
      low: k[3],
      close: k[4],
      volume: k[5],
    };
  });
  const tail = mapped.slice(-3);
  const isDeadFeed =
    tail.length >= 3 &&
    tail.every(
      (c) =>
        Number(c.volume) === 0 &&
        c.open === c.high &&
        c.high === c.low &&
        c.low === c.close
    );
  if (isDeadFeed) {
    throw new Error(`Binance returned flat zero-volume tail for ${symbol}`);
  }
  return mapped;
}

export type CryptoProviderKey =
  | "usd_index"
  | "binance"
  | "okx"
  | "bybit"
  | "coinbase"
  | "kucoin"
  | "gateio"
  | "mexc"
  | "kraken";

export const COINBASE_USD_BASES = new Set([
  "BTC",
  "ETH",
  "SOL",
  "XRP",
  "ADA",
  "DOGE",
  "AVAX",
  "LINK",
  "LTC",
  "DOT",
  "SUI",
  "ARB",
  "OP",
  "ATOM",
  "NEAR",
  "UNI",
  "AAVE",
  "BCH",
  "SHIB",
  "PEPE",
  "APT",
  "FIL",
  "HBAR",
  "XLM",
  "INJ",
  "SEI",
  "TIA",
  "RENDER",
  "FET",
  "ONDO",
]);

export function normalizeCryptoExchangeId(
  raw?: string | null
): CryptoProviderKey | null {
  const clean = (raw ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
  if (
    clean === "usdindex" ||
    clean === "cryptousdindex" ||
    clean === "usd" ||
    clean === "index" ||
    clean === "cccagg"
  ) {
    return "usd_index";
  }
  if (clean === "coinbase" || clean === "coinbasepro") return "coinbase";
  if (clean === "bybit") return "bybit";
  if (clean === "kucoin") return "kucoin";
  if (clean === "gateio" || clean === "gate") return "gateio";
  if (clean === "mexc") return "mexc";
  if (clean === "kraken") return "kraken";
  if (clean === "okx") return "okx";
  if (clean === "binance") return "binance";
  return null;
}

function mapTimeframeToBybit(tf: Timeframe): {
  interval: string;
  needsResample: boolean;
} {
  switch (tf) {
    case "1m": return { interval: "1", needsResample: false };
    case "3m": return { interval: "3", needsResample: false };
    case "5m": return { interval: "5", needsResample: false };
    case "15m": return { interval: "15", needsResample: false };
    case "30m": return { interval: "30", needsResample: false };
    case "1h": return { interval: "60", needsResample: false };
    case "2h": return { interval: "120", needsResample: false };
    case "4h": return { interval: "240", needsResample: false };
    case "6h": return { interval: "360", needsResample: false };
    case "8h": return { interval: "240", needsResample: true };
    case "12h": return { interval: "720", needsResample: false };
    case "1d": return { interval: "D", needsResample: false };
    case "3d": return { interval: "D", needsResample: true };
    case "1w": return { interval: "W", needsResample: false };
    case "1M":
    case "3M":
    case "6M":
    case "12M":
      return { interval: "M", needsResample: tf !== "1M" };
  }
}

export async function fetchBybitCandles(
  symbol: string,
  market: "spot" | "futures" | "margin",
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const flat = toBinanceSymbol(symbol);
  const category = market === "futures" ? "linear" : "spot";
  const { interval, needsResample } = mapTimeframeToBybit(timeframe);
  const reqLimit = Math.min(needsResample ? limit * 3 : limit, 1000);
  const endParam = endTime ? `&end=${endTime * 1000}` : "";

  const res = await fetchJsonWithFallback<{
    retCode?: number;
    retMsg?: string;
    result?: {
      list?: Array<[string, string, string, string, string, string, string]>;
    };
  }>(
    ["https://api.bybit.com"],
    `/v5/market/kline?category=${category}&symbol=${encodeURIComponent(flat)}&interval=${interval}&limit=${reqLimit}${endParam}`,
    4500
  );

  const rows = res.result?.list ?? [];
  if (res.retCode !== 0 || !Array.isArray(rows) || rows.length === 0) {
    throw new Error(res.retMsg || `Bybit returned no candles for ${flat}`);
  }

  // Bybit returns descending: [startTimeMs, open, high, low, close, volume, turnover]
  let mapped: CandleDto[] = rows
    .map((k) => {
      const t = Math.floor(Number(k[0]) / 1000);
      return {
        timestamp: new Date(t * 1000).toISOString(),
        time: t,
        open: k[1],
        high: k[2],
        low: k[3],
        close: k[4],
        volume: k[5],
      };
    })
    .sort((a, b) => a.time - b.time);

  const calMonths = monthsForMultiMonthTf(timeframe);
  if (calMonths && calMonths > 1) {
    mapped = resampleCalendarMonths(mapped, calMonths);
  } else if (timeframe === "8h") {
    mapped = resampleCandles(mapped, 8 * 3600);
  } else if (timeframe === "3d") {
    mapped = resampleCandles(mapped, 3 * 86400);
  }

  return mapped.slice(-limit);
}

let usdtUsdCache: { expiresAt: number; rate: number } | null = null;
const USDT_USD_CACHE_TTL_MS = 60_000;

async function getLiveUsdtUsdRate(): Promise<number> {
  if (usdtUsdCache && Date.now() < usdtUsdCache.expiresAt) {
    return usdtUsdCache.rate;
  }
  try {
    const res = await fetchJsonWithFallback<{
      result?: Record<string, { c?: [string, string] }>;
    }>(["https://api.kraken.com"], "/0/public/Ticker?pair=USDTUSD", 3000);
    const key = Object.keys(res.result ?? {})[0];
    const rate = key ? Number(res.result?.[key]?.c?.[0]) : NaN;
    if (Number.isFinite(rate) && rate >= 0.97 && rate <= 1.03) {
      usdtUsdCache = { expiresAt: Date.now() + USDT_USD_CACHE_TTL_MS, rate };
      return rate;
    }
  } catch {
    // Fallback cleanly to 1.0 parity
  }
  usdtUsdCache = { expiresAt: Date.now() + USDT_USD_CACHE_TTL_MS, rate: 1.0 };
  return 1.0;
}

function scaleCandlesByRate(candles: CandleDto[], rate: number): CandleDto[] {
  if (rate === 1 || !Number.isFinite(rate)) return candles;
  return candles.map((c) => ({
    ...c,
    open: String(Number(c.open) * rate),
    high: String(Number(c.high) * rate),
    low: String(Number(c.low) * rate),
    close: String(Number(c.close) * rate),
  }));
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Builds a single-exchange-wick-resistant composite OHLCV series by taking the
 * timestamp-aligned median Open / High / Low / Close across responding venues.
 */
export function buildMedianCompositeCandles(
  feeds: CandleDto[][],
  limit: number
): CandleDto[] {
  const validFeeds = feeds.filter((f) => f.length > 0);
  if (validFeeds.length === 0) return [];
  if (validFeeds.length === 1) return validFeeds[0].slice(-limit);

  const byTime = new Map<number, CandleDto[]>();
  for (const feed of validFeeds) {
    for (const c of feed) {
      const arr = byTime.get(c.time);
      if (arr) arr.push(c);
      else byTime.set(c.time, [c]);
    }
  }

  return Array.from(byTime.entries())
    .sort((a, b) => a[0] - b[0])
    .slice(-limit)
    .map(([t, group]) => {
      const open = median(group.map((g) => Number(g.open)));
      const close = median(group.map((g) => Number(g.close)));
      const high = Math.max(
        median(group.map((g) => Number(g.high))),
        open,
        close
      );
      const low = Math.min(
        median(group.map((g) => Number(g.low))),
        open,
        close
      );
      const volume = median(group.map((g) => Number(g.volume) || 0));
      return {
        timestamp: new Date(t * 1000).toISOString(),
        time: t,
        open: String(open),
        high: String(high),
        low: String(low),
        close: String(close),
        volume: String(volume),
      };
    });
}

function tfToSeconds(tf: Timeframe): number {
  switch (tf) {
    case "1m": return 60;
    case "3m": return 180;
    case "5m": return 300;
    case "15m": return 900;
    case "30m": return 1800;
    case "1h": return 3600;
    case "2h": return 7200;
    case "4h": return 14400;
    case "6h": return 21600;
    case "8h": return 28800;
    case "12h": return 43200;
    case "1d": return 86400;
    case "3d": return 259200;
    case "1w": return 604800;
    case "1M": return 2592000;
    case "3M": return 7776000;
    case "6M": return 15552000;
    case "12M": return 31536000;
  }
}

function monthsForMultiMonthTf(tf: Timeframe): 1 | 3 | 6 | 12 | null {
  if (tf === "1M") return 1;
  if (tf === "3M") return 3;
  if (tf === "6M") return 6;
  if (tf === "12M") return 12;
  return null;
}

/**
 * Aggregates daily or monthly candles into exact UTC calendar month buckets:
 * 1M (monthly), 3M (Q1–Q4 quarters), 6M (H1–H2 half-years), 12M (yearly).
 */
export function resampleCalendarMonths(
  candles: CandleDto[],
  monthsPerBar: 1 | 3 | 6 | 12
): CandleDto[] {
  if (candles.length === 0) return candles;
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const buckets = new Map<number, CandleDto[]>();
  for (const c of sorted) {
    const d = new Date(c.time * 1000);
    const bucketMonth = Math.floor(d.getUTCMonth() / monthsPerBar) * monthsPerBar;
    const bucketTime = Math.floor(Date.UTC(d.getUTCFullYear(), bucketMonth, 1) / 1000);
    const arr = buckets.get(bucketTime);
    if (arr) arr.push(c);
    else buckets.set(bucketTime, [c]);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([bucketTime, group]) => {
      const open = group[0].open;
      const close = group[group.length - 1].close;
      let high = Number(group[0].high);
      let low = Number(group[0].low);
      let volume = 0;
      for (const item of group) {
        const ih = Number(item.high);
        const il = Number(item.low);
        if (ih > high) high = ih;
        if (il < low) low = il;
        volume += Number(item.volume) || 0;
      }
      return {
        timestamp: new Date(bucketTime * 1000).toISOString(),
        time: bucketTime,
        open,
        high: String(high),
        low: String(low),
        close,
        volume: String(volume),
      };
    });
}

export function resampleCandles(
  candles: CandleDto[],
  targetTfSec: number
): CandleDto[] {
  if (candles.length === 0 || targetTfSec <= 0) return candles;
  const sorted = [...candles].sort((a, b) => a.time - b.time);
  const buckets = new Map<number, CandleDto[]>();
  for (const c of sorted) {
    const bucket = Math.floor(c.time / targetTfSec) * targetTfSec;
    const arr = buckets.get(bucket);
    if (arr) arr.push(c);
    else buckets.set(bucket, [c]);
  }
  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([bucketTime, group]) => {
      const open = group[0].open;
      const close = group[group.length - 1].close;
      let high = Number(group[0].high);
      let low = Number(group[0].low);
      let volume = 0;
      for (const item of group) {
        const ih = Number(item.high);
        const il = Number(item.low);
        if (ih > high) high = ih;
        if (il < low) low = il;
        volume += Number(item.volume) || 0;
      }
      return {
        timestamp: new Date(bucketTime * 1000).toISOString(),
        time: bucketTime,
        open,
        high: String(high),
        low: String(low),
        close,
        volume: String(volume),
      };
    });
}

function mapTimeframeToCryptoCompare(tf: Timeframe): {
  endpoint: "histominute" | "histohour" | "histoday";
  aggregate: number;
} {
  switch (tf) {
    case "1m": return { endpoint: "histominute", aggregate: 1 };
    case "3m": return { endpoint: "histominute", aggregate: 3 };
    case "5m": return { endpoint: "histominute", aggregate: 5 };
    case "15m": return { endpoint: "histominute", aggregate: 15 };
    case "30m": return { endpoint: "histominute", aggregate: 30 };
    case "1h": return { endpoint: "histohour", aggregate: 1 };
    case "2h": return { endpoint: "histohour", aggregate: 2 };
    case "4h": return { endpoint: "histohour", aggregate: 4 };
    case "6h": return { endpoint: "histohour", aggregate: 6 };
    case "8h": return { endpoint: "histohour", aggregate: 8 };
    case "12h": return { endpoint: "histohour", aggregate: 12 };
    case "1d": return { endpoint: "histoday", aggregate: 1 };
    case "3d": return { endpoint: "histoday", aggregate: 3 };
    case "1w": return { endpoint: "histoday", aggregate: 7 };
    case "1M": return { endpoint: "histoday", aggregate: 1 };
    case "3M": return { endpoint: "histoday", aggregate: 1 };
    case "6M": return { endpoint: "histoday", aggregate: 1 };
    case "12M": return { endpoint: "histoday", aggregate: 1 };
  }
}

async function fetchCryptoCompareUsdIndexCandles(
  base: string,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const { endpoint, aggregate } = mapTimeframeToCryptoCompare(timeframe);
  const useAllData =
    endpoint === "histoday" &&
    (timeframe === "1d" ||
      timeframe === "3d" ||
      timeframe === "1w" ||
      timeframe === "1M" ||
      timeframe === "3M" ||
      timeframe === "6M" ||
      timeframe === "12M");
  const reqLimit = Math.min(Math.max(limit, 10), 2000);
  const query = useAllData
    ? `fsym=${encodeURIComponent(base)}&tsym=USD&e=CCCAGG&allData=true`
    : `fsym=${encodeURIComponent(base)}&tsym=USD&e=CCCAGG&limit=${reqLimit}&aggregate=${aggregate}${endTime ? `&toTs=${Math.floor(endTime)}` : ""}`;
  const path = `/data/v2/${endpoint}?${query}`;
  const res = await fetchJsonWithFallback<{
    Response?: string;
    Message?: string;
    Data?: {
      Data?: Array<{
        time: number;
        open: number;
        high: number;
        low: number;
        close: number;
        volumefrom?: number;
        volumeto?: number;
      }>;
    };
  }>(["https://min-api.cryptocompare.com"], path, 4500);

  const rows = res.Data?.Data ?? [];
  if (res.Response === "Error" || !Array.isArray(rows) || rows.length === 0) {
    throw new Error(res.Message || `CCCAGG returned no USD candles for ${base}`);
  }
  let mapped: CandleDto[] = rows
    .filter((k) => Number(k.close) > 0)
    .map((k) => {
      const close = Number(k.close);
      const open = Number(k.open) > 0 ? Number(k.open) : close;
      const high = Math.max(Number(k.high) > 0 ? Number(k.high) : close, open, close);
      const low = Math.min(Number(k.low) > 0 ? Number(k.low) : close, open, close);
      return {
        timestamp: new Date(Number(k.time) * 1000).toISOString(),
        time: Number(k.time),
        open: String(open),
        high: String(high),
        low: String(low),
        close: String(close),
        volume: String(k.volumefrom ?? 0),
      };
    })
    .sort((a, b) => a.time - b.time);

  if (endTime) {
    mapped = mapped.filter((c) => c.time <= endTime);
  }
  if (useAllData) {
    const calMonths = monthsForMultiMonthTf(timeframe);
    if (calMonths) {
      mapped = resampleCalendarMonths(mapped, calMonths);
    } else if (timeframe === "3d") {
      mapped = resampleCandles(mapped, 3 * 86400);
    } else if (timeframe === "1w") {
      mapped = resampleCandles(mapped, 7 * 86400);
    }
  }
  mapped = mapped.slice(-limit);

  if (mapped.length === 0) {
    throw new Error(`CCCAGG returned empty USD candles for ${base}`);
  }
  const tail = mapped.slice(-5);
  const isFlat =
    tail.length >= 5 &&
    tail.every(
      (c) =>
        Number(c.volume) === 0 &&
        c.open === c.high &&
        c.high === c.low &&
        c.low === c.close
    );
  if (isFlat) {
    throw new Error(`CCCAGG returned flat zero-volume tail for ${base}/USD`);
  }
  return mapped;
}

function mapTimeframeToCoinbase(tf: Timeframe): {
  granularity: number;
  targetSec: number;
} {
  const targetSec = tfToSeconds(tf);
  switch (tf) {
    case "1m":
    case "3m":
      return { granularity: 60, targetSec };
    case "5m":
      return { granularity: 300, targetSec };
    case "15m":
    case "30m":
      return { granularity: 900, targetSec };
    case "1h":
    case "2h":
    case "4h":
      return { granularity: 3600, targetSec };
    case "6h":
    case "8h":
    case "12h":
      return { granularity: 21600, targetSec };
    case "1d":
    case "3d":
    case "1w":
    case "1M":
    case "3M":
    case "6M":
    case "12M":
      return { granularity: 86400, targetSec };
  }
}

async function fetchCoinbaseUsdCandles(
  base: string,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const { granularity, targetSec } = mapTimeframeToCoinbase(timeframe);
  const factor = Math.max(1, Math.round(targetSec / granularity));
  const rawNeeded = Math.min(300, Math.max(limit * factor, limit));
  let query = `granularity=${granularity}`;
  if (endTime) {
    const startSec = Math.max(0, Math.floor(endTime) - rawNeeded * granularity);
    query += `&start=${encodeURIComponent(new Date(startSec * 1000).toISOString())}&end=${encodeURIComponent(new Date(Math.floor(endTime) * 1000).toISOString())}`;
  }

  const rows = await fetchJsonWithFallback<
    Array<[number, number, number, number, number, number]>
  >(
    ["https://api.exchange.coinbase.com"],
    `/products/${encodeURIComponent(`${base}-USD`)}/candles?${query}`
  );
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new Error(`Coinbase returned no USD candles for ${base}-USD`);
  }
  const mapped: CandleDto[] = rows
    .map((k) => {
      const t = Number(k[0]);
      // Coinbase format: [time, low, high, open, close, volume]
      return {
        timestamp: new Date(t * 1000).toISOString(),
        time: t,
        open: String(k[3]),
        high: String(k[2]),
        low: String(k[1]),
        close: String(k[4]),
        volume: String(k[5]),
      };
    })
    .sort((a, b) => a.time - b.time);

  const calMonths = monthsForMultiMonthTf(timeframe);
  const output = calMonths
    ? resampleCalendarMonths(mapped, calMonths)
    : factor > 1
      ? resampleCandles(mapped, targetSec)
      : mapped;
  return output.slice(-limit);
}

const USD_DAILY_HISTORY_TTL_MS = 10 * 60 * 1000;
const usdDailyHistoryCache = new TtlCache<string, CandleDto[]>(60);

function isMacroTimeframe(tf: Timeframe): boolean {
  return (
    tf === "1d" ||
    tf === "3d" ||
    tf === "1w" ||
    tf === "1M" ||
    tf === "3M" ||
    tf === "6M" ||
    tf === "12M"
  );
}

async function fetchBitstampFullDailyUsd(base: string): Promise<CandleDto[]> {
  const pair = `${base.toLowerCase()}usd`;
  const nowSec = Math.floor(Date.now() / 1000);
  const pageSpan = 1000 * 86400;
  // Fetch up to 6 parallel 1,000-day pages (~16.4 years, back to BTC/USD Aug 2011 inception)
  const pageEnds = Array.from({ length: 6 }, (_, i) => nowSec - i * pageSpan);
  const settled = await Promise.allSettled(
    pageEnds.map((endSec) =>
      fetchJsonWithFallback<{
        data?: {
          ohlc?: Array<{
            timestamp: string;
            open: string;
            high: string;
            low: string;
            close: string;
            volume: string;
          }>;
        };
      }>(
        ["https://www.bitstamp.net"],
        `/api/v2/ohlc/${encodeURIComponent(pair)}/?step=86400&limit=1000&end=${endSec}`,
        4500
      )
    )
  );

  const byTime = new Map<number, CandleDto>();
  for (const res of settled) {
    if (res.status !== "fulfilled") continue;
    const rows = res.value.data?.ohlc ?? [];
    for (const r of rows) {
      const t = Number(r.timestamp);
      const c = Number(r.close);
      if (!Number.isFinite(t) || !Number.isFinite(c) || c <= 0) continue;
      if (!byTime.has(t)) {
        byTime.set(t, {
          timestamp: new Date(t * 1000).toISOString(),
          time: t,
          open: r.open,
          high: r.high,
          low: r.low,
          close: r.close,
          volume: r.volume,
        });
      }
    }
  }
  const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  if (sorted.length === 0) {
    throw new Error(`Bitstamp returned no daily USD candles for ${pair}`);
  }
  return sorted;
}

async function fetchFullCryptoUsdDailyHistory(base: string): Promise<CandleDto[]> {
  const cached = usdDailyHistoryCache.get(base);
  if (cached && cached.length > 0) {
    return cached;
  }

  const krakenBase = base === "BTC" ? "XBT" : base === "DOGE" ? "XDG" : base;
  const attempts: Array<{ name: string; run: () => Promise<CandleDto[]> }> = [
    {
      name: "cccagg_all_daily_usd",
      run: () => fetchCryptoCompareUsdIndexCandles(base, "1d", 10000),
    },
    {
      name: "bitstamp_all_daily_usd",
      run: () => fetchBitstampFullDailyUsd(base),
    },
    {
      name: "yahoo_max_daily_usd",
      run: () => fetchYahooCandles(`${base}-USD`, "spot", "1d", 10000),
    },
    {
      name: "kraken_daily_usd",
      run: () => fetchKrakenCandles(`${krakenBase}/USD`, "1d", 1000),
    },
  ];

  let lastErr: unknown = null;
  for (const attempt of attempts) {
    try {
      const candles = await attempt.run();
      if (candles.length > 0) {
        usdDailyHistoryCache.set(base, candles, USD_DAILY_HISTORY_TTL_MS);
        return candles;
      }
    } catch (err) {
      lastErr = err;
      console.warn(`${attempt.name} failed, trying next full-history USD source:`, err);
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Unable to fetch full USD history for ${base}/USD`);
}

async function fetchMultiVenueUsdComposite(
  base: string,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const usdtSymbol = `${base}/USDT`;
  const usdtUsdRate = await getLiveUsdtUsdRate();

  const tasks: Array<Promise<CandleDto[]>> = [
    fetchOkxCandles(usdtSymbol, "spot", timeframe, limit, endTime).then((c) =>
      scaleCandlesByRate(c, usdtUsdRate)
    ),
    fetchBybitCandles(usdtSymbol, "spot", timeframe, limit, endTime).then((c) =>
      scaleCandlesByRate(c, usdtUsdRate)
    ),
    fetchKucoinCandles(usdtSymbol, timeframe, limit, endTime).then((c) =>
      scaleCandlesByRate(c, usdtUsdRate)
    ),
    fetchBinanceCandles(usdtSymbol, "spot", timeframe, limit, endTime).then((c) =>
      scaleCandlesByRate(c, usdtUsdRate)
    ),
  ];
  if (COINBASE_USD_BASES.has(base)) {
    tasks.push(fetchCoinbaseUsdCandles(base, timeframe, limit, endTime));
  }

  const settled = await Promise.allSettled(tasks);
  const feeds = settled
    .filter(
      (r): r is PromiseFulfilledResult<CandleDto[]> =>
        r.status === "fulfilled" && r.value.length >= Math.min(10, limit)
    )
    .map((r) => r.value);

  if (feeds.length === 0) {
    throw new Error(`No live venues returned composite candles for ${base}/USD`);
  }
  return buildMedianCompositeCandles(feeds, limit);
}

/**
 * Multi-source Crypto USD Index candle feed.
 * - For intraday timeframes (`1m`–`12h`): computes the real-time timestamp-aligned MEDIAN OHLCV
 *   across OKX, Bybit, KuCoin, Binance (when available), and Coinbase USD (when listed),
 *   normalized to exact USD via live USDT/USD parity. Eliminates single-exchange wicks & lag.
 * - For daily+ timeframes (`1d`–`12M`): uses cached full daily history (CCCAGG allData back to
 *   July 2010 -> Bitstamp 6 parallel pages back to Aug 2011 -> Yahoo max -> Kraken), stitches
 *   the latest 10 live composite daily bars on top, and resamples to exact UTC calendar boundaries.
 */
export async function fetchCryptoUsdIndexCandles(
  symbol: string,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const base = extractCryptoBase(symbol);

  if (isMacroTimeframe(timeframe)) {
    let daily = await fetchFullCryptoUsdDailyHistory(base);
    if (!endTime) {
      try {
        const liveTail = await fetchMultiVenueUsdComposite(base, "1d", 10);
        if (liveTail.length > 0) {
          const map = new Map<number, CandleDto>();
          for (const c of daily) map.set(c.time, c);
          for (const c of liveTail) map.set(c.time, c);
          daily = Array.from(map.values()).sort((a, b) => a.time - b.time);
        }
      } catch {
        // Keep full historical daily bars cleanly
      }
    } else {
      daily = daily.filter((c) => c.time <= endTime);
    }
    const calMonths = monthsForMultiMonthTf(timeframe);
    let output: CandleDto[] = daily;
    if (calMonths) {
      output = resampleCalendarMonths(daily, calMonths);
    } else if (timeframe === "3d") {
      output = resampleCandles(daily, 3 * 86400);
    } else if (timeframe === "1w") {
      output = resampleCandles(daily, 7 * 86400);
    }
    return output.slice(-limit);
  }

  // Intraday: real-time multi-venue median composite first (matches TradingView CRYPTO: composite)
  try {
    const composite = await fetchMultiVenueUsdComposite(base, timeframe, limit, endTime);
    if (composite.length > 0) return composite;
  } catch (err) {
    console.warn(`multi_venue_usd composite failed for ${base}/USD, falling back:`, err);
  }

  const krakenBase = base === "BTC" ? "XBT" : base === "DOGE" ? "XDG" : base;
  const attempts: Array<{ name: string; run: () => Promise<CandleDto[]> }> = [
    {
      name: "cccagg_usd",
      run: () => fetchCryptoCompareUsdIndexCandles(base, timeframe, limit, endTime),
    },
    {
      name: "kraken_usd",
      run: async () => {
        const raw = await fetchKrakenCandles(`${krakenBase}/USD`, timeframe, limit * 2);
        const targetSec = tfToSeconds(timeframe);
        const needsResample =
          timeframe === "3m" || timeframe === "2h" || timeframe === "6h" || timeframe === "8h" || timeframe === "12h";
        return (needsResample ? resampleCandles(raw, targetSec) : raw).slice(-limit);
      },
    },
    {
      name: "yahoo_usd",
      run: () => fetchYahooCandles(`${base}-USD`, "spot", timeframe, limit, endTime),
    },
  ];

  let lastErr: unknown = null;
  for (const attempt of attempts) {
    try {
      const candles = await attempt.run();
      if (candles.length > 0) return candles;
    } catch (err) {
      lastErr = err;
      console.warn(`${attempt.name} failed, trying next USD index source:`, err);
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Unable to fetch USD Index candles for ${base}/USD`);
}

export async function fetchCryptoCandles(
  symbol: string,
  market: "spot" | "futures" | "margin",
  timeframe: Timeframe,
  limit: number,
  endTime?: number,
  preferredExchange?: string
): Promise<CandleDto[]> {
  const defaultOrder: CryptoProviderKey[] = [
    "okx",
    "bybit",
    "kucoin",
    "gateio",
    "mexc",
    "kraken",
    "binance",
  ];
  const preferred = normalizeCryptoExchangeId(preferredExchange);
  const useUsdIndexFirst =
    preferred === "usd_index" ||
    (isUsdQuotedCryptoSymbol(symbol) &&
      preferred !== "coinbase" &&
      preferred !== "kraken");

  let lastErr: unknown = null;
  if (useUsdIndexFirst) {
    try {
      return await fetchCryptoUsdIndexCandles(symbol, timeframe, limit, endTime);
    } catch (err) {
      lastErr = err;
      console.warn("usd_index klines failed, falling back to exchange USDT:", err);
    }
  }

  const base = extractCryptoBase(symbol);
  const fallbackSymbol = isUsdQuotedCryptoSymbol(symbol)
    ? `${base}/USDT`
    : symbol;
  const order: CryptoProviderKey[] =
    preferred && preferred !== "usd_index"
      ? [preferred, ...defaultOrder.filter((p) => p !== preferred)]
      : defaultOrder;

  const calMonths = monthsForMultiMonthTf(timeframe);
  const fetchTf: Timeframe =
    calMonths && calMonths > 1 ? "1M" : timeframe;
  const fetchLimit = calMonths && calMonths > 1 ? Math.min(limit * calMonths, 5000) : limit;
  const finalize = (bars: CandleDto[]) =>
    (calMonths && calMonths > 1 ? resampleCalendarMonths(bars, calMonths) : bars).slice(-limit);

  for (const provider of order) {
    try {
      if (provider === "coinbase") {
        return await fetchCoinbaseUsdCandles(base, timeframe, limit, endTime);
      }
      if (provider === "bybit") {
        return await fetchBybitCandles(fallbackSymbol, market, timeframe, limit, endTime);
      }
      if (provider === "kucoin") {
        return finalize(await fetchKucoinCandles(fallbackSymbol, fetchTf, fetchLimit, endTime));
      }
      if (provider === "gateio") {
        return finalize(await fetchGateCandles(fallbackSymbol, fetchTf, fetchLimit, endTime));
      }
      if (provider === "mexc") {
        return finalize(await fetchMexcCandles(fallbackSymbol, fetchTf, fetchLimit, endTime));
      }
      if (provider === "kraken") {
        const kSym = isUsdQuotedCryptoSymbol(symbol) ? `${base}/USD` : fallbackSymbol;
        return finalize(await fetchKrakenCandles(kSym, fetchTf, fetchLimit));
      }
      if (provider === "okx") {
        return finalize(await fetchOkxCandles(fallbackSymbol, market, fetchTf, fetchLimit, endTime));
      }
      const binTf = calMonths && calMonths > 1 ? "1M" : timeframe;
      return finalize(await fetchBinanceCandles(fallbackSymbol, market, binTf, fetchLimit, endTime));
    } catch (err) {
      lastErr = err;
      console.warn(`${provider} klines failed, trying next provider:`, err);
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Unable to fetch crypto candles for ${symbol}`);
}

