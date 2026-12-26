import { useEffect, useState, type FormEvent } from "react";

import type { TrackRecordEntryDto } from "../../lib/api";
import { fmtPct, fmtUsd, MISTAKE_TAGS } from "./TrackRecordHelpers";

export type JournalModalMode = "enter" | "close";

interface TradeJournalModalProps {
  open: boolean;
  mode: JournalModalMode;
  entry: TrackRecordEntryDto | null;
  livePrice?: number | null;
  submitting: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    action: "enter" | "close" | "unmark";
    invested_amount_usd?: number;
    leverage?: number;
    actual_entry_price?: number;
    actual_exit_price?: number;
    notes?: string | null;
    mistake_tag?: string | null;
  }) => Promise<void>;
}

export function TradeJournalModal({
  open,
  mode,
  entry,
  livePrice,
  submitting,
  onClose,
  onSubmit,
}: TradeJournalModalProps) {
  const [investedUsd, setInvestedUsd] = useState("100");
  const [leverage, setLeverage] = useState("1");
  const [actualEntry, setActualEntry] = useState("");
  const [actualExit, setActualExit] = useState("");
  const [notes, setNotes] = useState("");
  const [mistakeTag, setMistakeTag] = useState<string>("Disciplined Plan");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !entry) return;
    const j = entry.trade_journal;
    setInvestedUsd(
      j?.invested_amount_usd && j.invested_amount_usd > 0
        ? String(j.invested_amount_usd)
        : "100"
    );
    setLeverage(j?.leverage && j.leverage >= 1 ? String(j.leverage) : "1");
    setActualEntry(String(j?.actual_entry_price ?? entry.entry_price));
    setActualExit(
      String(
        j?.actual_exit_price ??
          livePrice ??
          entry.outcome?.closed_price ??
          entry.entry_price
      )
    );
    setNotes(j?.notes ?? "");
    setMistakeTag(j?.mistake_tag ?? "Disciplined Plan");
    setError(null);
  }, [open, entry, livePrice, mode]);

  if (!open || !entry) return null;

  const invNum = Math.max(0, Number(investedUsd) || 0);
  const levNum = Math.max(1, Number(leverage) || 1);
  const entryNum = Number(actualEntry) || 0;
  const exitNum = Number(actualExit) || 0;
  const preview =
    mode === "close" && invNum > 0 && entryNum > 0 && exitNum > 0
      ? (() => {
          const rawPct =
            entry.direction === "short"
              ? ((entryNum - exitNum) / entryNum) * 100
              : ((exitNum - entryNum) / entryNum) * 100;
          const pct = rawPct * levNum;
          const usd = invNum * (pct / 100);
          return { usd, pct };
        })()
      : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (invNum <= 0) {
      setError("Enter a positive invested capital amount in USD.");
      return;
    }
    if (entryNum <= 0) {
      setError("Enter a valid positive entry price.");
      return;
    }
    if (mode === "close" && exitNum <= 0) {
      setError("Enter a valid positive exit price.");
      return;
    }
    setError(null);
    await onSubmit({
      action: mode,
      invested_amount_usd: invNum,
      leverage: levNum,
      actual_entry_price: entryNum,
      ...(mode === "close" ? { actual_exit_price: exitNum } : {}),
      notes: notes.trim() || null,
      mistake_tag: mode === "close" ? mistakeTag : null,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="tr-fade-up w-full max-w-md rounded-2xl border border-subtle bg-surface p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-ink">
              {mode === "enter" ? "Mark Real-Money Entry" : "Close Real-Money Trade"}
            </h3>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {entry.symbol} · {entry.direction.toUpperCase()} · {entry.timeframe}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg border border-subtle px-2 py-1 text-xs text-ink-muted hover:text-ink"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="text-[10px] font-semibold text-ink-muted">
              Invested Capital ($)
              <input
                type="number"
                step="any"
                min="1"
                value={investedUsd}
                onChange={(e) => setInvestedUsd(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
            </label>
            <label className="text-[10px] font-semibold text-ink-muted">
              Leverage (×)
              <input
                type="number"
                step="1"
                min="1"
                max="125"
                value={leverage}
                onChange={(e) => setLeverage(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
            </label>
          </div>

          <div className={`grid gap-2.5 ${mode === "close" ? "grid-cols-2" : "grid-cols-1"}`}>
            <label className="text-[10px] font-semibold text-ink-muted">
              Actual Entry Price ($)
              <input
                type="number"
                step="any"
                value={actualEntry}
                onChange={(e) => setActualEntry(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
            </label>
            {mode === "close" && (
              <label className="text-[10px] font-semibold text-ink-muted">
                Actual Exit Price ($)
                <input
                  type="number"
                  step="any"
                  value={actualExit}
                  onChange={(e) => setActualExit(e.target.value)}
                  required
                  className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
                />
              </label>
            )}
          </div>

          {mode === "close" && (
            <>
              {preview && (
                <div
                  className={`flex items-center justify-between rounded-xl border px-3 py-2 text-xs ${
                    preview.usd >= 0
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-500"
                      : "border-rose-500/35 bg-rose-500/10 text-rose-500"
                  }`}
                >
                  <span className="font-semibold">Estimated Realized PnL</span>
                  <span className="font-mono font-bold">
                    {fmtUsd(preview.usd, true)} ({fmtPct(preview.pct, true)})
                  </span>
                </div>
              )}

              <div>
                <p className="mb-1.5 text-[10px] font-semibold text-ink-muted">
                  Discipline / Review Tag
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {MISTAKE_TAGS.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setMistakeTag(tag)}
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold transition ${
                        mistakeTag === tag
                          ? "border-brand bg-brand/20 text-brand-text"
                          : "border-subtle bg-surface-muted/40 text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <label className="block text-[10px] font-semibold text-ink-muted">
            Trade Journal Notes (optional)
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={800}
              placeholder="Execution notes, emotions, lessons learned..."
              className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
            />
          </label>

          {error && <p className="text-xs text-rose-500">{error}</p>}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {entry.trade_journal?.entered_real_money ? (
              <button
                type="button"
                disabled={submitting}
                onClick={() => void onSubmit({ action: "unmark" })}
                className="rounded-lg border border-rose-500/35 px-2.5 py-1.5 text-[11px] font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-50"
              >
                Remove Real-Money Flag
              </button>
            ) : (
              <span />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-subtle px-3 py-1.5 text-xs font-semibold text-ink-secondary hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-brand px-4 py-1.5 text-xs font-bold text-brand-fg hover:bg-brand-hover disabled:opacity-60"
              >
                {submitting
                  ? "Saving..."
                  : mode === "enter"
                    ? "Save Real Trade"
                    : "Close & Record PnL"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
