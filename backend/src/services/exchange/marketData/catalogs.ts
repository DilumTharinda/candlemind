import { createSupabaseAdminClient } from "../../../db/supabase";
import { TtlCache } from "../../../lib/ttlCache";
import type {
  CandleDto,
  MarketCategory,
  SymbolInfoDto,
  Timeframe,
} from "../../../schemas/market";
import type { Env } from "../../../types/env";


export interface CatalogEntry {
  symbol: string;
  market: MarketCategory;
  exchange: string;
  exchangeId?: string;
  base: string;
  quote: string;
  name: string;
  providerSymbol?: string; // Yahoo Finance ticker override when different
}

export const CRYPTO_BASE_PAIRS: Array<{ base: string; name: string }> = [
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
    symbol: `${c.base}/USD`,
    market: "spot" as const,
    exchange: "Crypto USD Index",
    exchangeId: "usd_index",
    base: c.base,
    quote: "USD",
    name: `${c.name} / US Dollar Index`,
  },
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
  { symbol: "GC=F", market: "commodities", exchange: "COMEX", base: "GOLD", quote: "USD", name: "Gold Futures (XAU/USD)" },
  { symbol: "XAU/USD", market: "commodities", exchange: "COMEX", base: "XAU", quote: "USD", name: "Gold Spot / US Dollar (XAU/USD)", providerSymbol: "GC=F" },
  { symbol: "SI=F", market: "commodities", exchange: "COMEX", base: "SILVER", quote: "USD", name: "Silver Futures (XAG/USD)" },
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
  {
    symbol: "USDT/USD",
    market: "spot",
    exchange: "Crypto USD Index",
    exchangeId: "usd_index",
    base: "USDT",
    quote: "USD",
    name: "Tether / US Dollar",
  },
  {
    symbol: "USDC/USD",
    market: "spot",
    exchange: "Crypto USD Index",
    exchangeId: "usd_index",
    base: "USDC",
    quote: "USD",
    name: "USD Coin / US Dollar",
  },
  ...TRADFI_CATALOG,
];

export const BINANCE_SPOT_ENDPOINTS = [
  "https://data-api.binance.vision",
  "https://api.binance.com",
];

export const BINANCE_FUTURES_ENDPOINTS = ["https://fapi.binance.com"];

export const BROWSER_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export function toBinanceSymbol(symbol: string): string {
  return symbol.replace("/", "").toUpperCase();
}

export function toDashSymbol(symbol: string): string {
  if (symbol.includes("/")) return symbol.replace("/", "-").toUpperCase();
  if (symbol.endsWith("USDT") && symbol.length > 4) {
    return `${symbol.slice(0, -4)}-USDT`;
  }
  return symbol.toUpperCase();
}

export function extractCryptoBase(symbol: string): string {
  const clean = symbol.trim().toUpperCase().split(":")[0];
  if (clean.includes("/")) return clean.split("/")[0];
  if (clean.includes("-")) return clean.split("-")[0];
  for (const suffix of ["USDT", "USDC", "BUSD", "FDUSD", "USD"]) {
    if (clean.endsWith(suffix) && clean.length > suffix.length) {
      return clean.slice(0, -suffix.length);
    }
  }
  return clean;
}

export function toCryptoUsdSymbol(symbol: string): string {
  const base = extractCryptoBase(symbol);
  return base ? `${base}/USD` : symbol.trim().toUpperCase();
}

export function isUsdQuotedCryptoSymbol(symbol: string): boolean {
  const clean = symbol.trim().toUpperCase().split(":")[0];
  if (clean.endsWith("USDT") || clean.endsWith("USDC") || clean.endsWith("BUSD") || clean.endsWith("FDUSD")) {
    return false;
  }
  if (clean.endsWith("/USD") || clean.endsWith("-USD")) {
    return clean.length > 4;
  }
  if (clean.endsWith("USD") && clean.length > 3 && !clean.includes("/")) {
    return true;
  }
  return false;
}

export function isCryptoMarket(market: MarketCategory): boolean {
  return market === "spot" || market === "futures" || market === "margin";
}

/**
 * Per-host geo-block circuit breaker (e.g. Binance HTTP 451 on Cloudflare Workers US edge).
 * Once a host returns 451/403, skip it for 30 minutes with 0 fetch() calls so we never
 * burn Cloudflare Workers' 50-subrequest budget on geo-blocked endpoints.
 */
export const GEO_BLOCK_COOLDOWN_MS = 30 * 60 * 1000;
export const blockedHosts = new Map<string, number>();

export function isHostBlocked(baseUrl: string): boolean {
  const until = blockedHosts.get(baseUrl);
  if (!until) return false;
  if (Date.now() < until) return true;
  blockedHosts.delete(baseUrl);
  return false;
}

export function markHostBlocked(baseUrl: string): void {
  blockedHosts.set(baseUrl, Date.now() + GEO_BLOCK_COOLDOWN_MS);
}

export async function fetchJsonWithFallback<T>(
  baseUrls: string[],
  pathWithQuery: string,
  timeoutMs = 5000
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
        signal: AbortSignal.timeout(timeoutMs),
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

