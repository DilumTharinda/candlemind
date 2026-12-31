import { fetchWithTimeout } from "../../lib/http";
import { TtlCache } from "../../lib/ttlCache";
import type { Env } from "../../types/env";
import type {
  CmcCoinMetadata,
  CmcLiquidationSummary,
  CmcListingEntry,
} from "./types";

const CMC_BASE_URL = "https://pro-api.coinmarketcap.com";
const TEN_MIN_MS = 10 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const listingsCache = new TtlCache<string, Map<string, CmcListingEntry>>(4);
const infoCache = new TtlCache<string, CmcCoinMetadata>(120);
const liquidationsCache = new TtlCache<string, Map<string, CmcLiquidationSummary>>(4);
const globalLiqCache = new TtlCache<string, CmcLiquidationSummary>(4);
const cgSnapshotCache = new TtlCache<string, CoinGeckoCoinSnapshot>(120);

function numOrNull(val: unknown): number | null {
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function cleanUrl(u: unknown): string | null {
  if (typeof u !== "string") return null;
  const trimmed = u.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return null;
}

function cleanUrls(list: unknown, limit: number): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const url = cleanUrl(item);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
    if (out.length >= limit) break;
  }
  return out;
}

export interface CoinGeckoCoinSnapshot {
  id: string | null;
  name: string | null;
  symbol: string | null;
  rank: number | null;
  logo: string | null;
  price: number | null;
  change24hPct: number | null;
  volume24h: number | null;
  marketCap: number | null;
  marketCapChange24hPct: number | null;
  fdv: number | null;
  circulatingSupply: number | null;
  totalSupply: number | null;
  maxSupply: number | null;
  low24h: number | null;
  high24h: number | null;
  ath: number | null;
  athDate: string | null;
  athChangePct: number | null;
  website: string | null;
  whitepaper: string | null;
  explorers: string[];
  socials: {
    reddit?: string;
    github?: string;
    twitter?: string;
  };
}

const COINGECKO_ID_MAP: Record<string, string> = {
  BTC: "bitcoin",
  XBT: "bitcoin",
  ETH: "ethereum",
  SOL: "solana",
  BNB: "binancecoin",
  XRP: "ripple",
  ADA: "cardano",
  DOGE: "dogecoin",
  AVAX: "avalanche-2",
  DOT: "polkadot",
  LINK: "chainlink",
  LTC: "litecoin",
  MATIC: "matic-network",
  POL: "polygon-ecosystem-token",
  UNI: "uniswap",
  ATOM: "cosmos",
  NEAR: "near",
  SUI: "sui",
  APT: "aptos",
  ARB: "arbitrum",
  OP: "optimism",
  TON: "the-open-network",
  TRX: "tron",
  SHIB: "shiba-inu",
  BCH: "bitcoin-cash",
  PEPE: "pepe",
  AAVE: "aave",
  FIL: "filecoin",
  ICP: "internet-computer",
};

interface CmcListingsResponse {
  data?: Array<{
    id: number;
    name: string;
    symbol: string;
    slug: string;
    cmc_rank?: number;
    circulating_supply?: number;
    total_supply?: number;
    max_supply?: number | null;
    quote?: {
      USD?: {
        price?: number;
        volume_24h?: number;
        volume_change_24h?: number;
        percent_change_24h?: number;
        market_cap?: number;
        market_cap_change_24h?: number;
        fully_diluted_market_cap?: number;
      };
    };
  }>;
}

