import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import { LiquidationHeatmapCanvas } from "../components/LiquidationHeatmapCanvas";
import {
  type CommunityOpinionDto,
  type LiquidationHeatmapDto,
  type MarketCategory,
  type MarketSymbolInfo,
  type NewsArticleDto,
  type SupportingMarketDataDto,
  fetchCommunityOpinion,
  fetchLiquidationHeatmap,
  fetchListingNews,
  fetchMarketSymbols,
  fetchNewsFeed,
  fetchSupportingMarketData,
} from "../lib/api";

type NewsTab = "feed" | "listings" | "heatmap" | "intel";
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
const CUSTOM_SYMBOLS_STORAGE_KEY = "candlemind_news_custom_symbols";

const PICKER_CATEGORIES: Array<{ id: MarketCategory | "all"; label: string }> = [
  { id: "all", label: "All" },
  { id: "spot", label: "Crypto" },
  { id: "stocks", label: "Shares" },
  { id: "commodities", label: "Gold & Cmdty" },
  { id: "etfs", label: "ETFs" },
  { id: "indices", label: "Indices" },
  { id: "forex", label: "Forex" },
];

function readCustomSymbols(): MarketSymbolInfo[] {
  try {
    const raw = localStorage.getItem(CUSTOM_SYMBOLS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as MarketSymbolInfo[]) : [];
  } catch {
    return [];
  }
}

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

