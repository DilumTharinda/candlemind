import type { MtfAlignmentDto, TechnicalSignalsDto } from "../../lib/api";
import { SignalsDrawerSkeleton } from "../LoadingSkeletons";

interface SignalsDrawerProps {
  open: boolean;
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
    return "bg-emerald-500/15 text-emerald-500 border-emerald-500/40";
  }
  if (rating.includes("sell") || rating === "bearish") {
    return "bg-rose-500/15 text-rose-500 border-rose-500/40";
  }
  return "bg-amber-500/15 text-amber-500 border-amber-500/40";
}

export function SignalsDrawer({
  open,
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

  return (
    <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-subtle bg-surface lg:sticky lg:top-[68px] lg:max-h-[calc(100vh-84px)] lg:w-80">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-subtle px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-ink">
            Technical Signals
          </span>
          <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-brand-text">
            Code Engine
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onRefresh}
            title="Refresh signals"
            className="rounded px-1.5 py-0.5 text-xs text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            ↻
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-1.5 py-0.5 text-xs text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
        {loading && !signals && <SignalsDrawerSkeleton />}
        {loading && signals && (
          <div className="screener-scan-bar h-1 w-full rounded-full" />
        )}

        {error && (
          <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-rose-400">
            {error}
          </div>
        )}

        {signals && (
          <>
            {/* 1. Technical Rating Gauge */}
            <div className="rounded-xl border border-subtle bg-surface-muted/40 p-3">
              <div className="mb-1.5 flex items-center justify-between">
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

              {/* Gauge Bar (-100 to +100) */}
              <div className="relative my-2 h-2 w-full overflow-hidden rounded-full bg-gradient-to-r from-rose-500 via-amber-400 to-emerald-500">
                <div
                  style={{
                    left: `${Math.min(96, Math.max(4, (signals.summary.score + 100) / 2))}%`,
                  }}
                  className="absolute top-0 h-full w-1.5 -translate-x-1/2 rounded-full bg-white shadow"
                />
              </div>

              <div className="flex justify-between text-[11px] text-ink-secondary">
                <span className="text-rose-500">
                  Sell: {signals.indicators.rating.sellVotes}
                </span>
                <span>Neutral: {signals.indicators.rating.neutralVotes}</span>
                <span className="text-emerald-500">
                  Buy: {signals.indicators.rating.buyVotes}
                </span>
              </div>

              <p className="mt-2 text-[11px] text-ink-muted">
                {signals.indicators.regime.summary}
              </p>
            </div>

            {/* 2. Multi-Timeframe Alignment (FR-18 prep) */}
            {mtf && (
              <div className="rounded-xl border border-subtle bg-surface-muted/40 p-3">
                <div className="mb-2 flex items-center justify-between">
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
                <div className="grid grid-cols-4 gap-1.5">
                  {mtf.timeframes.map((tf) => (
                    <div
                      key={tf.timeframe}
                      className={`rounded-lg border px-1.5 py-1.5 text-center ${ratingColor(tf.bias)}`}
                    >
                      <div className="text-[10px] font-bold">
                        {tf.timeframe}
                      </div>
                      <div className="text-[9px] uppercase">{tf.bias}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3. SMC & Wyckoff + Real OB/FVG Chart Toggle */}
            <div className="rounded-xl border border-subtle bg-surface-muted/40 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  SMC &amp; Wyckoff
                </span>
                <button
                  type="button"
                  onClick={onToggleSmcOverlay}
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold transition ${
                    showSmcOverlay
                      ? "border-brand bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface text-ink-secondary hover:text-ink"
                  }`}
                >
                  {showSmcOverlay ? "Hide OB/FVG" : "Plot OB/FVG"}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="rounded-lg bg-surface px-2 py-1.5">
                  <div className="text-[9px] uppercase text-ink-muted">
                    Structure
                  </div>
                  <div className="font-bold capitalize text-ink">
                    {signals.smc.marketStructure}
                  </div>
                </div>
                <div className="rounded-lg bg-surface px-2 py-1.5">
                  <div className="text-[9px] uppercase text-ink-muted">
                    Wyckoff Phase
                  </div>
                  <div className="font-bold capitalize text-brand-text">
                    {signals.smc.wyckoffPhase}
                  </div>
                </div>
              </div>

              {signals.smc.lastEvent && (
                <p className="mt-2 text-[11px] text-ink-secondary">
                  <span className="font-bold text-ink">
                    {signals.smc.lastEvent.type}:
                  </span>{" "}
                  {signals.smc.lastEvent.description}
                </p>
              )}

              <div className="mt-2 flex items-center justify-between text-[10px] text-ink-muted">
                <span>Active OBs: {signals.smc.orderBlocks.length}</span>
                <span>Open FVGs: {signals.smc.fairValueGaps.length}</span>
                {signals.fibonacci?.goldenPocket.inGoldenPocket && (
                  <span className="font-bold text-emerald-500">
                    In Fib Golden Pocket!
                  </span>
                )}
              </div>
            </div>

            {/* 4. Patterns & Divergences */}
            {(signals.patterns.length > 0 ||
              signals.indicators.divergences.length > 0) && (
              <div className="rounded-xl border border-subtle bg-surface-muted/40 p-3">
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Patterns &amp; Divergences
                </div>
                <div className="space-y-1.5">
                  {signals.indicators.divergences.map((div, idx) => (
                    <div
                      key={`div-${idx}`}
                      className="rounded-lg border border-subtle/60 bg-surface px-2 py-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold capitalize text-ink">
                          {div.indicator.toUpperCase()} {div.type.replace("_", " ")}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            div.bias === "bullish"
                              ? "text-emerald-500"
                              : "text-rose-500"
                          }`}
                        >
                          {div.bias}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-ink-muted">
                        {div.description}
                      </p>
                    </div>
                  ))}
                  {signals.patterns.map((p, idx) => (
                    <div
                      key={`pat-${idx}`}
                      className="rounded-lg border border-subtle/60 bg-surface px-2 py-1.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-ink">{p.name}</span>
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            p.bias === "bullish"
                              ? "text-emerald-500"
                              : p.bias === "bearish"
                                ? "text-rose-500"
                                : "text-amber-500"
                          }`}
                        >
                          {p.bias} · {p.confidence}%
                        </span>
                      </div>
                      <p className="mt-0.5 text-[10px] text-ink-muted">
                        {p.description}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 5. Structural SL/TP Framing (FR-15 prep) */}
            <div className="rounded-xl border border-subtle bg-surface-muted/40 p-3">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Structural R:R Reference (No AI)
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[10px]">
                <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2">
                  <div className="mb-1 font-sans font-bold text-emerald-500">
                    LONG (1:{signals.tradeFraming.long.riskReward1})
                  </div>
                  <div className="text-ink-muted">
                    SL:{" "}
                    <span className="text-rose-500">
                      {fmt(signals.tradeFraming.long.stopLoss)}
                    </span>
                  </div>
                  <div className="text-ink-muted">
                    TP1:{" "}
                    <span className="text-emerald-500">
                      {fmt(signals.tradeFraming.long.target1)}
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-2">
                  <div className="mb-1 font-sans font-bold text-rose-500">
                    SHORT (1:{signals.tradeFraming.short.riskReward1})
                  </div>
                  <div className="text-ink-muted">
                    SL:{" "}
                    <span className="text-rose-500">
                      {fmt(signals.tradeFraming.short.stopLoss)}
                    </span>
                  </div>
                  <div className="text-ink-muted">
                    TP1:{" "}
                    <span className="text-emerald-500">
                      {fmt(signals.tradeFraming.short.target1)}
                    </span>
                  </div>
                </div>
              </div>
              <p className="mt-2 text-[10px] text-ink-muted">
                {signals.disclaimer}
              </p>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
