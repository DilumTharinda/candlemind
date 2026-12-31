import { useMemo, useState } from "react";

import type { AlertDto, MarketCategory } from "../../../lib/api";

interface AlertsPanelProps {
  activeSymbol: string;
  activeMarket: MarketCategory;
  currentPrice?: number | null;
  alerts: AlertDto[];
  onCreateAlert: (payload: {
    symbol: string;
    market: MarketCategory;
    condition: "price_above" | "price_below";
    target_price: number;
  }) => Promise<void>;
  onDeleteAlert: (id: string) => Promise<void>;
  onCheckAlerts: () => Promise<void>;
}

export function AlertsPanel({
  activeSymbol,
  activeMarket,
  currentPrice,
  alerts,
  onCreateAlert,
  onDeleteAlert,
  onCheckAlerts,
}: AlertsPanelProps) {
  const [tab, setTab] = useState<"alerts" | "log">("alerts");
  const [search, setSearch] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [condition, setCondition] = useState<"price_above" | "price_below">(
    "price_above"
  );
  const [targetPrice, setTargetPrice] = useState(
    currentPrice ? String(Number(currentPrice.toFixed(currentPrice < 1 ? 6 : 2))) : ""
  );
  const [submitting, setSubmitting] = useState(false);
  const [checking, setChecking] = useState(false);
  const [sortAsc, setSortAsc] = useState(false);

  const triggeredCount = useMemo(
    () => alerts.filter((a) => a.is_triggered).length,
    [alerts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base =
      tab === "log" ? alerts.filter((a) => a.is_triggered) : alerts;
    const searched = q
      ? base.filter(
          (a) =>
            a.symbol.toLowerCase().includes(q) ||
            String(a.target_price).includes(q) ||
            (a.message ?? "").toLowerCase().includes(q)
        )
      : base;
    return [...searched].sort((a, b) => {
      const ta = new Date(a.created_at).getTime();
      const tb = new Date(b.created_at).getTime();
      return sortAsc ? ta - tb : tb - ta;
    });
  }, [alerts, tab, search, sortAsc]);

  const handleOpenCreate = () => {
    if (currentPrice && !showCreate) {
      setTargetPrice(
        String(Number(currentPrice.toFixed(currentPrice < 1 ? 6 : 2)))
      );
    }
    setShowCreate((v) => !v);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = Number(targetPrice);
    if (!Number.isFinite(p) || p <= 0) return;
    setSubmitting(true);
    try {
      await onCreateAlert({
        symbol: activeSymbol,
        market: activeMarket,
        condition,
        target_price: p,
      });
      setShowCreate(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleCheckNow = async () => {
    setChecking(true);
    try {
      await onCheckAlerts();
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="flex h-full flex-col bg-surface text-xs">
      {/* Segmented Tabs: Alerts | Log */}
      <div className="shrink-0 p-2.5 pb-1.5">
        <div className="grid grid-cols-2 rounded-lg border border-subtle bg-surface-muted/40 p-0.5">
          <button
            type="button"
            onClick={() => setTab("alerts")}
            className={`rounded-md py-1.5 text-[11px] font-semibold transition ${
              tab === "alerts"
                ? "bg-surface-muted text-ink shadow-sm ring-1 ring-subtle"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            Alerts
          </button>
          <button
            type="button"
            onClick={() => setTab("log")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-[11px] font-semibold transition ${
              tab === "log"
                ? "bg-surface-muted text-ink shadow-sm ring-1 ring-subtle"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <span>Log</span>
            {triggeredCount > 0 && (
              <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                {triggeredCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="flex shrink-0 items-center justify-between gap-1.5 border-b border-subtle px-2.5 pb-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleOpenCreate}
            title="Create alert"
            className="flex h-6 w-6 items-center justify-center rounded-md text-base leading-none text-ink-secondary hover:bg-surface-muted hover:text-ink"
          >
            +
          </button>
          <button
            type="button"
            onClick={handleCheckNow}
            disabled={checking}
            title="Check alerts now"
            className="rounded-md px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink disabled:opacity-50"
          >
            {checking ? "..." : "Refresh"}
          </button>
        </div>

        <div className="flex items-center gap-1">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter..."
            className="h-6 w-24 rounded-md border border-subtle bg-canvas px-2 text-[10px] text-ink focus:border-brand focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setSortAsc((v) => !v)}
            title="Toggle sort order"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[11px] text-ink-secondary hover:bg-surface-muted hover:text-ink"
          >
            {sortAsc ? "↑" : "↓"}
          </button>
        </div>
      </div>

      {/* Inline Create Alert Form */}
      {showCreate && (
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="shrink-0 space-y-2 border-b border-subtle bg-surface-muted/30 p-3"
        >
          <div className="flex items-center justify-between text-[11px] font-bold text-ink">
            <span>New Alert · {activeSymbol}</span>
            <button
              type="button"
              onClick={() => setShowCreate(false)}
              className="text-ink-muted hover:text-ink"
            >
              ✕
            </button>
          </div>
          <select
            value={condition}
            onChange={(e) =>
              setCondition(e.target.value as "price_above" | "price_below")
            }
            className="h-7 w-full rounded-md border border-subtle bg-canvas px-2 text-[11px] text-ink focus:border-brand focus:outline-none"
          >
            <option value="price_above">Crossing / Price Above</option>
            <option value="price_below">Crossing / Price Below</option>
          </select>
          <input
            type="number"
            step="any"
            required
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value)}
            placeholder="Target price"
            className="h-7 w-full rounded-md border border-subtle bg-canvas px-2 font-mono text-[11px] text-ink focus:border-brand focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-lg bg-ink py-1.5 text-[11px] font-semibold text-canvas transition hover:opacity-90 disabled:opacity-50"
          >
            {submitting ? "Creating..." : "Create alert"}
          </button>
        </form>
      )}

      {/* List / Empty State */}
      <div className="flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <svg
              width="48"
              height="48"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
              className="text-ink-muted/70"
            >
              <circle cx="12" cy="13" r="8" />
              <path d="M12 9v4l2 2M5 3L2 6M22 6l-3-3M19 16v6M16 19h6" />
            </svg>
            <p className="max-w-[210px] text-xs leading-relaxed text-ink-secondary">
              {tab === "log"
                ? "No triggered alerts recorded yet."
                : "Alerts notify you instantly when your conditions are met. Create one to get started."}
            </p>
            {tab === "alerts" && (
              <button
                type="button"
                onClick={handleOpenCreate}
                className="rounded-lg bg-ink px-4 py-2 text-xs font-semibold text-canvas transition hover:opacity-90"
              >
                Create alert
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-subtle/50">
            {filtered.map((al) => {
              const condLabel = al.condition.includes("above")
                ? "Crossing ↑"
                : al.condition.includes("below")
                  ? "Crossing ↓"
                  : al.condition;
              return (
                <div
                  key={al.id}
                  className="group space-y-1 px-3 py-2.5 transition hover:bg-surface-muted/40"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[11px] font-semibold text-ink">
                      {al.symbol} {condLabel}{" "}
                      <span className="font-mono">
                        {al.target_price.toLocaleString(undefined, {
                          maximumFractionDigits: 6,
                        })}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => void onDeleteAlert(al.id)}
                      title="Delete alert"
                      className="shrink-0 text-[11px] text-ink-muted hover:text-rose-400"
                    >
                      🗑
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-brand/20 text-[8px] font-black text-brand-text">
                      {al.symbol.slice(0, 1)}
                    </span>
                    <span className="font-medium text-ink-secondary">
                      {al.symbol}
                    </span>
                    <span className="text-ink-muted">·</span>
                    <span
                      className={
                        al.is_triggered
                          ? "font-semibold text-amber-400"
                          : "font-semibold text-emerald-400"
                      }
                    >
                      {al.is_triggered ? "Stopped — Triggered" : "Active"}
                    </span>
                    <span className="text-ink-muted">·</span>
                    <span className="text-ink-muted">
                      {new Date(
                        al.triggered_at || al.created_at
                      ).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                        hour12: false,
                      })}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