export function NewsPage() {
  const [tab, setTab] = useState<NewsTab>("feed");
  const [symbol, setSymbol] = useState("BTC/USDT");
  const [selectedMarket, setSelectedMarket] = useState<MarketCategory>("spot");
  const [activeFilter, setActiveFilter] = useState<string>("ALL");
  const [sentiment, setSentiment] = useState<SentimentFilter>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  // Live multi-market symbol catalog (automatically loaded from TradingView / Exchange / Yahoo backend)
  const [liveSymbols, setLiveSymbols] = useState<MarketSymbolInfo[]>([]);
  const [customSymbols, setCustomSymbols] = useState<MarketSymbolInfo[]>(
    readCustomSymbols
  );
  const [symbolPickerOpen, setSymbolPickerOpen] = useState(false);
  const [symbolPickerSearch, setSymbolPickerSearch] = useState("");
  const [symbolPickerCat, setSymbolPickerCat] = useState<MarketCategory | "all">(
    "all"
  );
  const [symbolSearchResults, setSymbolSearchResults] = useState<
    MarketSymbolInfo[]
  >([]);
  const [symbolSearching, setSymbolSearching] = useState(false);
  const symbolPickerRef = useRef<HTMLDivElement | null>(null);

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
  const [heatmap, setHeatmap] = useState<LiquidationHeatmapDto | null>(null);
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

  // Live backend search for the top-right Symbol Picker dropdown
  useEffect(() => {
    if (!symbolPickerOpen) return;
    const q = symbolPickerSearch.trim();
    if (!q) {
      setSymbolSearchResults([]);
      setSymbolSearching(false);
      return;
    }
    let cancelled = false;
    setSymbolSearching(true);
    const timer = window.setTimeout(() => {
      fetchMarketSymbols(symbolPickerCat, q)
        .then((res) => {
          if (!cancelled) setSymbolSearchResults(res.symbols);
        })
        .catch(() => {
          if (!cancelled) setSymbolSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSymbolSearching(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [symbolPickerOpen, symbolPickerSearch, symbolPickerCat]);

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
      if (
        symbolPickerRef.current &&
        !symbolPickerRef.current.contains(e.target as Node)
      ) {
        setSymbolPickerOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setFilterMenuOpen(false);
        setSymbolPickerOpen(false);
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
      fetchSupportingMarketData(symbol),
      fetchLiquidationHeatmap(symbol),
      fetchCommunityOpinion(symbol),
    ])
      .then(([newsR, listR, supR, heatR, opR]) => {
        if (newsR.status === "fulfilled") {
          setArticles(newsR.value.articles);
          setSourcesUsed(newsR.value.sources);
        }
        if (listR.status === "fulfilled") setListings(listR.value.articles);
        if (supR.status === "fulfilled") setSupporting(supR.value);
        if (heatR.status === "fulfilled") setHeatmap(heatR.value);
        if (opR.status === "fulfilled") setOpinion(opR.value);
      })
      .finally(() => setLoading(false));
  }, [symbol, sentiment]);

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

  function selectMarketAsset(item: MarketSymbolInfo, saveCustom = false) {
    setSymbol(item.symbol);
    setSelectedMarket(item.market);
    setSymbolPickerOpen(false);
    setSymbolPickerSearch("");
    if (saveCustom) {
      setCustomSymbols((prev) => {
        if (prev.some((p) => p.symbol === item.symbol && p.market === item.market)) {
          return prev;
        }
        const next = [item, ...prev].slice(0, 20);
        try {
          localStorage.setItem(CUSTOM_SYMBOLS_STORAGE_KEY, JSON.stringify(next));
        } catch {
          // ignore storage errors
        }
        return next;
      });
    }
  }

  const pickerSymbolList = useMemo(() => {
    const q = symbolPickerSearch.trim().toLowerCase();
    const basePool = q
      ? symbolSearchResults
      : [...customSymbols, ...liveSymbols];

    const seen = new Set<string>();
    const out: MarketSymbolInfo[] = [];
    for (const item of basePool) {
      if (symbolPickerCat !== "all" && item.market !== symbolPickerCat) {
        continue;
      }
      const key = `${item.market}:${item.symbol}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(item);
      if (out.length >= 80) break;
    }
    return out;
  }, [
    symbolPickerSearch,
    symbolSearchResults,
    customSymbols,
    liveSymbols,
    symbolPickerCat,
  ]);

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
        {/* ─── Top 4-KPI Strip (2×2 Compact on Mobile, Exact Mockup on Desktop) ─── */}
        <section className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
          <div className="rounded-xl border border-subtle bg-surface p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
            <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
              Fear &amp; Greed Index
            </p>
            <p className={`mt-1.5 text-lg font-bold sm:mt-2 sm:text-2xl ${fngColor}`}>
              {fng ? `${fng.value} / 100` : "—"}
            </p>
            <p className={`mt-1 truncate text-[11px] font-medium sm:text-xs ${fngColor}`}>
              {fng ? fng.classification : "Loading..."}
            </p>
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
              Community Opinion ({symbol.split("/")[0]})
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

        {/* ─── Row 1: Clean Floating Tabs + Symbol Selector & Refresh (Matches Mockup) ─── */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 sm:gap-3">
          <div className="no-scrollbar flex w-full flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:w-auto sm:gap-2 sm:pb-0">
            {(
              [
                { id: "feed", label: `News Feed (${visibleArticles.length})` },
                { id: "listings", label: `Listings (${listings.length})` },
                { id: "heatmap", label: "Liquidation Heat Map" },
                { id: "intel", label: "Market Intel & On-Chain" },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition sm:px-4 ${
                  tab === t.id
                    ? "border border-brand bg-brand/10 text-brand-text"
                    : "border border-transparent text-ink-secondary hover:bg-surface hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex w-full items-center justify-between gap-2 sm:w-auto sm:justify-end">
            {/* Live Searchable Multi-Market Symbol Picker (Crypto, Gold, Shares, ETFs, Indices, Forex) */}
            <div ref={symbolPickerRef} className="relative">
              <button
                type="button"
                onClick={() => setSymbolPickerOpen((o) => !o)}
                className="inline-flex items-center gap-2 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/60 focus:border-brand focus:outline-none"
              >
                <span>{symbol}</span>
                <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[9px] font-bold uppercase text-ink-muted">
                  {selectedMarket}
                </span>
                <span className="text-[10px] text-ink-muted">▾</span>
              </button>

              {symbolPickerOpen && (
                <div className="absolute left-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-subtle bg-surface p-2.5 shadow-2xl sm:left-auto sm:right-0">
                  <input
                    type="text"
                    autoFocus
                    value={symbolPickerSearch}
                    onChange={(e) => setSymbolPickerSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && symbolPickerSearch.trim()) {
                        const raw = symbolPickerSearch.trim().toUpperCase();
                        const exact = pickerSymbolList[0];
                        if (exact) {
                          selectMarketAsset(exact, true);
                        } else {
                          const inferredMarket: MarketCategory = raw.includes("/")
                            ? "spot"
                            : raw.endsWith("=F")
                              ? "commodities"
                              : raw.endsWith("=X")
                                ? "forex"
                                : "stocks";
                          selectMarketAsset(
                            {
                              symbol: raw,
                              market: inferredMarket,
                              exchange: "Custom",
                              base: raw.split("/")[0],
                              quote: raw.split("/")[1] ?? "USD",
                              name: raw,
                              price: null,
                              change_24h_percent: null,
                              volume_24h: null,
                            },
                            true
                          );
                        }
                      }
                    }}
                    placeholder="Search coins, shares, gold (GC=F), forex..."
                    className="mb-2 w-full rounded-lg border border-subtle bg-surface-muted px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
                  />

                  <div className="no-scrollbar mb-2 flex flex-nowrap gap-1 overflow-x-auto pb-0.5">
                    {PICKER_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setSymbolPickerCat(cat.id)}
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold transition ${
                          symbolPickerCat === cat.id
                            ? "bg-brand/20 text-brand-text"
                            : "bg-surface-muted text-ink-muted hover:text-ink"
                        }`}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>

                  <div className="max-h-72 space-y-0.5 overflow-y-auto pr-0.5">
                    {symbolSearching ? (
                      <div className="py-4 text-center text-xs text-ink-muted">
                        Searching live markets...
                      </div>
                    ) : pickerSymbolList.length === 0 ? (
                      <div className="py-3 text-center text-xs text-ink-muted">
                        No live match. Press{" "}
                        <span className="font-semibold text-ink">Enter</span> to
                        add{" "}
                        <span className="font-mono font-semibold text-brand-text">
                          {symbolPickerSearch.trim().toUpperCase()}
                        </span>
                      </div>
                    ) : (
                      pickerSymbolList.map((item) => {
                        const active =
                          item.symbol === symbol &&
                          item.market === selectedMarket;
                        return (
                          <button
                            key={`${item.market}-${item.symbol}`}
                            type="button"
                            onClick={() =>
                              selectMarketAsset(
                                item,
                                Boolean(symbolPickerSearch.trim())
                              )
                            }
                            className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs transition ${
                              active
                                ? "bg-brand/15 font-semibold text-brand-text"
                                : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                            }`}
                          >
                            <div className="min-w-0 pr-2">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-semibold text-ink">
                                  {item.symbol}
                                </span>
                                <span className="rounded bg-surface-muted px-1 py-0.2 text-[9px] uppercase text-ink-muted">
                                  {item.market}
                                </span>
                              </div>
                              <p className="truncate text-[10px] text-ink-muted">
                                {item.name} · {item.exchange}
                              </p>
                            </div>
                            {item.price && (
                              <span className="shrink-0 font-mono text-[11px] text-ink-secondary">
                                ${Number(item.price).toLocaleString()}
                              </span>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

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

            {/* News Cards Grid (3-Column Desktop, Exact Mockup Polish) */}
            {loading && visibleArticles.length === 0 ? (
              <div className="rounded-xl border border-subtle bg-surface p-10 text-center text-sm text-ink-muted">
                Loading live market &amp; crypto news from all active sources...
              </div>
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
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {visibleArticles.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => setSelectedArticle(a)}
                    className="group flex flex-col justify-between rounded-xl border border-subtle bg-surface p-5 text-left shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-brand/60 dark:shadow-none"
                  >
                    <div>
                      <div className="mb-3 flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate font-semibold uppercase tracking-wide text-ink-muted">
                          {a.publisher} · {timeAgo(a.published_at)}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${sentimentPill(a.sentiment_label)}`}
                        >
                          {a.sentiment_label}
                        </span>
                      </div>

                      <h3 className="text-[15px] font-semibold leading-snug text-ink transition group-hover:text-brand-text">
                        {a.title}
                      </h3>

                      {a.summary && (
                        <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-ink-secondary">
                          {a.summary}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2 pt-2">
                      <div className="flex flex-wrap gap-1.5">
                        {a.is_listing_event && (
                          <span className="rounded bg-brand/15 px-2 py-0.5 text-[10px] font-bold uppercase text-brand-text">
                            {a.listing_type ?? "Listing"}
                          </span>
                        )}
                        {a.related_symbols.slice(0, 3).map((sym) => (
                          <span
                            key={sym}
                            className="rounded bg-surface-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-secondary"
                          >
                            {sym}
                          </span>
                        ))}
                      </div>
                      <span className="shrink-0 text-xs font-semibold text-brand-text">
                        Read details →
                      </span>
                    </div>
                  </button>
                ))}
              </div>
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
                    className="flex flex-col justify-between rounded-xl border border-subtle bg-surface p-5 text-left transition hover:border-brand/60"
                  >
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
                      <p className="text-[15px] font-semibold text-ink">
                        {a.title}
                      </p>
                      <p className="mt-2 line-clamp-3 text-xs text-ink-secondary">
                        {a.summary}
                      </p>
                    </div>
                    <span className="mt-4 text-xs font-semibold text-brand-text">
                      Read details →
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* ─── TAB 3: Real 2D Thermal Liquidation Heat Map (FR-35) ─── */}
        {tab === "heatmap" && (
          <LiquidationHeatmapCanvas
            symbol={symbol}
            market={selectedMarket}
            heatmap={heatmap}
          />
        )}

        {/* ─── TAB 4: Market Intel (Order Book, Funding, OI, On-Chain, Community Opinion) ─── */}
        {tab === "intel" && (
          <section className="grid gap-4 md:grid-cols-2">
            <div className="rounded-xl border border-subtle bg-surface p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">
                  Order Book Imbalance ({symbol})
                </h3>
                <span className="text-[11px] text-ink-muted">
                  {supporting?.orderBook?.exchange ?? "—"}
                </span>
              </div>
              {supporting?.orderBook ? (
                <div className="space-y-3 text-xs">
                  <div className="flex justify-between font-mono">
                    <span className="text-emerald-500">
                      Bids: {supporting.orderBook.bidRatioPercent}% (
                      {fmtUsd(supporting.orderBook.bidVolumeUsd)})
                    </span>
                    <span className="text-rose-500">
                      Asks:{" "}
                      {(100 - supporting.orderBook.bidRatioPercent).toFixed(1)}%
                      ({fmtUsd(supporting.orderBook.askVolumeUsd)})
                    </span>
                  </div>
                  <div className="flex h-3 overflow-hidden rounded-full bg-rose-500/70">
                    <div
                      style={{
                        width: `${supporting.orderBook.bidRatioPercent}%`,
                      }}
                      className="h-full bg-emerald-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-1 font-mono text-[11px]">
                    <div className="rounded-lg bg-surface-muted/60 p-2.5">
                      <div className="font-sans text-[10px] text-ink-muted">
                        Top Bid Wall
                      </div>
                      <div className="font-bold text-emerald-500">
                        $
                        {supporting.orderBook.topBidWall?.price.toLocaleString()}{" "}
                        ({fmtUsd(supporting.orderBook.topBidWall?.sizeUsd ?? null)})
                      </div>
                    </div>
                    <div className="rounded-lg bg-surface-muted/60 p-2.5">
                      <div className="font-sans text-[10px] text-ink-muted">
                        Top Ask Wall
                      </div>
                      <div className="font-bold text-rose-500">
                        $
                        {supporting.orderBook.topAskWall?.price.toLocaleString()}{" "}
                        ({fmtUsd(supporting.orderBook.topAskWall?.sizeUsd ?? null)})
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-ink-muted">
                  Order book snapshot unavailable.
                </p>
              )}
            </div>

            <div className="rounded-xl border border-subtle bg-surface p-5">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">
                  Derivatives — Funding &amp; Open Interest
                </h3>
                <span className="text-[11px] text-ink-muted">
                  {supporting?.derivatives?.exchange ?? "Perp"}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-subtle bg-surface-muted/40 p-3">
                  <div className="text-[10px] uppercase text-ink-muted">
                    Funding Rate (8h)
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold text-ink">
                    {supporting?.derivatives?.fundingRatePercent !== null &&
                    supporting?.derivatives?.fundingRatePercent !== undefined
                      ? `${supporting.derivatives.fundingRatePercent >= 0 ? "+" : ""}${supporting.derivatives.fundingRatePercent}%`
                      : "—"}
                  </div>
                  <div className="mt-0.5 text-[11px] capitalize text-ink-muted">
                    {(supporting?.derivatives?.fundingBias ?? "neutral").replace(
                      "_",
                      " "
                    )}
                  </div>
                </div>
                <div className="rounded-lg border border-subtle bg-surface-muted/40 p-3">
                  <div className="text-[10px] uppercase text-ink-muted">
                    Open Interest
                  </div>
                  <div className="mt-1 font-mono text-lg font-bold text-ink">
                    {fmtUsd(supporting?.derivatives?.openInterestUsd ?? null)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-ink-muted">
                    Mark: $
                    {supporting?.derivatives?.markPrice?.toLocaleString() ?? "—"}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-subtle bg-surface p-5">
              <h3 className="mb-3 text-sm font-bold text-ink">
                Bitcoin On-Chain Activity (
                {macro?.onChainBtc.source ?? "Mempool"})
              </h3>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-lg bg-surface-muted/50 p-3">
                  <div className="text-[10px] text-ink-muted">Block Height</div>
                  <div className="mt-1 font-mono font-bold text-ink">
                    {macro?.onChainBtc.blockHeight?.toLocaleString() ?? "—"}
                  </div>
                </div>
                <div className="rounded-lg bg-surface-muted/50 p-3">
                  <div className="text-[10px] text-ink-muted">Mempool Txs</div>
                  <div className="mt-1 font-mono font-bold text-ink">
                    {macro?.onChainBtc.mempoolTxCount?.toLocaleString() ?? "—"}
                  </div>
                </div>
                <div className="rounded-lg bg-surface-muted/50 p-3">
                  <div className="text-[10px] text-ink-muted">Fastest Fee</div>
                  <div className="mt-1 font-mono font-bold text-brand-text">
                    {macro?.onChainBtc.fastestFeeSatVb !== null &&
                    macro?.onChainBtc.fastestFeeSatVb !== undefined
                      ? `${macro.onChainBtc.fastestFeeSatVb} sat/vB`
                      : "—"}
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-subtle bg-surface p-5">
              <h3 className="mb-2 text-sm font-bold text-ink">
                Community Opinion ({symbol})
              </h3>
              {opinion ? (
                <div className="space-y-3 text-xs">
                  <p className="text-ink-secondary">{opinion.summary}</p>
                  <div className="flex h-3 overflow-hidden rounded-full bg-surface-muted">
                    <div
                      style={{ width: `${opinion.bullishPercent}%` }}
                      className="bg-emerald-500"
                    />
                    <div
                      style={{ width: `${opinion.neutralPercent}%` }}
                      className="bg-amber-400"
                    />
                    <div
                      style={{ width: `${opinion.bearishPercent}%` }}
                      className="bg-rose-500"
                    />
                  </div>
                  <div className="flex justify-between text-[11px] font-semibold">
                    <span className="text-emerald-500">
                      Bullish {opinion.bullishPercent}%
                    </span>
                    <span className="text-amber-500">
                      Neutral {opinion.neutralPercent}%
                    </span>
                    <span className="text-rose-500">
                      Bearish {opinion.bearishPercent}%
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-ink-muted">Loading opinion...</p>
              )}
            </div>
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
