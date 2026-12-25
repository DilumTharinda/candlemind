import { createSupabaseAdminClient } from "../../db/supabase";
import { fetchWithTimeout } from "../../lib/http";
import type { Env } from "../../types/env";


import {
  type NewsArticleDto,
  type SentimentLabel,
} from "./classifier";
import {
  fetchAlphaVantageNews,
  fetchBybitListings,
  fetchCryptoPanicNews,
  fetchFinnhubNews,
  fetchGoogleListingsRss,
  fetchKuCoinListings,
  fetchMarketauxNews,
  fetchNewsApiArticles,
  fetchOkxListings,
  fetchRssFeed,
} from "./fetchers";
async function persistArticlesToSupabase(
  articles: NewsArticleDto[],
  env?: Env
): Promise<void> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY || articles.length === 0) {
    return;
  }
  try {
    const supabase = createSupabaseAdminClient(env);
    const rows = articles.slice(0, 30).map((a) => ({
      source: a.source,
      title: a.title,
      url: a.url,
      published_at: a.published_at,
      sentiment_score: String(a.sentiment_score),
      related_symbols: a.related_symbols,
      is_listing_event: a.is_listing_event,
    }));
    await supabase.from("news_articles").upsert(rows, { onConflict: "url" });
  } catch {
    // Non-fatal
  }
}

// In-memory aggregated news cache (3 min) & per-source circuit breaker to prevent 429/402/premium spam
const NEWS_CACHE_TTL_MS = 3 * 60 * 1000;
let aggregatedNewsCache: {
  expiresAt: number;
  articles: NewsArticleDto[];
  sourcesUsed: string[];
} | null = null;
const sourceCooldownUntil = new Map<string, number>();

function isSourceOnCooldown(sourceKey: string): boolean {
  const until = sourceCooldownUntil.get(sourceKey);
  if (!until) return false;
  if (Date.now() < until) return true;
  sourceCooldownUntil.delete(sourceKey);
  return false;
}

function recordSourceFailure(sourceKey: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (
    lower.includes("402") ||
    lower.includes("usage_limit") ||
    lower.includes("premium endpoint") ||
    lower.includes("premium plans")
  ) {
    // Quota exhausted or paid-plan gated: suppress retries for 6 hours
    sourceCooldownUntil.set(sourceKey, Date.now() + 6 * 60 * 60 * 1000);
    return;
  }
  if (lower.includes("429") || lower.includes("rate limit")) {
    // Rate-limited (e.g. CoinDesk RSS): back off for 15 minutes
    sourceCooldownUntil.set(sourceKey, Date.now() + 15 * 60 * 1000);
    return;
  }
  // Transient network/timeout error: short 2-minute cooldown
  sourceCooldownUntil.set(sourceKey, Date.now() + 2 * 60 * 1000);
}

