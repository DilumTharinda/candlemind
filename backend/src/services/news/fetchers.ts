import { createSupabaseAdminClient } from "../../db/supabase";
import { fetchWithTimeout } from "../../lib/http";
import type { Env } from "../../types/env";


import {
  BROWSER_UA,
  NEWS_FETCH_TIMEOUT_MS,
  detectListingEvent,
  extractRelatedSymbols,
  scoreHeadlineSentiment,
  stripHtml,
  type NewsArticleDto,
  type SentimentLabel,
} from "./classifier";
export async function fetchRssFeed(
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

export async function fetchCryptoPanicNews(apiKey: string): Promise<NewsArticleDto[]> {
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

export async function fetchNewsApiArticles(apiKey: string): Promise<NewsArticleDto[]> {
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

export async function fetchFinnhubNews(apiKey: string): Promise<NewsArticleDto[]> {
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

export async function fetchMarketauxNews(apiKey: string): Promise<NewsArticleDto[]> {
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

export async function fetchAlphaVantageNews(apiKey: string): Promise<NewsArticleDto[]> {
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


export async function fetchBybitListings(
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

export async function fetchKuCoinListings(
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

export async function fetchOkxListings(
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

export async function fetchGoogleListingsRss(limit = 12): Promise<NewsArticleDto[]> {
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

