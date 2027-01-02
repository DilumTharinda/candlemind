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
  extractCryptoBase,
  fetchJsonWithFallback,
  isCryptoMarket,
  isUsdQuotedCryptoSymbol,
  toBinanceSymbol,
  type CatalogEntry,
} from "./catalogs";
import {
  COINBASE_USD_BASES,
  fetchCryptoCandles,
  normalizeCryptoExchangeId,
  type CryptoProviderKey,
} from "./cryptoAdapters";
import { fetchYahooCandles, searchYahooSymbols } from "./yahooAdapter";
import { searchTradingViewSymbols } from "./tradingViewSearch";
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
  const normalizedPref = normalizeCryptoExchangeId(preferredExchange);
  const effectivePref =
    isCryptoMarket(market) && (normalizedPref === "usd_index" || isUsdQuotedCryptoSymbol(symbol))
      ? "usd_index"
      : normalizedPref ?? "auto";
  const cacheKey = `${symbol.toUpperCase()}|${market}|${effectivePref}|${timeframe}|${limit}|${endTime ?? "live"}`;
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
        effectivePref === "auto" ? undefined : effectivePref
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

  // 1. Primary: KuCoin + OKX allTickers in parallel (fast, resilient, zero geo-block)
  const [kcRes, okxRes] = await Promise.allSettled([
    fetchJsonWithFallback<{
      data?: {
        ticker?: Array<{
          symbol: string;
          last: string;
          changeRate: string;
          volValue: string;
        }>;
      };
    }>(["https://api.kucoin.com"], "/api/v1/market/allTickers", 4500),
    fetchJsonWithFallback<{
      data?: Array<{
        instId: string;
        last: string;
        open24h: string;
        volCcy24h: string;
      }>;
    }>(["https://www.okx.com"], "/api/v5/market/tickers?instType=SPOT", 4500),
  ]);

  if (okxRes.status === "fulfilled") {
    for (const t of okxRes.value.data ?? []) {
      if (!t.instId.endsWith("-USDT") || Number(t.last) <= 0) continue;
      const flat = t.instId.replace("-", "").toUpperCase();
      const open24 = Number(t.open24h);
      const last = Number(t.last);
      const pct = open24 > 0 ? (((last - open24) / open24) * 100).toFixed(2) : "0.00";
      spotMap.set(flat, {
        symbol: flat,
        lastPrice: t.last,
        priceChangePercent: pct,
        quoteVolume: t.volCcy24h,
      });
      futuresSet.add(flat);
    }
  }
  if (kcRes.status === "fulfilled") {
    for (const t of kcRes.value.data?.ticker ?? []) {
      if (!t.symbol.endsWith("-USDT") || Number(t.last) <= 0) continue;
      const flat = t.symbol.replace("-", "").toUpperCase();
      if (!spotMap.has(flat)) {
        spotMap.set(flat, {
          symbol: flat,
          lastPrice: t.last,
          priceChangePercent: (Number(t.changeRate) * 100).toFixed(2),
          quoteVolume: t.volValue,
        });
      }
      futuresSet.add(flat);
    }
  }
  if (spotMap.size === 0) {
    // Fallback to Binance if both OKX and KuCoin are unreachable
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
  { id: "usd_index", spotLabel: "Crypto USD Index", futuresLabel: "Crypto USD Index", marginLabel: "Crypto USD Index" },
  { id: "binance", spotLabel: "Binance", futuresLabel: "Binance Perp", marginLabel: "Binance Margin" },
  { id: "okx", spotLabel: "OKX", futuresLabel: "OKX Perp", marginLabel: "OKX Margin" },
  { id: "bybit", spotLabel: "Bybit", futuresLabel: "Bybit Perp", marginLabel: "Bybit Margin" },
  { id: "coinbase", spotLabel: "Coinbase", futuresLabel: "Coinbase", marginLabel: "Coinbase" },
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
  const isUsdIndexKeyword =
    needle === "usd" ||
    needle === "usd index" ||
    needle === "usdindex" ||
    needle === "dxy" ||
    needle === "usdx" ||
    needle === "dollar";
  const isUsdPairQuery =
    needle.includes("/usd") ||
    needle.includes("-usd") ||
    (/^[a-z0-9]{2,10}usd$/.test(needle) && !needle.endsWith("usdt") && !needle.endsWith("usdc"));
  const normalizedExchFilter = normalizeCryptoExchangeId(exchangeFilter);

  let items =
    marketFilter === "all"
      ? FULL_MARKET_CATALOG
      : FULL_MARKET_CATALOG.filter((item) => item.market === marketFilter);

  if (normalizedExchFilter === "usd_index") {
    items = items.filter(
      (item) => isCryptoMarket(item.market) && item.exchangeId === "usd_index"
    );
  } else if (normalizedExchFilter) {
    items = items.filter(
      (item) => isCryptoMarket(item.market) && item.exchangeId !== "usd_index"
    );
  }

  if (needle.length > 0) {
    const compactNeedle = needle.replace(/[\s/-]/g, "");
    const isStablecoinPairQuery =
      compactNeedle === "usdtusd" ||
      compactNeedle === "usdcusd" ||
      compactNeedle === "fdusdusd" ||
      compactNeedle === "busdusd" ||
      compactNeedle === "daiusd";
    items = items.filter((item) => {
      const symLower = item.symbol.toLowerCase();
      const compactSym = symLower.replace(/[\s/-]/g, "");
      if (isStablecoinPairQuery) {
        return compactSym === compactNeedle;
      }
      if (
        symLower.includes(needle) ||
        compactSym.includes(compactNeedle) ||
        item.name.toLowerCase().includes(needle) ||
        item.base.toLowerCase().includes(needle) ||
        item.exchange.toLowerCase().includes(needle)
      ) {
        return true;
      }
      if (isUsdIndexKeyword && (item.symbol === "DX-Y.NYB" || item.symbol === "XAU/USD")) {
        return true;
      }
      return false;
    });
  }

  const needsCryptoTickers =
    items.some((i) => isCryptoMarket(i.market)) ||
    (needle.length >= 1 &&
      (marketFilter === "all" || isCryptoMarket(marketFilter)));
  const tickerMap = new Map<string, BinanceTicker24h>();

  // Dynamic live search across TradingView (auto-updates with new listings), multi-exchange crypto & Yahoo Finance
  const dynamicResults: SymbolInfoDto[] = [];

  if (needle.length >= 1) {
    const compactNeedle = needle.replace(/[\s/-]/g, "");
    const strippedBase = needle
      .replace(/[\s/-]?(usdt|usd|eur)$/i, "")
      .replace(/[^a-z0-9^=.-]/gi, "");
    // Preserve full base for stablecoin pairs (e.g. "usdtusd" -> base "usdt", NOT empty)
    const cleanNeedle = strippedBase.length >= 2 ? strippedBase : compactNeedle;
    const cryptoAllowed =
      marketFilter === "all" || isCryptoMarket(marketFilter);

    const [tvMatches, liveCrypto, yahooMatches] = await Promise.all([
      searchTradingViewSymbols(trimmedQuery, marketFilter, normalizedExchFilter ?? undefined),
      cryptoAllowed ? getLiveCryptoUsdtCatalog() : Promise.resolve(null),
      normalizedExchFilter || needle.length < 2
        ? Promise.resolve([])
        : searchYahooSymbols(trimmedQuery, marketFilter),
    ]);

    if (liveCrypto && (cleanNeedle.length >= 2 || isUsdIndexKeyword)) {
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
        const usdPairLower = `${baseLower}/usd`;
        const compactPair = `${baseLower}usdt`;
        const compactUsdPair = `${baseLower}usd`;
        if (isUsdIndexKeyword) {
          if (CRYPTO_BASE_PAIRS.some((c) => c.base === base)) {
            matchedPairs.push({
              base,
              flat,
              ticker,
              hasFutures: liveCrypto.futuresSet.has(flat),
              exact: base === "BTC" || base === "ETH" || base === "SOL",
            });
          }
          continue;
        }
        // Strict matching: NEVER substring-match quote currency ("usdt") against every coin
        if (
          baseLower === cleanNeedle ||
          pairLower === needle ||
          usdPairLower === needle ||
          compactPair === compactNeedle ||
          compactUsdPair === compactNeedle ||
          (cleanNeedle.length >= 2 &&
            !isUsdPairQuery &&
            compactNeedle === cleanNeedle &&
            baseLower.startsWith(cleanNeedle))
        ) {
          matchedPairs.push({
            base,
            flat,
            ticker,
            hasFutures: liveCrypto.futuresSet.has(flat),
            exact:
              baseLower === cleanNeedle ||
              compactPair === compactNeedle ||
              compactUsdPair === compactNeedle,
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

      // Include Crypto USD Index (XXX/USD) first, followed by multi-exchange XXX/USDT rows
      const topMatches = matchedPairs.slice(0, 8);
      for (let idx = 0; idx < topMatches.length; idx++) {
        const m = topMatches[idx];
        tickerMap.set(m.flat, m.ticker);
        const usdSym = `${m.base}/USD`;
        const sym = `${m.base}/USDT`;

        if (
          (marketFilter === "all" || marketFilter === "spot") &&
          (!normalizedExchFilter || normalizedExchFilter === "usd_index")
        ) {
          dynamicResults.push({
            symbol: usdSym,
            market: "spot",
            exchange: "Crypto USD Index",
            exchange_id: "usd_index",
            base: m.base,
            quote: "USD",
            name: `${m.base} / US Dollar Index`,
            price: m.ticker.lastPrice,
            change_24h_percent: m.ticker.priceChangePercent,
            volume_24h: m.ticker.quoteVolume,
          });
        }

        if (normalizedExchFilter === "usd_index") {
          continue;
        }

        // For exact/top matches (incl. "bnbusd", "btcusd", etc.), expose ALL major venues & contract types
        const exchangeVenues = venues.filter((v) => v.id !== "usd_index");
        const rowVenues = idx < 3 || isUsdPairQuery ? exchangeVenues : exchangeVenues.slice(0, 2);

        for (const venue of rowVenues) {
          if (venue.id === "coinbase" && !COINBASE_USD_BASES.has(m.base)) {
            continue;
          }
          const isUsdVenue = venue.id === "coinbase" || venue.id === "kraken";
          const venueSym = isUsdVenue ? usdSym : sym;
          const venueQuote = isUsdVenue ? "USD" : "USDT";
          const venueSpotName = isUsdVenue
            ? `${m.base} / US Dollar Spot`
            : `${m.base} / Tether Spot`;

          if (marketFilter === "all" || marketFilter === "spot") {
            dynamicResults.push({
              symbol: venueSym,
              market: "spot",
              exchange: venue.spotLabel,
              exchange_id: venue.id,
              base: m.base,
              quote: venueQuote,
              name: venueSpotName,
              price: m.ticker.lastPrice,
              change_24h_percent: m.ticker.priceChangePercent,
              volume_24h: m.ticker.quoteVolume,
            });
          }
          if (
            (marketFilter === "all" || marketFilter === "futures") &&
            m.hasFutures &&
            (venue.id === "binance" ||
              venue.id === "okx" ||
              venue.id === "bybit" ||
              venue.id === "kucoin" ||
              venue.id === "gateio" ||
              venue.id === "kraken")
          ) {
            dynamicResults.push({
              symbol: venue.id === "kraken" ? usdSym : sym,
              market: "futures",
              exchange: venue.futuresLabel,
              exchange_id: venue.id,
              base: m.base,
              quote: venue.id === "kraken" ? "USD" : "USDT",
              name:
                venue.id === "kraken"
                  ? `${m.base} / USD Perpetual Futures`
                  : `${m.base} / Tether Perpetual Futures`,
              price: m.ticker.lastPrice,
              change_24h_percent: m.ticker.priceChangePercent,
              volume_24h: m.ticker.quoteVolume,
            });
          }
          if (
            (marketFilter === "margin" || (marketFilter === "all" && idx === 0)) &&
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

    // Enrich TradingView crypto matches with live 24h tickers where available (never misassign BTC price)
    const enrichedTv = tvMatches.map((entry) => {
      if (!isCryptoMarket(entry.market) || !liveCrypto) return entry;
      const flatUsdt = `${entry.base.toUpperCase()}USDT`;
      const isUsdQuote = entry.quote.toUpperCase() === "USD";
      const isStableBase =
        entry.base.toUpperCase() === "USDT" ||
        entry.base.toUpperCase() === "USDC" ||
        entry.base.toUpperCase() === "FDUSD" ||
        entry.base.toUpperCase() === "BUSD";
      if (isStableBase && isUsdQuote) return entry;
      const tick = liveCrypto.spotMap.get(flatUsdt);
      if (!tick) return entry;
      tickerMap.set(flatUsdt, tick);
      return {
        ...entry,
        price: tick.lastPrice,
        change_24h_percent: tick.priceChangePercent,
        volume_24h: tick.quoteVolume,
      };
    });

    dynamicResults.push(...enrichedTv, ...yahooMatches);
  } else if (needsCryptoTickers) {
    try {
      const uniqueCrypto = Array.from(
        new Set(
          items
            .filter((i) => isCryptoMarket(i.market))
            .map((i) => `${extractCryptoBase(i.symbol)}USDT`)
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
      ? tickerMap.get(`${extractCryptoBase(item.symbol)}USDT`) ??
        tickerMap.get(toBinanceSymbol(item.symbol))
      : undefined;
    const isUsdIdx = isCrypto && item.exchangeId === "usd_index";
    const defaultExchId = isCrypto
      ? isUsdIdx
        ? "usd_index"
        : normalizedExchFilter ?? "kucoin"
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

  const merged = Array.from(seen.values());
  if (needle.length >= 1) {
    const compactNeedle = needle.replace(/[\s/-]/g, "");
    merged.sort((a, b) => {
      const aCompact = a.symbol.toLowerCase().replace(/[\s/-]/g, "");
      const bCompact = b.symbol.toLowerCase().replace(/[\s/-]/g, "");
      const aExactSym = aCompact === compactNeedle ? 1 : 0;
      const bExactSym = bCompact === compactNeedle ? 1 : 0;
      if (aExactSym !== bExactSym) return bExactSym - aExactSym;

      const aExactBase = a.base.toLowerCase() === compactNeedle ? 1 : 0;
      const bExactBase = b.base.toLowerCase() === compactNeedle ? 1 : 0;
      if (aExactBase !== bExactBase) return bExactBase - aExactBase;

      return Number(b.volume_24h || 0) - Number(a.volume_24h || 0);
    });
  }

  return merged;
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
