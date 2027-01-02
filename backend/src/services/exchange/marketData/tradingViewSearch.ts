import { fetchWithTimeout } from "../../../lib/http";
import { TtlCache } from "../../../lib/ttlCache";
import type { MarketCategory, SymbolInfoDto } from "../../../schemas/market";
import { BROWSER_USER_AGENT } from "./catalogs";

const TV_SEARCH_URL = "https://symbol-search.tradingview.com/symbol_search/v3/";
const TV_CACHE_TTL_MS = 60 * 1000; // 60s cache so new TradingView listings appear automatically

const tvSearchCache = new TtlCache<string, SymbolInfoDto[]>(200);

export interface RawTradingViewSymbol {
  symbol?: string;
  description?: string;
  type?: string;
  exchange?: string;
  currency_code?: string;
  base_currency_code?: string;
  typespecs?: string[];
  prefix?: string;
  is_primary_listing?: boolean;
}

const KNOWN_CRYPTO_QUOTES = [
  "FDUSD",
  "USDT",
  "USDC",
  "BUSD",
  "USD",
  "EUR",
  "GBP",
  "JPY",
  "BTC",
  "ETH",
  "TRY",
  "KRW",
  "BRL",
  "AUD",
  "CAD",
];

const MARKET_TO_TV_TYPE: Record<Exclude<MarketCategory, "all">, string | undefined> = {
  spot: "crypto",
  futures: "crypto",
  margin: "crypto",
  stocks: "stock",
  etfs: "fund",
  forex: "forex",
  indices: "index",
  commodities: "futures",
  bonds: "bond",
};

const EXCH_FILTER_TO_TV: Record<string, string> = {
  binance: "BINANCE",
  okx: "OKX",
  bybit: "BYBIT",
  coinbase: "COINBASE",
  kucoin: "KUCOIN",
  gateio: "GATEIO",
  mexc: "MEXC",
  kraken: "KRAKEN",
  usd_index: "CRYPTO",
};

const TV_EXCH_TO_ID: Record<string, string> = {
  BINANCE: "binance",
  BINANCEUS: "binance",
  OKX: "okx",
  BYBIT: "bybit",
  COINBASE: "coinbase",
  KUCOIN: "kucoin",
  GATEIO: "gateio",
  MEXC: "mexc",
  KRAKEN: "kraken",
  BITSTAMP: "bitstamp",
  BITGET: "bitget",
  CRYPTO: "usd_index",
  INDEX: "usd_index",
  CRYPTOCAP: "usd_index",
};

export function stripHtmlTags(input: string | undefined): string {
  if (!input) return "";
  return input.replace(/<[^>]*>/g, "").trim();
}

export function mapTradingViewMarket(
  rawType: string | undefined,
  typespecs: string[] | undefined,
  cleanSymbol: string
): MarketCategory | null {
  const t = (rawType ?? "").toLowerCase();
  const specs = (typespecs ?? []).map((s) => s.toLowerCase());
  const upperSym = cleanSymbol.toUpperCase();
  const isPerp =
    upperSym.endsWith(".P") ||
    upperSym.endsWith("PERP") ||
    specs.includes("swap") ||
    specs.includes("perpetual") ||
    specs.includes("futures");

  if (t === "crypto") {
    return isPerp ? "futures" : "spot";
  }
  if (t === "stock" || t === "dr") {
    return "stocks";
  }
  if (t === "fund" || t === "etf") {
    return "etfs";
  }
  if (t === "forex") {
    return "forex";
  }
  if (t === "index") {
    return "indices";
  }
  if (t === "bond") {
    return "bonds";
  }
  if (t === "commodity" || t === "futures" || t === "cfd") {
    return "commodities";
  }
  return null;
}