export async function fetchCmcTopListings(
  env?: Env
): Promise<Map<string, CmcListingEntry> | null> {
  const apiKey = env?.CMC_API_KEY?.trim();
  if (!apiKey) return null;

  const cached = listingsCache.get("top200");
  if (cached) return cached;

  try {
    const res = await fetchWithTimeout(
      `${CMC_BASE_URL}/v1/cryptocurrency/listings/latest?limit=200&convert=USD`,
      {
        headers: {
          "X-CMC_PRO_API_KEY": apiKey,
          Accept: "application/json",
        },
      },
      6000
    );
    if (!res.ok) return null;
    const json = (await res.json()) as CmcListingsResponse;
    const map = new Map<string, CmcListingEntry>();
    for (const row of json.data ?? []) {
      const sym = row.symbol.toUpperCase();
      if (map.has(sym)) continue;
      const usd = row.quote?.USD;
      map.set(sym, {
        id: row.id,
        name: row.name,
        symbol: sym,
        slug: row.slug,
        rank: numOrNull(row.cmc_rank),
        price: numOrNull(usd?.price),
        change24hPct: numOrNull(usd?.percent_change_24h),
        volume24h: numOrNull(usd?.volume_24h),
        volumeChange24hPct: numOrNull(usd?.volume_change_24h),
        marketCap: numOrNull(usd?.market_cap),
        marketCapChange24hPct: numOrNull(usd?.market_cap_change_24h),
        fdv: numOrNull(usd?.fully_diluted_market_cap),
        circulatingSupply: numOrNull(row.circulating_supply),
        totalSupply: numOrNull(row.total_supply),
        maxSupply: numOrNull(row.max_supply),
      });
    }
    listingsCache.set("top200", map, TEN_MIN_MS);
    return map;
  } catch {
    return null;
  }
}

interface CmcInfoItem {
  id?: number;
  logo?: string;
  description?: string;
  category?: string;
  tags?: string[];
  "tag-names"?: string[];
  date_launched?: string | null;
  date_added?: string | null;
  contract_address?: Array<{
    contract_address?: string;
    platform?: {
      name?: string;
      coin?: {
        name?: string;
        symbol?: string;
      };
    };
  }>;
  urls?: {
    website?: string[];
    technical_doc?: string[];
    explorer?: string[];
    reddit?: string[];
    source_code?: string[];
    twitter?: string[];
    chat?: string[];
    message_board?: string[];
    announcement?: string[];
  };
}

interface CmcInfoResponse {
  data?: Record<string, CmcInfoItem | CmcInfoItem[]>;
}

export async function fetchCmcCoinInfo(
  baseSymbol: string,
  env?: Env,
  cmcId?: number | null
): Promise<CmcCoinMetadata | null> {
  const apiKey = env?.CMC_API_KEY?.trim();
  if (!apiKey) return null;

  const sym = baseSymbol.toUpperCase();
  const hasId = typeof cmcId === "number" && Number.isFinite(cmcId) && cmcId > 0;
  const cacheKey = hasId ? `id:${cmcId}` : sym;
  const cached = infoCache.get(cacheKey);
  if (cached) return cached;

  try {
    const query = hasId
      ? `id=${encodeURIComponent(String(cmcId))}`
      : `symbol=${encodeURIComponent(sym)}`;
    const res = await fetchWithTimeout(
      `${CMC_BASE_URL}/v2/cryptocurrency/info?${query}`,
      {
        headers: {
          "X-CMC_PRO_API_KEY": apiKey,
          Accept: "application/json",
        },
      },
      6000
    );
    if (!res.ok) return null;
    const json = (await res.json()) as CmcInfoResponse;
    const rawEntry = hasId ? json.data?.[String(cmcId)] : json.data?.[sym];
    const item = Array.isArray(rawEntry) ? rawEntry[0] : rawEntry;
    if (!item) return null;

    const chatUrls = cleanUrls(item.urls?.chat, 4);
    const telegramUrl = chatUrls.find(
      (u) => /t\.me|telegram/i.test(u)
    );
    const rawTagNames = Array.isArray(item["tag-names"])
      ? item["tag-names"]
      : Array.isArray(item.tags)
        ? item.tags
        : [];
    const tags = rawTagNames
      .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
      .slice(0, 6);
    const contracts = (item.contract_address ?? [])
      .filter(
        (c): c is { contract_address: string; platform?: { name?: string; coin?: { name?: string; symbol?: string } } } =>
          typeof c.contract_address === "string" && c.contract_address.trim().length > 0
      )
      .slice(0, 4)
      .map((c) => ({
        address: c.contract_address.trim(),
        platform: c.platform?.name || c.platform?.coin?.name || "Contract",
      }));

    const meta: CmcCoinMetadata = {
      id: numOrNull(item.id),
      logo: cleanUrl(item.logo),
      website: cleanUrl(item.urls?.website?.[0]),
      whitepaper: cleanUrl(item.urls?.technical_doc?.[0]),
      explorers: cleanUrls(item.urls?.explorer, 6),
      socials: {
        reddit: cleanUrl(item.urls?.reddit?.[0]) ?? undefined,
        github: cleanUrl(item.urls?.source_code?.[0]) ?? undefined,
        twitter: cleanUrl(item.urls?.twitter?.[0]) ?? undefined,
        telegram: telegramUrl,
        chat: chatUrls.length > 0 ? chatUrls : undefined,
        messageBoard:
          cleanUrl(item.urls?.message_board?.[0]) ??
          cleanUrl(item.urls?.announcement?.[0]) ??
          undefined,
      },
      description: item.description?.trim() || null,
      category: item.category?.trim() || null,
      tags: tags.length > 0 ? tags : undefined,
      dateLaunched: item.date_launched ?? item.date_added ?? null,
      contracts: contracts.length > 0 ? contracts : undefined,
    };
    infoCache.set(cacheKey, meta, DAY_MS);
    return meta;
  } catch {
    return null;
  }
}

