/* eslint-disable react-refresh/only-export-components */
import { useState } from "react";
import type { MarketCategory, MarketSymbolInfo, NewsArticleDto } from "../../lib/api";

export type NewsTab = "feed" | "listings";
export type SentimentFilter = "all" | "bullish" | "bearish" | "neutral";

export interface FilterOption {
  id: string;
  label: string;
  market: MarketCategory;
  group:
    | "Coins (Crypto)"
    | "Companies & Shares"
    | "Gold & Commodities"
    | "ETFs & Indices"
    | "Forex & Bonds";
}

export function marketToFilterGroup(market: MarketCategory): FilterOption["group"] {
  if (market === "stocks") return "Companies & Shares";
  if (market === "commodities") return "Gold & Commodities";
  if (market === "etfs" || market === "indices") return "ETFs & Indices";
  if (market === "forex" || market === "bonds") return "Forex & Bonds";
  return "Coins (Crypto)";
}

export function symbolToFilterId(item: MarketSymbolInfo): string {
  if (item.symbol === "GC=F") return "GOLD";
  if (item.symbol === "SI=F") return "SILVER";
  if (item.symbol === "CL=F") return "OIL";
  if (item.market === "spot" || item.market === "futures" || item.market === "margin") {
    return item.base.toUpperCase();
  }
  return item.symbol.toUpperCase();
}

export const DEFAULT_STARRED_FILTERS = ["BTC", "ETH", "SOL", "AAPL", "NVDA", "GOLD"];
export const STARRED_STORAGE_KEY = "candlemind_news_starred_filters";

export const STOCK_SYMBOLS = new Set([
  "AAPL",
  "NVDA",
  "TSLA",
  "MSFT",
  "GOOGL",
  "AMZN",
  "META",
  "AMD",
  "JPM",
  "SPY",
  "QQQ",
  "GOLD",
]);

export function readStarredFilters(): string[] {
  try {
    const raw = localStorage.getItem(STARRED_STORAGE_KEY);
    if (!raw) return DEFAULT_STARRED_FILTERS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]) : DEFAULT_STARRED_FILTERS;
  } catch {
    return DEFAULT_STARRED_FILTERS;
  }
}

