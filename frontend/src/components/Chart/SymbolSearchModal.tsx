import { useEffect, useMemo, useState } from "react";

import type { MarketCategory, MarketSymbolInfo } from "../../lib/api";

interface SymbolSearchModalProps {
  open: boolean;
  symbols: MarketSymbolInfo[];
  activeSymbol: string;
  activeMarket: MarketCategory;
  favoriteSymbols?: string[];
  onToggleFavorite?: (symbol: string, market: MarketCategory) => void;
  onSelect: (symbol: string, market: MarketCategory) => void;
  onClose: () => void;
}

function toFavoriteKey(symbol: string, market: MarketCategory): string {
  return `${symbol.toUpperCase()}:${market.toUpperCase()}`;
}

function normalizeStoredFavoriteKey(raw: string): string {
  const upper = raw.trim().toUpperCase();
  if (upper.includes(":")) return upper;
  return `${upper}:${upper.includes("/") ? "SPOT" : "STOCKS"}`;
}

const CATEGORY_TABS: Array<{
  id: MarketCategory | "all" | "favorites";
  label: string;
}> = [
  { id: "all", label: "All" },
  { id: "favorites", label: "★ Favorites" },
  { id: "spot", label: "Spot" },
  { id: "futures", label: "Futures" },
  { id: "margin", label: "Margin" },
  { id: "stocks", label: "Shares" },
  { id: "indices", label: "Indices" },
  { id: "forex", label: "Forex" },
  { id: "commodities", label: "Commodities" },
  { id: "etfs", label: "ETFs" },
  { id: "bonds", label: "Bonds" },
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

export function SymbolSearchModal({
  open,
  symbols,
  activeSymbol,
  activeMarket,
  favoriteSymbols = [],
  onToggleFavorite,
  onSelect,
  onClose,
}: SymbolSearchModalProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<
    MarketCategory | "all" | "favorites"
  >("all");

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const favoriteSet = useMemo(
    () => new Set(favoriteSymbols.map(normalizeStoredFavoriteKey)),
    [favoriteSymbols]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return symbols.filter((item) => {
      if (category === "favorites") {
        if (!favoriteSet.has(toFavoriteKey(item.symbol, item.market))) {
          return false;
        }
      } else if (category !== "all" && item.market !== category) {
        return false;
      }
      if (!q) return true;
      return (
        item.symbol.toLowerCase().includes(q) ||
        item.name.toLowerCase().includes(q) ||
        item.base.toLowerCase().includes(q) ||
        item.exchange.toLowerCase().includes(q) ||
        item.market.toLowerCase().includes(q)
      );
    });
  }, [symbols, query, category, favoriteSet]);

  if (!open) return null;

  const trimmedQuery = query.trim().toUpperCase();
  const customMarket: MarketCategory =
    category !== "all" && category !== "favorites"
      ? category
      : trimmedQuery.includes("/")
        ? "spot"
        : "stocks";

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/60 px-4 pt-14 backdrop-blur-sm sm:pt-20"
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
            placeholder="Search symbol (e.g. BTC/USDT, AAPL, EUR/USD, GC=F, ^GSPC)..."
            className="w-full bg-transparent text-sm text-ink placeholder-ink-muted focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-subtle px-2 py-0.5 text-xs text-ink-secondary hover:text-ink"
          >
            ESC
          </button>
        </div>

        {/* Market Category Tabs */}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto border-b border-subtle bg-surface-muted/40 px-4 py-2">
          {CATEGORY_TABS.map((tab) => (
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

        {/* Results List */}
        <div className="max-h-[55vh] overflow-y-auto divide-y divide-subtle">
          {filtered.map((item) => {
            const isSelected =
              item.symbol === activeSymbol && item.market === activeMarket;
            const isFav = favoriteSet.has(
              toFavoriteKey(item.symbol, item.market)
            );
            const priceNum = item.price ? Number(item.price) : null;
            const changeNum = item.change_24h_percent
              ? Number(item.change_24h_percent)
              : null;
            const isUp = changeNum !== null && changeNum >= 0;

            return (
              <div
                key={`${item.symbol}-${item.market}`}
                className={`flex w-full items-center justify-between px-4 py-2.5 transition hover:bg-surface-muted/70 ${
                  isSelected ? "bg-brand/10" : ""
                }`}
              >
                {onToggleFavorite && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(item.symbol, item.market);
                    }}
                    title={
                      isFav ? "Remove from Favorites" : "Add to Favorites"
                    }
                    aria-label={
                      isFav
                        ? `Remove ${item.symbol} from favorites`
                        : `Add ${item.symbol} to favorites`
                    }
                    className={`mr-3 shrink-0 rounded p-1 text-base leading-none transition ${
                      isFav
                        ? "text-brand"
                        : "text-ink-muted hover:text-brand"
                    }`}
                  >
                    {isFav ? "★" : "☆"}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSelect(item.symbol, item.market);
                    onClose();
                  }}
                  className="flex min-w-0 flex-1 items-center justify-between text-left"
                >
                  <div className="min-w-0 pr-3">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-ink">
                        {item.symbol}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${MARKET_BADGE_COLORS[item.market]}`}
                      >
                        {item.market === "stocks" ? "shares" : item.market}
                      </span>
                      <span className="hidden text-[11px] text-ink-muted sm:inline">
                        {item.exchange}
                      </span>
                    </div>
                    <p className="truncate text-xs text-ink-secondary">
                      {item.name}
                    </p>
                  </div>

                  <div className="shrink-0 text-right font-mono">
                    <p className="text-xs font-semibold text-ink">
                      {priceNum !== null
                        ? priceNum.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 4,
                          })
                        : "—"}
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
                </button>
              </div>
            );
          })}

          {trimmedQuery.length >= 2 && (
            <button
              type="button"
              onClick={() => {
                onSelect(trimmedQuery, customMarket);
                onClose();
              }}
              className="flex w-full items-center justify-between bg-surface-muted/30 px-4 py-3 text-left text-xs transition hover:bg-surface-muted"
            >
              <span className="text-ink-secondary">
                Open custom symbol{" "}
                <strong className="text-ink">{trimmedQuery}</strong> in{" "}
                <strong className="uppercase text-brand-text">
                  {customMarket === "stocks" ? "shares" : customMarket}
                </strong>
              </span>
              <span className="font-semibold text-brand-text">Open →</span>
            </button>
          )}

          {filtered.length === 0 && trimmedQuery.length < 2 && (
            <div className="px-4 py-8 text-center text-xs text-ink-muted">
              No symbols match your filter. Type any ticker (e.g. BTC/USDT,
              NVDA, EUR/USD) to open it directly.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
