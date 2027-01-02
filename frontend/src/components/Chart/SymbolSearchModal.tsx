import { useEffect, useMemo, useState } from "react";

import {
  fetchMarketSymbols,
  type MarketCategory,
  type MarketSymbolInfo,
} from "../../lib/api";

interface SymbolSearchModalProps {
  open: boolean;
  symbols: MarketSymbolInfo[];
  activeSymbol: string;
  activeMarket: MarketCategory;
  activeExchange?: string;
  favoriteSymbols?: string[];
  onToggleFavorite?: (
    symbol: string,
    market: MarketCategory,
    exchange?: string
  ) => void;
  onSelect: (symbol: string, market: MarketCategory, exchange?: string) => void;
  onClose: () => void;
  title?: string;
}

function isCryptoCategory(market: MarketCategory): boolean {
  return market === "spot" || market === "futures" || market === "margin";
}

function toFavoriteKey(
  symbol: string,
  market: MarketCategory,
  exchangeId?: string
): string {
  const sym = symbol.toUpperCase();
  const mkt = market.toUpperCase();
  const ex = exchangeId?.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  if (isCryptoCategory(market) && ex) {
    return `${sym}:${mkt}:${ex}`;
  }
  return `${sym}:${mkt}`;
}

function normalizeStoredFavoriteKey(raw: string): string {
  const parts = raw.trim().toUpperCase().split(":");
  const sym = parts[0] ?? "";
  const mkt = parts[1] || (sym.includes("/") ? "SPOT" : "STOCKS");
  const ex = parts[2];
  if (
    ex &&
    (mkt === "SPOT" || mkt === "FUTURES" || mkt === "MARGIN")
  ) {
    return `${sym}:${mkt}:${ex}`;
  }
  return `${sym}:${mkt}`;
}

function isItemFavorited(
  item: MarketSymbolInfo,
  favoriteSet: Set<string>
): boolean {
  const exactKey = toFavoriteKey(item.symbol, item.market, item.exchange_id);
  if (favoriteSet.has(exactKey)) return true;
  // Backward compatibility: legacy 2-part crypto keys (BTC/USDT:SPOT) match only the default KuCoin row
  if (
    isCryptoCategory(item.market) &&
    (!item.exchange_id || item.exchange_id.toLowerCase() === "kucoin")
  ) {
    return favoriteSet.has(`${item.symbol.toUpperCase()}:${item.market.toUpperCase()}`);
  }
  return false;
}

const VALID_MARKET_CATEGORIES = new Set<MarketCategory>([
  "spot",
  "futures",
  "margin",
  "stocks",
  "indices",
  "forex",
  "commodities",
  "etfs",
  "bonds",
]);

function favoriteKeyToSymbolInfo(raw: string): MarketSymbolInfo | null {
  const parts = raw.trim().toUpperCase().split(":");
  const symbol = parts[0];
  if (!symbol) return null;
  const rawMkt = parts[1]?.toLowerCase() as MarketCategory | undefined;
  const market: MarketCategory =
    rawMkt && VALID_MARKET_CATEGORIES.has(rawMkt)
      ? rawMkt
      : symbol.includes("/")
        ? "spot"
        : "stocks";
  const exchId = parts[2]?.toLowerCase() || (isCryptoCategory(market) ? "kucoin" : market);
  const exchDisplay =
    exchId === "usd_index"
      ? "Crypto USD Index"
      : exchId === "binance"
        ? "Binance"
        : exchId === "okx"
          ? "OKX"
          : exchId === "bybit"
            ? "Bybit"
            : exchId === "coinbase"
              ? "Coinbase"
              : exchId === "kucoin"
                ? "KuCoin"
                : exchId === "gateio"
                  ? "Gate.io"
                  : exchId === "mexc"
                    ? "MEXC"
                    : exchId === "kraken"
                      ? "Kraken"
                      : exchId.toUpperCase();
  const [base, quote = "USD"] = symbol.includes("/")
    ? symbol.split("/")
    : [symbol, "USD"];
  return {
    symbol,
    market,
    exchange: exchDisplay,
    exchange_id: exchId,
    base,
    quote,
    name: `${base} · ${marketLabel(market)}`,
    price: null,
    change_24h_percent: null,
    volume_24h: null,
  };
}

