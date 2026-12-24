import { createSupabaseAdminClient } from "../../db/supabase";
import { fetchWithTimeout } from "../../lib/http";
import type { Env } from "../../types/env";

const NEWS_FETCH_TIMEOUT_MS = 7_000;

export type SentimentLabel = "bullish" | "bearish" | "neutral";

export interface NewsArticleDto {
  id: string;
  source: string;
  publisher: string;
  title: string;
  summary: string;
  url: string;
  image_url: string | null;
  published_at: string;
  sentiment_score: number;
  sentiment_label: SentimentLabel;
  related_symbols: string[];
  is_listing_event: boolean;
  listing_type: "listing" | "delisting" | null;
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const BULLISH_KEYWORDS = [
  "surge",
  "surges",
  "rally",
  "rallies",
  "bullish",
  "breakout",
  "all-time high",
  "ath",
  "inflow",
  "inflows",
  "etf approved",
  "adoption",
  "partnership",
  "launch",
  "launches",
  "upgrade",
  "soars",
  "gains",
  "record high",
  "accumulate",
  "accumulation",
  "rebound",
  "recovery",
  "listing",
  "lists",
  "beats",
  "growth",
  "buy",
  "outperform",
];

const BEARISH_KEYWORDS = [
  "crash",
  "crashes",
  "plunge",
  "plunges",
  "bearish",
  "hack",
  "hacked",
  "exploit",
  "sec sues",
  "lawsuit",
  "ban",
  "banned",
  "delist",
  "delisting",
  "delists",
  "outflow",
  "outflows",
  "liquidation",
  "liquidations",
  "bankrupt",
  "bankruptcy",
  "fraud",
  "dump",
  "drops",
  "falls",
  "sell-off",
  "selloff",
  "warning",
  "investigation",
  "shock",
  "debt",
  "paused",
  "risk",
  "slump",
  "tumbles",
];

const LISTING_PATTERNS = [
  /\bnew listing\b/i,
  /\bwill list\b/i,
  /\blists?\s+[a-z0-9]{2,10}\b/i,
  /\blisted on\b/i,
  /\btrading pair\b/i,
  /\bperpetual contract.*launch/i,
  /\bspot trading.*open/i,
];

const DELISTING_PATTERNS = [
  /\bdelist(s|ed|ing)?\b/i,
  /\bremov(e|es|ing)\s+.*trading pair/i,
  /\bsuspend(s|ed|ing)?\s+trading\b/i,
];

const KNOWN_COINS: Array<{ symbol: string; aliases: string[] }> = [
  { symbol: "BTC", aliases: ["bitcoin", "btc"] },
  { symbol: "ETH", aliases: ["ethereum", "eth", "ether"] },
  { symbol: "SOL", aliases: ["solana", "sol"] },
  { symbol: "BNB", aliases: ["bnb", "binance coin"] },
  { symbol: "XRP", aliases: ["xrp", "ripple"] },
  { symbol: "ADA", aliases: ["cardano", "ada"] },
  { symbol: "DOGE", aliases: ["dogecoin", "doge"] },
  { symbol: "AVAX", aliases: ["avalanche", "avax"] },
  { symbol: "LINK", aliases: ["chainlink", "link"] },
  { symbol: "DOT", aliases: ["polkadot", "dot"] },
  { symbol: "LTC", aliases: ["litecoin", "ltc"] },
  { symbol: "SUI", aliases: ["sui"] },
  { symbol: "ARB", aliases: ["arbitrum", "arb"] },
  { symbol: "OP", aliases: ["optimism"] },
  { symbol: "ATOM", aliases: ["cosmos", "atom"] },
  { symbol: "NEAR", aliases: ["near protocol"] },
  { symbol: "AAPL", aliases: ["apple", "aapl"] },
  { symbol: "NVDA", aliases: ["nvidia", "nvda"] },
  { symbol: "TSLA", aliases: ["tesla", "tsla"] },
  { symbol: "MSFT", aliases: ["microsoft", "msft"] },
  { symbol: "GOOGL", aliases: ["alphabet", "google", "googl"] },
  { symbol: "AMZN", aliases: ["amazon", "amzn"] },
  { symbol: "META", aliases: ["meta platforms"] },
  { symbol: "SPY", aliases: ["s&p 500", "sp500", "spy"] },
  { symbol: "GOLD", aliases: ["gold", "xau"] },
];

function stripHtml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function scoreHeadlineSentiment(text: string): {
  score: number;
  label: SentimentLabel;
} {
  const lower = text.toLowerCase();
  let hits = 0;
  let total = 0;

  for (const kw of BULLISH_KEYWORDS) {
    if (lower.includes(kw)) {
      hits += 1;
      total += 1;
    }
  }
  for (const kw of BEARISH_KEYWORDS) {
    if (lower.includes(kw)) {
      hits -= 1;
      total += 1;
    }
  }

  if (total === 0) return { score: 0, label: "neutral" };
  const raw = Math.max(-1, Math.min(1, hits / Math.max(total, 2)));
  const score = Math.round(raw * 100) / 100;
  const label: SentimentLabel =
    score >= 0.2 ? "bullish" : score <= -0.2 ? "bearish" : "neutral";
  return { score, label };
}

export function detectListingEvent(text: string): {
  isListing: boolean;
  listingType: "listing" | "delisting" | null;
} {
  for (const rx of DELISTING_PATTERNS) {
    if (rx.test(text)) return { isListing: true, listingType: "delisting" };
  }
  for (const rx of LISTING_PATTERNS) {
    if (rx.test(text)) return { isListing: true, listingType: "listing" };
  }
  return { isListing: false, listingType: null };
}

export function extractRelatedSymbols(
  text: string,
  extraTags: string[] = []
): string[] {
  const found = new Set<string>();
  const lower = text.toLowerCase();

  for (const tag of extraTags) {
    const clean = tag.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (clean.length >= 2 && clean.length <= 6) {
      if (KNOWN_COINS.some((c) => c.symbol === clean)) found.add(clean);
    }
  }

  for (const coin of KNOWN_COINS) {
    for (const alias of coin.aliases) {
      const rx = new RegExp(`\\b${alias}\\b`, "i");
      if (rx.test(lower)) {
        found.add(coin.symbol);
        break;
      }
    }
  }

  return Array.from(found);
}

/* ───────────────────────── RSS Helper (CoinDesk, Cointelegraph, Decrypt, Yahoo) ───────────────────────── */

async function fetchRssFeed(
  url: string,
  sourceKey: string,
  publisherName: string,
  limit = 15
): Promise<NewsArticleDto[]> {
  const res = await fetchWithTimeout(
    url,
    {
      headers: {
        Accept: "application/rss+xml, application/xml, text/xml, */*",
        "User-Agent": BROWSER_UA,
      },
    },
    NEWS_FETCH_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`${publisherName} RSS HTTP ${res.status}`);
  const xml = await res.text();
  const itemMatches = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) ?? [];

