import { memo, useMemo, useState } from "react";

import type { OhlcvCandle } from "../../components/Chart/indicators";
import { SignalsDrawerSkeleton } from "../../components/LoadingSkeletons";
import { SeasonalsChart } from "../chart-dock/components/SeasonalsChart";
import {
  computePerformanceMetrics,
  computeSeasonalSeries,
} from "../chart-dock/utils/performanceMath";
import type { MtfAlignmentDto, TechnicalSignalsDto } from "../../lib/api";

type DrawerTab = "overview" | "structure" | "performance";

interface SignalsDrawerProps {
  open: boolean;
  symbol?: string;
  timeframe?: string;
  loading: boolean;
  error: string | null;
  signals: TechnicalSignalsDto | null;
  mtf: MtfAlignmentDto | null;
  dailyCandles?: OhlcvCandle[];
  currentPrice?: number | null;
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
  const norm = rating.toLowerCase();
  if (norm.includes("buy") || norm === "bullish") {
    return "bg-emerald-500/15 text-emerald-400 border-emerald-500/35";
  }
  if (norm.includes("sell") || norm === "bearish") {
    return "bg-rose-500/15 text-rose-400 border-rose-500/35";
  }
  return "bg-amber-500/15 text-amber-400 border-amber-500/35";
}

function prettyRating(raw?: string): string {
  if (!raw) return "Neutral";
  return raw.replace(/_/g, " ").replace(/\b\w/g, (m) => m.toUpperCase());
}