const CATEGORY_TABS: Array<{
  id: MarketCategory | "all" | "favorites";
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "favorites", label: "★ Favorites" },
  { id: "spot", label: "Crypto Spot" },
  { id: "futures", label: "Futures" },
  { id: "margin", label: "Margin" },
  { id: "stocks", label: "Stocks" },
  { id: "etfs", label: "ETFs / Funds" },
  { id: "forex", label: "Forex" },
  { id: "indices", label: "Indices" },
  { id: "commodities", label: "Commodities" },
  { id: "bonds", label: "Bonds" },
];

const CRYPTO_EXCHANGE_FILTERS: Array<{ id: string; label: string }> = [
  { id: "all", label: "All Exchanges" },
  { id: "usd_index", label: "USD Index" },
  { id: "binance", label: "Binance" },
  { id: "okx", label: "OKX" },
  { id: "bybit", label: "Bybit" },
  { id: "coinbase", label: "Coinbase" },
  { id: "kucoin", label: "KuCoin" },
  { id: "gateio", label: "Gate.io" },
  { id: "mexc", label: "MEXC" },
  { id: "kraken", label: "Kraken" },
];

const MARKET_BADGE_COLORS: Record<MarketCategory, string> = {
  spot: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  futures: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  margin: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  stocks: "bg-indigo-500/15 text-indigo-600 dark:text-indigo-400",
  indices: "bg-purple-500/15 text-purple-600 dark:text-purple-400",
  forex: "bg-teal-500/15 text-teal-600 dark:text-teal-400",
  commodities: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  etfs: "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400",
  bonds: "bg-slate-500/15 text-slate-600 dark:text-slate-300",
};

const EXCHANGE_BADGE_TONE: Record<string, string> = {
  usd_index: "border-amber-400/50 bg-amber-500/15 text-amber-300",
  binance: "border-amber-500/40 bg-amber-500/12 text-amber-400",
  okx: "border-slate-400/40 bg-slate-500/12 text-slate-200",
  bybit: "border-yellow-500/40 bg-yellow-500/12 text-yellow-300",
  coinbase: "border-blue-500/40 bg-blue-500/12 text-blue-300",
  kucoin: "border-emerald-500/35 bg-emerald-500/10 text-emerald-400",
  gateio: "border-sky-500/35 bg-sky-500/10 text-sky-400",
  mexc: "border-cyan-500/35 bg-cyan-500/10 text-cyan-400",
  kraken: "border-violet-500/35 bg-violet-500/10 text-violet-400",
  nasdaq: "border-indigo-500/35 bg-indigo-500/10 text-indigo-400",
  nyse: "border-blue-500/35 bg-blue-500/10 text-blue-400",
};

function marketLabel(market: MarketCategory): string {
  if (market === "stocks") return "STOCK";
  if (market === "etfs") return "ETF";
  if (market === "spot") return "SPOT CRYPTO";
  if (market === "futures") return "PERP FUTURES";
  return market.toUpperCase();
}