  const out: NewsArticleDto[] = [];
  for (let i = 0; i < Math.min(itemMatches.length, limit); i++) {
    const block = itemMatches[i];
    const titleM = block.match(/<title>([\s\S]*?)<\/title>/);
    const linkM = block.match(/<link>([\s\S]*?)<\/link>/);
    const descM = block.match(/<description>([\s\S]*?)<\/description>/);
    const pubM = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/);
    const imgM =
      block.match(/<media:content[^>]+url=["']([^"']+)["']/i) ??
      block.match(/<media:thumbnail[^>]+url=["']([^"']+)["']/i) ??
      block.match(/<enclosure[^>]+url=["']([^"']+)["']/i) ??
      block.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);

    if (!titleM || !linkM) continue;
    const title = stripHtml(titleM[1]);
    const link = stripHtml(linkM[1]);
    if (!title || !link) continue;

    const summary = descM
      ? stripHtml(descM[1]).slice(0, 420)
      : "Open the full article from the source link below for complete coverage.";
    const pubMs = pubM ? Date.parse(stripHtml(pubM[1])) : Date.now();
    const combined = `${title} ${summary}`;
    const sent = scoreHeadlineSentiment(combined);
    const listing = detectListingEvent(combined);

    out.push({
      id: `${sourceKey}-${i}-${pubMs || Date.now()}`,
      source: sourceKey,
      publisher: publisherName,
      title,
      summary,
      url: link,
      image_url: imgM ? imgM[1] : null,
      published_at: new Date(
        Number.isNaN(pubMs) ? Date.now() : pubMs
      ).toISOString(),
      sentiment_score: sent.score,
      sentiment_label: sent.label,
      related_symbols: extractRelatedSymbols(combined),
      is_listing_event: listing.isListing,
      listing_type: listing.listingType,
    });
  }
  return out;
}

