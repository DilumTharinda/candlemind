import { createSupabaseAdminClient } from "../../db/supabase";
import type {
  CandleDto,
  MarketCategory,
  SymbolInfoDto,
  Timeframe,
} from "../../schemas/market";
import type { Env } from "../../types/env";

interface CatalogEntry {
  symbol: string;
  market: MarketCategory;
  exchange: string;
  base: string;
  quote: string;
  name: string;
  providerSymbol?: string; // Yahoo Finance ticker override when different
}

const CRYPTO_BASE_PAIRS: Array<{ base: string; name: string }> = [
  { base: "BTC", name: "Bitcoin" },
  { base: "ETH", name: "Ethereum" },
  { base: "SOL", name: "Solana" },
  { base: "BNB", name: "BNB" },
  { base: "XRP", name: "XRP" },
  { base: "ADA", name: "Cardano" },
  { base: "DOGE", name: "Dogecoin" },
  { base: "AVAX", name: "Avalanche" },
  { base: "LINK", name: "Chainlink" },
  { base: "DOT", name: "Polkadot" },
  { base: "LTC", name: "Litecoin" },
  { base: "SUI", name: "Sui" },
  { base: "ARB", name: "Arbitrum" },
  { base: "OP", name: "Optimism" },
  { base: "ATOM", name: "Cosmos" },
  { base: "NEAR", name: "NEAR Protocol" },
];

const CRYPTO_CATALOG: CatalogEntry[] = CRYPTO_BASE_PAIRS.flatMap((c) => [
  {
    symbol: `${c.base}/USDT`,
    market: "spot" as const,
    exchange: "Binance Spot",
    base: c.base,
    quote: "USDT",
    name: `${c.name} / Tether Spot`,
  },
  {
    symbol: `${c.base}/USDT`,
    market: "futures" as const,
    exchange: "Binance Perp",
    base: c.base,
    quote: "USDT",
    name: `${c.name} / Tether Perpetual Futures`,
  },
  {
    symbol: `${c.base}/USDT`,
    market: "margin" as const,
    exchange: "Binance Margin",
    base: c.base,
    quote: "USDT",
    name: `${c.name} / Tether Margin`,
  },
]);

