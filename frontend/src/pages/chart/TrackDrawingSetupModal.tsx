import { useEffect, useState, type FormEvent } from "react";

import { ApiError, saveDrawingModeSetup, type MarketCategory } from "../../lib/api";

interface TrackDrawingSetupModalProps {
  open: boolean;
  accessToken: string | null;
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  defaultDirection: "long" | "short";
  defaultEntry: number;
  defaultStopLoss: number;
  defaultTarget1: number;
  onClose: () => void;
  onSaved: (symbol: string) => void;
}

export function TrackDrawingSetupModal({
  open,
  accessToken,
  symbol,
  market,
  timeframe,
  defaultDirection,
  defaultEntry,
  defaultStopLoss,
  defaultTarget1,
  onClose,
  onSaved,
}: TrackDrawingSetupModalProps) {
  const [direction, setDirection] = useState<"long" | "short">(defaultDirection);
  const [entryPrice, setEntryPrice] = useState("");
  const [stopLoss, setStopLoss] = useState("");
  const [target1, setTarget1] = useState("");
  const [target2, setTarget2] = useState("");
  const [headline, setHeadline] = useState("");
  const [notes, setNotes] = useState("");
  const [enteredRealMoney, setEnteredRealMoney] = useState(false);
  const [investedUsd, setInvestedUsd] = useState("100");
  const [leverage, setLeverage] = useState("1");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDirection(defaultDirection);
    setEntryPrice(defaultEntry > 0 ? String(Number(defaultEntry.toPrecision(6))) : "");
    setStopLoss(defaultStopLoss > 0 ? String(Number(defaultStopLoss.toPrecision(6))) : "");
    setTarget1(defaultTarget1 > 0 ? String(Number(defaultTarget1.toPrecision(6))) : "");
    setTarget2("");
    setHeadline(`${symbol} ${defaultDirection.toUpperCase()} Drawing Setup`);
    setNotes("");
    setEnteredRealMoney(false);
    setInvestedUsd("100");
    setLeverage("1");
    setError(null);
  }, [open, symbol, defaultDirection, defaultEntry, defaultStopLoss, defaultTarget1]);

  if (!open) return null;

  const entryNum = Number(entryPrice);
  const slNum = Number(stopLoss);
  const tp1Num = Number(target1);
  const risk =
    Number.isFinite(entryNum) && Number.isFinite(slNum)
      ? Math.abs(entryNum - slNum)
      : 0;
  const rr1 =
    risk > 0 && Number.isFinite(tp1Num)
      ? Math.abs(tp1Num - entryNum) / risk
      : 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!accessToken) {
      setError("Please sign in to save setups to Track Record.");
      return;
    }
    if (
      !Number.isFinite(entryNum) ||
      entryNum <= 0 ||
      !Number.isFinite(slNum) ||
      slNum <= 0 ||
      !Number.isFinite(tp1Num) ||
      tp1Num <= 0
    ) {
      setError("Entry, Stop-Loss, and TP1 must all be positive numbers.");
      return;
    }
    const tp2Num = target2.trim() ? Number(target2) : null;
    if (tp2Num !== null && (!Number.isFinite(tp2Num) || tp2Num <= 0)) {
      setError("TP2 must be a valid positive number.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await saveDrawingModeSetup(accessToken, {
        symbol,
        market,
        timeframe,
        direction,
        entry_price: entryNum,
        stop_loss: slNum,
        target1: tp1Num,
        target2: tp2Num,
        headline: headline.trim() || undefined,
        notes: notes.trim() || undefined,
        entered_real_money: enteredRealMoney,
        invested_amount_usd: enteredRealMoney ? Math.max(0, Number(investedUsd) || 0) : 0,
        leverage: enteredRealMoney ? Math.max(1, Number(leverage) || 1) : 1,
      });
      onSaved(symbol);
      onClose();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to save drawing setup right now."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-subtle bg-surface p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <h3 className="text-base font-bold text-ink">
              Track Drawing Setup
            </h3>
            <p className="mt-0.5 text-xs text-ink-secondary">
              {symbol} · {market.toUpperCase()} · {timeframe}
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
          <div className="grid grid-cols-2 gap-2">
            {(["long", "short"] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => {
                  setDirection(dir);
                  setHeadline(`${symbol} ${dir.toUpperCase()} Drawing Setup`);
                }}
                className={`rounded-lg border py-2 text-xs font-bold uppercase transition ${
                  direction === dir
                    ? dir === "long"
                      ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-500"
                      : "border-rose-500/60 bg-rose-500/20 text-rose-500"
                    : "border-subtle bg-surface-muted/40 text-ink-secondary hover:text-ink"
                }`}
              >
                {dir === "long" ? "↗ Long Setup" : "↘ Short Setup"}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <label className="text-[10px] font-semibold text-ink-muted">
              Entry ($)
              <input
                type="number"
                step="any"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
            </label>
            <label className="text-[10px] font-semibold text-ink-muted">
              Stop-Loss ($)
              <input
                type="number"
                step="any"
                value={stopLoss}
                onChange={(e) => setStopLoss(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
            </label>
            <label className="text-[10px] font-semibold text-ink-muted">
              TP1 ($)
              <input
                type="number"
                step="any"
                value={target1}
                onChange={(e) => setTarget1(e.target.value)}
                required
                className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
            </label>
            <label className="text-[10px] font-semibold text-ink-muted">
              TP2 (opt.)
              <input
                type="number"
                step="any"
                value={target2}
                onChange={(e) => setTarget2(e.target.value)}
                placeholder="—"
                className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
            </label>
          </div>

          <div className="flex items-center justify-between rounded-lg bg-surface-muted/40 px-3 py-2 text-[11px]">
            <span className="text-ink-secondary">Planned Risk : Reward (TP1)</span>
            <span className="font-mono font-bold text-brand-text">
              {rr1 > 0 ? `1 : ${rr1.toFixed(2)}` : "—"}
            </span>
          </div>

          <label className="block text-[10px] font-semibold text-ink-muted">
            Setup Title
            <input
              type="text"
              value={headline}
              onChange={(e) => setHeadline(e.target.value)}
              maxLength={160}
              className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
            />
          </label>

          <label className="block text-[10px] font-semibold text-ink-muted">
            Notes (optional)
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={800}
              placeholder="Confluence, key zone, invalidation trigger..."
              className="mt-1 w-full rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
            />
          </label>

          <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3">
            <label className="flex cursor-pointer items-center justify-between gap-2 text-xs font-semibold text-ink">
              <span>I entered this trade with real money</span>
              <input
                type="checkbox"
                checked={enteredRealMoney}
                onChange={(e) => setEnteredRealMoney(e.target.checked)}
                className="h-4 w-4 accent-amber-500"
              />
            </label>
            {enteredRealMoney && (
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                <label className="text-[10px] font-semibold text-ink-muted">
                  Invested Capital ($)
                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={investedUsd}
                    onChange={(e) => setInvestedUsd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
                  />
                </label>
                <label className="text-[10px] font-semibold text-ink-muted">
                  Leverage (×)
                  <input
                    type="number"
                    min="1"
                    max="125"
                    step="1"
                    value={leverage}
                    onChange={(e) => setLeverage(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-subtle bg-surface px-2.5 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
                  />
                </label>
              </div>
            )}
          </div>

          {error && <p className="text-xs text-rose-500">{error}</p>}

          <div className="flex items-center justify-end gap-2 pt-1">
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
              {submitting ? "Saving..." : "Save to Track Record"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
