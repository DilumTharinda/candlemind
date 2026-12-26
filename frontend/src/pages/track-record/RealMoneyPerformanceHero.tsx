import { useMemo, useState } from "react";

import type { TrackRecordStatsDto } from "../../lib/api";
import { fmtPct, fmtUsd } from "./TrackRecordHelpers";

export type TrackPeriodKey = "daily" | "weekly" | "monthly" | "all_time";

const PERIOD_PILLS: Array<{ id: TrackPeriodKey; short: string; label: string }> = [
  { id: "daily", short: "1D", label: "Daily" },
  { id: "weekly", short: "1W", label: "Weekly" },
  { id: "monthly", short: "1M", label: "Monthly" },
  { id: "all_time", short: "ALL", label: "All-Time" },
];

function MiniSparkline({
  values,
  color,
  gradId,
}: {
  values: number[];
  color: string;
  gradId: string;
}) {
  const w = 96;
  const h = 40;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(1e-6, max - min);
  const isFlat = max === min;

  const pts = values.map((v, i) => {
    const x = values.length <= 1 ? w : (i / (values.length - 1)) * w;
    const y = isFlat ? h / 2 : h - 4 - ((v - min) / span) * (h - 8);
    return { x, y };
  });

  const line = pts
    .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(" ");
  const area = `${line} L ${w} ${h} L 0 ${h} Z`;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-10 w-24 shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.22" />
          <stop offset="100%" stopColor={color} stopOpacity="0.01" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradId})`} />
      <path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="tr-line-draw"
      />
    </svg>
  );
}

interface RealMoneyPerformanceHeroProps {
  stats?: TrackRecordStatsDto;
  dailyLossLimitPct?: number;
  floatingUnrealizedUsd: number;
  period?: TrackPeriodKey;
  onPeriodChange?: (period: TrackPeriodKey) => void;
}

export function RealMoneyPerformanceHero({
  stats,
  dailyLossLimitPct = 3.0,
  floatingUnrealizedUsd,
  period: controlledPeriod,
  onPeriodChange,
}: RealMoneyPerformanceHeroProps) {
  const [internalPeriod, setInternalPeriod] = useState<TrackPeriodKey>("monthly");
  const period = controlledPeriod ?? internalPeriod;

  function selectPeriod(next: TrackPeriodKey) {
    if (onPeriodChange) onPeriodChange(next);
    else setInternalPeriod(next);
  }

  const activeBucket = stats?.real_money_periods?.[period] ?? {
    closed_trades: 0,
    wins: 0,
    losses: 0,
    win_rate_percent: 0,
    invested_usd: 0,
    realized_pnl_usd: 0,
    realized_pnl_pct: 0,
    avg_r: 0,
  };
  const periodLabel =
    PERIOD_PILLS.find((p) => p.id === period)?.label ?? "Monthly";

  const dailyBucket = stats?.real_money_periods?.daily;
  const dailyLossExceeded =
    dailyBucket && dailyBucket.realized_pnl_pct <= -Math.abs(dailyLossLimitPct);
  const dailyLossWarning =
    !dailyLossExceeded &&
    dailyBucket &&
    dailyBucket.realized_pnl_pct <= -Math.abs(dailyLossLimitPct) * 0.7;

  // Filter real equity curve strictly by the active period and rebase to $0 at start of period
  const periodCurve = useMemo(() => {
    const raw = stats?.equity_curve ?? [];
    if (raw.length === 0) return [];
    const now = Date.now();
    const cutoff =
      period === "daily"
        ? now - 24 * 3600_000
        : period === "weekly"
          ? now - 7 * 24 * 3600_000
          : period === "monthly"
            ? now - 30 * 24 * 3600_000
            : 0;
    const filtered = raw.filter((pt) => {
      if (cutoff === 0) return true;
      const ms = new Date(pt.timestamp).getTime();
      return Number.isFinite(ms) && ms >= cutoff;
    });
    let running = 0;
    return filtered.map((pt) => {
      running = Number((running + pt.trade_pnl_usd).toFixed(2));
      return { ...pt, cumulative_pnl_usd: running };
    });
  }, [stats?.equity_curve, period]);

  const hasCurveData = periodCurve.length > 0;
  const pnlPositive = activeBucket.realized_pnl_usd >= 0;

  const invalidatedPct = stats?.invalidated_percent ?? 0;
  const expiredPct = stats?.expired_percent ?? 0;
  const aiCount = stats?.ai_mode_count ?? 0;
  const drawingCount = stats?.drawing_mode_count ?? 0;
  const aiWr = stats?.ai_mode_win_rate ?? 0;
  const drawingWr = stats?.drawing_mode_win_rate ?? 0;

  // Real equity curve geometry
  const svgW = 680;
  const svgH = 185;
  const padL = 54;
  const padR = 16;
  const padT = 18;
  const padB = 22;
  const innerW = svgW - padL - padR;
  const innerH = svgH - padT - padB;

  const allVals = hasCurveData
    ? [0, ...periodCurve.map((p) => p.cumulative_pnl_usd)]
    : [0];
  const rawMin = Math.min(...allVals);
  const rawMax = Math.max(...allVals);
  const absBound = Math.max(Math.abs(rawMin), Math.abs(rawMax));
  const minV = hasCurveData
    ? rawMin === rawMax
      ? rawMin - 10
      : rawMin - absBound * 0.1
    : -10;
  const maxV = hasCurveData
    ? rawMin === rawMax
      ? rawMax + 10
      : rawMax + absBound * 0.1
    : 10;
  const rangeV = Math.max(1e-6, maxV - minV);

  const valToY = (v: number) => padT + innerH - ((v - minV) / rangeV) * innerH;
  const zeroY = valToY(0);

  // Include explicit $0 origin before the first real closed trade
  const pts = periodCurve.map((pt, idx) => {
    const x =
      periodCurve.length === 1
        ? padL + innerW * 0.72
        : padL + ((idx + 1) / periodCurve.length) * innerW;
    return { x, y: valToY(pt.cumulative_pnl_usd), meta: pt };
  });

  const lineD = hasCurveData
    ? `M ${padL} ${zeroY.toFixed(1)} ` +
      pts.map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ")
    : "";
  const areaD = hasCurveData
    ? `${lineD} L ${pts[pts.length - 1].x.toFixed(1)} ${zeroY.toFixed(1)} L ${padL} ${zeroY.toFixed(1)} Z`
    : "";

  const curvePositive =
    !hasCurveData ||
    periodCurve[periodCurve.length - 1].cumulative_pnl_usd >= 0;
  const curveColor = curvePositive ? "#10b981" : "#f43f5e";

  const maxAbsTradePnl = Math.max(
    1e-6,
    ...periodCurve.map((p) => Math.abs(p.trade_pnl_usd))
  );

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const v = minV + t * rangeV;
    return {
      y: valToY(v),
      label: fmtUsd(Math.abs(v) < 0.005 ? 0 : v, v !== 0),
    };
  });

  // Donut gauge geometry (shows real AI Mode win rate)
  const ringR = 36;
  const ringC = 2 * Math.PI * ringR;
  const aiRingOffset = ringC - (Math.min(100, Math.max(0, aiWr)) / 100) * ringC;

  return (
    <section className="space-y-3.5">
      {/* Daily Loss Limit Guardrail Banner */}
      {(dailyLossExceeded || dailyLossWarning) && (
        <div
          className={`tr-fade-up flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            dailyLossExceeded
              ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300"
              : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
          }`}
        >
          <span className="font-semibold">
            {dailyLossExceeded
              ? `Daily Loss Limit Reached (${fmtPct(dailyBucket!.realized_pnl_pct, true)} vs -${dailyLossLimitPct}% cap)`
              : `Approaching Daily Loss Limit (${fmtPct(dailyBucket!.realized_pnl_pct, true)} of -${dailyLossLimitPct}% cap)`}
          </span>
          <span className="text-[11px] opacity-90">
            Consider pausing real-money entries for the rest of the session.
          </span>
        </div>
      )}

      {/* 4 Unified CandleMind KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Card 1: Realized PnL */}
        <div className="tr-fade-up flex items-center justify-between gap-3 rounded-2xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-brand-text ring-1 ring-subtle">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 3v18h18" />
                <path d="M7 16v-4" />
                <path d="M12 16V9" />
                <path d="M17 16v-7" />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-medium text-ink-secondary">
                {periodLabel} Realized PnL
              </p>
              <p
                className={`mt-0.5 font-mono text-2xl font-bold leading-tight ${
                  activeBucket.realized_pnl_usd > 0
                    ? "text-emerald-600 dark:text-emerald-400"
                    : activeBucket.realized_pnl_usd < 0
                      ? "text-rose-500"
                      : "text-ink"
                }`}
              >
                {fmtUsd(activeBucket.realized_pnl_usd, activeBucket.realized_pnl_usd !== 0)}
              </p>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                <span
                  className={`font-mono font-bold ${
                    activeBucket.realized_pnl_pct > 0
                      ? "text-emerald-500"
                      : activeBucket.realized_pnl_pct < 0
                        ? "text-rose-500"
                        : "text-ink-muted"
                  }`}
                >
                  {fmtPct(activeBucket.realized_pnl_pct, activeBucket.realized_pnl_pct !== 0)}
                </span>
                <span className="text-ink-muted">
                  on {fmtUsd(activeBucket.invested_usd)}
                </span>
              </p>
            </div>
          </div>
          {periodCurve.length >= 2 && (
            <MiniSparkline
              values={[0, ...periodCurve.map((p) => p.cumulative_pnl_usd)]}
              color={pnlPositive ? "#10b981" : "#f43f5e"}
              gradId="trRealPnlSpark"
            />
          )}
        </div>

        {/* Card 2: Win Rate */}
        <div className="tr-fade-up flex items-center gap-3 rounded-2xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-brand-text ring-1 ring-subtle">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
              <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
              <path d="M4 22h16" />
              <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
              <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
              <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-ink-secondary">
              Win Rate
            </p>
            <p className="mt-0.5 font-mono text-2xl font-bold leading-tight text-ink">
              {activeBucket.win_rate_percent}%
            </p>
            <p className="mt-1 truncate text-[10px] text-ink-muted">
              {activeBucket.wins}W / {activeBucket.losses}L · Avg{" "}
              <span className="font-mono font-semibold text-ink-secondary">
                {activeBucket.avg_r > 0 ? "+" : ""}
                {activeBucket.avg_r}R
              </span>
            </p>
          </div>
        </div>

        {/* Card 3: Invalidated & Expired */}
        <div className="tr-fade-up flex items-center gap-3 rounded-2xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-ink-secondary ring-1 ring-subtle">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
              <path d="M12 9v4" />
              <path d="M12 17h.01" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-ink-secondary">
              Invalidated &amp; Expired
            </p>
            <p className="mt-0.5 font-mono text-2xl font-bold leading-tight text-ink">
              {invalidatedPct}%
            </p>
            <p className="mt-1 truncate text-[10px] text-ink-muted">
              {stats?.invalidated_count ?? 0} invalidated ·{" "}
              {stats?.expired_count ?? 0} expired ({expiredPct}%)
            </p>
          </div>
        </div>

        {/* Card 4: Live Open Exposure */}
        <div className="tr-fade-up flex items-center gap-3 rounded-2xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-surface-muted text-ink-secondary ring-1 ring-subtle">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
          </div>
          <div className="min-w-0">
            <p className="truncate text-[11px] font-medium text-ink-secondary">
              Live Open Exposure
            </p>
            <p className="mt-0.5 font-mono text-2xl font-bold leading-tight text-ink">
              {fmtUsd(stats?.real_money_open_exposure_usd ?? 0)}
            </p>
            <p
              className={`mt-1 truncate font-mono text-[10px] font-semibold ${
                floatingUnrealizedUsd > 0
                  ? "text-emerald-500"
                  : floatingUnrealizedUsd < 0
                    ? "text-rose-500"
                    : "text-ink-muted"
              }`}
            >
              Floating {fmtUsd(floatingUnrealizedUsd, floatingUnrealizedUsd !== 0)}
            </p>
          </div>
        </div>
      </div>

      {/* Main Analytics Row: Equity Curve (2/3) + AI vs Drawing Edge (1/3) */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
        {/* Equity Curve Panel */}
        <div className="tr-fade-up rounded-2xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-2 dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-surface-muted text-brand-text">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 3v18h18" />
                  <path d="M8 17v-5" />
                  <path d="M13 17V9" />
                  <path d="M18 17V6" />
                </svg>
              </span>
              <h2 className="text-sm font-bold text-ink">
                Cumulative Real-Money Equity Curve
              </h2>
              {hasCurveData && (
                <span className="font-mono text-[11px] text-ink-muted">
                  ({periodCurve.length} trade{periodCurve.length === 1 ? "" : "s"})
                </span>
              )}
            </div>

            <div
              role="tablist"
              aria-label="Equity curve timeframe"
              className="inline-flex items-center gap-1 rounded-xl border border-subtle bg-surface-muted/60 p-0.5"
            >
              {PERIOD_PILLS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={period === p.id}
                  onClick={() => selectPeriod(p.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-all ${
                    period === p.id
                      ? "bg-brand text-brand-fg"
                      : "text-ink-muted hover:text-ink"
                  }`}
                >
                  {p.short}
                </button>
              ))}
            </div>
          </div>

          <div className="relative mt-3">
            {!hasCurveData ? (
              <div className="flex h-44 flex-col items-center justify-center rounded-xl border border-dashed border-subtle bg-canvas/40 px-4 text-center">
                <p className="text-xs font-semibold text-ink">
                  No closed real-money trades in this period
                </p>
                <p className="mt-1 max-w-sm text-[11px] text-ink-muted">
                  Mark a trade as{" "}
                  <strong className="text-brand-text">Entered Real Money</strong>{" "}
                  and close it to plot your live cumulative equity curve and
                  per-trade PnL bars.
                </p>
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="h-44 w-full overflow-visible"
                preserveAspectRatio="none"
              >
                <defs>
                  <linearGradient id="trMainCurveFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={curveColor} stopOpacity="0.22" />
                    <stop offset="100%" stopColor={curveColor} stopOpacity="0.01" />
                  </linearGradient>
                </defs>

                {/* Gridlines + Y labels */}
                {yTicks.map((t, idx) => (
                  <g key={idx}>
                    <line
                      x1={padL}
                      x2={svgW - padR}
                      y1={t.y}
                      y2={t.y}
                      stroke="currentColor"
                      strokeOpacity="0.08"
                      strokeDasharray="3 4"
                    />
                    <text
                      x={padL - 8}
                      y={t.y + 3}
                      textAnchor="end"
                      fontSize="9.5"
                      fill="currentColor"
                      opacity="0.5"
                    >
                      {t.label}
                    </text>
                  </g>
                ))}

                {/* Real $0 baseline */}
                <line
                  x1={padL}
                  x2={svgW - padR}
                  y1={zeroY}
                  y2={zeroY}
                  stroke="currentColor"
                  strokeOpacity="0.24"
                  strokeDasharray="4 4"
                />

                {/* Real per-trade PnL bars */}
                {pts.map((pt, idx) => {
                  const barH =
                    (Math.abs(pt.meta.trade_pnl_usd) / maxAbsTradePnl) *
                    (innerH * 0.28);
                  const isWin = pt.meta.trade_pnl_usd >= 0;
                  return (
                    <rect
                      key={`bar-${pt.meta.timestamp}-${idx}`}
                      x={pt.x - 5}
                      y={isWin ? zeroY - barH : zeroY}
                      width="10"
                      height={Math.max(2, barH)}
                      rx="2"
                      fill={isWin ? "#10b981" : "#f43f5e"}
                      opacity="0.28"
                    />
                  );
                })}

                {/* Real area + line */}
                <path d={areaD} fill="url(#trMainCurveFill)" />
                <path
                  d={lineD}
                  fill="none"
                  stroke={curveColor}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="tr-line-draw"
                />

                {/* Origin dot */}
                <circle
                  cx={padL}
                  cy={zeroY}
                  r="2.8"
                  fill="currentColor"
                  opacity="0.4"
                />

                {/* Real data point dots */}
                {pts.map((pt, idx) => (
                  <circle
                    key={`${pt.meta.timestamp}-${idx}`}
                    cx={pt.x}
                    cy={pt.y}
                    r={idx === pts.length - 1 ? 4.5 : 3.4}
                    fill={pt.meta.trade_pnl_usd >= 0 ? "#10b981" : "#f43f5e"}
                    stroke="rgb(var(--bg-surface))"
                    strokeWidth="1.6"
                  >
                    <title>
                      {pt.meta.symbol} ({pt.meta.label}):{" "}
                      {fmtUsd(pt.meta.trade_pnl_usd, true)} → Total{" "}
                      {fmtUsd(pt.meta.cumulative_pnl_usd, true)}
                    </title>
                  </circle>
                ))}
              </svg>
            )}
          </div>
        </div>

        {/* AI Mode vs Drawing Mode Edge Panel */}
        <div className="tr-fade-up flex flex-col justify-between rounded-2xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-ink">
              <span className="text-brand-text">✦</span>
              AI Mode vs Drawing Mode Edge
            </h2>

            <div className="mt-4 flex flex-col items-center gap-4 sm:flex-row lg:flex-col xl:flex-row">
              {/* Circular Donut Gauge */}
              <div className="flex shrink-0 flex-col items-center">
                <div className="relative h-24 w-24">
                  <svg viewBox="0 0 92 92" className="h-full w-full -rotate-90">
                    <circle
                      cx="46"
                      cy="46"
                      r={ringR}
                      fill="none"
                      stroke="currentColor"
                      strokeOpacity="0.12"
                      strokeWidth="8"
                    />
                    <circle
                      cx="46"
                      cy="46"
                      r={ringR}
                      fill="none"
                      stroke="rgb(var(--accent))"
                      strokeWidth="8"
                      strokeLinecap="round"
                      strokeDasharray={ringC}
                      strokeDashoffset={aiRingOffset}
                      className="tr-ring-draw"
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="font-mono text-lg font-bold text-ink">
                      {aiWr}%
                    </span>
                  </div>
                </div>
                <span className="mt-1 text-[10px] font-semibold text-ink-muted">
                  AI Mode ({aiCount})
                </span>
              </div>

              {/* Dual Progress Bars (CandleMind gold + slate) */}
              <div className="w-full min-w-0 flex-1 space-y-3.5">
                <div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-ink">AI Mode</span>
                    <span className="font-mono text-ink-secondary">
                      <strong className="text-ink">{aiWr}%</strong> ({aiCount})
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full rounded-full bg-brand transition-all duration-700"
                      style={{ width: `${Math.min(100, Math.max(0, aiWr))}%` }}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-ink">Drawing Mode</span>
                    <span className="font-mono text-ink-secondary">
                      <strong className="text-ink">{drawingWr}%</strong> (
                      {drawingCount})
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full rounded-full bg-slate-400 transition-all duration-700 dark:bg-slate-500"
                      style={{
                        width: `${Math.min(100, Math.max(0, drawingWr))}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-subtle pt-3 text-[11px]">
            <span className="text-ink-muted">Overall Setup Win Rate</span>
            <span className="font-mono font-bold text-ink">
              {stats?.win_rate_percent ?? 0}% ({stats?.wins ?? 0}W/
              {stats?.losses ?? 0}L)
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
