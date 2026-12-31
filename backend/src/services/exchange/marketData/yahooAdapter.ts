import { createSupabaseAdminClient } from "../../../db/supabase";
import { TtlCache } from "../../../lib/ttlCache";
import type {
  CandleDto,
  MarketCategory,
  SymbolInfoDto,
  Timeframe,
} from "../../../schemas/market";
import type { Env } from "../../../types/env";


import { BROWSER_USER_AGENT, FULL_MARKET_CATALOG, fetchJsonWithFallback } from "./catalogs";
import { resampleCalendarMonths, resampleCandles } from "./cryptoAdapters";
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
      return { interval: "1d", range: "max" };
    case "1w":
      return { interval: "1wk", range: "max" };
    case "1M":
    case "3M":
    case "6M":
    case "12M":
      return { interval: "1mo", range: "max" };
  }
}

export function resolveYahooSymbol(symbol: string, market: MarketCategory): string {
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

const YAHOO_MAX_CACHE_TTL_MS = 10 * 60 * 1000;
const yahooMaxHistoryCache = new TtlCache<string, CandleDto[]>(80);

export async function fetchYahooCandles(
  symbol: string,
  market: MarketCategory,
  timeframe: Timeframe,
  limit: number,
  endTime?: number
): Promise<CandleDto[]> {
  const yahooSymbol = resolveYahooSymbol(symbol, market);
  const { interval, range } = mapTimeframeToYahoo(timeframe);
  const isMaxRange = range === "max";
  const cacheKey = `${yahooSymbol}|${interval}`;

  let candles: CandleDto[] | undefined = isMaxRange
    ? yahooMaxHistoryCache.get(cacheKey)
    : undefined;

  if (!candles) {
    let query = `interval=${interval}&range=${range}`;
    if (!isMaxRange && endTime) {
      const spanSeconds =
        interval === "1m"
          ? 5 * 86400
          : interval === "5m" || interval === "15m" || interval === "30m"
            ? 45 * 86400
            : interval === "60m"
              ? 180 * 86400
              : endTime;
      const period1 = Math.max(0, endTime - spanSeconds);
      query = `interval=${interval}&period1=${period1}&period2=${endTime}`;
    }

    const data = await fetchJsonWithFallback<YahooChartResponse>(
      ["https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com"],
      `/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?${query}`,
      5000
    );

    const result = data.chart?.result?.[0];
    const timestamps = result?.timestamp ?? [];
    const quote = result?.indicators?.quote?.[0];
    if (!quote || timestamps.length === 0) {
      return [];
    }

    candles = [];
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

    if (isMaxRange && candles.length > 0) {
      yahooMaxHistoryCache.set(cacheKey, candles, YAHOO_MAX_CACHE_TTL_MS);
    }
  }

  let output = endTime ? candles.filter((c) => c.time <= endTime) : candles;
  if (timeframe === "3d") output = resampleCandles(output, 3 * 86400);
  else if (timeframe === "3M") output = resampleCalendarMonths(output, 3);
  else if (timeframe === "6M") output = resampleCalendarMonths(output, 6);
  else if (timeframe === "12M") output = resampleCalendarMonths(output, 12);
  return output.slice(-limit);
}


export interface YahooSearchQuote {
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

export async function searchYahooSymbols(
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