export async function fetchAggregatedNews(options: {
  env?: Env;
  symbol?: string;
  sentiment?: SentimentLabel | "all";
  listingsOnly?: boolean;
  limit?: number;
}): Promise<{
  articles: NewsArticleDto[];
  sourcesUsed: string[];
}> {
  const { env, symbol, sentiment = "all", listingsOnly = false, limit = 45 } = options;

  let articles: NewsArticleDto[];
  let sourcesUsed: string[];

  if (
    aggregatedNewsCache &&
    aggregatedNewsCache.expiresAt > Date.now() &&
    aggregatedNewsCache.articles.length > 0
  ) {
    articles = [...aggregatedNewsCache.articles];
    sourcesUsed = [...aggregatedNewsCache.sourcesUsed];
  } else {
    const namedTasks: Array<{
      source: string;
      run: () => Promise<NewsArticleDto[]>;
    }> = [];

    if (env?.FINNHUB_API_KEY && !isSourceOnCooldown("finnhub")) {
      const key = env.FINNHUB_API_KEY;
      namedTasks.push({ source: "finnhub", run: () => fetchFinnhubNews(key) });
    }
    if (env?.NEWSAPI_API_KEY && !isSourceOnCooldown("newsapi")) {
      const key = env.NEWSAPI_API_KEY;
      namedTasks.push({ source: "newsapi", run: () => fetchNewsApiArticles(key) });
    }
    if (env?.MARKETAUX_API_KEY && !isSourceOnCooldown("marketaux")) {
      const key = env.MARKETAUX_API_KEY;
      namedTasks.push({ source: "marketaux", run: () => fetchMarketauxNews(key) });
    }
    if (env?.ALPHAVANTAGE_API_KEY && !isSourceOnCooldown("alphavantage")) {
      const key = env.ALPHAVANTAGE_API_KEY;
      namedTasks.push({
        source: "alphavantage",
        run: () => fetchAlphaVantageNews(key),
      });
    }
    if (env?.CRYPTOPANIC_API_KEY && !isSourceOnCooldown("cryptopanic")) {
      const key = env.CRYPTOPANIC_API_KEY;
      namedTasks.push({
        source: "cryptopanic",
        run: () => fetchCryptoPanicNews(key),
      });
    }

    // Zero-key reliable RSS feeds (Crypto + Stocks/Macro) with per-source cooldown protection
    const rssFeeds: Array<{
      source: string;
      url: string;
      publisher: string;
      max: number;
    }> = [
      {
        source: "coindesk",
        url: "https://www.coindesk.com/arc/outboundfeeds/rss/",
        publisher: "CoinDesk",
        max: 15,
      },
      {
        source: "cointelegraph",
        url: "https://cointelegraph.com/rss",
        publisher: "Cointelegraph",
        max: 15,
      },
      {
        source: "decrypt",
        url: "https://decrypt.co/feed",
        publisher: "Decrypt",
        max: 12,
      },
      {
        source: "yahoo_finance",
        url: "https://feeds.finance.yahoo.com/rss/2.0/headline?s=AAPL,NVDA,TSLA,SPY,GC=F,CL=F,BTC-USD&region=US&lang=en-US",
        publisher: "Yahoo Finance",
        max: 15,
      },
      {
        source: "macro_finance_rss",
        url: "https://news.google.com/rss/search?q=(oil+price+OR+federal+reserve+OR+stock+market+OR+geopolitical+war+OR+investment+ETF)+finance&hl=en-US&gl=US&ceid=US:en",
        publisher: "Global Macro & Finance",
        max: 12,
      },
    ];

    for (const feed of rssFeeds) {
      if (!isSourceOnCooldown(feed.source)) {
        namedTasks.push({
          source: feed.source,
          run: () => fetchRssFeed(feed.url, feed.source, feed.publisher, feed.max),
        });
      }
    }

    const settled = await Promise.allSettled(
      namedTasks.map(async (t) => ({ source: t.source, items: await t.run() }))
    );
    sourcesUsed = [];
    const dedup = new Map<string, NewsArticleDto>();

    settled.forEach((res, idx) => {
      if (res.status === "fulfilled") {
        if (res.value.items.length > 0) {
          sourcesUsed.push(res.value.source);
          for (const item of res.value.items) {
            if (!dedup.has(item.url)) dedup.set(item.url, item);
          }
        }
      } else {
        const src = namedTasks[idx]?.source ?? "unknown";
        recordSourceFailure(src, res.reason);
      }
    });

    articles = Array.from(dedup.values()).sort(
      (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)
    );

    if (articles.length > 0) {
      aggregatedNewsCache = {
        expiresAt: Date.now() + NEWS_CACHE_TTL_MS,
        articles,
        sourcesUsed,
      };
      void persistArticlesToSupabase(articles, env);
    }
  }

  if (symbol && symbol.trim()) {
    const base = symbol.trim().toUpperCase().split("/")[0].split("-")[0];
    articles = articles.filter(
      (a) =>
        a.related_symbols.includes(base) ||
        a.title.toUpperCase().includes(base) ||
        a.summary.toUpperCase().includes(base)
    );
  }

  if (sentiment !== "all") {
    articles = articles.filter((a) => a.sentiment_label === sentiment);
  }

  if (listingsOnly) {
    articles = articles.filter((a) => a.is_listing_event);
  }

  return {
    articles: articles.slice(0, limit),
    sourcesUsed,
  };
}

/* ───────────────────────── Dedicated Exchange Listing & Delisting Feeds (FR-28) ───────────────────────── */


export async function fetchListingAnnouncements(options: {
  env?: Env;
  limit?: number;
}): Promise<{
  articles: NewsArticleDto[];
  sourcesUsed: string[];
}> {
  const { env, limit = 25 } = options;

  const tasks: Array<Promise<{ source: string; items: NewsArticleDto[] }>> = [
    fetchBybitListings("new_crypto", 8).then((items) => ({
      source: "bybit_announcements",
      items,
    })),
    fetchBybitListings("delistings", 6).then((items) => ({
      source: "bybit_announcements",
      items,
    })),
    fetchKuCoinListings("new-listings", 8).then((items) => ({
      source: "kucoin_announcements",
      items,
    })),
    fetchKuCoinListings("delistings", 6).then((items) => ({
      source: "kucoin_announcements",
      items,
    })),
    fetchOkxListings("announcements-new-listings", 8).then((items) => ({
      source: "okx_announcements",
      items,
    })),
    fetchOkxListings("announcements-delistings", 6).then((items) => ({
      source: "okx_announcements",
      items,
    })),
    fetchGoogleListingsRss(10).then((items) => ({
      source: "exchange_listings_rss",
      items,
    })),
  ];

  const settled = await Promise.allSettled(tasks);
  const sourcesSet = new Set<string>();
  const dedup = new Map<string, NewsArticleDto>();

  for (const res of settled) {
    if (res.status === "fulfilled") {
      if (res.value.items.length > 0) {
        sourcesSet.add(res.value.source);
        for (const item of res.value.items) {
          if (!dedup.has(item.url)) dedup.set(item.url, item);
        }
      }
    } else {
      console.warn("Listing source failed:", res.reason);
    }
  }

  const articles = Array.from(dedup.values()).sort(
    (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)
  );

  void persistArticlesToSupabase(articles, env);

  return {
    articles: articles.slice(0, limit),
    sourcesUsed: Array.from(sourcesSet),
  };
}
