import { memo } from "react";
import type { MtfAlignmentDto, TechnicalSignalsDto } from "../../lib/api";
import { SignalsDrawerSkeleton } from "../../components/LoadingSkeletons";

interface SignalsDrawerProps {
  open: boolean;
  symbol?: string;
  timeframe?: string;
  loading: boolean;
  error: string | null;
  signals: TechnicalSignalsDto | null;
  mtf: MtfAlignmentDto | null;
  showSmcOverlay: boolean;
  onToggleSmcOverlay: () => void;
  onRefresh: () => void;
  onClose: () => void;
}

function fmt(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1000) {
    return val.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 1) return val.toFixed(2);
  if (abs >= 0.01) return val.toFixed(4);
  return val.toFixed(6);
}

function ratingColor(rating: string): string {
  if (rating.includes("buy") || rating === "bullish") {
    return "bg-emerald-500/15 text-emerald-400 border-emerald-500/35";
  }
  if (rating.includes("sell") || rating === "bearish") {
    return "bg-rose-500/15 text-rose-400 border-rose-500/35";
  }
  return "bg-amber-500/15 text-amber-400 border-amber-500/35";
}

export const TrendFollowerDrawer = memo(function SignalsDrawer({
  open,
  symbol,
  timeframe,
  loading,
  error,
  signals,
  mtf,
  showSmcOverlay,
  onToggleSmcOverlay,
  onRefresh,
  onClose,
}: SignalsDrawerProps) {
  if (!open) return null;

  const gaugePct = signals
    ? Math.min(96, Math.max(4, (signals.summary.score + 100) / 2))
    : 50;

  return (
    <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-subtle bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:sticky lg:top-16 lg:h-[calc(100vh-4.5rem)] lg:w-[340px] lg:shadow-none dark:shadow-none">
      {/* Modern Header matching PredictionPanel */}
      <div className="flex items-start justify-between gap-2 border-b border-subtle px-3.5 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]" />
            <h2 className="truncate text-sm font-bold text-ink">
              TrendFollower
            </h2>
            <span className="shrink-0 rounded-full border border-brand/35 bg-brand/15 px-2 py-0.5 text-[10px] font-semibold text-brand-text">
              Code Engine
            </span>
          </div>
          {(symbol || timeframe) && (
            <div className="mt-1 flex items-center gap-1.5 pl-4 text-[11px] text-ink-muted">
              {symbol && <span className="font-semibold text-ink-secondary">{symbol}</span>}
              {symbol && timeframe && <span>·</span>}
              {timeframe && <span>{timeframe}</span>}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            title="Refresh signals"
            aria-label="Refresh signals"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle bg-surface-muted/60 text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-50"
          >
            <svg
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <polyline points="21 3 21 9 15 9" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close TrendFollower"
            aria-label="Close TrendFollower"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle bg-surface-muted/60 text-ink-secondary transition hover:border-rose-500/40 hover:text-rose-400"
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
        {loading && !signals && <SignalsDrawerSkeleton />}
        {loading && signals && (
          <div className="screener-scan-bar h-1 w-full rounded-full" />
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-400">
            {error}
          </div>
        )}

        {signals && (
          <>
            {/* 1. Technical Rating Gauge */}
            <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Technical Rating
                </span>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase ${ratingColor(signals.summary.rating)}`}
                >
                  {signals.summary.rating.replace("_", " ")} (
                  {signals.summary.score > 0 ? "+" : ""}
                  {signals.summary.score})
                </span>
              </div>

              {/* Sleek Gauge Bar (-100 to +100) */}
              <div className="relative my-2.5 h-2 w-full overflow-hidden rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-500">
                <div
                  style={{ left: `${gaugePct}%` }}
                  className="absolute top-0 h-full w-2 -translate-x-1/2 rounded-full bg-white shadow ring-1 ring-black/30 transition-all duration-300"
                />
              </div>

              {/* 3 Compact Vote KPI Mini-Cards */}
              <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center">
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/10 py-1.5">
                  <div className="text-[9px] font-semibold uppercase text-rose-300/80">
                    Sell
                  </div>
                  <div className="font-mono text-xs font-bold text-rose-400">
                    {signals.indicators.rating.sellVotes}
                  </div>
                </div>
                <div className="rounded-lg border border-subtle bg-surface py-1.5">
                  <div className="text-[9px] font-semibold uppercase text-ink-muted">
                    Neutral
                  </div>
                  <div className="font-mono text-xs font-bold text-ink-secondary">
                    {signals.indicators.rating.neutralVotes}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 py-1.5">
                  <div className="text-[9px] font-semibold uppercase text-emerald-300/80">
                    Buy
                  </div>
                  <div className="font-mono text-xs font-bold text-emerald-400">
                    {signals.indicators.rating.buyVotes}
                  </div>
                </div>
              </div>

              <p className="mt-2.5 text-[11px] leading-relaxed text-ink-muted">
                {signals.indicators.regime.summary}
              </p>
            </div>

            {/* 2. Multi-Timeframe Alignment — single balanced 5-col row */}
            {mtf && (
              <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    MTF Alignment
                  </span>
                  <span className="font-mono text-[11px] font-bold text-ink">
                    {mtf.confluenceScore}%{" "}
                    <span className="uppercase text-brand-text">
                      {mtf.overallBias}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1">
                  {mtf.timeframes.map((tf) => (
                    <div
                      key={tf.timeframe}
                      className={`rounded-lg border px-1 py-1.5 text-center ${ratingColor(tf.bias)}`}
                    >
                      <div className="text-[10px] font-bold">
                        {tf.timeframe}
                      </div>
                      <div className="mt-0.5 truncate text-[8.5px] font-semibold uppercase opacity-90">
                        {tf.bias === "bullish"
                          ? "Bull"
                          : tf.bias === "bearish"
                            ? "Bear"
                            : "Neut"}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3. SMC & Wyckoff + Real OB/FVG Chart Toggle */}
            <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  SMC &amp; Wyckoff
                </span>
                <button
                  type="button"
                  onClick={onToggleSmcOverlay}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-semibold transition ${
                    showSmcOverlay
                      ? "border-brand bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface text-ink-secondary hover:border-brand/40 hover:text-ink"
                  }`}
                >
                  <svg
                    className="h-3 w-3"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <polygon points="12 2 2 7 12 12 22 7 12 2" />
                    <polyline points="2 17 12 22 22 17" />
                    <polyline points="2 12 12 17 22 12" />
                  </svg>
                  <span>{showSmcOverlay ? "Hide OB/FVG" : "Plot OB/FVG"}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="rounded-lg border border-subtle/60 bg-surface px-2.5 py-2">
                  <div className="text-[9px] font-semibold uppercase text-ink-muted">
                    Structure
                  </div>
                  <div className="mt-0.5 font-bold capitalize text-ink">
                    {signals.smc.marketStructure}
                  </div>
                </div>
                <div className="rounded-lg border border-subtle/60 bg-surface px-2.5 py-2">
                  <div className="text-[9px] font-semibold uppercase text-ink-muted">
                    Wyckoff Phase
                  </div>
                  <div className="mt-0.5 font-bold capitalize text-brand-text">
                    {signals.smc.wyckoffPhase}
                  </div>
                </div>
              </div>

              {signals.smc.lastEvent && (
                <div className="mt-2 rounded-lg border border-subtle/50 bg-surface/60 px-2.5 py-1.5 text-[11px] leading-relaxed text-ink-secondary">
                  <span className="font-bold text-ink">
                    {signals.smc.lastEvent.type}:
                  </span>{" "}
                  {signals.smc.lastEvent.description}
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1 text-[10px] text-ink-muted">
                <span className="rounded bg-surface px-1.5 py-0.5 font-medium">
                  Active OBs: {signals.smc.orderBlocks.length}
                </span>
                <span className="rounded bg-surface px-1.5 py-0.5 font-medium">
                  Open FVGs: {signals.smc.fairValueGaps.length}
                </span>
                {signals.fibonacci?.goldenPocket.inGoldenPocket && (
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-400">
                    Golden Pocket
                  </span>
                )}
              </div>
            </div>

            {/* 4. Patterns & Divergences */}
            {(signals.patterns.length > 0 ||
              signals.indicators.divergences.length > 0) && (
              <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Patterns &amp; Divergences
                </div>
                <div className="space-y-1.5">
                  {signals.indicators.divergences.map((div, idx) => (
                    <div
                      key={`div-${idx}`}
                      className="rounded-lg border border-subtle/70 bg-surface px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold capitalize text-ink">
                          {div.indicator.toUpperCase()}{" "}
                          {div.type.replace("_", " ")}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${ratingColor(div.bias)}`}
                        >
                          {div.bias}
                        </span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-ink-muted">
                        {div.description}
                      </p>
                    </div>
                  ))}
                  {signals.patterns.map((p, idx) => (
                    <div
                      key={`pat-${idx}`}
                      className="rounded-lg border border-subtle/70 bg-surface px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-ink">{p.name}</span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase ${ratingColor(p.bias)}`}
                        >
                          {p.bias} · {p.confidence}%
                        </span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-relaxed text-ink-muted">
                        {p.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 5. Structural SL/TP Framing (No AI) */}
            <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Structural R:R Reference
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[10.5px]">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5">
                  <div className="mb-1.5 font-sans text-[11px] font-bold text-emerald-400">
                    LONG (1:{signals.tradeFraming.long.riskReward1})
                  </div>
                  <div className="flex justify-between text-ink-muted">
                    <span>SL</span>
                    <span className="font-semibold text-rose-400">
                      {fmt(signals.tradeFraming.long.stopLoss)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex justify-between text-ink-muted">
                    <span>TP1</span>
                    <span className="font-semibold text-emerald-400">
                      {fmt(signals.tradeFraming.long.target1)}
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5">
                  <div className="mb-1.5 font-sans text-[11px] font-bold text-rose-400">
                    SHORT (1:{signals.tradeFraming.short.riskReward1})
                  </div>
                  <div className="flex justify-between text-ink-muted">
                    <span>SL</span>
                    <span className="font-semibold text-rose-400">
                      {fmt(signals.tradeFraming.short.stopLoss)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex justify-between text-ink-muted">
                    <span>TP1</span>
                    <span className="font-semibold text-emerald-400">
                      {fmt(signals.tradeFraming.short.target1)}
                    </span>
                  </div>
                </div>
              </div>
              <p className="mt-2.5 text-[10px] leading-relaxed text-ink-muted">
                {signals.disclaimer}
              </p>
            </div>
          </>
        )}
      </div>
    </aside>
  );
});