export function normalizeTradingViewSymbol(
  raw: RawTradingViewSymbol
): SymbolInfoDto | null {
  const rawSym = stripHtmlTags(raw.symbol).toUpperCase();
  if (!rawSym) return null;

  const market = mapTradingViewMarket(raw.type, raw.typespecs, rawSym);
  if (!market) return null;

  const tvExch = stripHtmlTags(raw.exchange || raw.prefix?.replace(":", "")).toUpperCase();
  const exchangeId =
    TV_EXCH_TO_ID[tvExch] ??
    (tvExch ? tvExch.toLowerCase().replace(/[^a-z0-9_]/g, "") : market);

  let symbol = rawSym;
  let base = stripHtmlTags(raw.base_currency_code).toUpperCase();
  let quote = stripHtmlTags(raw.currency_code).toUpperCase();

  if (market === "spot" || market === "futures") {
    const stripped = rawSym.replace(/\.P$/i, "").replace(/PERP$/i, "");
    if (base && quote && base !== quote && !stripped.includes("/")) {
      symbol = `${base}/${quote}`;
    } else if (stripped.includes("/")) {
      const [b, q] = stripped.split("/");
      base = base || b;
      quote = quote || q;
      symbol = `${base}/${quote}`;
    } else {
      let matched = false;
      for (const q of KNOWN_CRYPTO_QUOTES) {
        if (stripped.endsWith(q) && stripped.length > q.length) {
          base = stripped.slice(0, -q.length);
          quote = q;
          symbol = `${base}/${quote}`;
          matched = true;
          break;
        }
      }
      if (!matched) {
        base = base || stripped;
        quote = quote || "USD";
        symbol = stripped;
      }
    }
  } else if (market === "forex") {
    const stripped = rawSym.replace(/[^A-Z]/g, "");
    if (stripped.length === 6) {
      base = stripped.slice(0, 3);
      quote = stripped.slice(3);
      symbol = `${base}/${quote}`;
    } else {
      base = base || rawSym;
      quote = quote || "USD";
    }
  } else {
    base = base || rawSym;
    quote = quote || "USD";
  }

  const exchangeLabel =
    exchangeId === "usd_index"
      ? "Crypto USD Index"
      : market === "futures" && tvExch
        ? `${tvExch} Perp`
        : tvExch || market.toUpperCase();

  const description = stripHtmlTags(raw.description) || `${base} / ${quote}`;

  return {
    symbol,
    market,
    exchange: exchangeLabel,
    exchange_id: exchangeId,
    base,
    quote,
    name: description,
    price: null,
    change_24h_percent: null,
    volume_24h: null,
  };
}

export async function searchTradingViewSymbols(
  query: string,
  marketFilter: MarketCategory | "all" = "all",
  exchangeFilter?: string
): Promise<SymbolInfoDto[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  const exchKey = (exchangeFilter ?? "").toLowerCase();
  const cacheKey = `${trimmed.toLowerCase()}|${marketFilter}|${exchKey}`;
  const cached = tvSearchCache.get(cacheKey);
  if (cached) return cached;

  const params = new URLSearchParams({
    text: trimmed,
    hl: "0",
    lang: "en",
    domain: "production",
    start: "0",
  });

  if (marketFilter !== "all") {
    const tvType = MARKET_TO_TV_TYPE[marketFilter];
    if (tvType) params.set("search_type", tvType);
  }
  if (exchKey && EXCH_FILTER_TO_TV[exchKey]) {
    params.set("exchange", EXCH_FILTER_TO_TV[exchKey]);
  }

  try {
    const res = await fetchWithTimeout(
      `${TV_SEARCH_URL}?${params.toString()}`,
      {
        headers: {
          Origin: "https://www.tradingview.com",
          Referer: "https://www.tradingview.com/",
          Accept: "application/json",
          "User-Agent": BROWSER_USER_AGENT,
        },
      },
      4_500
    );
    if (!res.ok) return [];

    const json = (await res.json()) as
      | RawTradingViewSymbol[]
      | { symbols?: RawTradingViewSymbol[] };
    const rawList = Array.isArray(json)
      ? json
      : Array.isArray(json?.symbols)
        ? json.symbols
        : [];

    const deduped = new Map<string, SymbolInfoDto>();
    for (const raw of rawList) {
      const normalized = normalizeTradingViewSymbol(raw);
      if (!normalized) continue;
      if (marketFilter !== "all" && normalized.market !== marketFilter) {
        continue;
      }
      if (
        exchKey &&
        exchKey !== "all" &&
        (normalized.exchange_id ?? "").toLowerCase() !== exchKey
      ) {
        continue;
      }
      const key = `${normalized.symbol.toUpperCase()}:${normalized.market}:${normalized.exchange_id ?? normalized.exchange.toLowerCase()}`;
      if (!deduped.has(key)) {
        deduped.set(key, normalized);
        if (deduped.size >= 30) break;
      }
    }

    const results = Array.from(deduped.values());
    tvSearchCache.set(cacheKey, results, TV_CACHE_TTL_MS);
    return results;
  } catch {
    return [];
  }
}