const TRADFI_CATALOG: CatalogEntry[] = [
  // Shares (Stocks)
  { symbol: "AAPL", market: "stocks", exchange: "NASDAQ", base: "AAPL", quote: "USD", name: "Apple Inc." },
  { symbol: "TSLA", market: "stocks", exchange: "NASDAQ", base: "TSLA", quote: "USD", name: "Tesla, Inc." },
  { symbol: "NVDA", market: "stocks", exchange: "NASDAQ", base: "NVDA", quote: "USD", name: "NVIDIA Corporation" },
  { symbol: "MSFT", market: "stocks", exchange: "NASDAQ", base: "MSFT", quote: "USD", name: "Microsoft Corporation" },
  { symbol: "GOOGL", market: "stocks", exchange: "NASDAQ", base: "GOOGL", quote: "USD", name: "Alphabet Inc." },
  { symbol: "AMZN", market: "stocks", exchange: "NASDAQ", base: "AMZN", quote: "USD", name: "Amazon.com, Inc." },
  { symbol: "META", market: "stocks", exchange: "NASDAQ", base: "META", quote: "USD", name: "Meta Platforms, Inc." },
  { symbol: "AMD", market: "stocks", exchange: "NASDAQ", base: "AMD", quote: "USD", name: "Advanced Micro Devices" },
  { symbol: "NFLX", market: "stocks", exchange: "NASDAQ", base: "NFLX", quote: "USD", name: "Netflix, Inc." },
  { symbol: "JPM", market: "stocks", exchange: "NYSE", base: "JPM", quote: "USD", name: "JPMorgan Chase & Co." },

  // Indices
  { symbol: "^GSPC", market: "indices", exchange: "INDEX", base: "SPX", quote: "USD", name: "S&P 500 Index" },
  { symbol: "^IXIC", market: "indices", exchange: "INDEX", base: "IXIC", quote: "USD", name: "NASDAQ Composite" },
  { symbol: "^DJI", market: "indices", exchange: "INDEX", base: "DJI", quote: "USD", name: "Dow Jones Industrial" },
  { symbol: "^FTSE", market: "indices", exchange: "INDEX", base: "FTSE", quote: "GBP", name: "FTSE 100 Index" },
  { symbol: "^N225", market: "indices", exchange: "INDEX", base: "N225", quote: "JPY", name: "Nikkei 225" },
  { symbol: "DX-Y.NYB", market: "indices", exchange: "ICE", base: "DXY", quote: "USD", name: "US Dollar Index (DXY)" },

  // Forex
  { symbol: "EUR/USD", market: "forex", exchange: "FX", base: "EUR", quote: "USD", name: "Euro / US Dollar", providerSymbol: "EURUSD=X" },
  { symbol: "GBP/USD", market: "forex", exchange: "FX", base: "GBP", quote: "USD", name: "British Pound / US Dollar", providerSymbol: "GBPUSD=X" },
  { symbol: "USD/JPY", market: "forex", exchange: "FX", base: "USD", quote: "JPY", name: "US Dollar / Japanese Yen", providerSymbol: "USDJPY=X" },
  { symbol: "AUD/USD", market: "forex", exchange: "FX", base: "AUD", quote: "USD", name: "Australian Dollar / US Dollar", providerSymbol: "AUDUSD=X" },
  { symbol: "USD/CAD", market: "forex", exchange: "FX", base: "USD", quote: "CAD", name: "US Dollar / Canadian Dollar", providerSymbol: "USDCAD=X" },
  { symbol: "USD/CHF", market: "forex", exchange: "FX", base: "USD", quote: "CHF", name: "US Dollar / Swiss Franc", providerSymbol: "USDCHF=X" },
  { symbol: "EUR/GBP", market: "forex", exchange: "FX", base: "EUR", quote: "GBP", name: "Euro / British Pound", providerSymbol: "EURGBP=X" },

  // Commodities
  { symbol: "GC=F", market: "commodities", exchange: "COMEX", base: "GOLD", quote: "USD", name: "Gold Futures" },
  { symbol: "SI=F", market: "commodities", exchange: "COMEX", base: "SILVER", quote: "USD", name: "Silver Futures" },
  { symbol: "CL=F", market: "commodities", exchange: "NYMEX", base: "WTI", quote: "USD", name: "Crude Oil WTI Futures" },
  { symbol: "BZ=F", market: "commodities", exchange: "ICE", base: "BRENT", quote: "USD", name: "Brent Crude Oil Futures" },
  { symbol: "NG=F", market: "commodities", exchange: "NYMEX", base: "NATGAS", quote: "USD", name: "Natural Gas Futures" },
  { symbol: "HG=F", market: "commodities", exchange: "COMEX", base: "COPPER", quote: "USD", name: "Copper Futures" },

  // ETFs
  { symbol: "SPY", market: "etfs", exchange: "NYSE Arca", base: "SPY", quote: "USD", name: "SPDR S&P 500 ETF Trust" },
  { symbol: "QQQ", market: "etfs", exchange: "NASDAQ", base: "QQQ", quote: "USD", name: "Invesco QQQ Trust" },
  { symbol: "IWM", market: "etfs", exchange: "NYSE Arca", base: "IWM", quote: "USD", name: "iShares Russell 2000 ETF" },
  { symbol: "GLD", market: "etfs", exchange: "NYSE Arca", base: "GLD", quote: "USD", name: "SPDR Gold Shares ETF" },
  { symbol: "TLT", market: "etfs", exchange: "NASDAQ", base: "TLT", quote: "USD", name: "iShares 20+ Year Treasury Bond ETF" },
  { symbol: "IBIT", market: "etfs", exchange: "NASDAQ", base: "IBIT", quote: "USD", name: "iShares Bitcoin Trust ETF" },

  // Bonds / Yields
  { symbol: "^TNX", market: "bonds", exchange: "CBOE", base: "US10Y", quote: "%", name: "US 10-Year Treasury Yield" },
  { symbol: "^TYX", market: "bonds", exchange: "CBOE", base: "US30Y", quote: "%", name: "US 30-Year Treasury Yield" },
  { symbol: "^IRX", market: "bonds", exchange: "CBOE", base: "US13W", quote: "%", name: "US 13-Week Treasury Bill" },
];

export const FULL_MARKET_CATALOG: CatalogEntry[] = [
  ...CRYPTO_CATALOG,
  ...TRADFI_CATALOG,
];

const BINANCE_SPOT_ENDPOINTS = [
  "https://data-api.binance.vision",
  "https://api.binance.com",
];

const BINANCE_FUTURES_ENDPOINTS = ["https://fapi.binance.com"];

const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function toBinanceSymbol(symbol: string): string {
  return symbol.replace("/", "").toUpperCase();
}

function toDashSymbol(symbol: string): string {
  if (symbol.includes("/")) return symbol.replace("/", "-").toUpperCase();
  if (symbol.endsWith("USDT") && symbol.length > 4) {
    return `${symbol.slice(0, -4)}-USDT`;
  }
  return symbol.toUpperCase();
}

export function isCryptoMarket(market: MarketCategory): boolean {
  return market === "spot" || market === "futures" || market === "margin";
}

/**
 * Per-host geo-block circuit breaker (e.g. Binance HTTP 451 on Cloudflare Workers US edge).
 * Once a host returns 451/403, skip it for 30 minutes with 0 fetch() calls so we never
 * burn Cloudflare Workers' 50-subrequest budget on geo-blocked endpoints.
 */