/* ───────────────────────── API Key Providers (Finnhub, NewsAPI, Marketaux, AlphaVantage, CryptoPanic) ───────────────────────── */

async function fetchCryptoPanicNews(apiKey: string): Promise<NewsArticleDto[]> {
  const res = await fetchWithTimeout(
    `https://cryptopanic.com/api/v1/posts/?auth_token=${encodeURIComponent(apiKey)}&public=true&kind=news`,
    { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
    NEWS_FETCH_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`CryptoPanic HTTP ${res.status}`);
  const data = (await res.json()) as {
    results?: Array<{
      id: number;
      title: string;
      url: string;
      published_at: string;
      source?: { title?: string };
      currencies?: Array<{ code: string }>;
    }>;
  };

  return (data.results ?? []).map((item) => {
    const sent = scoreHeadlineSentiment(item.title);
    const listing = detectListingEvent(item.title);
    const tags = (item.currencies ?? []).map((c) => c.code);
    return {
      id: `cp-${item.id}`,
      source: "cryptopanic",
      publisher: item.source?.title || "CryptoPanic",
      title: item.title,
      summary: `${item.title} — reported via ${item.source?.title || "CryptoPanic"}.`,
      url: item.url,
      image_url: null,
      published_at: item.published_at,
      sentiment_score: sent.score,
      sentiment_label: sent.label,
      related_symbols: extractRelatedSymbols(item.title, tags),
      is_listing_event: listing.isListing,
      listing_type: listing.listingType,
    };
  });
}

async function fetchNewsApiArticles(apiKey: string): Promise<NewsArticleDto[]> {
  const query = encodeURIComponent(
    'bitcoin OR crypto OR ethereum OR "stock market" OR nvidia OR gold'
  );
  const res = await fetchWithTimeout(
    `https://newsapi.org/v2/everything?q=${query}&language=en&sortBy=publishedAt&pageSize=20&apiKey=${encodeURIComponent(apiKey)}`,
    { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
    NEWS_FETCH_TIMEOUT_MS
  );
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`NewsAPI HTTP ${res.status}: ${body.slice(0, 160)}`);
  }
  const data = (await res.json()) as {
    articles?: Array<{
      title: string;
      description?: string | null;
      url: string;
      urlToImage?: string | null;
      publishedAt: string;
      source?: { name?: string };
    }>;
  };

  return (data.articles ?? [])
    .filter((a) => Boolean(a.title && a.url && a.title !== "[Removed]"))
    .map((item, idx) => {
      const summary = item.description
        ? stripHtml(item.description).slice(0, 420)
        : "Open the full article below for complete details.";
      const combined = `${item.title} ${summary}`;
      const sent = scoreHeadlineSentiment(combined);
      const listing = detectListingEvent(combined);
      return {
        id: `na-${idx}-${Date.parse(item.publishedAt) || Date.now()}`,
        source: "newsapi",
        publisher: item.source?.name || "NewsAPI",
        title: item.title,
        summary,
        url: item.url,
        image_url: item.urlToImage ?? null,
        published_at: item.publishedAt,
        sentiment_score: sent.score,
        sentiment_label: sent.label,
        related_symbols: extractRelatedSymbols(combined),
        is_listing_event: listing.isListing,
        listing_type: listing.listingType,
      };
    });
}

