import { useState } from "react";

import type { TrackRecordEntryDto } from "../../lib/api";
import { fmtPrice } from "../../lib/format";
import {
  computeUnrealizedPnl,
  fmtPct,
  fmtUsd,
  statusBadge,
} from "./TrackRecordHelpers";

function statusDotColor(entry: TrackRecordEntryDto): string {
  const s = entry.outcome?.outcome_status ?? entry.status;
  if (s === "hit_tp" || s === "active") return "bg-emerald-500";
  if (s === "hit_sl") return "bg-rose-500";
  if (s === "pending_confirmation") return "bg-brand";
  if (s === "untriggered") return "bg-amber-500";
  return "bg-slate-400";
}

function statusTextColor(entry: TrackRecordEntryDto): string {
  const s = entry.outcome?.outcome_status ?? entry.status;
  if (s === "hit_tp" || s === "active") {
    return "text-emerald-600 dark:text-emerald-400";
  }
  if (s === "hit_sl") return "text-rose-500";
  if (s === "pending_confirmation") return "text-brand-text";
  if (s === "untriggered") return "text-amber-600 dark:text-amber-400";
  return "text-ink-muted";
}

function toTitleLabel(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bTp1\b/, "TP1")
    .replace(/\bTp2\b/, "TP2")
    .replace(/\bSl\b/, "SL");
}

interface AnalysisTrackCardProps {
  entry: TrackRecordEntryDto;
  livePrice?: number | null;
  togglingTrack: boolean;
  deleting: boolean;
  onOpenDetail: (entry: TrackRecordEntryDto) => void;
  onToggleTracking: (entry: TrackRecordEntryDto) => void;
  onOpenJournal: (entry: TrackRecordEntryDto, mode: "enter" | "close") => void;
  onDelete: (entry: TrackRecordEntryDto) => void;
  onCompareChart: (entry: TrackRecordEntryDto) => void;
}

