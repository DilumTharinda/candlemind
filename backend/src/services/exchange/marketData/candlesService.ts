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
  CRYPTO_BASE_PAIRS,
  BROWSER_USER_AGENT,
  FULL_MARKET_CATALOG,
  fetchJsonWithFallback,
  isCryptoMarket,
  toBinanceSymbol,
  type CatalogEntry,
} from "./catalogs";
import { fetchCryptoCandles, normalizeCryptoExchangeId, type CryptoProviderKey } from "./cryptoAdapters";
import { fetchYahooCandles, searchYahooSymbols } from "./yahooAdapter";
const CANDLE_CACHE_TTL_MS = 45 * 1000;
const candleCache = new TtlCache<string, CandleDto[]>(150);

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
  if (cached) {
    return cached;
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
    candleCache.set(cacheKey, candles, CANDLE_CACHE_TTL_MS);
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

  if (normalizedExchFilter) {
    items = items.filter((item) => isCryptoMarket(item.market));
  }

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
