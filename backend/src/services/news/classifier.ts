import { createSupabaseAdminClient } from "../../db/supabase";
import { fetchWithTimeout } from "../../lib/http";
import type { Env } from "../../types/env";


export const NEWS_FETCH_TIMEOUT_MS = 7_000;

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

export const BROWSER_UA =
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

export function stripHtml(raw: string): string {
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