export function AnalysisTrackCard({
  entry,
  livePrice,
  togglingTrack,
  deleting,
  onOpenDetail,
  onToggleTracking,
  onOpenJournal,
  onDelete,
  onCompareChart,
}: AnalysisTrackCardProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const badge = statusBadge(entry);
  const isDrawing = entry.source_mode === "drawing";
  const trackingOn = entry.tracking_enabled !== false;
  const journal = entry.trade_journal;
  const isRealMoney = Boolean(journal?.entered_real_money);
  const isRealOpen = isRealMoney && journal?.trade_state === "open";
  const isRealClosed = isRealMoney && journal?.trade_state === "closed";
  const floating = isRealOpen ? computeUnrealizedPnl(entry, livePrice) : null;
  const isDirLong = entry.direction === "long";
  const isDirShort = entry.direction === "short";
  const canEnterRealMoney = isDirLong || isDirShort;
  const isOpenSetup =
    entry.status === "active" || entry.status === "pending_confirmation";
  const canTrack = canEnterRealMoney && isOpenSetup;

  const accentBorder = isDirLong
    ? "border-l-emerald-500"
    : isDirShort
      ? "border-l-rose-500"
      : "border-l-amber-500";
  const directionSurface = isDirLong
    ? "tr-card-long"
    : isDirShort
      ? "tr-card-short"
      : "tr-card-notrade";

  const createdLabel = (() => {
    const d = new Date(entry.created_at);
    return Number.isNaN(d.getTime())
      ? ""
      : d.toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
  })();

  const tp1 = entry.targets.find((t) => t.target_index === 1);
  const tp2 = entry.targets.find((t) => t.target_index === 2);

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpenDetail(entry)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpenDetail(entry);
        }
      }}
      className={`tr-fade-up tr-card-zoom cursor-pointer rounded-xl border border-subtle border-l-[3px] px-4 py-3.5 focus:outline-none focus:ring-2 focus:ring-brand/40 ${directionSurface} ${accentBorder} ${
        isRealOpen ? "ring-1 ring-brand/30" : ""
      }`}
    >
      {/* Clean Aligned 3-Column Row */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.25fr)_minmax(235px,0.9fr)_auto] lg:items-center lg:gap-4">
        {/* Column 1: Asset, Inline Metadata & Headline */}
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="font-mono text-sm font-bold tracking-tight text-ink">
              {entry.symbol}
            </h3>
            <span className="text-[11px] font-medium uppercase text-ink-muted">
              {entry.market} · {entry.timeframe}
            </span>
            <span className="text-ink-muted/40">·</span>
            <span className="text-[11px] font-medium text-ink-secondary">
              {isDrawing ? "Drawing Mode" : "AI Mode"}
            </span>
            {canEnterRealMoney && (
              <>
                <span className="text-ink-muted/40">·</span>
                <span
                  className={`text-[11px] font-bold uppercase ${
                    isDirLong
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-rose-500"
                  }`}
                >
                  {isDirLong ? "Long" : "Short"}
                </span>
              </>
            )}
            <span className="text-ink-muted/40">·</span>
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold ${statusTextColor(entry)}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${statusDotColor(entry)}`}
              />
              {toTitleLabel(badge.label)}
            </span>
          </div>
          <p className="mt-1 line-clamp-1 text-xs text-ink-secondary">
            {entry.headline}
          </p>
        </div>

        {/* Column 2: Fixed 4-Column Tabular Price Levels */}
        {canEnterRealMoney ? (
          <div className="grid grid-cols-4 gap-3 rounded-lg bg-surface-muted/35 px-3 py-2 lg:bg-transparent lg:px-0 lg:py-0">
            <div>
              <span className="block text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                Entry
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                ${fmtPrice(entry.entry_price)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                Stop-Loss
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-rose-500">
                {entry.stop_loss !== null ? `$${fmtPrice(entry.stop_loss)}` : "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                {tp1?.hit ? "✓ " : ""}TP1
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {tp1 ? `$${fmtPrice(tp1.price)}` : "—"}
              </span>
            </div>
            <div>
              <span className="block text-[10px] font-medium uppercase tracking-wide text-ink-muted">
                {tp2?.hit ? "✓ " : ""}TP2
              </span>
              <span className="font-mono text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                {tp2 ? `$${fmtPrice(tp2.price)}` : "—"}
              </span>
            </div>
          </div>
        ) : (
          <div className="hidden lg:block" />
        )}

        {/* Column 3: Timestamp, Miniature Toggle & Fixed 4-Slot Actions */}
        <div className="flex flex-col gap-2 lg:items-end">
          <div className="flex flex-wrap items-center justify-between gap-3 lg:justify-end">
            <div className="flex items-center gap-2 text-[11px]">
              {entry.outcome?.realized_r !== null &&
                entry.outcome?.realized_r !== undefined && (
                  <span
                    className={`font-mono font-bold ${
                      entry.outcome.realized_r >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-500"
                    }`}
                  >
                    {entry.outcome.realized_r > 0 ? "+" : ""}
                    {entry.outcome.realized_r}R
                  </span>
                )}
              <span className="text-ink-muted">{createdLabel}</span>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={canTrack ? trackingOn : false}
              disabled={!canTrack || togglingTrack}
              onClick={(e) => {
                e.stopPropagation();
                onToggleTracking(entry);
              }}
              title={
                !canTrack
                  ? "Tracking unavailable for closed or no-trade setups"
                  : trackingOn
                    ? "Auto-tracking ON — click to pause"
                    : "Auto-tracking PAUSED — click to resume"
              }
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-secondary transition hover:text-ink disabled:cursor-not-allowed disabled:opacity-45"
            >
              <span>{!canTrack ? "Closed" : trackingOn ? "Tracking" : "Paused"}</span>
              <span
                className={`relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors ${
                  canTrack && trackingOn
                    ? "bg-emerald-500"
                    : "bg-surface-muted ring-1 ring-subtle"
                }`}
              >
                <span
                  className={`inline-block h-3 w-3 transform rounded-full bg-white shadow transition-transform ${
                    canTrack && trackingOn ? "translate-x-3.5" : "translate-x-0.5"
                  }`}
                />
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* Slot 1: Enter Trade / Close Trade / Journal */}
            {isRealOpen ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenJournal(entry, "close");
                }}
                className="min-w-[88px] rounded-lg bg-emerald-500 px-3 py-1.5 text-center text-[11px] font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                Close Trade
              </button>
            ) : isRealClosed ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenJournal(entry, "close");
                }}
                className="min-w-[88px] rounded-lg border border-subtle bg-surface-muted/60 px-3 py-1.5 text-center text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
              >
                Journal
              </button>
            ) : (
              <button
                type="button"
                disabled={!canEnterRealMoney}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenJournal(entry, "enter");
                }}
                title={
                  canEnterRealMoney
                    ? "Mark this setup as entered with real money"
                    : "Not available for no-trade analyses"
                }
                className="min-w-[88px] rounded-lg bg-brand px-3 py-1.5 text-center text-[11px] font-bold text-brand-fg transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                Enter Trade
              </button>
            )}

            {/* Slot 2: Chart */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onCompareChart(entry);
              }}
              className="min-w-[56px] rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 text-center text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              Chart
            </button>

            {/* Slot 3: Delete (inline 2-step) */}
            {confirmDelete ? (
              <div
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 p-0.5"
              >
                <button
                  type="button"
                  disabled={deleting}
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDelete(false);
                    onDelete(entry);
                  }}
                  className="rounded-md bg-rose-500 px-2 py-1 text-[10px] font-bold text-white transition hover:bg-rose-600 disabled:opacity-50"
                >
                  {deleting ? "..." : "Confirm"}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setConfirmDelete(false);
                  }}
                  className="rounded-md px-2 py-1 text-[10px] font-semibold text-ink-secondary transition hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setConfirmDelete(true);
                }}
                className="min-w-[60px] rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 text-center text-[11px] font-semibold text-ink-muted transition hover:border-rose-500/45 hover:bg-rose-500/10 hover:text-rose-500"
              >
                Delete
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Real-Money Summary Line */}
      {isRealMoney && journal && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-subtle/70 pt-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-ink-secondary">
            <span className="font-semibold text-ink">
              {isRealOpen ? "Real Money (Open)" : "Real Money (Closed)"}
            </span>
            <span className="font-mono">
              {fmtUsd(journal.invested_amount_usd)} · {journal.leverage}×
            </span>
            {journal.actual_entry_price && (
              <span className="font-mono text-ink-muted">
                ${fmtPrice(journal.actual_entry_price)}
                {isRealClosed && journal.actual_exit_price
                  ? ` → $${fmtPrice(journal.actual_exit_price)}`
                  : ""}
              </span>
            )}
            {journal.mistake_tag && (
              <span className="text-ink-muted">· {journal.mistake_tag}</span>
            )}
          </div>

          <div className="flex items-center gap-3 font-mono font-bold">
            {isRealOpen && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenJournal(entry, "enter");
                }}
                className="font-sans text-[11px] font-semibold text-ink-secondary underline-offset-2 transition hover:text-brand-text hover:underline"
              >
                Edit Entry
              </button>
            )}
            {isRealClosed ? (
              <span
                className={
                  (journal.realized_pnl_usd ?? 0) >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-500"
                }
              >
                {fmtUsd(journal.realized_pnl_usd ?? 0, true)} (
                {fmtPct(journal.realized_pnl_pct ?? 0, true)})
              </span>
            ) : floating ? (
              <span
                className={
                  floating.pnlUsd >= 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-rose-500"
                }
              >
                Unrealized {fmtUsd(floating.pnlUsd, true)} (
                {fmtPct(floating.pnlPct, true)})
              </span>
            ) : (
              <span className="text-ink-muted">Live PnL pending...</span>
            )}
          </div>
        </div>
      )}
    </article>
  );
}