interface CmcLiqListResponse {
  data?: {
    list?: Array<{
      symbol?: string;
      liquidation_24h?: number;
      long_liquidation_24h?: number;
      short_liquidation_24h?: number;
      long_24h?: number;
      short_24h?: number;
      total_24h?: number;
      quote?: {
        USD?: {
          total_24h?: number;
          long_24h?: number;
          short_24h?: number;
        };
      };
    }>;
    quote?: {
      USD?: {
        total_24h?: number;
        long_24h?: number;
        short_24h?: number;
      };
    };
    total_24h?: number;
    long_24h?: number;
    short_24h?: number;
  };
}

export async function fetchCmcLiquidations(
  baseSymbol: string,
  env?: Env
): Promise<CmcLiquidationSummary | null> {
  const apiKey = env?.CMC_API_KEY?.trim();
  if (!apiKey) return null;

  const sym = baseSymbol.toUpperCase();
  const cachedMap = liquidationsCache.get("by_coin");
  if (cachedMap) {
    return cachedMap.get(sym) ?? globalLiqCache.get("global") ?? null;
  }

  try {
    const res = await fetchWithTimeout(
      `${CMC_BASE_URL}/v5/derivatives/liquidations/cryptocurrency/list/latest?limit=100`,
      {
        headers: {
          "X-CMC_PRO_API_KEY": apiKey,
          Accept: "application/json",
        },
      },
      6000
    );
    if (res.ok) {
      const json = (await res.json()) as CmcLiqListResponse;
      const map = new Map<string, CmcLiquidationSummary>();
      for (const row of json.data?.list ?? []) {
        const s = row.symbol?.toUpperCase();
        if (!s) continue;
        const usd = row.quote?.USD;
        const total = numOrNull(
          usd?.total_24h ?? row.total_24h ?? row.liquidation_24h
        );
        const longV = numOrNull(
          usd?.long_24h ?? row.long_24h ?? row.long_liquidation_24h
        );
        const shortV = numOrNull(
          usd?.short_24h ?? row.short_24h ?? row.short_liquidation_24h
        );
        if (total !== null || longV !== null || shortV !== null) {
          map.set(s, {
            total24hUsd: total ?? ((longV ?? 0) + (shortV ?? 0)),
            long24hUsd: longV,
            short24hUsd: shortV,
            source: "coinmarketcap",
          });
        }
      }
      if (map.size > 0) {
        liquidationsCache.set("by_coin", map, TEN_MIN_MS);
        const hit = map.get(sym);
        if (hit) return hit;
      }
    }
  } catch {
    // Fallback below
  }

  const cachedGlobal = globalLiqCache.get("global");
  if (cachedGlobal) return cachedGlobal;

  try {
    const res = await fetchWithTimeout(
      `${CMC_BASE_URL}/v5/derivatives/liquidations/quotes/latest`,
      {
        headers: {
          "X-CMC_PRO_API_KEY": apiKey,
          Accept: "application/json",
        },
      },
      5000
    );
    if (!res.ok) return null;
    const json = (await res.json()) as CmcLiqListResponse;
    const usd = json.data?.quote?.USD;
    const total = numOrNull(usd?.total_24h ?? json.data?.total_24h);
    const longV = numOrNull(usd?.long_24h ?? json.data?.long_24h);
    const shortV = numOrNull(usd?.short_24h ?? json.data?.short_24h);
    if (total === null && longV === null && shortV === null) return null;
    const summary: CmcLiquidationSummary = {
      total24hUsd: total ?? ((longV ?? 0) + (shortV ?? 0)),
      long24hUsd: longV,
      short24hUsd: shortV,
      source: "coinmarketcap",
    };
    globalLiqCache.set("global", summary, TEN_MIN_MS);
    return summary;
  } catch {
    return null;
  }
}

