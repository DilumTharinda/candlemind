import { useMemo, useState } from "react";

import type { MarketCategory, MarketSymbolInfo } from "../../../lib/api";
import type { WatchlistFlagColor } from "../types";

const FLAG_STORAGE_KEY = "candlemind_watchlist_flags";
const CUSTOM_SECTIONS_KEY = "candlemind_watchlist_sections";

const FLAG_CYCLE: WatchlistFlagColor[] = [
  "none",
  "red",
  "amber",
  "green",
  "blue",
  "purple",
];

const FLAG_BG: Record<WatchlistFlagColor, string> = {
  none: "bg-transparent border-subtle/60",
  red: "bg-rose-500 border-rose-400",
  amber: "bg-amber-500 border-amber-400",
  green: "bg-emerald-500 border-emerald-400",
  blue: "bg-sky-500 border-sky-400",
  purple: "bg-purple-500 border-purple-400",
};

interface WatchlistPanelProps {
  activeSymbol: string;
  pinnedSymbols: string[];
  symbolCatalog: MarketSymbolInfo[];
  livePrices?: Record<string, { price: number; changePct?: number }>;
  onSelectSymbol: (sym: string, market: MarketCategory, exchange?: string) => void;
  onAddSymbolClick: () => void;
  onRemoveSymbol: (sym: string, market: MarketCategory, exchange?: string) => void;
  height?: number;
}