export function fmtUsd(val: number | null): string {
  if (val === null) return "—";
  if (val >= 1_000_000_000_000) return `$${(val / 1_000_000_000_000).toFixed(2)}T`;
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

export function timeAgo(iso: string): string {
  const diffMin = Math.max(1, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export function sentimentPill(label: "bullish" | "bearish" | "neutral"): string {
  if (label === "bullish") {
    return "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";
  }
  if (label === "bearish") {
    return "bg-rose-500/15 text-rose-600 dark:text-rose-400";
  }
  return "bg-surface-muted text-ink-secondary";
}

export function chartLinkForTag(tag: string): string {
  if (tag === "GOLD") return "/chart/GC%3DF?market=commodities";
  if (tag === "SPY" || tag === "QQQ") return `/chart/${tag}?market=etfs`;
  if (STOCK_SYMBOLS.has(tag)) return `/chart/${tag}?market=stocks`;
  return `/chart/${tag}-USDT?market=spot`;
}

export function FearGreedGaugeSvg({ value }: { value: number }) {
  const clamped = Math.max(0, Math.min(100, value));
  const angleDeg = -90 + (clamped / 100) * 180;
  const activeColor =
    clamped <= 40 ? "#f43f5e" : clamped >= 60 ? "#10b981" : "#f59e0b";
  return (
    <svg
      width="56"
      height="34"
      viewBox="0 0 56 34"
      className="shrink-0"
      aria-hidden="true"
    >
      <path
        d="M 6 30 A 22 22 0 0 1 50 30"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinecap="round"
        className="text-surface-muted"
      />
      <path
        d="M 6 30 A 22 22 0 0 1 50 30"
        fill="none"
        stroke={activeColor}
        strokeWidth="4.5"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray={`${Math.max(5, clamped)} 100`}
        style={{ transition: "stroke-dasharray 500ms ease, stroke 300ms ease" }}
      />
      <g
        style={{
          transform: `rotate(${angleDeg}deg)`,
          transformOrigin: "28px 30px",
          transition: "transform 500ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <line
          x1="28"
          y1="30"
          x2="28"
          y2="13"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          className="text-ink"
        />
      </g>
      <circle cx="28" cy="30" r="2.8" className="fill-ink" />
    </svg>
  );
}

export const DEFAULT_NEWS_IMAGE = "/default-news.jpg";

export function NewsArticleVisual({
  article,
}: {
  article: NewsArticleDto;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const src =
    article.image_url && !imgFailed ? article.image_url : DEFAULT_NEWS_IMAGE;

  return (
    <img
      src={src}
      alt={article.title}
      loading="lazy"
      onError={() => {
        if (!imgFailed) setImgFailed(true);
      }}
      className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
    />
  );
}

export function ListingBannerTemplate({ article }: { article: NewsArticleDto }) {
  const isDelisting = article.listing_type === "delisting";
  const primaryAsset =
    article.related_symbols[0]?.toUpperCase() ||
    article.publisher.split(/\s+/)[0]?.toUpperCase() ||
    "EXCHANGE";

  return (
    <div
      className={`relative flex h-36 w-full flex-col justify-between overflow-hidden p-4 ${
        isDelisting
          ? "bg-gradient-to-br from-rose-950 via-[#180d16] to-slate-950"
          : "bg-gradient-to-br from-emerald-950 via-[#0a1822] to-slate-950"
      }`}
    >
      {/* Subtle geometric grid + radial glow */}
      <svg
        viewBox="0 0 320 144"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
        aria-hidden="true"
      >
        <defs>
          <pattern
            id={`lg-${article.id}`}
            width="24"
            height="24"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M 24 0 L 0 0 0 24"
              fill="none"
              stroke="white"
              strokeWidth="0.6"
            />
          </pattern>
        </defs>
        <rect width="320" height="144" fill={`url(#lg-${article.id})`} />
      </svg>

      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -right-8 -top-8 h-32 w-32 rounded-full blur-2xl ${
          isDelisting ? "bg-rose-500/30" : "bg-emerald-500/30"
        }`}
      />

      {/* Top row: Exchange / Publisher + Ticker pill */}
      <div className="relative z-10 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-black/35 px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-white/90 backdrop-blur-sm">
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isDelisting ? "bg-rose-400" : "bg-emerald-400"
            }`}
          />
          {primaryAsset}
        </span>
        <span className="truncate text-[10px] font-semibold uppercase tracking-wider text-white/60">
          {article.publisher}
        </span>
      </div>

      {/* Center/Bottom: Bold Listing / Delisting Typography */}
      <div className="relative z-10 flex items-end justify-between gap-2">
        <div>
          <p
            className={`text-[10px] font-bold uppercase tracking-[0.2em] ${
              isDelisting ? "text-rose-300/90" : "text-emerald-300/90"
            }`}
          >
            {isDelisting ? "Exchange Alert" : "Market Expansion"}
          </p>
          <p className="mt-0.5 text-xl font-black tracking-tight text-white">
            {isDelisting ? "DELISTING" : "NEW LISTING"}
          </p>
        </div>

        <span
          className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
            isDelisting
              ? "border-rose-400/35 bg-rose-500/20 text-rose-300"
              : "border-emerald-400/35 bg-emerald-500/20 text-emerald-300"
          }`}
        >
          {isDelisting ? (
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 5v14" />
              <path d="m19 12-7 7-7-7" />
            </svg>
          ) : (
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 19V5" />
              <path d="m5 12 7-7 7 7" />
            </svg>
          )}
        </span>
      </div>
    </div>
  );
}