interface CoinGeckoCoinDetailResponse {
  id?: string;
  name?: string;
  symbol?: string;
  market_cap_rank?: number;
  image?: { small?: string; large?: string };
  links?: {
    homepage?: string[];
    whitepaper?: string;
    blockchain_site?: string[];
    subreddit_url?: string;
    repos_url?: { github?: string[] };
    twitter_screen_name?: string;
  };
  market_data?: {
    current_price?: { usd?: number };
    price_change_percentage_24h?: number;
    total_volume?: { usd?: number };
    market_cap?: { usd?: number };
    market_cap_change_percentage_24h?: number;
    fully_diluted_valuation?: { usd?: number };
    circulating_supply?: number;
    total_supply?: number;
    max_supply?: number | null;
    low_24h?: { usd?: number };
    high_24h?: { usd?: number };
    ath?: { usd?: number };
    ath_date?: { usd?: string };
    ath_change_percentage?: { usd?: number };
  };
}

export async function fetchCoinGeckoCoinSnapshot(
  baseSymbol: string,
  env?: Env
): Promise<CoinGeckoCoinSnapshot | null> {
  const sym = baseSymbol.toUpperCase();
  const cached = cgSnapshotCache.get(sym);
  if (cached) return cached;

  const coinId = COINGECKO_ID_MAP[sym];
  if (!coinId) return null;

  const headers: Record<string, string> = { Accept: "application/json" };
  if (env?.COINGECKO_API_KEY) {
    headers["x-cg-demo-api-key"] = env.COINGECKO_API_KEY;
  }

  try {
    const res = await fetchWithTimeout(
      `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(coinId)}?localization=false&tickers=false&community_data=false&developer_data=false&sparkline=false`,
      { headers },
      6000
    );
    if (!res.ok) return null;
    const json = (await res.json()) as CoinGeckoCoinDetailResponse;
    const md = json.market_data;
    const snap: CoinGeckoCoinSnapshot = {
      id: json.id ?? null,
      name: json.name ?? null,
      symbol: json.symbol?.toUpperCase() ?? sym,
      rank: numOrNull(json.market_cap_rank),
      logo: json.image?.large ?? json.image?.small ?? null,
      price: numOrNull(md?.current_price?.usd),
      change24hPct: numOrNull(md?.price_change_percentage_24h),
      volume24h: numOrNull(md?.total_volume?.usd),
      marketCap: numOrNull(md?.market_cap?.usd),
      marketCapChange24hPct: numOrNull(md?.market_cap_change_percentage_24h),
      fdv: numOrNull(md?.fully_diluted_valuation?.usd),
      circulatingSupply: numOrNull(md?.circulating_supply),
      totalSupply: numOrNull(md?.total_supply),
      maxSupply: numOrNull(md?.max_supply),
      low24h: numOrNull(md?.low_24h?.usd),
      high24h: numOrNull(md?.high_24h?.usd),
      ath: numOrNull(md?.ath?.usd),
      athDate: md?.ath_date?.usd ?? null,
      athChangePct: numOrNull(md?.ath_change_percentage?.usd),
      website: json.links?.homepage?.find(Boolean) ?? null,
      whitepaper: json.links?.whitepaper || null,
      explorers: (json.links?.blockchain_site ?? []).filter(Boolean).slice(0, 6),
      socials: {
        reddit: json.links?.subreddit_url || undefined,
        github: json.links?.repos_url?.github?.[0],
        twitter: json.links?.twitter_screen_name
          ? `https://x.com/${json.links.twitter_screen_name}`
          : undefined,
      },
    };
    cgSnapshotCache.set(sym, snap, TEN_MIN_MS);
    return snap;
  } catch {
    return null;
  }
}