const VALID_MARKETS = new Set<string>([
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

function parsePinnedEntry(raw: string): {
  rawKey: string;
  symbol: string;
  market: MarketCategory;
  exchange?: string;
} {
  const parts = raw.split(":");
  const symbol = (parts[0] ?? raw).trim().toUpperCase();
  const maybeMarket = (parts[1] ?? "").trim().toLowerCase();
  const market: MarketCategory = VALID_MARKETS.has(maybeMarket)
    ? (maybeMarket as MarketCategory)
    : symbol.includes("/")
      ? "spot"
      : "stocks";
  const maybeEx = (parts[2] ?? "").trim().toLowerCase();
  const exchange = maybeEx && maybeEx !== "auto" ? maybeEx : undefined;
  return { rawKey: raw, symbol, market, exchange };
}

function marketBadgeLabel(market: MarketCategory): string {
  if (market === "futures") return "PERP";
  if (market === "margin") return "MGN";
  if (market === "stocks") return "STK";
  if (market === "commodities") return "CMD";
  if (market === "indices") return "IDX";
  if (market === "forex") return "FX";
  return market.toUpperCase();
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function fmtCompactPrice(val?: number): string {
  if (val === undefined || !Number.isFinite(val)) return "—";
  const abs = Math.abs(val);
  if (abs >= 1000) return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (abs >= 1) return val.toFixed(2);
  if (abs >= 0.01) return val.toFixed(4);
  return val.toFixed(6);
}

export function WatchlistPanel({
  activeSymbol,
  pinnedSymbols,
  symbolCatalog,
  livePrices = {},
  onSelectSymbol,
  onAddSymbolClick,
  onRemoveSymbol,
  height,
}: WatchlistPanelProps) {
  const [sortBy, setSortBy] = useState<"default" | "symbol" | "chg">("default");
  const [menuOpen, setMenuOpen] = useState(false);
  const [cryptoCollapsed, setCryptoCollapsed] = useState(false);
  const [otherCollapsed, setOtherCollapsed] = useState(false);
  const [flags, setFlags] = useState<Record<string, WatchlistFlagColor>>(() =>
    readJson(FLAG_STORAGE_KEY, {})
  );
  const [customLabel, setCustomLabel] = useState<string>(() =>
    readJson(CUSTOM_SECTIONS_KEY, "WATCHLIST")
  );
  const [renaming, setRenaming] = useState(false);

  const catalogLookup = useMemo(() => {
    const byFull = new Map<string, MarketSymbolInfo>();
    const bySymMkt = new Map<string, MarketSymbolInfo>();
    const bySym = new Map<string, MarketSymbolInfo>();
    for (const s of symbolCatalog) {
      const sym = s.symbol.toUpperCase();
      const mkt = s.market.toLowerCase();
      const ex = (s.exchange ?? "").toLowerCase();
      if (ex) byFull.set(`${sym}|${mkt}|${ex}`, s);
      if (!bySymMkt.has(`${sym}|${mkt}`)) bySymMkt.set(`${sym}|${mkt}`, s);
      if (!bySym.has(sym)) bySym.set(sym, s);
    }
    return { byFull, bySymMkt, bySym };
  }, [symbolCatalog]);

  const rows = useMemo(() => {
    const seen = new Set<string>();
    const items = pinnedSymbols
      .filter((raw) => {
        const key = raw.toUpperCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .map((raw) => {
        const parsed = parsePinnedEntry(raw);
        const info =
          (parsed.exchange
            ? catalogLookup.byFull.get(
                `${parsed.symbol}|${parsed.market}|${parsed.exchange}`
              )
            : undefined) ??
          catalogLookup.bySymMkt.get(`${parsed.symbol}|${parsed.market}`) ??
          catalogLookup.bySym.get(parsed.symbol);
        const live = livePrices[parsed.symbol];
        const infoPrice =
          info?.price !== null && info?.price !== undefined
            ? Number(info.price)
            : undefined;
        const infoChg =
          info?.change_24h_percent !== null && info?.change_24h_percent !== undefined
            ? Number(info.change_24h_percent)
            : undefined;
        const price =
          live?.price ??
          (infoPrice !== undefined && Number.isFinite(infoPrice)
            ? infoPrice
            : undefined);
        const chgPct =
          live?.changePct ??
          (infoChg !== undefined && Number.isFinite(infoChg)
            ? infoChg
            : undefined);
        const chg =
          price !== undefined && chgPct !== undefined
            ? (price * chgPct) / 100
            : undefined;
        return {
          rawKey: parsed.rawKey,
          symbol: parsed.symbol,
          market: parsed.market,
          exchange: parsed.exchange ?? info?.exchange,
          price,
          chg,
          chgPct,
        };
      });

    if (sortBy === "symbol") {
      return items.sort((a, b) => a.symbol.localeCompare(b.symbol));
    }
    if (sortBy === "chg") {
      return items.sort((a, b) => (b.chgPct ?? -999) - (a.chgPct ?? -999));
    }
    return items;
  }, [pinnedSymbols, catalogLookup, livePrices, sortBy]);

  const cryptoRows = rows.filter(
    (r) =>
      r.market === "spot" ||
      r.market === "futures" ||
      r.market === "margin" ||
      r.symbol.includes("/")
  );
  const otherRows = rows.filter((r) => !cryptoRows.includes(r));

  const cycleFlag = (sym: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const cur = flags[sym] ?? "none";
    const next = FLAG_CYCLE[(FLAG_CYCLE.indexOf(cur) + 1) % FLAG_CYCLE.length];
    const updated = { ...flags, [sym]: next };
    setFlags(updated);
    try {
      window.localStorage.setItem(FLAG_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  const renderRow = (r: (typeof rows)[number]) => {
    const isActive = r.symbol.toUpperCase() === activeSymbol.toUpperCase();
    const isPos = (r.chgPct ?? 0) >= 0;
    const flag = flags[r.symbol] ?? "none";

    return (
      <div
        key={r.rawKey}
        onClick={() => onSelectSymbol(r.symbol, r.market, r.exchange)}
        className={`group grid cursor-pointer grid-cols-[1fr_auto_auto_auto] items-center gap-2 border-b border-subtle/40 px-2.5 py-1.5 text-[11px] transition ${
          isActive
            ? "bg-brand/12 text-ink"
            : "hover:bg-surface-muted/60 text-ink-secondary"
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            title="Cycle flag color"
            onClick={(e) => cycleFlag(r.rawKey, e)}
            className={`h-3 w-1.5 shrink-0 rounded-sm border transition ${FLAG_BG[flags[r.rawKey] ?? flag]}`}
          />
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand/20 text-[9px] font-black text-brand-text">
            {r.symbol.slice(0, 1)}
          </span>
          <span className="truncate font-semibold text-ink">{r.symbol}</span>
          <span className="shrink-0 rounded bg-surface-muted px-1 py-px text-[8px] font-bold uppercase text-ink-muted">
            {marketBadgeLabel(r.market)}
          </span>
        </div>
        <span className="font-mono text-[11px] font-medium text-ink">
          {fmtCompactPrice(r.price)}
        </span>
        <span
          className={`hidden w-12 text-right font-mono text-[10px] sm:inline ${
            r.chg === undefined
              ? "text-ink-muted"
              : isPos
                ? "text-emerald-400"
                : "text-rose-400"
          }`}
        >
          {r.chg === undefined
            ? "—"
            : `${isPos ? "+" : ""}${Math.abs(r.chg) >= 10 ? r.chg.toFixed(1) : r.chg.toFixed(3)}`}
        </span>
        <div className="flex w-14 items-center justify-end gap-1">
          <span
            className={`font-mono text-[10px] font-semibold ${
              r.chgPct === undefined
                ? "text-ink-muted"
                : isPos
                  ? "text-emerald-400"
                  : "text-rose-400"
            }`}
          >
            {r.chgPct === undefined
              ? "—"
              : `${isPos ? "+" : ""}${r.chgPct.toFixed(2)}%`}
          </span>
          <button
            type="button"
            title={`Remove ${r.symbol}`}
            onClick={(e) => {
              e.stopPropagation();
              onRemoveSymbol(r.symbol, r.market, r.exchange);
            }}
            className="hidden text-[10px] text-ink-muted hover:text-rose-400 group-hover:inline"
          >
            ×
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      style={height ? { height } : undefined}
      className="flex min-h-[140px] flex-col overflow-hidden bg-surface"
    >
      {/* Header */}
      <div className="relative flex shrink-0 items-center justify-between border-b border-subtle px-3 py-2">
        {renaming ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setRenaming(false);
              try {
                window.localStorage.setItem(
                  CUSTOM_SECTIONS_KEY,
                  JSON.stringify(customLabel.trim() || "WATCHLIST")
                );
              } catch {
                // ignore
              }
            }}
            className="flex items-center gap-1"
          >
            <input
              autoFocus
              value={customLabel}
              onChange={(e) => setCustomLabel(e.target.value)}
              className="w-28 rounded border border-brand bg-canvas px-1.5 py-0.5 text-xs font-bold text-ink focus:outline-none"
            />
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setRenaming(true)}
            title="Click to rename list"
            className="flex items-center gap-1 text-xs font-bold text-ink hover:text-brand-text"
          >
            <span>{customLabel}</span>
            <span className="text-[10px] text-ink-muted">▾</span>
          </button>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onAddSymbolClick}
            title="Add symbol to watchlist"
            className="flex h-6 w-6 items-center justify-center rounded-md text-base leading-none text-ink-secondary transition hover:bg-surface-muted hover:text-ink"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            title="Watchlist options"
            className="flex h-6 w-6 items-center justify-center rounded-md text-xs text-ink-secondary transition hover:bg-surface-muted hover:text-ink"
          >
            ⋯
          </button>
        </div>

        {menuOpen && (
          <div className="absolute right-2 top-full z-30 mt-1 w-40 rounded-lg border border-subtle bg-surface p-1 text-[11px] shadow-xl">
            <button
              type="button"
              onClick={() => {
                setSortBy("default");
                setMenuOpen(false);
              }}
              className={`flex w-full rounded px-2 py-1 text-left hover:bg-surface-muted ${sortBy === "default" ? "font-bold text-brand-text" : "text-ink"}`}
            >
              Custom order
            </button>
            <button
              type="button"
              onClick={() => {
                setSortBy("symbol");
                setMenuOpen(false);
              }}
              className={`flex w-full rounded px-2 py-1 text-left hover:bg-surface-muted ${sortBy === "symbol" ? "font-bold text-brand-text" : "text-ink"}`}
            >
              Sort by Symbol
            </button>
            <button
              type="button"
              onClick={() => {
                setSortBy("chg");
                setMenuOpen(false);
              }}
              className={`flex w-full rounded px-2 py-1 text-left hover:bg-surface-muted ${sortBy === "chg" ? "font-bold text-brand-text" : "text-ink"}`}
            >
              Sort by Chg %
            </button>
          </div>
        )}
      </div>

      {/* Column Headers */}
      <div className="grid shrink-0 grid-cols-[1fr_auto_auto_auto] gap-2 border-b border-subtle/60 px-2.5 py-1 text-[10px] font-semibold text-ink-muted">
        <span>Symbol</span>
        <span>Last</span>
        <span className="hidden w-12 text-right sm:inline">Chg</span>
        <span className="w-14 text-right">Chg%</span>
      </div>

      {/* Rows */}
      <div className="flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-[11px] text-ink-muted">
            <p>Your watchlist is empty.</p>
            <button
              type="button"
              onClick={onAddSymbolClick}
              className="rounded-lg border border-subtle bg-surface-muted/60 px-3 py-1 text-[11px] font-semibold text-ink hover:border-brand/60"
            >
              + Add symbol
            </button>
          </div>
        ) : (
          <>
            {cryptoRows.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setCryptoCollapsed((c) => !c)}
                  className="flex w-full items-center gap-1.5 bg-surface-muted/30 px-2.5 py-1 text-left text-[10px] font-bold uppercase tracking-wider text-ink-muted hover:text-ink"
                >
                  <span>{cryptoCollapsed ? "▸" : "▾"}</span>
                  <span>Crypto ({cryptoRows.length})</span>
                </button>
                {!cryptoCollapsed && cryptoRows.map(renderRow)}
              </div>
            )}
            {otherRows.length > 0 && (
              <div>
                <button
                  type="button"
                  onClick={() => setOtherCollapsed((c) => !c)}
                  className="flex w-full items-center gap-1.5 bg-surface-muted/30 px-2.5 py-1 text-left text-[10px] font-bold uppercase tracking-wider text-ink-muted hover:text-ink"
                >
                  <span>{otherCollapsed ? "▸" : "▾"}</span>
                  <span>Markets ({otherRows.length})</span>
                </button>
                {!otherCollapsed && otherRows.map(renderRow)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