async function fetchFinnhubNews(apiKey: string): Promise<NewsArticleDto[]> {
  const categories = ["crypto", "general", "forex"];
  const settled = await Promise.allSettled(
    categories.map(async (cat) => {
      const res = await fetchWithTimeout(
        `https://finnhub.io/api/v1/news?category=${cat}&token=${encodeURIComponent(apiKey)}`,
        { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
        NEWS_FETCH_TIMEOUT_MS
      );
      if (!res.ok) throw new Error(`Finnhub ${cat} HTTP ${res.status}`);
      return (await res.json()) as Array<{
        id: number;
        headline: string;
        summary?: string;
        image?: string;
        url: string;
        source?: string;
        datetime: number;
        related?: string;
      }>;
    })
  );

  const out: NewsArticleDto[] = [];
  for (const r of settled) {
    if (r.status !== "fulfilled") continue;
    for (const item of r.value.slice(0, 12)) {
      if (!item.headline || !item.url) continue;
      const summary = item.summary
        ? stripHtml(item.summary).slice(0, 420)
        : "Open the full article below for complete details.";
      const combined = `${item.headline} ${summary}`;
      const sent = scoreHeadlineSentiment(combined);
      const listing = detectListingEvent(combined);
      const extra = item.related ? item.related.split(",") : [];
      out.push({
        id: `fh-${item.id}`,
        source: "finnhub",
        publisher: item.source || "Finnhub",
        title: item.headline,
        summary,
        url: item.url,
        image_url: item.image || null,
        published_at: new Date(item.datetime * 1000).toISOString(),
        sentiment_score: sent.score,
        sentiment_label: sent.label,
        related_symbols: extractRelatedSymbols(combined, extra),
        is_listing_event: listing.isListing,
        listing_type: listing.listingType,
      });
    }
  }
  return out;
}

async function fetchMarketauxNews(apiKey: string): Promise<NewsArticleDto[]> {
  const res = await fetchWithTimeout(
    `https://api.marketaux.com/v1/news/all?language=en&limit=10&api_token=${encodeURIComponent(apiKey)}`,
    { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
    NEWS_FETCH_TIMEOUT_MS
  );
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(`Marketaux HTTP ${res.status}: ${body.slice(0, 160)}`);
  }
  const json = (await res.json()) as {
    data?: Array<{
      uuid: string;
      title: string;
      description?: string;
      snippet?: string;
      image_url?: string | null;
      url: string;
      source?: string;
      published_at: string;
      entities?: Array<{ symbol?: string; sentiment_score?: number | null }>;
    }>;
  };

  return (json.data ?? [])
    .filter((i) => Boolean(i.title && i.url))
    .map((item) => {
      const summary = stripHtml(
        item.description || item.snippet || "Open source link for full article."
      ).slice(0, 420);
      const entityScores = (item.entities ?? [])
        .map((e) => e.sentiment_score)
        .filter((s): s is number => typeof s === "number");
      const fallback = scoreHeadlineSentiment(`${item.title} ${summary}`);
      const score =
        entityScores.length > 0
          ? Math.round(
              (entityScores.reduce((a, b) => a + b, 0) / entityScores.length) *
                100
            ) / 100
          : fallback.score;
      const label: SentimentLabel =
        score >= 0.15 ? "bullish" : score <= -0.15 ? "bearish" : "neutral";
      const listing = detectListingEvent(`${item.title} ${summary}`);
      const tags = (item.entities ?? [])
        .map((e) => e.symbol ?? "")
        .filter(Boolean);

      return {
        id: `mx-${item.uuid}`,
        source: "marketaux",
        publisher: item.source || "Marketaux",
        title: item.title,
        summary,
        url: item.url,
        image_url: item.image_url ?? null,
        published_at: item.published_at,
        sentiment_score: score,
        sentiment_label: label,
        related_symbols: extractRelatedSymbols(`${item.title} ${summary}`, tags),
        is_listing_event: listing.isListing,
        listing_type: listing.listingType,
      };
    });
}

async function fetchAlphaVantageNews(apiKey: string): Promise<NewsArticleDto[]> {
  const res = await fetchWithTimeout(
    `https://www.alphavantage.co/query?function=NEWS_SENTIMENT&limit=15&apikey=${encodeURIComponent(apiKey)}`,
    { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
    NEWS_FETCH_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`AlphaVantage HTTP ${res.status}`);
  const json = (await res.json()) as {
    Information?: string;
    Note?: string;
    feed?: Array<{
      title: string;
      summary?: string;
      banner_image?: string | null;
      url: string;
      source?: string;
      time_published?: string;
      overall_sentiment_score?: number;
      ticker_sentiment?: Array<{ ticker?: string }>;
    }>;
  };
  if (!json.feed && (json.Information || json.Note)) {
    throw new Error(`AlphaVantage: ${json.Information || json.Note}`);
  }

  return (json.feed ?? [])
    .filter((i) => Boolean(i.title && i.url))
    .slice(0, 15)
    .map((item, idx) => {
      let publishedIso = new Date().toISOString();
      if (item.time_published && item.time_published.length >= 13) {
        const tp = item.time_published;
        const formatted = `${tp.slice(0, 4)}-${tp.slice(4, 6)}-${tp.slice(6, 8)}T${tp.slice(9, 11)}:${tp.slice(11, 13)}:00Z`;
        if (!Number.isNaN(Date.parse(formatted))) publishedIso = formatted;
      }
      const summary = item.summary
        ? stripHtml(item.summary).slice(0, 420)
        : "Open source link for full article.";
      const rawScore =
        typeof item.overall_sentiment_score === "number"
          ? Math.max(-1, Math.min(1, item.overall_sentiment_score))
          : scoreHeadlineSentiment(`${item.title} ${summary}`).score;
      const score = Math.round(rawScore * 100) / 100;
      const label: SentimentLabel =
        score >= 0.15 ? "bullish" : score <= -0.15 ? "bearish" : "neutral";
      const listing = detectListingEvent(`${item.title} ${summary}`);
      const tags = (item.ticker_sentiment ?? [])
        .map((t) => (t.ticker ?? "").replace("CRYPTO:", "").replace("FOREX:", ""))
        .filter(Boolean);

      return {
        id: `av-${idx}-${Date.parse(publishedIso)}`,
        source: "alphavantage",
        publisher: item.source || "Alpha Vantage",
        title: item.title,
        summary,
        url: item.url,
        image_url: item.banner_image ?? null,
        published_at: publishedIso,
        sentiment_score: score,
        sentiment_label: label,
        related_symbols: extractRelatedSymbols(`${item.title} ${summary}`, tags),
        is_listing_event: listing.isListing,
        listing_type: listing.listingType,
      };
    });
}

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

async function fetchBybitListings(
  type: "new_crypto" | "delistings",
  limit = 10
): Promise<NewsArticleDto[]> {
  const res = await fetchWithTimeout(
    `https://api.bybit.com/v5/announcements/index?locale=en-US&type=${type}&limit=${limit}`,
    { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
    NEWS_FETCH_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`Bybit ${type} HTTP ${res.status}`);
  const json = (await res.json()) as {
    result?: {
      list?: Array<{
        title?: string;
        description?: string;
        url?: string;
        dateTimestamp?: number;
      }>;
    };
  };

  const listingType: "listing" | "delisting" =
    type === "delistings" ? "delisting" : "listing";

  return (json.result?.list ?? [])
    .filter((i) => Boolean(i.title && i.url))
    .map((item, idx) => {
      const title = stripHtml(item.title ?? "");
      const summary = item.description
        ? stripHtml(item.description).slice(0, 420)
        : `Official Bybit ${listingType === "delisting" ? "delisting" : "new listing"} announcement.`;
      const ts = item.dateTimestamp || Date.now();
      return {
        id: `bybit-${type}-${idx}-${ts}`,
        source: "bybit_announcements",
        publisher: "Bybit Announcements",
        title,
        summary,
        url: item.url ?? "https://announcements.bybit.com/",
        image_url: null,
        published_at: new Date(ts).toISOString(),
        sentiment_score: listingType === "delisting" ? -0.45 : 0.45,
        sentiment_label: listingType === "delisting" ? "bearish" : "bullish",
        related_symbols: extractRelatedSymbols(`${title} ${summary}`),
        is_listing_event: true,
        listing_type: listingType,
      };
    });
}

async function fetchKuCoinListings(
  annType: "new-listings" | "delistings",
  limit = 10
): Promise<NewsArticleDto[]> {
  const res = await fetchWithTimeout(
    `https://api.kucoin.com/api/v3/announcements?annType=${annType}&lang=en_US&pageSize=${limit}`,
    { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
    NEWS_FETCH_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`KuCoin ${annType} HTTP ${res.status}`);
  const json = (await res.json()) as {
    data?: {
      items?: Array<{
        annId?: number;
        annTitle?: string;
        annDesc?: string;
        annUrl?: string;
        cTime?: number;
      }>;
    };
  };

  const listingType: "listing" | "delisting" =
    annType === "delistings" ? "delisting" : "listing";

  return (json.data?.items ?? [])
    .filter((i) => Boolean(i.annTitle && i.annUrl))
    .map((item) => {
      const title = stripHtml(item.annTitle ?? "");
      const summary = item.annDesc
        ? stripHtml(item.annDesc).slice(0, 420)
        : `Official KuCoin ${listingType === "delisting" ? "delisting" : "new listing"} announcement.`;
      const ts = item.cTime || Date.now();
      return {
        id: `kucoin-${annType}-${item.annId ?? ts}`,
        source: "kucoin_announcements",
        publisher: "KuCoin Announcements",
        title,
        summary,
        url: item.annUrl ?? "https://www.kucoin.com/announcement",
        image_url: null,
        published_at: new Date(ts).toISOString(),
        sentiment_score: listingType === "delisting" ? -0.45 : 0.45,
        sentiment_label: listingType === "delisting" ? "bearish" : "bullish",
        related_symbols: extractRelatedSymbols(`${title} ${summary}`),
        is_listing_event: true,
        listing_type: listingType,
      };
    });
}

async function fetchOkxListings(
  annType: "announcements-new-listings" | "announcements-delistings",
  limit = 10
): Promise<NewsArticleDto[]> {
  const res = await fetchWithTimeout(
    `https://www.okx.com/api/v5/support/announcements?annType=${annType}`,
    { headers: { Accept: "application/json", "User-Agent": BROWSER_UA } },
    NEWS_FETCH_TIMEOUT_MS
  );
  if (!res.ok) throw new Error(`OKX ${annType} HTTP ${res.status}`);
  const json = (await res.json()) as {
    data?: Array<{
      details?: Array<{
        title?: string;
        url?: string;
        pTime?: string;
      }>;
    }>;
  };

  const listingType: "listing" | "delisting" =
    annType === "announcements-delistings" ? "delisting" : "listing";
  const details = json.data?.[0]?.details ?? [];

  return details
    .filter((i) => Boolean(i.title && i.url))
    .slice(0, limit)
    .map((item, idx) => {
      const title = stripHtml(item.title ?? "");
      const ts = Number(item.pTime) || Date.now();
      return {
        id: `okx-${annType}-${idx}-${ts}`,
        source: "okx_announcements",
        publisher: "OKX Announcements",
        title,
        summary: `Official OKX ${listingType === "delisting" ? "delisting" : "new listing"} announcement.`,
        url: item.url ?? "https://www.okx.com/help",
        image_url: null,
        published_at: new Date(ts).toISOString(),
        sentiment_score: listingType === "delisting" ? -0.45 : 0.45,
        sentiment_label: listingType === "delisting" ? "bearish" : "bullish",
        related_symbols: extractRelatedSymbols(title),
        is_listing_event: true,
        listing_type: listingType,
      };
    });
}

async function fetchGoogleListingsRss(limit = 12): Promise<NewsArticleDto[]> {
  const rssItems = await fetchRssFeed(
    "https://news.google.com/rss/search?q=(Binance+OR+Coinbase+OR+Bybit+OR+KuCoin+OR+OKX+OR+Kraken)+(%22new+listing%22+OR+%22will+list%22+OR+delist+OR+delisting)+crypto&hl=en-US&gl=US&ceid=US:en",
    "exchange_listings_rss",
    "Exchange Listings Feed",
    limit
  );

  return rssItems.map((item) => {
    const isDelist = /\bdelist/i.test(item.title) || /\bremov(e|ing)/i.test(item.title);
    const listingType: "listing" | "delisting" = isDelist ? "delisting" : "listing";
    return {
      ...item,
      is_listing_event: true,
      listing_type: listingType,
      sentiment_score: isDelist ? -0.4 : 0.4,
      sentiment_label: isDelist ? "bearish" : "bullish",
    };
  });
}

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