function arcPoint(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
) {
  const start = arcPoint(cx, cy, r, startDeg);
  const end = arcPoint(cx, cy, r, endDeg);
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${r} ${r} 0 0 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

const GAUGE_SEGMENTS = [
  { start: 182, end: 214, color: "#ef4444" },
  { start: 218, end: 250, color: "#fb7185" },
  { start: 254, end: 286, color: "#64748b" },
  { start: 290, end: 322, color: "#38bdf8" },
  { start: 326, end: 358, color: "#10b981" },
];

function gaugeLabelColor(rating: string): string {
  const norm = rating.toLowerCase();
  if (norm === "strong_buy") return "text-emerald-400";
  if (norm === "buy") return "text-sky-400";
  if (norm === "strong_sell") return "text-rose-500";
  if (norm === "sell") return "text-rose-400";
  return "text-ink-secondary";
}

export const TrendFollowerDrawer = memo(function SignalsDrawer({
  open,
  symbol,
  timeframe,
  loading,
  error,
  signals,
  mtf,
  dailyCandles = [],
  currentPrice,
  showSmcOverlay,
  onToggleSmcOverlay,
  onRefresh,
  onClose,
}: SignalsDrawerProps) {
  const [tab, setTab] = useState<DrawerTab>("overview");
  const [moreSeasonals, setMoreSeasonals] = useState(false);

  const perf = useMemo(
    () => computePerformanceMetrics(dailyCandles, currentPrice ?? undefined),
    [dailyCandles, currentPrice]
  );

  const seasonals = useMemo(
    () => computeSeasonalSeries(dailyCandles, moreSeasonals ? 5 : 3),
    [dailyCandles, moreSeasonals]
  );

  if (!open) return null;

  const normalizedScore = signals
    ? Math.max(-1, Math.min(1, signals.summary.score / 100))
    : 0;
  const needleDeg = 270 + normalizedScore * 76;
  const cx = 110;
  const cy = 96;
  const r = 74;
  const tip = arcPoint(cx, cy, r - 12, needleDeg);

  const perfTiles: Array<{ label: string; value: number | null }> = [
    { label: "1W", value: perf.w1 },
    { label: "1M", value: perf.m1 },
    { label: "3M", value: perf.m3 },
    { label: "6M", value: perf.m6 },
    { label: "YTD", value: perf.ytd },
    { label: "1Y", value: perf.y1 },
  ];

  return (
    <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-subtle bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:sticky lg:top-16 lg:h-[calc(100vh-4.5rem)] lg:w-[340px] lg:shadow-none dark:shadow-none">
      {/* Header */}
      <div className="flex shrink-0 items-start justify-between gap-2 border-b border-subtle px-3.5 py-3">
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
              {symbol && (
                <span className="font-semibold text-ink-secondary">
                  {symbol}
                </span>
              )}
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

      {/* Segmented View Tabs */}
      <div className="shrink-0 border-b border-subtle px-3 py-2">
        <div className="grid grid-cols-3 rounded-lg border border-subtle bg-surface-muted/40 p-0.5 text-[11px] font-semibold">
          {(
            [
              { id: "overview", label: "Overview" },
              { id: "structure", label: "Structure" },
              { id: "performance", label: "Performance" },
            ] as Array<{ id: DrawerTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-md py-1 transition ${
                tab === item.id
                  ? "bg-surface-muted text-ink shadow-sm ring-1 ring-subtle"
                  : "text-ink-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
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

        {/* ─── OVERVIEW TAB ─── */}
        {tab === "overview" && signals && (
          <>
            {/* Semi-Circular Speedometer Gauge (TradingView style) */}
            <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Technical Rating
                </span>
                <span className="font-mono text-[10px] font-bold text-ink-secondary">
                  Score {signals.summary.score > 0 ? "+" : ""}
                  {signals.summary.score}
                </span>
              </div>

              <svg
                viewBox="0 0 220 112"
                className="mx-auto h-auto w-full max-w-[230px]"
              >
                {GAUGE_SEGMENTS.map((seg, i) => (
                  <path
                    key={i}
                    d={describeArc(cx, cy, r, seg.start, seg.end)}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth={6}
                    strokeLinecap="round"
                  />
                ))}
                <line
                  x1={cx}
                  y1={cy}
                  x2={tip.x}
                  y2={tip.y}
                  stroke="currentColor"
                  className="text-ink transition-all duration-300"
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
                <circle cx={cx} cy={cy} r={5} className="fill-ink" />
              </svg>

              <div
                className={`-mt-1 text-center text-sm font-bold ${gaugeLabelColor(signals.summary.rating)}`}
              >
                {prettyRating(signals.summary.rating)}
              </div>

              {/* 3 Vote KPI Cards */}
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

              {/* MA vs Oscillator Consensus */}
              <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[10px]">
                <div className="flex items-center justify-between rounded-md border border-subtle/60 bg-surface px-2 py-1">
                  <span className="text-ink-muted">Moving Avgs</span>
                  <span
                    className={`font-bold ${gaugeLabelColor(signals.indicators.rating.movingAverages)}`}
                  >
                    {prettyRating(signals.indicators.rating.movingAverages)}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-md border border-subtle/60 bg-surface px-2 py-1">
                  <span className="text-ink-muted">Oscillators</span>
                  <span
                    className={`font-bold ${gaugeLabelColor(signals.indicators.rating.oscillators)}`}
                  >
                    {prettyRating(signals.indicators.rating.oscillators)}
                  </span>
                </div>
              </div>

              <p className="mt-2.5 text-[11px] leading-relaxed text-ink-muted">
                {signals.indicators.regime.summary}
              </p>
            </div>

            {/* Key Oscillator Snapshot */}
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <div className="rounded-lg border border-subtle bg-surface-muted/30 p-2">
                <div className="text-[9px] font-semibold uppercase text-ink-muted">
                  RSI (14)
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-ink">
                  {signals.indicators.oscillators.rsi14 !== null
                    ? signals.indicators.oscillators.rsi14.toFixed(1)
                    : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-subtle bg-surface-muted/30 p-2">
                <div className="text-[9px] font-semibold uppercase text-ink-muted">
                  ADX (14)
                </div>
                <div className="mt-0.5 font-mono text-xs font-bold text-ink">
                  {signals.indicators.oscillators.adx14 !== null
                    ? signals.indicators.oscillators.adx14.toFixed(1)
                    : "—"}
                </div>
              </div>
              <div className="rounded-lg border border-subtle bg-surface-muted/30 p-2">
                <div className="text-[9px] font-semibold uppercase text-ink-muted">
                  MACD
                </div>
                <div className="mt-0.5 text-[10px] font-bold uppercase text-brand-text">
                  {signals.indicators.oscillators.macd.crossover}
                </div>
              </div>
            </div>

            {/* Multi-Timeframe Alignment */}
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

            {/* Patterns & Divergences */}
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
          </>
        )}

        {/* ─── STRUCTURE TAB ─── */}
        {tab === "structure" && signals && (
          <>
            {/* SMC & Wyckoff */}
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

            {/* Support & Resistance Zones */}
            {signals.smc.supportResistanceZones.length > 0 && (
              <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
                <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Support &amp; Resistance Zones
                </div>
                <div className="space-y-1">
                  {signals.smc.supportResistanceZones.slice(0, 6).map((z, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between rounded-lg border border-subtle/60 bg-surface px-2.5 py-1.5 text-[11px]"
                    >
                      <span
                        className={`font-semibold uppercase ${
                          z.type === "support"
                            ? "text-emerald-400"
                            : "text-rose-400"
                        }`}
                      >
                        {z.type}
                      </span>
                      <span className="font-mono font-bold text-ink">
                        {fmt(z.price)}
                      </span>
                      <span className="text-[10px] text-ink-muted">
                        {z.touches}x · {z.strength}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Fibonacci Golden Pocket */}
            {signals.fibonacci && (
              <div className="rounded-xl border border-subtle bg-surface-muted/35 p-3.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Fibonacci Golden Pocket
                  </span>
                  <span className="text-[10px] font-bold capitalize text-brand-text">
                    {signals.fibonacci.direction}
                  </span>
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] text-ink">
                  <span>{fmt(signals.fibonacci.goldenPocket.bottom)}</span>
                  <span className="text-ink-muted">→</span>
                  <span>{fmt(signals.fibonacci.goldenPocket.top)}</span>
                </div>
              </div>
            )}

            {/* Structural SL/TP Framing */}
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

        {/* ─── PERFORMANCE TAB ─── */}
        {tab === "performance" && (
          <div className="space-y-3">
            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Historical Returns
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {perfTiles.map((tile) => {
                  const v = tile.value;
                  const positive = v !== null && v >= 0;
                  return (
                    <div
                      key={tile.label}
                      className={`rounded-lg border px-2 py-2.5 text-center ${
                        v === null
                          ? "border-subtle bg-surface-muted/30"
                          : positive
                            ? "border-emerald-500/25 bg-emerald-500/12"
                            : "border-rose-500/25 bg-rose-500/12"
                      }`}
                    >
                      <div
                        className={`font-mono text-[11px] font-bold ${
                          v === null
                            ? "text-ink-muted"
                            : positive
                              ? "text-emerald-400"
                              : "text-rose-400"
                        }`}
                      >
                        {v === null
                          ? "—"
                          : `${positive ? "+" : ""}${v.toFixed(2)}%`}
                      </div>
                      <div className="mt-0.5 text-[9px] font-semibold text-ink-muted">
                        {tile.label}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Seasonals
              </div>
              <SeasonalsChart series={seasonals} expanded={moreSeasonals} />
              <button
                type="button"
                onClick={() => setMoreSeasonals((v) => !v)}
                className="mx-auto block rounded-full border border-subtle bg-surface px-3 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
              >
                {moreSeasonals ? "Show 3 years" : "More seasonals"}
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
});
