/* eslint-disable react-refresh/only-export-components */
import { useEffect, useRef, useState } from "react";
import type { MarketCategory } from "../../lib/api";

export type ScreenerMarketTab = MarketCategory | "watchlist" | "all";

export interface ScreenerDropdownOption<T extends string | number> {
  value: T;
  label: string;
}

export function ScreenerDropdown<T extends string | number>({
  label,
  value,
  options,
  onChange,
  mono = false,
  className = "",
}: {
  label: string;
  value: T;
  options: Array<ScreenerDropdownOption<T>>;
  onChange: (next: T) => void;
  mono?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={ref} className={`relative flex min-w-0 flex-col gap-1 ${className}`}>
      <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
        {label}
      </span>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={`flex h-9 w-full items-center justify-between gap-2 rounded-lg border bg-surface-muted/70 px-2.5 text-left text-xs font-semibold text-ink transition ${
          open
            ? "border-brand ring-1 ring-brand/40"
            : "border-subtle hover:border-brand/50"
        } ${mono ? "font-mono" : ""}`}
      >
        <span className="truncate">{current?.label}</span>
        <span className="shrink-0 text-[10px] text-ink-muted">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-1.5 max-h-64 min-w-[140px] w-full overflow-y-auto rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                  active
                    ? "bg-brand/15 font-semibold text-brand-text"
                    : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                } ${mono ? "font-mono" : ""}`}
              >
                <span className="truncate">{opt.label}</span>
                {active && <span className="shrink-0 text-[10px]">✓</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export const MARKET_OPTIONS: Array<{ value: ScreenerMarketTab; label: string }> = [
  { value: "all", label: "All Markets" },
  { value: "spot", label: "Crypto Spot" },
  { value: "futures", label: "Crypto Futures" },
  { value: "margin", label: "Crypto Margin" },
  { value: "watchlist", label: "★ My Watchlist" },
  { value: "stocks", label: "Stocks / Shares" },
  { value: "etfs", label: "ETFs" },
  { value: "forex", label: "Forex" },
  { value: "indices", label: "Indices" },
  { value: "commodities", label: "Commodities" },
  { value: "bonds", label: "Bonds" },
];

export const SCREENER_EXCHANGE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "usd_index", label: "USD Index" },
  { value: "auto", label: "Auto (USD Index)" },
  { value: "binance", label: "Binance" },
  { value: "okx", label: "OKX" },
  { value: "bybit", label: "Bybit" },
  { value: "coinbase", label: "Coinbase" },
  { value: "kucoin", label: "KuCoin" },
  { value: "gateio", label: "Gate.io" },
  { value: "mexc", label: "MEXC" },
  { value: "kraken", label: "Kraken" },
];

export const TIMEFRAME_OPTIONS = [
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "4h",
  "6h",
  "8h",
  "12h",
  "1d",
  "3d",
  "1w",
  "1M",
  "3M",
  "6M",
  "12M",
] as const;
export const RR_OPTIONS = [1.5, 2.0, 2.5, 3.0] as const;