export function SymbolSearchModal({
  open,
  symbols,
  activeSymbol,
  activeMarket,
  activeExchange,
  favoriteSymbols = [],
  onToggleFavorite,
  onSelect,
  onClose,
}: SymbolSearchModalProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<
    MarketCategory | "all" | "favorites"
  >("all");
  const [exchangeFilter, setExchangeFilter] = useState<string>("all");
  const [remoteResults, setRemoteResults] = useState<MarketSymbolInfo[]>([]);
  const [searchingRemote, setSearchingRemote] = useState(false);

  const showExchangeFilters =
    category === "all" ||
    category === "spot" ||
    category === "futures" ||
    category === "margin";

  const visibleCategoryTabs = useMemo(
    () =>
      onToggleFavorite
        ? CATEGORY_TABS
        : CATEGORY_TABS.filter((tab) => tab.id !== "favorites"),
    [onToggleFavorite]
  );

  useEffect(() => {
    if (!onToggleFavorite && category === "favorites") {
      setCategory("all");
    }
  }, [onToggleFavorite, category]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Debounced live server search across TradingView (auto-updated), multi-exchange crypto & global Yahoo Finance
  useEffect(() => {
    const trimmed = query.trim();
    const shouldFetchExchangeCatalog =
      showExchangeFilters && exchangeFilter !== "all";
    if (
      !open ||
      category === "favorites" ||
      (trimmed.length < 1 && !shouldFetchExchangeCatalog)
    ) {
      setRemoteResults([]);
      setSearchingRemote(false);
      return;
    }

    let cancelled = false;
    setSearchingRemote(true);
    const timer = window.setTimeout(
      () => {
        fetchMarketSymbols(
          category === "all" ? "all" : category,
          trimmed.length >= 1 ? trimmed : undefined,
          shouldFetchExchangeCatalog ? exchangeFilter : undefined
        )
          .then((res) => {
            if (!cancelled) {
              setRemoteResults(res.symbols ?? []);
            }
          })
          .catch(() => {
            if (!cancelled) setRemoteResults([]);
          })
          .finally(() => {
            if (!cancelled) setSearchingRemote(false);
          });
      },
      trimmed.length >= 1 ? 200 : 50
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, query, category, exchangeFilter, showExchangeFilters]);

  const favoriteSet = useMemo(
    () => new Set(favoriteSymbols.map(normalizeStoredFavoriteKey)),
    [favoriteSymbols]
  );

  const normalizedActiveSymbol = activeSymbol.trim().toUpperCase();
  const normalizedActiveExchange = (() => {
    const clean = (activeExchange ?? "").trim().toLowerCase();
    if (clean && clean !== "auto") return clean;
    if (
      isCryptoCategory(activeMarket) &&
      (normalizedActiveSymbol.endsWith("/USD") ||
        normalizedActiveSymbol.endsWith("-USD")) &&
      !normalizedActiveSymbol.endsWith("/USDT") &&
      !normalizedActiveSymbol.endsWith("/USDC")
    ) {
      return "usd_index";
    }
    return "";
  })();

  const activeCoinInfo = useMemo<MarketSymbolInfo | null>(() => {
    if (!normalizedActiveSymbol) return null;
    const match =
      symbols.find(
        (s) =>
          s.symbol.toUpperCase() === normalizedActiveSymbol &&
          s.market === activeMarket &&
          (!normalizedActiveExchange ||
            (s.exchange_id ?? "").toLowerCase() === normalizedActiveExchange)
      ) ??
      symbols.find(
        (s) =>
          s.symbol.toUpperCase() === normalizedActiveSymbol &&
          s.market === activeMarket
      );
    if (match) return match;
    const [base, quote = "USD"] = normalizedActiveSymbol.includes("/")
      ? normalizedActiveSymbol.split("/")
      : [normalizedActiveSymbol, "USD"];
    const fallbackExchId =
      normalizedActiveExchange ||
      (isCryptoCategory(activeMarket) ? "kucoin" : activeMarket);
    const fallbackExchLabel =
      fallbackExchId === "usd_index"
        ? "Crypto USD Index"
        : fallbackExchId === "binance"
          ? "Binance"
          : fallbackExchId === "okx"
            ? "OKX"
            : fallbackExchId === "bybit"
              ? "Bybit"
              : fallbackExchId === "coinbase"
                ? "Coinbase"
                : fallbackExchId === "kucoin"
                  ? "KuCoin"
                  : fallbackExchId === "gateio"
                    ? "Gate.io"
                    : fallbackExchId === "mexc"
                      ? "MEXC"
                      : fallbackExchId === "kraken"
                        ? "Kraken"
                        : fallbackExchId.toUpperCase();
    return {
      symbol: normalizedActiveSymbol,
      market: activeMarket,
      exchange: fallbackExchLabel,
      exchange_id: fallbackExchId,
      base,
      quote,
      name: `${base} · ${marketLabel(activeMarket)}`,
      price: null,
      change_24h_percent: null,
      volume_24h: null,
    };
  }, [symbols, normalizedActiveSymbol, activeMarket, normalizedActiveExchange]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();

    if (category === "favorites") {
      // Build favorites list from both the loaded catalog AND any custom/exchange-specific starred entries
      const favMap = new Map<string, MarketSymbolInfo>();
      for (const item of symbols) {
        if (isItemFavorited(item, favoriteSet)) {
          const key = toFavoriteKey(item.symbol, item.market, item.exchange_id);
          favMap.set(key, item);
        }
      }
      for (const rawFav of favoriteSymbols) {
        const parsed = favoriteKeyToSymbolInfo(rawFav);
        if (!parsed) continue;
        const key = toFavoriteKey(parsed.symbol, parsed.market, parsed.exchange_id);
        if (!favMap.has(key)) {
          const catalogMatch = symbols.find(
            (s) =>
              s.symbol.toUpperCase() === parsed.symbol &&
              s.market === parsed.market
          );
          favMap.set(key, {
            ...parsed,
            name: catalogMatch?.name ?? parsed.name,
            price: catalogMatch?.price ?? null,
            change_24h_percent: catalogMatch?.change_24h_percent ?? null,
          });
        }
      }
      const list = Array.from(favMap.values());
      if (!q) return list;
      return list.filter(
        (item) =>
          item.symbol.toLowerCase().includes(q) ||
          item.name.toLowerCase().includes(q) ||
          item.base.toLowerCase().includes(q) ||
          item.exchange.toLowerCase().includes(q) ||
          item.market.toLowerCase().includes(q)
      );
    }

    const localMatches = symbols.filter((item) => {
      if (category !== "all" && item.market !== category) {
        return false;
      }
      if (
        showExchangeFilters &&
        exchangeFilter !== "all" &&
        (item.exchange_id ?? "").toLowerCase() !== exchangeFilter
      ) {
        return false;
      }
      if (!q) return true;
      const compactQ = q.replace(/[\s/-]/g, "");
      const compactSym = item.symbol.toLowerCase().replace(/[\s/-]/g, "");
      if (
        item.symbol.toLowerCase().includes(q) ||
        compactSym.includes(compactQ) ||
        item.name.toLowerCase().includes(q) ||
        item.base.toLowerCase().includes(q) ||
        item.exchange.toLowerCase().includes(q) ||
        item.market.toLowerCase().includes(q)
      ) {
        return true;
      }
      if (
        (q === "dxy" || q === "usd index" || q === "usdx" || q === "dollar") &&
        item.symbol === "DX-Y.NYB"
      ) {
        return true;
      }
      return false;
    });

    const isActiveItem = (item: MarketSymbolInfo): boolean => {
      if (!normalizedActiveSymbol) return false;
      if (item.symbol.toUpperCase() !== normalizedActiveSymbol) return false;
      if (item.market !== activeMarket) return false;
      if (!normalizedActiveExchange) return true;
      const exchId = (item.exchange_id ?? "").toLowerCase();
      return !exchId || exchId === normalizedActiveExchange;
    };

    const listToMerge = [...remoteResults, ...localMatches];
    if (
      !q &&
      activeCoinInfo &&
      (category === "all" || category === activeMarket) &&
      (!showExchangeFilters ||
        exchangeFilter === "all" ||
        (activeCoinInfo.exchange_id ?? "").toLowerCase() === exchangeFilter) &&
      !listToMerge.some((it) => isActiveItem(it))
    ) {
      listToMerge.unshift(activeCoinInfo);
    }

    const merged = new Map<string, MarketSymbolInfo>();
    for (const item of listToMerge) {
      if (category !== "all" && item.market !== category) {
        continue;
      }
      if (
        showExchangeFilters &&
        exchangeFilter !== "all" &&
        (item.exchange_id ?? "").toLowerCase() !== exchangeFilter
      ) {
        continue;
      }
      const exchKey = (item.exchange_id ?? item.exchange).toLowerCase();
      const key = `${item.symbol.toUpperCase()}:${item.market.toUpperCase()}:${exchKey}`;
      const existing = merged.get(key);
      if (!existing || (!existing.price && item.price)) {
        merged.set(key, item);
      }
    }
    const results = Array.from(merged.values());
    if (q) {
      const compactQ = q.replace(/[\s/-]/g, "");
      results.sort((a, b) => {
        const aCompact = a.symbol.toLowerCase().replace(/[\s/-]/g, "");
        const bCompact = b.symbol.toLowerCase().replace(/[\s/-]/g, "");
        const aExactSym = aCompact === compactQ ? 1 : 0;
        const bExactSym = bCompact === compactQ ? 1 : 0;
        if (aExactSym !== bExactSym) return bExactSym - aExactSym;

        const aExactBase = a.base.toLowerCase() === compactQ ? 1 : 0;
        const bExactBase = b.base.toLowerCase() === compactQ ? 1 : 0;
        if (aExactBase !== bExactBase) return bExactBase - aExactBase;

        return 0;
      });
    }
    return results;
  }, [
    symbols,
    remoteResults,
    query,
    category,
    exchangeFilter,
    showExchangeFilters,
    favoriteSet,
    favoriteSymbols,
    normalizedActiveSymbol,
    activeMarket,
    normalizedActiveExchange,
    activeCoinInfo,
  ]);

  if (!open) return null;

  const trimmedQuery = query.trim().toUpperCase();
  const customMarket: MarketCategory =
    category !== "all" && category !== "favorites"
      ? category
      : trimmedQuery.includes("/")
        ? "spot"
        : "stocks";
  const customExchange =
    showExchangeFilters && exchangeFilter !== "all"
      ? exchangeFilter
      : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Search markets and symbols"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-12 backdrop-blur-sm sm:pt-16"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Search Input */}
        <div className="flex items-center gap-3 border-b border-subtle px-4 py-3">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="shrink-0 text-ink-muted"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any crypto, stock, ETF, forex, index, or commodity (e.g. ATOM, TRUMP, AAPL, EUR/USD)..."
            className="w-full bg-transparent text-sm text-ink placeholder-ink-muted focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-xs text-ink-muted hover:text-ink"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close symbol search"
            title="Close (Esc)"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-subtle text-ink-secondary transition hover:border-brand/50 hover:text-ink"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        {/* Market Category Tabs */}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-subtle bg-surface-muted/40 px-4 py-2">
          {visibleCategoryTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold transition ${
                category === tab.id
                  ? "bg-brand text-brand-fg"
                  : "border border-subtle bg-surface text-ink-secondary hover:text-ink"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Exchange Filter Bar for Crypto */}
        {showExchangeFilters && (
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-subtle bg-surface-muted/20 px-4 py-1.5">
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Exchange:
            </span>
            {CRYPTO_EXCHANGE_FILTERS.map((ex) => (
              <button
                key={ex.id}
                type="button"
                onClick={() => setExchangeFilter(ex.id)}
                className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                  exchangeFilter === ex.id
                    ? "bg-brand/20 text-brand-text ring-1 ring-brand/40"
                    : "text-ink-muted hover:bg-surface-muted hover:text-ink"
                }`}
              >
                {ex.label}
              </button>
            ))}
          </div>
        )}

        {/* Results List */}
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-subtle">
          {searchingRemote && filtered.length === 0 && (
            <div className="flex items-center justify-center gap-2 px-4 py-6 text-xs text-ink-muted">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand/30 border-t-brand" />
              {trimmedQuery.length >= 1 ? (
                <>
                  Searching TradingView, crypto exchanges &amp; global markets for &ldquo;
                  {trimmedQuery}&rdquo;...
                </>
              ) : (
                <>
                  Loading{" "}
                  {CRYPTO_EXCHANGE_FILTERS.find((e) => e.id === exchangeFilter)
                    ?.label ?? "exchange"}{" "}
                  markets...
                </>
              )}
            </div>
          )}
          {filtered.map((item) => {
            const exchId = item.exchange_id?.toLowerCase();
            const isSelected =
              item.symbol.toUpperCase() === normalizedActiveSymbol &&
              item.market === activeMarket &&
              (!normalizedActiveExchange ||
                !exchId ||
                exchId === normalizedActiveExchange);
            const isFav = isItemFavorited(item, favoriteSet);
            const priceNum = item.price ? Number(item.price) : null;
            const changeNum = item.change_24h_percent
              ? Number(item.change_24h_percent)
              : null;
            const isUp = changeNum !== null && changeNum >= 0;
            const exchTone =
              (exchId && EXCHANGE_BADGE_TONE[exchId]) ||
              "border-subtle bg-surface-muted/60 text-ink-secondary";

            return (
              <div
                key={`${item.symbol}-${item.market}-${exchId ?? item.exchange}`}
                className={`flex w-full items-center justify-between px-4 py-2.5 transition hover:bg-surface-muted/70 ${
                  isSelected
                    ? "border-l-2 border-l-brand bg-brand/10 pl-[14px]"
                    : ""
                }`}
              >
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(
                        item.symbol,
                        item.market,
                        isCryptoCategory(item.market)
                          ? item.exchange_id
                          : undefined
                      );
                    }}
                    title={
                      isFav ? "Remove from Favorites" : "Add to Favorites"
                    }
                    aria-label={
                      isFav
                        ? `Remove ${item.symbol} from favorites`
                        : `Add ${item.symbol} to favorites`
                    }
                    className={`mr-2.5 shrink-0 rounded p-1 text-base leading-none transition ${
                      isFav ? "text-brand" : "text-ink-muted hover:text-brand"
                    }`}
                  >
                    {isFav ? "★" : "☆"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSelect(
                      item.symbol,
                      item.market,
                      item.market === "spot" ||
                        item.market === "futures" ||
                        item.market === "margin"
                        ? item.exchange_id
                        : undefined
                    );
                    onClose();
                  }}
                  className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-subtle bg-surface-muted font-mono text-[10px] font-bold text-ink-secondary">
                      {item.base.replace(/[^A-Z0-9]/gi, "").slice(0, 3).toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-ink">
                          {item.symbol}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${MARKET_BADGE_COLORS[item.market]}`}
                        >
                          {marketLabel(item.market)}
                        </span>
                      </div>
                      <p className="truncate text-xs text-ink-secondary">
                        {item.name}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    {priceNum !== null && (
                      <div className="text-right font-mono">
                        <p className="text-xs font-semibold text-ink">
                          {priceNum.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: priceNum < 1 ? 5 : 2,
                          })}
                        </p>
                        {changeNum !== null && (
                          <p
                            className={`text-[11px] font-medium ${
                              isUp
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-500"
                            }`}
                          >
                            {isUp ? "+" : ""}
                            {changeNum.toFixed(2)}%
                          </p>
                        )}
                      </div>
                    )}
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${exchTone}`}
                    >
                      {item.exchange}
                    </span>
                  </div>
                </button>
              </div>
            );
          })}

          {trimmedQuery.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                onSelect(trimmedQuery, customMarket, customExchange);
                onClose();
              }}
              className="flex w-full items-center justify-between bg-surface-muted/30 px-4 py-3 text-left text-xs transition hover:bg-surface-muted"
            >
              <span className="text-ink-secondary">
                Open custom symbol{" "}
                <strong className="text-ink">{trimmedQuery}</strong> in{" "}
                <strong className="uppercase text-brand-text">
                  {customMarket === "stocks" ? "stocks" : customMarket}
                </strong>
                {customExchange ? ` (${customExchange.toUpperCase()})` : ""}
              </span>
              <span className="font-semibold text-brand-text">Open →</span>
            </button>
          )}

          {filtered.length === 0 && trimmedQuery.length < 2 && (
            <div className="px-4 py-8 text-center text-xs text-ink-muted">
              No symbols match your filter. Type any ticker (e.g. ATOM, TRUMP,
              NVDA, EUR/USD) to search across all exchanges.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
