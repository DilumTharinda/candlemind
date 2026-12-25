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
  fetchJsonWithFallback,
  isHostBlocked,
  markHostBlocked,
  toBinanceSymbol,
  toDashSymbol,
} from "./catalogs";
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

export type CryptoProviderKey = "kucoin" | "gateio" | "mexc" | "kraken" | "okx" | "binance";

export function normalizeCryptoExchangeId(
  raw?: string | null
): CryptoProviderKey | null {
  const clean = (raw ?? "").trim().toLowerCase().replace(/[^a-z]/g, "");
  if (clean === "kucoin") return "kucoin";
  if (clean === "gateio" || clean === "gate") return "gateio";
  if (clean === "mexc") return "mexc";
  if (clean === "kraken") return "kraken";
  if (clean === "okx") return "okx";
  if (clean === "binance") return "binance";
  return null;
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
    "kucoin",
    "gateio",
    "mexc",
    "kraken",
    "okx",
    "binance",
  ];
  const preferred = normalizeCryptoExchangeId(preferredExchange);
  const order: CryptoProviderKey[] = preferred
    ? [preferred, ...defaultOrder.filter((p) => p !== preferred)]
    : defaultOrder;

  let lastErr: unknown = null;
  for (const provider of order) {
    try {
      if (provider === "kucoin") {
        return await fetchKucoinCandles(symbol, timeframe, limit, endTime);
      }
      if (provider === "gateio") {
        return await fetchGateCandles(symbol, timeframe, limit, endTime);
      }
      if (provider === "mexc") {
        return await fetchMexcCandles(symbol, timeframe, limit, endTime);
      }
      if (provider === "kraken") {
        return await fetchKrakenCandles(symbol, timeframe, limit);
      }
      if (provider === "okx") {
        return await fetchOkxCandles(symbol, market, timeframe, limit, endTime);
      }
      return await fetchBinanceCandles(symbol, market, timeframe, limit, endTime);
    } catch (err) {
      lastErr = err;
      console.warn(`${provider} klines failed, trying next provider:`, err);
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`Unable to fetch crypto candles for ${symbol}`);
}

