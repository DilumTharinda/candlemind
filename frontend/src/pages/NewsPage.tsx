import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import { NewsFeedSkeleton } from "../components/LoadingSkeletons";
import {
  type CommunityOpinionDto,
  type MarketCategory,
  type MarketSymbolInfo,
  type NewsArticleDto,
  type SupportingMarketDataDto,
  fetchCommunityOpinion,
  fetchListingNews,
  fetchMarketSymbols,
  fetchNewsFeed,
  fetchSupportingMarketData,
} from "../lib/api";

type NewsTab = "feed" | "listings";
type SentimentFilter = "all" | "bullish" | "bearish" | "neutral";

interface FilterOption {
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

function marketToFilterGroup(market: MarketCategory): FilterOption["group"] {
  if (market === "stocks") return "Companies & Shares";
  if (market === "commodities") return "Gold & Commodities";
  if (market === "etfs" || market === "indices") return "ETFs & Indices";
  if (market === "forex" || market === "bonds") return "Forex & Bonds";
  return "Coins (Crypto)";
}

function symbolToFilterId(item: MarketSymbolInfo): string {
  if (item.symbol === "GC=F") return "GOLD";
  if (item.symbol === "SI=F") return "SILVER";
  if (item.symbol === "CL=F") return "OIL";
  if (item.market === "spot" || item.market === "futures" || item.market === "margin") {
    return item.base.toUpperCase();
  }
  return item.symbol.toUpperCase();
}

const DEFAULT_STARRED_FILTERS = ["BTC", "ETH", "SOL", "AAPL", "NVDA", "GOLD"];
const STARRED_STORAGE_KEY = "candlemind_news_starred_filters";

const STOCK_SYMBOLS = new Set([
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

function readStarredFilters(): string[] {
  try {
    const raw = localStorage.getItem(STARRED_STORAGE_KEY);
    if (!raw) return DEFAULT_STARRED_FILTERS;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as string[]) : DEFAULT_STARRED_FILTERS;
  } catch {
    return DEFAULT_STARRED_FILTERS;
  }
}

function fmtUsd(val: number | null): string {
  if (val === null) return "—";
  if (val >= 1_000_000_000_000) return `$${(val / 1_000_000_000_000).toFixed(2)}T`;
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function timeAgo(iso: string): string {
  const diffMin = Math.max(1, Math.floor((Date.now() - Date.parse(iso)) / 60000));
  if (diffMin < 60) return `${diffMin}m ago`;
  const hrs = Math.floor(diffMin / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function sentimentPill(label: "bullish" | "bearish" | "neutral"): string {
  if (label === "bullish") {
    return "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400";
  }
  if (label === "bearish") {
    return "bg-rose-500/15 text-rose-600 dark:text-rose-400";
  }
  return "bg-surface-muted text-ink-secondary";
}

function chartLinkForTag(tag: string): string {
  if (tag === "GOLD") return "/chart/GC%3DF?market=commodities";
  if (tag === "SPY" || tag === "QQQ") return `/chart/${tag}?market=etfs`;
  if (STOCK_SYMBOLS.has(tag)) return `/chart/${tag}?market=stocks`;
  return `/chart/${tag}-USDT?market=spot`;
}

function FearGreedGaugeSvg({ value }: { value: number }) {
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

const DEFAULT_NEWS_IMAGE = "/default-news.jpg";

function NewsArticleVisual({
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

function ListingBannerTemplate({ article }: { article: NewsArticleDto }) {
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

export function NewsPage() {
  const [tab, setTab] = useState<NewsTab>("feed");
  const [activeFilter, setActiveFilter] = useState<string>("ALL");
  const [sentiment, setSentiment] = useState<SentimentFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Live multi-market symbol catalog for the "+ Coins / Shares" filter menu
  const [liveSymbols, setLiveSymbols] = useState<MarketSymbolInfo[]>([]);

  // User-customizable Starred Filter Tabs (add/remove any coin, company, gold, or share!)
  const [starredFilters, setStarredFilters] = useState<string[]>(
    readStarredFilters
  );
  const [draggedFilter, setDraggedFilter] = useState<string | null>(null);
  const [dragOverFilter, setDragOverFilter] = useState<string | null>(null);
  const touchDragTimerRef = useRef<number | null>(null);
  const touchDragFromRef = useRef<string | null>(null);
  const touchDragOverRef = useRef<string | null>(null);
  const touchStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [filterMenuSearch, setFilterMenuSearch] = useState("");
  const [filterSearchResults, setFilterSearchResults] = useState<
    MarketSymbolInfo[]
  >([]);
  const filterMenuRef = useRef<HTMLDivElement | null>(null);

  const [articles, setArticles] = useState<NewsArticleDto[]>([]);
  const [sourcesUsed, setSourcesUsed] = useState<string[]>([]);
  const [listings, setListings] = useState<NewsArticleDto[]>([]);
  const [supporting, setSupporting] = useState<SupportingMarketDataDto | null>(
    null
  );
  const [opinion, setOpinion] = useState<CommunityOpinionDto | null>(null);
  const [selectedArticle, setSelectedArticle] = useState<NewsArticleDto | null>(
    null
  );
  const [loading, setLoading] = useState(true);

  // Load full live multi-market catalog automatically on mount
  useEffect(() => {
    let cancelled = false;
    fetchMarketSymbols("all")
      .then((res) => {
        if (!cancelled) setLiveSymbols(res.symbols);
      })
      .catch(() => {
        // Non-fatal fallback
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Live backend search for the News Feed "+ Coins / Shares" filter dropdown
  useEffect(() => {
    if (!filterMenuOpen) return;
    const q = filterMenuSearch.trim();
    if (!q) {
      setFilterSearchResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetchMarketSymbols("all", q)
        .then((res) => {
          if (!cancelled) setFilterSearchResults(res.symbols);
        })
        .catch(() => {
          if (!cancelled) setFilterSearchResults([]);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [filterMenuOpen, filterMenuSearch]);

  // Close dropdowns on outside click / Escape
  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (
        filterMenuRef.current &&
        !filterMenuRef.current.contains(e.target as Node)
      ) {
        setFilterMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setFilterMenuOpen(false);
        setSelectedArticle(null);
      }
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const loadAll = useCallback(() => {
    setLoading(true);
    Promise.allSettled([
      fetchNewsFeed({
        sentiment,
        limit: 60,
      }),
      fetchListingNews(20),
      fetchSupportingMarketData("BTC/USDT"),
      fetchCommunityOpinion("BTC/USDT"),
    ])
      .then(([newsR, listR, supR, opR]) => {
        if (newsR.status === "fulfilled") {
          setArticles(newsR.value.articles);
          setSourcesUsed(newsR.value.sources);
        }
        if (listR.status === "fulfilled") setListings(listR.value.articles);
        if (supR.status === "fulfilled") setSupporting(supR.value);
        if (opR.status === "fulfilled") setOpinion(opR.value);
      })
      .finally(() => setLoading(false));
  }, [sentiment]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  function saveStarredOrder(next: string[]) {
    try {
      localStorage.setItem(STARRED_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function toggleStarFilter(id: string) {
    const clean = id.trim().toUpperCase();
    if (!clean) return;
    setStarredFilters((prev) => {
      const exists = prev.includes(clean);
      const next = exists
        ? prev.filter((item) => item !== clean)
        : [...prev, clean];
      saveStarredOrder(next);
      if (exists && activeFilter === clean) {
        setActiveFilter("ALL");
      }
      return next;
    });
  }

  function reorderStarredFilter(fromId: string, toId: string) {
    if (fromId === toId) return;
    setStarredFilters((prev) => {
      const fromIdx = prev.indexOf(fromId);
      const toIdx = prev.indexOf(toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const next = [...prev];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      saveStarredOrder(next);
      return next;
    });
  }

  const visibleArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((a) => {
      if (sourceFilter !== "ALL" && a.source !== sourceFilter) return false;
      if (activeFilter !== "ALL") {
        const needle = activeFilter.toLowerCase();
        const inTags = a.related_symbols.some(
          (s) => s.toLowerCase() === needle
        );
        const inText =
          a.title.toLowerCase().includes(needle) ||
          a.summary.toLowerCase().includes(needle);
        if (!inTags && !inText) return false;
      }
      if (q) {
        const match =
          a.title.toLowerCase().includes(q) ||
          a.summary.toLowerCase().includes(q) ||
          a.publisher.toLowerCase().includes(q) ||
          a.related_symbols.some((s) => s.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
  }, [articles, sourceFilter, activeFilter, searchQuery]);

  const groupedFilterOptions = useMemo(() => {
    const q = filterMenuSearch.trim().toLowerCase();
    const sourceList = q ? filterSearchResults : liveSymbols;
    const groups: Array<{
      group: FilterOption["group"];
      items: FilterOption[];
    }> = [
      { group: "Coins (Crypto)", items: [] },
      { group: "Companies & Shares", items: [] },
      { group: "Gold & Commodities", items: [] },
      { group: "ETFs & Indices", items: [] },
      { group: "Forex & Bonds", items: [] },
    ];
    const seen = new Set<string>();

    for (const sym of sourceList) {
      const id = symbolToFilterId(sym);
      if (seen.has(id)) continue;
      const label = sym.name && sym.name !== id ? `${sym.name} (${id})` : id;
      if (
        q &&
        !id.toLowerCase().includes(q) &&
        !label.toLowerCase().includes(q) &&
        !sym.symbol.toLowerCase().includes(q)
      ) {
        continue;
      }
      seen.add(id);
      const grp = marketToFilterGroup(sym.market);
      groups.find((g) => g.group === grp)?.items.push({
        id,
        label,
        market: sym.market,
        group: grp,
      });
    }
    return groups.filter((g) => g.items.length > 0);
  }, [filterMenuSearch, filterSearchResults, liveSymbols]);

  const fng = supporting?.fearGreed;
  const macro = supporting?.macro;
  const fngColor =
    !fng
      ? "text-ink"
      : fng.value <= 40
        ? "text-rose-500"
        : fng.value >= 60
          ? "text-emerald-600 dark:text-emerald-400"
          : "text-brand-text";

  return (
    <AppShell title="News & Market Intelligence" fullWidth>
      <div className="space-y-4 px-1 sm:px-2">
        {/* ─── Top 4-KPI Strip (2×2 Compact on Mobile, Visual Gauge on Desktop) ─── */}
        <section className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
            <div className="min-w-0">
              <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
                Fear &amp; Greed Index
              </p>
              <p className={`mt-1.5 font-mono text-lg font-bold sm:mt-2 sm:text-2xl ${fngColor}`}>
                {fng ? `${fng.value} / 100` : "—"}
              </p>
              <p className={`mt-1 truncate text-[11px] font-medium sm:text-xs ${fngColor}`}>
                {fng ? fng.classification : "Loading..."}
              </p>
            </div>
            {fng && (
              <div className="hidden sm:block">
                <FearGreedGaugeSvg value={fng.value} />
              </div>
            )}
          </div>

          <div className="rounded-xl border border-subtle bg-surface p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
              BTC Dominance (BTC.D)
            </p>
            <p className="mt-1.5 text-lg font-bold text-ink sm:mt-2 sm:text-2xl">
              {macro?.btcDominance !== null && macro?.btcDominance !== undefined
                ? `${macro.btcDominance}%`
                : "—"}
            </p>
            <p className="mt-1 truncate text-[11px] text-ink-muted sm:text-xs">
              Total market cap: {fmtUsd(macro?.totalMarketCapUsd ?? null)}
            </p>
          </div>

          <div className="rounded-xl border border-subtle bg-surface p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
              US Dollar Index (DXY)
            </p>
            <p className="mt-1.5 text-lg font-bold text-ink sm:mt-2 sm:text-2xl">
              {macro?.dxy ? macro.dxy.price.toFixed(2) : "—"}
            </p>
            <p
              className={`mt-1 truncate text-[11px] font-medium sm:text-xs ${
                (macro?.dxy?.changePercent ?? 0) >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-500"
              }`}
            >
              {macro?.dxy
                ? `${macro.dxy.changePercent >= 0 ? "+" : ""}${macro.dxy.changePercent}% · S&P 500: ${macro.sp500?.price.toLocaleString(undefined, { maximumFractionDigits: 0 }) ?? "—"}`
                : "Correlated Macro"}
            </p>
          </div>

          <div className="rounded-xl border border-subtle bg-surface p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
              Community Opinion (BTC)
            </p>
            <p
              className={`mt-1.5 text-lg font-bold sm:mt-2 sm:text-2xl ${
                opinion?.overallMood === "bearish"
                  ? "text-rose-500"
                  : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {opinion ? `${opinion.bullishPercent}% Bullish` : "—"}
            </p>
            <p className="mt-1 truncate text-[11px] text-ink-muted sm:text-xs">
              {opinion
                ? `${opinion.bearishPercent}% bearish · ${opinion.neutralPercent}% neutral`
                : "Aggregated market mood"}
            </p>
          </div>
        </section>

        {/* ─── Row 1: Editorial Underline Tabs + Refresh ─── */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-subtle pb-2.5 pt-1 sm:gap-3">
          <div className="no-scrollbar flex w-full flex-nowrap items-center gap-1 overflow-x-auto sm:w-auto sm:gap-2">
            {(
              [
                { id: "feed", label: `News Feed (${visibleArticles.length})` },
                { id: "listings", label: `Listings (${listings.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`relative shrink-0 px-3 py-1.5 text-xs font-semibold transition sm:px-3.5 ${
                  tab === t.id
                    ? "text-brand-text after:absolute after:inset-x-2 after:-bottom-[11px] after:h-[2px] after:rounded-full after:bg-brand"
                    : "text-ink-secondary hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex w-full items-center justify-end gap-2 sm:w-auto">

            <button
              type="button"
              onClick={loadAll}
              className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              ↻ Refresh
            </button>
          </div>
        </div>

        {/* ─── TAB 1: News Feed ─── */}
        {tab === "feed" && (
          <section className="space-y-4">
            {/* Row 2: Search Bar + Starred Filter Tabs + Coins/Companies/Shares Picker + Sources & Sentiment */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Left: Starred Filter Tabs (Single Swipe Row on Mobile) + "+ Coins / Shares" Dropdown */}
              <div className="flex w-full items-center gap-1.5 sm:w-auto sm:flex-wrap">
                <div
                  className={`no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto sm:flex-initial sm:flex-wrap sm:overflow-visible ${
                    draggedFilter ? "touch-none" : ""
                  }`}
                >
                <button
                  type="button"
                  onClick={() => setActiveFilter("ALL")}
                  className={`shrink-0 rounded-full border px-3.5 py-1 text-xs font-semibold transition ${
                    activeFilter === "ALL"
                      ? "border-brand bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface text-ink-secondary hover:border-brand/40 hover:text-ink"
                  }`}
                >
                  ALL
                </button>

                {starredFilters.map((f) => {
                  const isActive = activeFilter === f;
                  const isDragging = draggedFilter === f;
                  const isDragOver =
                    dragOverFilter === f && draggedFilter && draggedFilter !== f;
                  return (
                    <button
                      key={f}
                      type="button"
                      data-filter-pill={f}
                      draggable
                      onClick={() => {
                        if (suppressClickRef.current) {
                          suppressClickRef.current = false;
                          return;
                        }
                        setActiveFilter(activeFilter === f ? "ALL" : f);
                      }}
                      onDragStart={(e) => {
                        setDraggedFilter(f);
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", f);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "move";
                        if (dragOverFilter !== f) setDragOverFilter(f);
                      }}
                      onDragLeave={() => {
                        if (dragOverFilter === f) setDragOverFilter(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const from =
                          draggedFilter || e.dataTransfer.getData("text/plain");
                        if (from) reorderStarredFilter(from, f);
                        setDraggedFilter(null);
                        setDragOverFilter(null);
                      }}
                      onDragEnd={() => {
                        setDraggedFilter(null);
                        setDragOverFilter(null);
                      }}
                      onTouchStart={(e) => {
                        const t = e.touches[0];
                        if (!t) return;
                        touchStartPosRef.current = { x: t.clientX, y: t.clientY };
                        if (touchDragTimerRef.current) {
                          window.clearTimeout(touchDragTimerRef.current);
                        }
                        touchDragTimerRef.current = window.setTimeout(() => {
                          touchDragFromRef.current = f;
                          touchDragOverRef.current = f;
                          suppressClickRef.current = true;
                          setDraggedFilter(f);
                          setDragOverFilter(f);
                        }, 180);
                      }}
                      onTouchMove={(e) => {
                        const t = e.touches[0];
                        if (!t) return;
                        // If user swipes before hold triggers, cancel drag so horizontal scroll works naturally
                        if (!touchDragFromRef.current) {
                          const start = touchStartPosRef.current;
                          if (
                            start &&
                            (Math.abs(t.clientX - start.x) > 8 ||
                              Math.abs(t.clientY - start.y) > 8)
                          ) {
                            if (touchDragTimerRef.current) {
                              window.clearTimeout(touchDragTimerRef.current);
                              touchDragTimerRef.current = null;
                            }
                          }
                          return;
                        }
                        const targetEl = document
                          .elementFromPoint(t.clientX, t.clientY)
                          ?.closest<HTMLElement>("[data-filter-pill]");
                        const overId = targetEl?.dataset.filterPill ?? null;
                        if (overId && overId !== touchDragOverRef.current) {
                          touchDragOverRef.current = overId;
                          setDragOverFilter(overId);
                        }
                      }}
                      onTouchEnd={() => {
                        if (touchDragTimerRef.current) {
                          window.clearTimeout(touchDragTimerRef.current);
                          touchDragTimerRef.current = null;
                        }
                        if (
                          touchDragFromRef.current &&
                          touchDragOverRef.current &&
                          touchDragFromRef.current !== touchDragOverRef.current
                        ) {
                          reorderStarredFilter(
                            touchDragFromRef.current,
                            touchDragOverRef.current
                          );
                        }
                        touchDragFromRef.current = null;
                        touchDragOverRef.current = null;
                        touchStartPosRef.current = null;
                        setDraggedFilter(null);
                        setDragOverFilter(null);
                      }}
                      onTouchCancel={() => {
                        if (touchDragTimerRef.current) {
                          window.clearTimeout(touchDragTimerRef.current);
                          touchDragTimerRef.current = null;
                        }
                        touchDragFromRef.current = null;
                        touchDragOverRef.current = null;
                        touchStartPosRef.current = null;
                        setDraggedFilter(null);
                        setDragOverFilter(null);
                      }}
                      title="Drag (or hold & drag on mobile) to reorder"
                      className={`shrink-0 select-none cursor-grab rounded-full border px-3 py-1 text-xs font-semibold transition active:cursor-grabbing ${
                        isActive
                          ? "border-brand bg-brand/15 text-brand-text"
                          : "border-subtle bg-surface text-ink-secondary hover:border-brand/40 hover:text-ink"
                      } ${isDragging ? "scale-105 opacity-50 ring-2 ring-brand" : ""} ${
                        isDragOver ? "ring-2 ring-brand/60 scale-105" : ""
                      }`}
                    >
                      {f}
                    </button>
                  );
                })}
                </div>

                {/* Grouped Coins / Companies / Shares Dropdown with ☆/★ Starring */}
                <div ref={filterMenuRef} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setFilterMenuOpen((o) => !o)}
                    title="Filter by Coin, Company, or Share — star (★) to pin as a tab"
                    className="inline-flex items-center gap-1 rounded-full border border-dashed border-brand/60 bg-surface px-3 py-1 text-xs font-semibold text-brand-text transition hover:bg-brand/10"
                  >
                    <span>+ Coins / Shares</span>
                    <span className="text-[10px]">▾</span>
                  </button>

                  {filterMenuOpen && (
                    <div className="absolute right-0 top-full z-40 mt-2 w-72 max-w-[calc(100vw-24px)] rounded-xl border border-subtle bg-surface p-2.5 shadow-2xl sm:left-0 sm:right-auto">
                      <input
                        type="text"
                        autoFocus
                        value={filterMenuSearch}
                        onChange={(e) => setFilterMenuSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && filterMenuSearch.trim()) {
                            const custom = filterMenuSearch.trim().toUpperCase();
                            if (!starredFilters.includes(custom)) {
                              toggleStarFilter(custom);
                            }
                            setActiveFilter(custom);
                            setFilterMenuSearch("");
                            setFilterMenuOpen(false);
                          }
                        }}
                        placeholder="Search or type ticker (Enter to pin)..."
                        className="mb-2 w-full rounded-lg border border-subtle bg-surface-muted px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                      />

                      <div className="max-h-72 space-y-2.5 overflow-y-auto pr-0.5">
                        {starredFilters.length > 0 && (
                          <div>
                            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                              Pinned Tabs ({starredFilters.length})
                            </div>
                            <div className="space-y-0.5">
                              {starredFilters
                                .filter(
                                  (f) =>
                                    !filterMenuSearch.trim() ||
                                    f
                                      .toLowerCase()
                                      .includes(
                                        filterMenuSearch.trim().toLowerCase()
                                      )
                                )
                                .map((f) => (
                                  <div
                                    key={`pinned-${f}`}
                                    className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                                      activeFilter === f
                                        ? "bg-brand/15 font-semibold text-brand-text"
                                        : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveFilter(f);
                                        setFilterMenuOpen(false);
                                      }}
                                      className="flex-1 text-left font-mono"
                                    >
                                      {f}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleStarFilter(f)}
                                      title={`Remove ${f} tab`}
                                      className="ml-2 rounded px-1.5 py-0.5 text-[11px] font-medium text-rose-500 transition hover:bg-rose-500/15"
                                    >
                                      Remove
                                    </button>
                                  </div>
                                ))}
                            </div>
                          </div>
                        )}

                        {groupedFilterOptions.map((grp) => (
                          <div key={grp.group}>
                            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                              {grp.group}
                            </div>
                            <div className="space-y-0.5">
                              {grp.items.map((item) => {
                                const isStarred = starredFilters.includes(
                                  item.id
                                );
                                const isActive = activeFilter === item.id;
                                return (
                                  <div
                                    key={item.id}
                                    className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                                      isActive
                                        ? "bg-brand/15 font-semibold text-brand-text"
                                        : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setActiveFilter(item.id);
                                        setFilterMenuOpen(false);
                                      }}
                                      className="flex-1 text-left"
                                    >
                                      {item.label}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => toggleStarFilter(item.id)}
                                      title={
                                        isStarred
                                          ? "Unstar (remove tab)"
                                          : "Star (pin as tab)"
                                      }
                                      className={`ml-2 text-sm leading-none transition ${
                                        isStarred
                                          ? "text-brand"
                                          : "text-ink-muted hover:text-brand"
                                      }`}
                                    >
                                      {isStarred ? "★" : "☆"}
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        ))}

                        {filterMenuSearch.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              const custom = filterMenuSearch
                                .trim()
                                .toUpperCase();
                              if (!starredFilters.includes(custom)) {
                                toggleStarFilter(custom);
                              }
                              setActiveFilter(custom);
                              setFilterMenuSearch("");
                              setFilterMenuOpen(false);
                            }}
                            className="w-full rounded-lg border border-brand/40 bg-brand/10 px-2.5 py-1.5 text-left text-xs font-semibold text-brand-text"
                          >
                            ★ Pin &amp; filter &ldquo;
                            {filterMenuSearch.trim().toUpperCase()}&rdquo;
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Right: Live Search Bar + Sources Dropdown + Sentiment Pills */}
              <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                <div className="relative w-full sm:w-56">
                  <svg
                    className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-3.5-3.5" />
                  </svg>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search news, coins, stocks..."
                    className="w-full rounded-full border border-subtle bg-surface py-1.5 pl-8 pr-7 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-ink-muted hover:text-ink"
                    >
                      ✕
                    </button>
                  )}
                </div>

                <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-start">
                  {sourcesUsed.length > 0 && (
                    <select
                      aria-label="Filter by news source"
                      value={sourceFilter}
                      onChange={(e) => setSourceFilter(e.target.value)}
                      className="max-w-[140px] shrink-0 truncate rounded-lg border border-subtle bg-surface px-2 py-1.5 text-xs font-semibold text-ink focus:border-brand focus:outline-none sm:max-w-none sm:px-2.5"
                    >
                      <option value="ALL">
                        All Sources ({sourcesUsed.length})
                      </option>
                      {sourcesUsed.map((src) => (
                        <option key={src} value={src}>
                          {src.replace("_", " ").toUpperCase()}
                        </option>
                      ))}
                    </select>
                  )}

                  <div className="no-scrollbar flex flex-nowrap items-center gap-1 overflow-x-auto">
                    {(
                      ["all", "bullish", "bearish", "neutral"] as SentimentFilter[]
                    ).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setSentiment(s)}
                        className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold capitalize transition sm:px-3 sm:text-xs ${
                          sentiment === s
                            ? "border-brand bg-brand/15 text-brand-text"
                            : "border-subtle bg-surface text-ink-secondary hover:text-ink"
                        }`}
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Editorial News Layout (Hero + 2 Feature Cards + Right Market Intelligence Feed + Overflow Grid) */}
            {loading && visibleArticles.length > 0 && (
              <div className="screener-scan-bar h-1 w-full rounded-full" />
            )}
            {loading && visibleArticles.length === 0 ? (
              <NewsFeedSkeleton count={4} />
            ) : visibleArticles.length === 0 ? (
              <div className="rounded-xl border border-subtle bg-surface p-10 text-center text-sm text-ink-muted">
                No matching headlines for{" "}
                <span className="font-semibold text-ink">
                  {searchQuery || activeFilter}
                </span>
                .{" "}
                <button
                  type="button"
                  onClick={() => {
                    setActiveFilter("ALL");
                    setSentiment("all");
                    setSourceFilter("ALL");
                    setSearchQuery("");
                  }}
                  className="font-semibold text-brand-text underline"
                >
                  Reset filters
                </button>
              </div>
            ) : (
              (() => {
                const heroArticle = visibleArticles[0];
                const featureArticles = visibleArticles.slice(1, 3);
                const sidebarArticles = visibleArticles.slice(3, 10);
                const remainingArticles = visibleArticles.slice(10);

                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:items-stretch">
                      {/* Left 8 Columns: Hero Breaking Story + 2 Feature Image Cards */}
                      <div className="space-y-4 xl:col-span-8">
                        {/* Featured Hero Breaking News Card */}
                        {heroArticle && (
                          <button
                            type="button"
                            onClick={() => setSelectedArticle(heroArticle)}
                            className="group relative flex min-h-[290px] w-full flex-col justify-between overflow-hidden rounded-2xl border border-subtle bg-slate-950 text-left shadow-sm transition hover:border-brand/60 sm:min-h-[360px]"
                          >
                            {/* Full-Bleed Background Visual */}
                            <div className="absolute inset-0">
                              <NewsArticleVisual article={heroArticle} />
                              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/25" />
                            </div>

                            {/* Top-Left Breaking Pill */}
                            <div className="relative z-10 p-4 sm:p-5">
                              <span className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider text-brand-fg shadow">
                                <svg
                                  className="h-3 w-3"
                                  viewBox="0 0 24 24"
                                  fill="currentColor"
                                  aria-hidden="true"
                                >
                                  <path d="M12 2l2.6 6.2L21 9l-4.8 4.2L17.6 20 12 16.5 6.4 20l1.4-6.8L3 9l6.4-.8L12 2z" />
                                </svg>
                                Latest News ·{" "}
                                {timeAgo(heroArticle.published_at)}
                              </span>
                            </div>

                            {/* Bottom Editorial Content Overlay */}
                            <div className="relative z-10 space-y-2.5 p-4 pt-12 sm:p-6 sm:pt-16">
                              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                <span className="font-bold uppercase tracking-wider text-white/80">
                                  {heroArticle.publisher}
                                </span>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${sentimentPill(heroArticle.sentiment_label)}`}
                                >
                                  {heroArticle.sentiment_label}
                                </span>
                              </div>

                              <h2 className="max-w-2xl text-lg font-extrabold leading-snug text-white transition group-hover:text-amber-300 sm:text-2xl">
                                {heroArticle.title}
                              </h2>

                              {heroArticle.summary && (
                                <p className="line-clamp-2 max-w-2xl text-xs leading-relaxed text-slate-200/90 sm:text-sm">
                                  {heroArticle.summary}
                                </p>
                              )}

                              <div className="flex flex-wrap items-center justify-between gap-3 pt-1.5">
                                <div className="flex flex-wrap gap-1.5">
                                  {heroArticle.is_listing_event && (
                                    <span className="rounded bg-brand/25 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-300">
                                      {heroArticle.listing_type ?? "Listing"}
                                    </span>
                                  )}
                                  {heroArticle.related_symbols
                                    .slice(0, 4)
                                    .map((sym) => (
                                      <span
                                        key={sym}
                                        className="rounded border border-amber-400/30 bg-black/45 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300 backdrop-blur-sm"
                                      >
                                        #{sym}
                                      </span>
                                    ))}
                                </div>
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg shadow transition group-hover:bg-brand-hover">
                                  Read full story →
                                </span>
                              </div>
                            </div>
                          </button>
                        )}

                        {/* 2-Column Feature Story Cards */}
                        {featureArticles.length > 0 && (
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            {featureArticles.map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                onClick={() => setSelectedArticle(a)}
                                className="group flex flex-col overflow-hidden rounded-xl border border-subtle bg-surface text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-brand/60 dark:shadow-none"
                              >
                                <div className="h-40 w-full overflow-hidden bg-surface-muted sm:h-44">
                                  <NewsArticleVisual article={a} />
                                </div>

                                <div className="flex flex-1 flex-col justify-between p-4">
                                  <div>
                                    <div className="mb-2 flex items-center justify-between gap-2 text-[10px]">
                                      <span className="truncate font-semibold uppercase tracking-wide text-ink-muted">
                                        {a.publisher} · {timeAgo(a.published_at)}
                                      </span>
                                      <span
                                        className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${sentimentPill(a.sentiment_label)}`}
                                      >
                                        {a.sentiment_label}
                                      </span>
                                    </div>
                                    <h3 className="line-clamp-2 text-sm font-bold leading-snug text-ink transition group-hover:text-brand-text sm:text-[15px]">
                                      {a.title}
                                    </h3>
                                    {a.summary && (
                                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                                        {a.summary}
                                      </p>
                                    )}
                                  </div>

                                  <div className="mt-3.5 flex items-center justify-between gap-2 pt-1">
                                    <div className="flex flex-wrap gap-1">
                                      {a.related_symbols.slice(0, 2).map((sym) => (
                                        <span
                                          key={sym}
                                          className="rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400"
                                        >
                                          #{sym}
                                        </span>
                                      ))}
                                    </div>
                                    <span className="shrink-0 text-xs font-semibold text-brand-text">
                                      Read details →
                                    </span>
                                  </div>
                                </div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Right 4 Columns: Latest Market Intelligence Feed */}
                      {sidebarArticles.length > 0 && (
                        <aside className="flex flex-col rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] xl:col-span-4 dark:shadow-none">
                          <div className="shrink-0 border-b border-subtle pb-3">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                              Latest Market Intelligence Feed
                            </p>
                            <h3 className="mt-1 flex items-center gap-1.5 text-sm font-bold text-ink">
                              <svg
                                className="h-4 w-4 text-brand-text"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="2"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <circle cx="12" cy="12" r="10" />
                                <polyline points="12 6 12 12 16 14" />
                              </svg>
                              Market Intelligence &amp; Field Updates
                            </h3>
                          </div>

                          <div className="flex flex-1 flex-col justify-between divide-y divide-subtle/70">
                            {sidebarArticles.map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                onClick={() => setSelectedArticle(a)}
                                className="group flex w-full items-start gap-3 py-3 text-left transition hover:opacity-90"
                              >
                                <div className="h-16 w-24 shrink-0 overflow-hidden rounded-lg border border-subtle/60 bg-surface-muted">
                                  <NewsArticleVisual article={a} />
                                </div>
                                <div className="flex min-w-0 flex-1 flex-col justify-between">
                                  <p className="truncate text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                                    {a.publisher} · {timeAgo(a.published_at)}
                                  </p>
                                  <h4 className="mt-0.5 line-clamp-2 text-xs font-bold leading-snug text-ink transition group-hover:text-brand-text">
                                    {a.title}
                                  </h4>
                                  <div className="mt-1.5 flex items-center justify-between gap-2">
                                    <span className="truncate rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-amber-600 dark:text-amber-400">
                                      #
                                      {a.related_symbols[0] ??
                                        a.sentiment_label.toUpperCase()}
                                    </span>
                                    <span className="shrink-0 text-[11px] font-semibold text-brand-text">
                                      Read details →
                                    </span>
                                  </div>
                                </div>
                              </button>
                            ))}
                          </div>
                        </aside>
                      )}
                    </div>

                    {/* Remaining Stories Grid (All Additional Headlines with Images) */}
                    {remainingArticles.length > 0 && (
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                        {remainingArticles.map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => setSelectedArticle(a)}
                            className="group flex flex-col overflow-hidden rounded-xl border border-subtle bg-surface text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-brand/60 dark:shadow-none"
                          >
                            <div className="h-40 w-full overflow-hidden bg-surface-muted">
                              <NewsArticleVisual article={a} />
                            </div>
                            <div className="flex flex-1 flex-col justify-between p-4">
                              <div>
                                <div className="mb-2 flex items-center justify-between gap-2 text-[11px]">
                                  <span className="truncate font-semibold uppercase tracking-wide text-ink-muted">
                                    {a.publisher} · {timeAgo(a.published_at)}
                                  </span>
                                  <span
                                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${sentimentPill(a.sentiment_label)}`}
                                  >
                                    {a.sentiment_label}
                                  </span>
                                </div>

                                <h3 className="line-clamp-2 text-sm font-bold leading-snug text-ink transition group-hover:text-brand-text">
                                  {a.title}
                                </h3>

                                {a.summary && (
                                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
                                    {a.summary}
                                  </p>
                                )}
                              </div>

                              <div className="mt-3.5 flex items-center justify-between gap-2 pt-1">
                                <div className="flex flex-wrap gap-1.5">
                                  {a.is_listing_event && (
                                    <span className="rounded bg-brand/15 px-2 py-0.5 text-[10px] font-bold uppercase text-brand-text">
                                      {a.listing_type ?? "Listing"}
                                    </span>
                                  )}
                                  {a.related_symbols.slice(0, 3).map((sym) => (
                                    <span
                                      key={sym}
                                      className="rounded bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400"
                                    >
                                      #{sym}
                                    </span>
                                  ))}
                                </div>
                                <span className="shrink-0 text-xs font-semibold text-brand-text">
                                  Read details →
                                </span>
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })()
            )}
          </section>
        )}

        {/* ─── TAB 2: Listings & Delistings (FR-28) ─── */}
        {tab === "listings" && (
          <section className="space-y-3">
            {listings.length === 0 ? (
              <div className="rounded-xl border border-subtle bg-surface p-10 text-center text-sm text-ink-muted">
                No exchange listing or delisting announcements detected in the
                latest feed.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {listings.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setSelectedArticle(a)}
                    className="group flex flex-col overflow-hidden rounded-xl border border-subtle bg-surface text-left transition hover:border-brand/60"
                  >
                    <ListingBannerTemplate article={a} />
                    <div className="flex flex-1 flex-col justify-between p-4">
                      <div>
                        <div className="mb-2 flex items-center justify-between text-[11px] text-ink-muted">
                          <span className="font-semibold uppercase">
                            {a.publisher} · {timeAgo(a.published_at)}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                              a.listing_type === "delisting"
                                ? "bg-rose-500/15 text-rose-500"
                                : "bg-emerald-500/15 text-emerald-500"
                            }`}
                          >
                            {a.listing_type ?? "Listing"}
                          </span>
                        </div>
                        <p className="text-[15px] font-semibold text-ink transition group-hover:text-brand-text">
                          {a.title}
                        </p>
                        <p className="mt-2 line-clamp-3 text-xs text-ink-secondary">
                          {a.summary}
                        </p>
                      </div>
                      <span className="mt-4 text-xs font-semibold text-brand-text">
                        Read details →
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        <p className="pt-2 text-[11px] text-ink-muted">
          Sentiment is auto-scored and feeds the AI prediction engine — it is
          not financial advice.
        </p>
      </div>

      {/* ─── News Details Modal Window ─── */}
      {selectedArticle && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
          onClick={() => setSelectedArticle(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-md bg-brand/15 px-2 py-0.5 font-bold uppercase text-brand-text">
                  {selectedArticle.publisher}
                </span>
                <span className="text-ink-muted">
                  via {selectedArticle.source.replace("_", " ")} ·{" "}
                  {new Date(selectedArticle.published_at).toLocaleString()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedArticle(null)}
                className="rounded-lg px-2 py-1 text-xs font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 overflow-y-auto p-5">
              {selectedArticle.image_url && (
                <img
                  src={selectedArticle.image_url}
                  alt={selectedArticle.title}
                  className="max-h-56 w-full rounded-xl border border-subtle object-cover"
                />
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase ${sentimentPill(selectedArticle.sentiment_label)}`}
                >
                  {selectedArticle.sentiment_label} (
                  {selectedArticle.sentiment_score > 0 ? "+" : ""}
                  {selectedArticle.sentiment_score})
                </span>
                {selectedArticle.is_listing_event && (
                  <span className="rounded-full bg-brand/15 px-2.5 py-0.5 text-[11px] font-bold uppercase text-brand-text">
                    {selectedArticle.listing_type ?? "Listing Event"}
                  </span>
                )}
              </div>

              <h2 className="text-lg font-bold leading-snug text-ink sm:text-xl">
                {selectedArticle.title}
              </h2>

              <p className="text-sm leading-relaxed text-ink-secondary">
                {selectedArticle.summary}
              </p>

              {selectedArticle.related_symbols.length > 0 && (
                <div>
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                    Related Markets (Click to Open Chart)
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {selectedArticle.related_symbols.map((sym) => (
                      <Link
                        key={sym}
                        to={chartLinkForTag(sym)}
                        className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface-muted px-2.5 py-1 font-mono text-xs font-semibold text-ink transition hover:border-brand/60 hover:text-brand-text"
                      >
                        <span>{sym}</span>
                        <span className="text-[10px]">↗</span>
                      </Link>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-xl border border-subtle bg-surface-muted/40 p-3 text-xs text-ink-muted">
                <span className="font-semibold text-ink">News Source:</span>{" "}
                {selectedArticle.publisher} (
                {selectedArticle.source.replace("_", " ")})
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle px-5 py-3.5">
              <button
                type="button"
                onClick={() => setSelectedArticle(null)}
                className="rounded-lg border border-subtle px-4 py-2 text-xs font-semibold text-ink-secondary transition hover:bg-surface-muted hover:text-ink"
              >
                Close
              </button>
              <a
                href={selectedArticle.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-canvas shadow-sm transition hover:opacity-95"
              >
                <span>Read Full Article on {selectedArticle.publisher}</span>
                <span>↗</span>
              </a>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