const GEO_BLOCK_COOLDOWN_MS = 30 * 60 * 1000;
const blockedHosts = new Map<string, number>();

function isHostBlocked(baseUrl: string): boolean {
  const until = blockedHosts.get(baseUrl);
  if (!until) return false;
  if (Date.now() < until) return true;
  blockedHosts.delete(baseUrl);
  return false;
}

function markHostBlocked(baseUrl: string): void {
  blockedHosts.set(baseUrl, Date.now() + GEO_BLOCK_COOLDOWN_MS);
}

async function fetchJsonWithFallback<T>(
  baseUrls: string[],
  pathWithQuery: string
): Promise<T> {
  let lastError: Error | null = null;
  for (const baseUrl of baseUrls) {
    if (isHostBlocked(baseUrl)) {
      lastError = new Error(`Market data API (${baseUrl}) skipped (geo-blocked)`);
      continue;
    }
    try {
      const res = await fetch(`${baseUrl}${pathWithQuery}`, {
        headers: {
          Accept: "application/json",
          "User-Agent": BROWSER_USER_AGENT,
        },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return (await res.json()) as T;
      }
      if (res.status === 451 || res.status === 403) {
        markHostBlocked(baseUrl);
      }
      lastError = new Error(
        `Market data API (${baseUrl}) returned HTTP ${res.status}`
      );
    } catch (err) {
      lastError =
        err instanceof Error ? err : new Error("Market data request failed");
    }
  }
  throw lastError ?? new Error("Unable to reach market data provider");
}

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

async function fetchKucoinCandles(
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

async function fetchGateCandles(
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

async function fetchMexcCandles(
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

async function fetchKrakenCandles(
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

async function fetchOkxCandles(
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

async function fetchBinanceCandles(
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

type CryptoProviderKey = "kucoin" | "gateio" | "mexc" | "kraken" | "okx" | "binance";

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

async function fetchCryptoCandles(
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

function mapTimeframeToYahoo(tf: Timeframe): {
  interval: string;
  range: string;
} {
  switch (tf) {
    case "1m":
      return { interval: "1m", range: "7d" };
    case "3m":
    case "5m":
      return { interval: "5m", range: "60d" };
    case "15m":
      return { interval: "15m", range: "60d" };
    case "30m":
      return { interval: "30m", range: "60d" };
    case "1h":
    case "2h":
    case "4h":
    case "6h":
    case "8h":
    case "12h":
      return { interval: "60m", range: "1y" };
    case "1d":
    case "3d":
      return { interval: "1d", range: "5y" };
    case "1w":
      return { interval: "1wk", range: "10y" };
    case "1M":
      return { interval: "1mo", range: "max" };
  }
}

function resolveYahooSymbol(symbol: string, market: MarketCategory): string {
  const entry = FULL_MARKET_CATALOG.find(
    (item) => item.symbol === symbol && item.market === market
  );
  if (entry?.providerSymbol) return entry.providerSymbol;
  if (market === "forex" && symbol.includes("/")) {
    return `${symbol.replace("/", "")}=X`;
  }
  return symbol;
}

interface YahooChartResponse {
  chart?: {
    result?: Array<{
      timestamp?: number[];
      indicators?: {
        quote?: Array<{
          open?: Array<number | null>;
          high?: Array<number | null>;
          low?: Array<number | null>;
          close?: Array<number | null>;
          volume?: Array<number | null>;
        }>;
      };
    }>;
  };
}

async function fetchYahooCandles(
  symbol: string,
  market: MarketCategory,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const yahooSymbol = resolveYahooSymbol(symbol, market);
  const { interval, range } = mapTimeframeToYahoo(timeframe);

  let query = `interval=${interval}&range=${range}`;
  if (endTime) {
    const spanSeconds =
      interval === "1m"
        ? 5 * 86400
        : interval === "5m" || interval === "15m" || interval === "30m"
          ? 45 * 86400
          : interval === "60m"
            ? 180 * 86400
            : 365 * 3 * 86400;
    const period1 = Math.max(0, endTime - spanSeconds);
    query = `interval=${interval}&period1=${period1}&period2=${endTime}`;
  }

  const data = await fetchJsonWithFallback<YahooChartResponse>(
    ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"],
    `/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?${query}`
  );

  const result = data.chart?.result?.[0];
  const timestamps = result?.timestamp ?? [];
  const quote = result?.indicators?.quote?.[0];
  if (!quote || timestamps.length === 0) {
    return [];
  }

  const candles: CandleDto[] = [];
  for (let i = 0; i < timestamps.length; i++) {
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i] ?? 0;
    if (o == null || h == null || l == null || c == null) continue;
    const t = timestamps[i];
    candles.push({
      timestamp: new Date(t * 1000).toISOString(),
      time: t,
      open: String(o),
      high: String(h),
      low: String(l),
      close: String(c),
      volume: String(v),
    });
  }

  return candles.slice(-limit);
}

const CANDLE_CACHE_TTL_MS = 45 * 1000;
const candleCache = new Map<string, { expiresAt: number; candles: CandleDto[] }>();

export async function fetchCandlesFromExchange(
  symbol: string,
  timeframe: Timeframe,
  limit: number,
  market: MarketCategory = "spot",
  endTime?: number,
  preferredExchange?: string
): Promise<CandleDto[]> {
  const exchKey = normalizeCryptoExchangeId(preferredExchange) ?? "auto";
  const cacheKey = `${symbol.toUpperCase()}|${market}|${exchKey}|${timeframe}|${limit}|${endTime ?? "live"}`;
  const cached = candleCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.candles;
  }

  const candles = isCryptoMarket(market)
    ? await fetchCryptoCandles(
        symbol,
        market as "spot" | "futures" | "margin",
        timeframe,
        limit,
        endTime,
        preferredExchange
      )
    : await fetchYahooCandles(symbol, market, timeframe, limit, endTime);

  if (candles.length > 0) {
    if (candleCache.size > 120) {
      const oldestKey = candleCache.keys().next().value;
      if (oldestKey) candleCache.delete(oldestKey);
    }
    candleCache.set(cacheKey, {
      expiresAt: Date.now() + CANDLE_CACHE_TTL_MS,
      candles,
    });
  }

  return candles;
}

export async function persistCandlesToDb(
  symbol: string,
  timeframe: Timeframe,
  candles: CandleDto[],
  env?: Env,
  market: MarketCategory = "spot"
): Promise<void> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY || candles.length === 0) {
    return;
  }

  try {
    const supabase = createSupabaseAdminClient(env);
    const storageSymbol = market === "spot" ? symbol : `${symbol}:${market}`;
    const rows = candles.map((c) => ({
      symbol: storageSymbol,
      timeframe,
      timestamp: c.timestamp,
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
      volume: c.volume,
    }));

    const { error } = await supabase.from("candles").upsert(rows, {
      onConflict: "symbol,timeframe,timestamp",
    });

    if (error) {
      console.error("Failed to persist candles:", error.message);
    }
  } catch (err) {
    console.error("Candle persistence error:", err);
  }
}

interface BinanceTicker24h {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  quoteVolume: string;
}

interface LiveCryptoCache {
  fetchedAt: number;
  spotMap: Map<string, BinanceTicker24h>;
  futuresSet: Set<string>;
}

const LIVE_CRYPTO_CACHE_TTL_MS = 5 * 60 * 1000;
let liveCryptoCache: LiveCryptoCache | null = null;

async function getLiveCryptoUsdtCatalog(): Promise<LiveCryptoCache> {
  if (
    liveCryptoCache &&
    Date.now() - liveCryptoCache.fetchedAt < LIVE_CRYPTO_CACHE_TTL_MS &&
    liveCryptoCache.spotMap.size > 0
  ) {
    return liveCryptoCache;
  }

  const spotMap = new Map<string, BinanceTicker24h>();
  const futuresSet = new Set<string>();

  // 1. Primary: KuCoin allTickers (1 subrequest, works identically on localhost & Cloudflare Workers)
  try {
    const kc = await fetchJsonWithFallback<{
      data?: {
        ticker?: Array<{
          symbol: string;
          last: string;
          changeRate: string;
          volValue: string;
        }>;
      };
    }>(["https://api.kucoin.com"], "/api/v1/market/allTickers");
    for (const t of kc.data?.ticker ?? []) {
      if (!t.symbol.endsWith("-USDT") || Number(t.last) <= 0) continue;
      const flat = t.symbol.replace("-", "").toUpperCase();
      spotMap.set(flat, {
        symbol: flat,
        lastPrice: t.last,
        priceChangePercent: (Number(t.changeRate) * 100).toFixed(2),
        quoteVolume: t.volValue,
      });
      futuresSet.add(flat);
    }
  } catch {
    // Fallback to Binance if KuCoin is unreachable
    const [spotRes, futRes] = await Promise.allSettled([
      fetchJsonWithFallback<BinanceTicker24h[]>(
        BINANCE_SPOT_ENDPOINTS,
        "/api/v3/ticker/24hr"
      ),
      fetchJsonWithFallback<BinanceTicker24h[]>(
        BINANCE_FUTURES_ENDPOINTS,
        "/fapi/v1/ticker/24hr"
      ),
    ]);

    if (spotRes.status === "fulfilled" && Array.isArray(spotRes.value)) {
      for (const t of spotRes.value) {
        if (
          typeof t.symbol === "string" &&
          t.symbol.endsWith("USDT") &&
          Number(t.lastPrice) > 0
        ) {
          spotMap.set(t.symbol.toUpperCase(), t);
        }
      }
    }
    if (futRes.status === "fulfilled" && Array.isArray(futRes.value)) {
      for (const t of futRes.value) {
        if (
          typeof t.symbol === "string" &&
          t.symbol.endsWith("USDT") &&
          Number(t.lastPrice) > 0
        ) {
          const sym = t.symbol.toUpperCase();
          futuresSet.add(sym);
          if (!spotMap.has(sym)) {
            spotMap.set(sym, t);
          }
        }
      }
    }
  }

  if (spotMap.size > 0) {
    liveCryptoCache = {
      fetchedAt: Date.now(),
      spotMap,
      futuresSet,
    };
  }

  return (
    liveCryptoCache ?? {
      fetchedAt: Date.now(),
      spotMap,
      futuresSet,
    }
  );
}

interface YahooSearchQuote {
  symbol?: string;
  shortname?: string;
  longname?: string;
  exchDisp?: string;
  exchange?: string;
  quoteType?: string;
}

function mapYahooQuoteTypeToMarket(
  quoteType?: string,
  symbol?: string
): MarketCategory | null {
  const qt = (quoteType ?? "").toUpperCase();
  if (qt === "EQUITY") return "stocks";
  if (qt === "ETF") return "etfs";
  if (qt === "INDEX") {
    if (symbol && /^\^(TNX|TYX|IRX|FVX)$/i.test(symbol)) return "bonds";
    return "indices";
  }
  if (qt === "CURRENCY") return "forex";
  if (qt === "FUTURE") return "commodities";
  return null;
}

async function searchYahooSymbols(
  query: string,
  marketFilter: MarketCategory | "all"
): Promise<SymbolInfoDto[]> {
  const tradfiCategories: MarketCategory[] = [
    "stocks",
    "etfs",
    "indices",
    "forex",
    "commodities",
    "bonds",
  ];
  if (
    marketFilter !== "all" &&
    !tradfiCategories.includes(marketFilter)
  ) {
    return [];
  }

  try {
    const res = await fetchJsonWithFallback<{ quotes?: YahooSearchQuote[] }>(
      ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"],
      `/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=15&newsCount=0`
    );

    const out: SymbolInfoDto[] = [];
    for (const q of res.quotes ?? []) {
      if (!q.symbol) continue;
      const market = mapYahooQuoteTypeToMarket(q.quoteType, q.symbol);
      if (!market) continue;
      if (marketFilter !== "all" && market !== marketFilter) continue;

      let displaySymbol = q.symbol;
      let base = q.symbol;
      let quote = "USD";
      if (market === "forex" && /^[A-Z]{6}=X$/i.test(q.symbol)) {
        base = q.symbol.slice(0, 3).toUpperCase();
        quote = q.symbol.slice(3, 6).toUpperCase();
        displaySymbol = `${base}/${quote}`;
      }

      out.push({
        symbol: displaySymbol,
        market,
        exchange: q.exchDisp || q.exchange || market.toUpperCase(),
        exchange_id: (q.exchange || q.exchDisp || market).toLowerCase(),
        base,
        quote,
        name: q.longname || q.shortname || displaySymbol,
        price: null,
        change_24h_percent: null,
        volume_24h: null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

const MULTI_EXCHANGE_CRYPTO_VENUES: Array<{
  id: CryptoProviderKey;
  spotLabel: string;
  futuresLabel: string;
  marginLabel: string;
}> = [
  { id: "binance", spotLabel: "Binance", futuresLabel: "Binance Perp", marginLabel: "Binance Margin" },
  { id: "kucoin", spotLabel: "KuCoin", futuresLabel: "KuCoin Perp", marginLabel: "KuCoin Margin" },
  { id: "gateio", spotLabel: "Gate.io", futuresLabel: "Gate.io Perp", marginLabel: "Gate.io Margin" },
  { id: "mexc", spotLabel: "MEXC", futuresLabel: "MEXC Perp", marginLabel: "MEXC Margin" },
  { id: "kraken", spotLabel: "Kraken", futuresLabel: "Kraken Perp", marginLabel: "Kraken Margin" },
];

export async function fetchSupportedSymbolsWithTickers(
  marketFilter: MarketCategory | "all" = "all",
  query?: string,
  exchangeFilter?: string
): Promise<SymbolInfoDto[]> {
  const trimmedQuery = query?.trim() ?? "";
  const needle = trimmedQuery.toLowerCase();
  const normalizedExchFilter = normalizeCryptoExchangeId(exchangeFilter);

  let items =
    marketFilter === "all"
      ? FULL_MARKET_CATALOG
      : FULL_MARKET_CATALOG.filter((item) => item.market === marketFilter);

  if (needle.length > 0) {
    items = items.filter(
      (item) =>
        item.symbol.toLowerCase().includes(needle) ||
        item.name.toLowerCase().includes(needle) ||
        item.base.toLowerCase().includes(needle) ||
        item.exchange.toLowerCase().includes(needle)
    );
  }

  const needsCryptoTickers =
    items.some((i) => isCryptoMarket(i.market)) ||
    (needle.length >= 2 &&
      (marketFilter === "all" || isCryptoMarket(marketFilter)));
  const tickerMap = new Map<string, BinanceTicker24h>();

  // Dynamic live search across multi-exchange crypto pairs & Yahoo Finance global TradFi symbols
  const dynamicResults: SymbolInfoDto[] = [];

  if (needle.length >= 2) {
    const cleanNeedle = needle
      .replace(/\/?(usdt|usd|eur)$/i, "")
      .replace(/[^a-z0-9^=.-]/gi, "");
    const cryptoAllowed =
      marketFilter === "all" || isCryptoMarket(marketFilter);

    const [liveCrypto, yahooMatches] = await Promise.all([
      cryptoAllowed ? getLiveCryptoUsdtCatalog() : Promise.resolve(null),
      normalizedExchFilter
        ? Promise.resolve([])
        : searchYahooSymbols(trimmedQuery, marketFilter),
    ]);

    if (liveCrypto && cleanNeedle.length >= 2) {
      const matchedPairs: Array<{
        base: string;
        flat: string;
        ticker: BinanceTicker24h;
        hasFutures: boolean;
        exact: boolean;
      }> = [];

      for (const [flat, ticker] of liveCrypto.spotMap.entries()) {
        if (!flat.endsWith("USDT") || flat.length <= 4) continue;
        const base = flat.slice(0, -4);
        const baseLower = base.toLowerCase();
        const pairLower = `${baseLower}/usdt`;
        if (
          baseLower.includes(cleanNeedle) ||
          pairLower.includes(needle) ||
          flat.toLowerCase().includes(cleanNeedle)
        ) {
          matchedPairs.push({
            base,
            flat,
            ticker,
            hasFutures: liveCrypto.futuresSet.has(flat),
            exact: baseLower === cleanNeedle,
          });
        }
      }

      matchedPairs.sort((a, b) => {
        if (a.exact !== b.exact) return a.exact ? -1 : 1;
        return Number(b.ticker.quoteVolume || 0) - Number(a.ticker.quoteVolume || 0);
      });

      const venues = normalizedExchFilter
        ? MULTI_EXCHANGE_CRYPTO_VENUES.filter((v) => v.id === normalizedExchFilter)
        : MULTI_EXCHANGE_CRYPTO_VENUES;

      // For exact/top matches, expose TradingView-style multi-exchange rows (KuCoin, Gate.io, MEXC, Kraken)
      const topMatches = matchedPairs.slice(0, 8);
      for (let idx = 0; idx < topMatches.length; idx++) {
        const m = topMatches[idx];
        tickerMap.set(m.flat, m.ticker);
        const sym = `${m.base}/USDT`;
        const rowVenues = idx < 2 ? venues : venues.slice(0, 1);

        for (const venue of rowVenues) {
          if (marketFilter === "all" || marketFilter === "spot") {
            dynamicResults.push({
              symbol: sym,
              market: "spot",
              exchange: venue.spotLabel,
              exchange_id: venue.id,
              base: m.base,
              quote: "USDT",
              name: `${m.base} / Tether Spot`,
              price: m.ticker.lastPrice,
              change_24h_percent: m.ticker.priceChangePercent,
              volume_24h: m.ticker.quoteVolume,
            });
          }
          if (
            (marketFilter === "all" || marketFilter === "futures") &&
            m.hasFutures &&
            (venue.id === "binance" || venue.id === "kucoin" || venue.id === "gateio")
          ) {
            dynamicResults.push({
              symbol: sym,
              market: "futures",
              exchange: venue.futuresLabel,
              exchange_id: venue.id,
              base: m.base,
              quote: "USDT",
              name: `${m.base} / Tether Perpetual Futures`,
              price: m.ticker.lastPrice,
              change_24h_percent: m.ticker.priceChangePercent,
              volume_24h: m.ticker.quoteVolume,
            });
          }
          if (
            marketFilter === "margin" &&
            (venue.id === "binance" || venue.id === "kucoin")
          ) {
            dynamicResults.push({
              symbol: sym,
              market: "margin",
              exchange: venue.marginLabel,
              exchange_id: venue.id,
              base: m.base,
              quote: "USDT",
              name: `${m.base} / Tether Margin`,
              price: m.ticker.lastPrice,
              change_24h_percent: m.ticker.priceChangePercent,
              volume_24h: m.ticker.quoteVolume,
            });
          }
        }
      }
    }

    dynamicResults.push(...yahooMatches);
  } else if (needsCryptoTickers) {
    try {
      const uniqueCrypto = Array.from(
        new Set(
          items
            .filter((i) => isCryptoMarket(i.market))
            .map((i) => toBinanceSymbol(i.symbol))
        )
      );
      if (uniqueCrypto.length > 0) {
        const live = await getLiveCryptoUsdtCatalog();
        for (const [flat, ticker] of live.spotMap.entries()) {
          tickerMap.set(flat, ticker);
        }
      }
    } catch (err) {
      console.error("Failed to fetch 24h crypto tickers:", err);
    }
  }

  const staticMapped: SymbolInfoDto[] = items.map((item) => {
    const isCrypto = isCryptoMarket(item.market);
    const ticker = isCrypto
      ? tickerMap.get(toBinanceSymbol(item.symbol))
      : undefined;
    const defaultExchId = isCrypto
      ? normalizedExchFilter ?? "kucoin"
      : item.exchange.toLowerCase().replace(/[^a-z0-9]/g, "");
    const defaultExchLabel = isCrypto
      ? (MULTI_EXCHANGE_CRYPTO_VENUES.find((v) => v.id === defaultExchId)?.[
          item.market === "futures"
            ? "futuresLabel"
            : item.market === "margin"
              ? "marginLabel"
              : "spotLabel"
        ] ?? item.exchange)
      : item.exchange;
    return {
      symbol: item.symbol,
      market: item.market,
      exchange: defaultExchLabel,
      exchange_id: defaultExchId,
      base: item.base,
      quote: item.quote,
      name: item.name,
      price: ticker?.lastPrice ?? null,
      change_24h_percent: ticker?.priceChangePercent ?? null,
      volume_24h: ticker?.quoteVolume ?? null,
    };
  });

  if (dynamicResults.length === 0) {
    return staticMapped;
  }

  // Merge static + live multi-exchange search results without duplicates
  const seen = new Map<string, SymbolInfoDto>();
  for (const entry of [...dynamicResults, ...staticMapped]) {
    const key = `${entry.symbol.toUpperCase()}:${entry.market}:${entry.exchange_id ?? entry.exchange.toLowerCase()}`;
    const existing = seen.get(key);
    if (!existing || (!existing.price && entry.price)) {
      seen.set(key, entry);
    }
  }

  return Array.from(seen.values());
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

const DASHBOARD_OVERVIEW_TTL_MS = 30 * 1000;
let dashboardOverviewCache: {
  expiresAt: number;
  data: DashboardMarketOverviewDto;
} | null = null;

async function buildDashboardAssetItem(
  spec: { symbol: string; name: string; market: MarketCategory; exchange: string },
  tickerOverride?: BinanceTicker24h
): Promise<DashboardAssetItemDto> {
  try {
    const candles = await fetchCandlesFromExchange(
      spec.symbol,
      "1h",
      28,
      spec.market
    );
    const closes = candles
      .map((c) => Number(c.close))
      .filter((n) => Number.isFinite(n) && n > 0);
    const lastClose = closes.length > 0 ? closes[closes.length - 1] : null;
    const firstClose = closes.length > 1 ? closes[0] : null;
    const computedPct =
      lastClose !== null && firstClose !== null && firstClose > 0
        ? Number((((lastClose - firstClose) / firstClose) * 100).toFixed(2))
        : null;

    const price = tickerOverride
      ? Number(tickerOverride.lastPrice)
      : lastClose;
    const changePct = tickerOverride
      ? Number(Number(tickerOverride.priceChangePercent).toFixed(2))
      : computedPct;

    return {
      symbol: spec.symbol,
      name: spec.name,
      market: spec.market,
      exchange: spec.exchange,
      price: Number.isFinite(price ?? NaN) ? price : null,
      change_24h_percent: Number.isFinite(changePct ?? NaN) ? changePct : null,
      sparkline: closes.slice(-24),
    };
  } catch {
    return {
      symbol: spec.symbol,
      name: spec.name,
      market: spec.market,
      exchange: spec.exchange,
      price: tickerOverride ? Number(tickerOverride.lastPrice) : null,
      change_24h_percent: tickerOverride
        ? Number(Number(tickerOverride.priceChangePercent).toFixed(2))
        : null,
      sparkline: [],
    };
  }
}

export async function fetchDashboardMarketOverview(): Promise<DashboardMarketOverviewDto> {
  if (dashboardOverviewCache && dashboardOverviewCache.expiresAt > Date.now()) {
    return dashboardOverviewCache.data;
  }

  const defaultCryptoSpecs: Array<{
    symbol: string;
    name: string;
    market: MarketCategory;
    exchange: string;
  }> = [
    { symbol: "BTC/USDT", name: "Bitcoin", market: "spot", exchange: "Crypto Spot" },
    { symbol: "ETH/USDT", name: "Ethereum", market: "spot", exchange: "Crypto Spot" },
    { symbol: "SOL/USDT", name: "Solana", market: "spot", exchange: "Crypto Spot" },
    { symbol: "BNB/USDT", name: "BNB", market: "spot", exchange: "Crypto Spot" },
    { symbol: "XRP/USDT", name: "XRP", market: "spot", exchange: "Crypto Spot" },
    { symbol: "DOGE/USDT", name: "Dogecoin", market: "spot", exchange: "Crypto Spot" },
  ];

  const stockSpecs: Array<{
    symbol: string;
    name: string;
    market: MarketCategory;
    exchange: string;
  }> = [
    { symbol: "NVDA", name: "NVIDIA Corp.", market: "stocks", exchange: "NASDAQ" },
    { symbol: "AAPL", name: "Apple Inc.", market: "stocks", exchange: "NASDAQ" },
    { symbol: "MSFT", name: "Microsoft Corp.", market: "stocks", exchange: "NASDAQ" },
    { symbol: "TSLA", name: "Tesla, Inc.", market: "stocks", exchange: "NASDAQ" },
    { symbol: "AMZN", name: "Amazon.com", market: "stocks", exchange: "NASDAQ" },
    { symbol: "META", name: "Meta Platforms", market: "stocks", exchange: "NASDAQ" },
  ];

  const oilSpecs: Array<{
    symbol: string;
    name: string;
    market: MarketCategory;
    exchange: string;
  }> = [
    { symbol: "CL=F", name: "WTI Crude Oil", market: "commodities", exchange: "NYMEX" },
    { symbol: "BZ=F", name: "Brent Crude Oil", market: "commodities", exchange: "ICE" },
    { symbol: "NG=F", name: "Natural Gas", market: "commodities", exchange: "NYMEX" },
    { symbol: "GC=F", name: "Gold Futures", market: "commodities", exchange: "COMEX" },
    { symbol: "SI=F", name: "Silver Futures", market: "commodities", exchange: "COMEX" },
  ];

  const forexIndicesSpecs: Array<{
    symbol: string;
    name: string;
    market: MarketCategory;
    exchange: string;
  }> = [
    { symbol: "^GSPC", name: "S&P 500 Index", market: "indices", exchange: "INDEX" },
    { symbol: "^IXIC", name: "NASDAQ Composite", market: "indices", exchange: "INDEX" },
    { symbol: "DX-Y.NYB", name: "US Dollar Index", market: "indices", exchange: "ICE" },
    { symbol: "EUR/USD", name: "Euro / US Dollar", market: "forex", exchange: "FX" },
    { symbol: "GBP/USD", name: "British Pound / USD", market: "forex", exchange: "FX" },
  ];

  const liveCatalog = await getLiveCryptoUsdtCatalog().catch(() => null);

  // Dynamically rank Top 6 Crypto Coins by real-time 24h USDT volume (excluding stablecoins)
  const STABLE_BASES = new Set(["USDC", "FDUSD", "TUSD", "USDP", "DAI", "BUSD", "PYUSD", "USDE", "EUR", "USDD", "RLUSD"]);
  const nameLookup = new Map(CRYPTO_BASE_PAIRS.map((c) => [c.base, c.name]));
  let cryptoSpecs = defaultCryptoSpecs;
  if (liveCatalog && liveCatalog.spotMap.size >= 6) {
    const topByVol = Array.from(liveCatalog.spotMap.entries())
      .filter(([flat, t]) => {
        if (!flat.endsWith("USDT") || flat.length <= 4) return false;
        const base = flat.slice(0, -4);
        return !STABLE_BASES.has(base) && Number(t.quoteVolume) > 0;
      })
      .sort((a, b) => Number(b[1].quoteVolume) - Number(a[1].quoteVolume))
      .slice(0, 6)
      .map(([flat]) => {
        const base = flat.slice(0, -4);
        return {
          symbol: `${base}/USDT`,
          name: nameLookup.get(base) ?? `${base} / Tether`,
          market: "spot" as MarketCategory,
          exchange: "Crypto Spot",
        };
      });
    if (topByVol.length === 6) {
      cryptoSpecs = topByVol;
    }
  }

  const [crypto, stocks, oil, forexIndices] = await Promise.all([
    Promise.all(
      cryptoSpecs.map((s) =>
        buildDashboardAssetItem(
          s,
          liveCatalog?.spotMap.get(toBinanceSymbol(s.symbol))
        )
      )
    ),
    Promise.all(stockSpecs.map((s) => buildDashboardAssetItem(s))),
    Promise.all(oilSpecs.map((s) => buildDashboardAssetItem(s))),
    Promise.all(forexIndicesSpecs.map((s) => buildDashboardAssetItem(s))),
  ]);

  const data: DashboardMarketOverviewDto = {
    updated_at: new Date().toISOString(),
    categories: {
      crypto,
      stocks,
      oil,
      forex_indices: forexIndices,
    },
  };

  dashboardOverviewCache = {
    expiresAt: Date.now() + DASHBOARD_OVERVIEW_TTL_MS,
    data,
  };

  return data;
}
