import type {
  IChartApi,
  ISeriesApi,
  Logical,
  SeriesType,
  UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useState } from "react";

export interface PredictionOverlayData {
  id: string;
  direction: "long" | "short" | "no_trade";
  entry: number;
  stopLoss: number | null;
  targets: Array<{ label: string; price: number; risk_reward: number }>;
  /** ISO timestamp when the prediction was created; used to lock the origin footprint to that bar */
  createdAt?: string;
  /** When opened via Track Record "Compare on Chart", overlay actual candle closes as a bold dotted path */
  compareMode?: boolean;
  chartTools?: {
    orderBlocks: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      mitigated: boolean;
    }>;
    fairValueGaps: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      filled: boolean;
    }>;
    supportResistance: Array<{
      type: "support" | "resistance";
      price: number;
      strength: string;
    }>;
  } | null;
}

/**
 * Normalizes prediction targets and synthesizes fallback TP1 (2R) / TP2 (3R) levels
 * when a saved long/short prediction is missing persisted target rows.
 */
export function resolveEffectiveTargets(
  overlay: PredictionOverlayData
): Array<{ label: string; price: number; risk_reward: number }> {
  const valid = (overlay.targets ?? [])
    .map((t) => ({
      label: t.label,
      price: Number(t.price),
      risk_reward: Number(t.risk_reward),
    }))
    .filter((t) => Number.isFinite(t.price) && t.price > 0);

  if (valid.length > 0) return valid;

  if (
    (overlay.direction === "long" || overlay.direction === "short") &&
    overlay.stopLoss !== null &&
    Number.isFinite(overlay.stopLoss) &&
    Number.isFinite(overlay.entry)
  ) {
    const risk = Math.abs(overlay.entry - overlay.stopLoss);
    if (risk > 0) {
      const dir = overlay.direction === "long" ? 1 : -1;
      return [
        {
          label: "TP1 (Conservative)",
          price: Math.max(0.000001, overlay.entry + dir * risk * 2),
          risk_reward: 2,
        },
        {
          label: "TP2 (Extended)",
          price: Math.max(0.000001, overlay.entry + dir * risk * 3),
          risk_reward: 3,
        },
      ];
    }
  }

  return [];
}

/**
 * Finds the exact candle index where a prediction originated so the prediction
 * footprint stays locked on that bar even as new candles form to the right.
 */
export function findPredictionAnchorIndex(
  candles: Array<{ time: number }>,
  createdAt?: string
): number {
  const lastIdx = candles.length - 1;
  if (lastIdx <= 0 || !createdAt) return Math.max(0, lastIdx);
  const parsedMs = new Date(createdAt).getTime();
  if (!Number.isFinite(parsedMs)) return lastIdx;
  const predSec = Math.floor(parsedMs / 1000);

  // Reverse scan for the latest candle opened at or before prediction creation time
  for (let i = lastIdx; i >= 0; i--) {
    if (candles[i].time <= predSec) {
      return i;
    }
  }
  return 0;
}

interface Props {
  overlay: PredictionOverlayData;
  chart: IChartApi | null;
  series: ISeriesApi<SeriesType> | null;
  candles: Array<{ time: number; close?: number }>;
  candleCount: number;
  chartWidth: number;
  chartHeight: number;
  /** Bumped on every scroll/zoom/resize frame */
  renderTick: number;
}

function fmtPrice(v: number): string {
  if (!Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 1000) return v.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (Math.abs(v) >= 1) return v.toFixed(2);
  return v.toFixed(4);
}

/** Resolve vertical collisions so callout badges never overlap each other */
function resolveLabelCollisions(
  items: Array<{ id: string; y: number }>,
  minGap = 22,
  minY = 18,
  maxY = 480
): Map<string, number> {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const placed: Array<{ id: string; y: number }> = [];

  for (const item of sorted) {
    let y = Math.max(minY, Math.min(maxY, item.y));
    if (placed.length > 0) {
      const prev = placed[placed.length - 1];
      if (y - prev.y < minGap) {
        y = prev.y + minGap;
      }
    }
    placed.push({ id: item.id, y });
  }

  // Pull back up if bottom overflowed
  for (let i = placed.length - 1; i >= 0; i--) {
    if (placed[i].y > maxY) {
      placed[i].y = maxY;
      for (let j = i - 1; j >= 0; j--) {
        if (placed[j + 1].y - placed[j].y < minGap) {
          placed[j].y = Math.max(minY, placed[j + 1].y - minGap);
        }
      }
    }
  }

  return new Map(placed.map((p) => [p.id, p.y]));
}

export function AiPredictionOverlay({
  overlay,
  chart,
  series,
  candles,
  candleCount,
  chartWidth,
  chartHeight,
}: Props) {
  // 0 -> 1 step-by-step animated reveal whenever overlay.id changes
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    setProgress(0);
    const duration = 3200;
    let rafId = 0;
    // Slight 180ms start delay so chart auto-zoom settles before step-by-step drawing begins
    const delayTimer = window.setTimeout(() => {
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration);
        setProgress(t);
        if (t < 1) {
          rafId = requestAnimationFrame(tick);
        }
      };
      rafId = requestAnimationFrame(tick);
    }, 180);

    return () => {
      window.clearTimeout(delayTimer);
      cancelAnimationFrame(rafId);
    };
  }, [overlay.id]);

  if (
    overlay.direction === "no_trade" ||
    !chart ||
    !series ||
    candleCount < 2
  ) {
    return null;
  }

  const plotW = Math.max(120, chartWidth - 72);
  const plotH = Math.max(120, chartHeight - 28);
  const ts = chart.timeScale();
  const lastIdx = candleCount - 1;

  // Compute exact pixel X for last bar and bar spacing using integer logical coordinates
  const xLast = ts.logicalToCoordinate(lastIdx as Logical);
  const xPrev = ts.logicalToCoordinate(Math.max(0, lastIdx - 1) as Logical);
  const xPrev10 = ts.logicalToCoordinate(Math.max(0, lastIdx - 10) as Logical);

  if (xLast === null) return null;

  let barSpacing = 8;
  if (xPrev !== null && Number(xLast) > Number(xPrev)) {
    barSpacing = Number(xLast) - Number(xPrev);
  } else if (xPrev10 !== null && Number(xLast) > Number(xPrev10)) {
    barSpacing = (Number(xLast) - Number(xPrev10)) / 10;
  }
  barSpacing = Math.max(2, Math.min(40, barSpacing));

  const logicalToX = (logicalIdx: number): number => {
    if (logicalIdx >= 0 && logicalIdx <= lastIdx) {
      const exact = ts.logicalToCoordinate(Math.round(logicalIdx) as Logical);
      if (exact !== null) return Number(exact);
    }
    return Number(xLast) + (logicalIdx - lastIdx) * barSpacing;
  };

  const entryY = series.priceToCoordinate(overlay.entry);
  if (entryY === null) return null;

  const slY =
    overlay.stopLoss !== null
      ? series.priceToCoordinate(overlay.stopLoss)
      : null;
  const effectiveTargets = resolveEffectiveTargets(overlay);
  const tp1 = effectiveTargets[0] ?? null;
  const tp2 = effectiveTargets[1] ?? null;
  const tp1Y = tp1 ? series.priceToCoordinate(tp1.price) : null;
  const tp2Y = tp2 ? series.priceToCoordinate(tp2.price) : null;

  const isLong = overlay.direction === "long";
  const pathColor = isLong ? "#22c55e" : "#f43f5e";
  const glowColor = isLong ? "#4ade80" : "#fb7185";

  // Freeze prediction origin at the exact bar where it was created (so new candles plot right over/beside it for comparison!)
  const anchorIdx = findPredictionAnchorIndex(candles, overlay.createdAt);
  const barsSincePrediction = Math.max(0, lastIdx - anchorIdx);
  const anchorTime = candles[anchorIdx]?.time;
  const anchorTimeX =
    anchorTime !== undefined
      ? ts.timeToCoordinate(anchorTime as UTCTimestamp)
      : null;
  const startX =
    anchorTimeX !== null ? Number(anchorTimeX) : logicalToX(anchorIdx);

  // Offset future waypoints from the FROZEN anchorIdx (not lastIdx)
  const midX = logicalToX(anchorIdx + 5);
  const tp1X = logicalToX(anchorIdx + 12);
  const tp2X = logicalToX(anchorIdx + 18);
  const boxEndX = tp2 ? tp2X : tp1X;
  const boxWidth = Math.max(24, boxEndX - startX);
  const toolStartX = Math.max(8, logicalToX(Math.max(0, anchorIdx - 32)));
  const toolWidth = Math.max(20, startX - toolStartX);
  // Dedicated clean label column strictly to the RIGHT of the projected path & box (never covering candles or path!)
  const labelColX = Math.min(plotW - 146, Math.max(boxEndX + 10, startX + 36));

  // Pullback pivot for natural projected trajectory
  const pullbackY =
    slY !== null
      ? Number(entryY) + (Number(slY) - Number(entryY)) * 0.22
      : Number(entryY) + (isLong ? 12 : -12);

  // Stage animation curves
  const stage1Tools = Math.min(1, progress / 0.25); // 0% -> 25%
  const stage2Box = Math.max(0, Math.min(1, (progress - 0.22) / 0.28)); // 22% -> 50%
  const stage3Path = Math.max(0, Math.min(1, (progress - 0.45) / 0.43)); // 45% -> 88%
  const stage4Badges = Math.max(0, Math.min(1, (progress - 0.78) / 0.22)); // 78% -> 100%

  // Build trajectory points & exact polyline length for stroke-dashoffset pen animation
  const pathPoints: Array<[number, number]> = [[startX, Number(entryY)]];
  if (tp1Y !== null) {
    pathPoints.push([midX, pullbackY]);
    pathPoints.push([tp1X, Number(tp1Y)]);
    if (tp2Y !== null) {
      pathPoints.push([tp2X, Number(tp2Y)]);
    }
  }

  let totalPathLen = 0;
  const segLengths: number[] = [];
  for (let i = 1; i < pathPoints.length; i++) {
    const dx = pathPoints[i][0] - pathPoints[i - 1][0];
    const dy = pathPoints[i][1] - pathPoints[i - 1][1];
    const len = Math.hypot(dx, dy);
    segLengths.push(len);
    totalPathLen += len;
  }

  // Compute animated pen tip (x, y) along the projected path
  let tipX = startX;
  let tipY = Number(entryY);
  if (totalPathLen > 0 && stage3Path > 0) {
    let remain = totalPathLen * stage3Path;
    for (let i = 0; i < segLengths.length; i++) {
      const seg = segLengths[i];
      if (remain <= seg || i === segLengths.length - 1) {
        const frac = seg > 0 ? Math.min(1, remain / seg) : 1;
        tipX =
          pathPoints[i][0] + (pathPoints[i + 1][0] - pathPoints[i][0]) * frac;
        tipY =
          pathPoints[i][1] + (pathPoints[i + 1][1] - pathPoints[i][1]) * frac;
        break;
      }
      remain -= seg;
    }
  }

  const pathD = pathPoints
    .map(([x, y], idx) => `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`)
    .join(" ");

  // Actual / current price path (from origin candle to latest bar) for Compare on Chart mode
  const actualPathPoints: Array<[number, number]> = [];
  if (overlay.compareMode && barsSincePrediction > 0) {
    actualPathPoints.push([startX, Number(entryY)]);
    for (let i = anchorIdx + 1; i <= lastIdx; i++) {
      const closePrice = candles[i]?.close;
      if (typeof closePrice !== "number" || !Number.isFinite(closePrice)) continue;
      const y = series.priceToCoordinate(closePrice);
      if (y === null) continue;
      actualPathPoints.push([logicalToX(i), Number(y)]);
    }
  }
  const actualPathD =
    actualPathPoints.length >= 2
      ? actualPathPoints
          .map(
            ([x, y], idx) =>
              `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`
          )
          .join(" ")
      : null;
  const actualEndPoint =
    actualPathPoints.length >= 2
      ? actualPathPoints[actualPathPoints.length - 1]
      : null;

  // Filter relevant SMC/S&R tools so NO two zones vertically overlap or clutter the chart
  const tools = overlay.chartTools;
  const placedZoneYs: number[] = [];
  const isZoneClear = (y: number) => {
    if (y < 14 || y > plotH - 14) return false;
    if (placedZoneYs.some((py) => Math.abs(py - y) < 26)) return false;
    placedZoneYs.push(y);
    return true;
  };

  // Pick at most 1 nearest Order Block, 1 nearest FVG, and 1 nearest Key Support/Resistance
  const visibleOB = (tools?.orderBlocks ?? [])
    .filter((ob) => (isLong ? ob.type === "bullish" : ob.type === "bearish"))
    .slice(0, 1)
    .map((ob) => {
      const yTop = series.priceToCoordinate(ob.top);
      const yBot = series.priceToCoordinate(ob.bottom);
      if (yTop === null || yBot === null) return null;
      const y = Math.min(Number(yTop), Number(yBot));
      const h = Math.max(8, Math.abs(Number(yBot) - Number(yTop)));
      if (!isZoneClear(y + h / 2)) return null;
      return { ...ob, y, h };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const visibleFVG = (tools?.fairValueGaps ?? [])
    .filter((fvg) => (isLong ? fvg.type === "bullish" : fvg.type === "bearish"))
    .slice(0, 1)
    .map((fvg) => {
      const yTop = series.priceToCoordinate(fvg.top);
      const yBot = series.priceToCoordinate(fvg.bottom);
      if (yTop === null || yBot === null) return null;
      const y = Math.min(Number(yTop), Number(yBot));
      const h = Math.max(6, Math.abs(Number(yBot) - Number(yTop)));
      if (!isZoneClear(y + h / 2)) return null;
      return { ...fvg, y, h };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const visibleSR = (tools?.supportResistance ?? [])
    .filter((sr) => (isLong ? sr.type === "support" : sr.type === "resistance"))
    .slice(0, 1)
    .map((sr) => {
      const y = series.priceToCoordinate(sr.price);
      if (y === null || !isZoneClear(Number(y))) return null;
      return { ...sr, y: Number(y) };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  // Resolve vertical collisions for ENTRY / SL / TP1 / TP2 callout pills
  const badgeCandidates: Array<{ id: string; y: number }> = [
    { id: "entry", y: Number(entryY) },
  ];
  if (slY !== null) badgeCandidates.push({ id: "sl", y: Number(slY) });
  if (tp1Y !== null) badgeCandidates.push({ id: "tp1", y: Number(tp1Y) });
  if (tp2Y !== null) badgeCandidates.push({ id: "tp2", y: Number(tp2Y) });

  const resolvedYs = resolveLabelCollisions(
    badgeCandidates,
    24,
    72, // Keep clear below the top-right Manual / AI Mode / Chat controls
    plotH - 22
  );

  const stepLabel =
    progress < 0.25
      ? "Step 1/4 · Drawing Order Block & Key Zones..."
      : progress < 0.5
        ? "Step 2/4 · Framing Entry & Risk/Reward Zone..."
        : progress < 0.88
          ? "Step 3/4 · Drawing Projected Price Path..."
          : progress < 0.99
            ? "Step 4/4 · Placing Target Levels..."
            : null;

  return (
    <>
      {stepLabel && (
        <div className="pointer-events-none absolute bottom-10 left-3 z-30 inline-flex items-center gap-2 rounded-full border border-brand/50 bg-surface/95 px-3 py-1 text-[11px] font-semibold text-brand-text shadow-lg backdrop-blur-sm">
          <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
          <span>{stepLabel}</span>
        </div>
      )}
      {!stepLabel && overlay.compareMode && actualPathD && (
        <div className="pointer-events-none absolute bottom-10 left-3 z-30 inline-flex items-center gap-3 rounded-full border border-subtle bg-surface/95 px-3 py-1 text-[11px] font-semibold text-ink shadow-lg backdrop-blur-sm">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-4 border-t-2 border-dashed"
              style={{ borderColor: pathColor }}
            />
            <span>Predicted</span>
          </span>
          <span className="inline-flex items-center gap-1.5 text-sky-400">
            <span className="inline-block h-0.5 w-4 border-t-[3px] border-dotted border-sky-400" />
            <span>Actual Path</span>
          </span>
        </div>
      )}
      <svg
        width={plotW}
        height={plotH}
        className="pointer-events-none absolute left-0 top-0 z-[18] overflow-hidden"
      >
      <defs>
        <filter id="ai-glow" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="3.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <marker
          id="ai-arrow-head"
          markerWidth="10"
          markerHeight="10"
          refX="7"
          refY="3.5"
          orient="auto"
        >
          <path d="M0,0 L0,7 L8.5,3.5 z" fill={glowColor} />
        </marker>
        <clipPath id="ai-clip-past">
          <rect
            x={0}
            y={0}
            width={Math.max(0, Math.min(plotW, Number(xLast)))}
            height={plotH}
          />
        </clipPath>
        <clipPath id="ai-clip-future">
          <rect
            x={Math.max(0, Math.min(plotW, Number(xLast)))}
            y={0}
            width={Math.max(0, plotW - Math.max(0, Math.min(plotW, Number(xLast))))}
            height={plotH}
          />
        </clipPath>
      </defs>

      {/* ─── STEP 1: Relevant SMC & S&R Tools Used for This Prediction ─── */}
      <g opacity={stage1Tools}>
        {visibleOB.map((ob, idx) => {
          const col = ob.type === "bullish" ? "#10b981" : "#ef4444";
          return (
            <g key={`ob-${idx}`}>
              <rect
                x={toolStartX}
                y={ob.y}
                width={toolWidth * stage1Tools}
                height={ob.h}
                fill={col}
                fillOpacity={0.14}
                stroke={col}
                strokeWidth={1.2}
                strokeDasharray="4 2"
                rx={2}
              />
              <rect
                x={toolStartX + 4}
                y={ob.y - 16}
                width={94}
                height={15}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.85}
                stroke={col}
                strokeWidth={0.8}
              />
              <text
                x={toolStartX + 9}
                y={ob.y - 5.5}
                fontSize={9}
                fontWeight={700}
                fill={col}
              >
                {ob.type === "bullish" ? "Bullish Order Block" : "Bearish Order Block"}
              </text>
            </g>
          );
        })}

        {visibleFVG.map((fvg, idx) => {
          const col = fvg.type === "bullish" ? "#38bdf8" : "#f59e0b";
          return (
            <g key={`fvg-${idx}`}>
              <rect
                x={toolStartX}
                y={fvg.y}
                width={toolWidth * stage1Tools}
                height={fvg.h}
                fill={col}
                fillOpacity={0.13}
                stroke={col}
                strokeWidth={1}
                strokeDasharray="2 3"
                rx={2}
              />
              <rect
                x={toolStartX + 4}
                y={fvg.y - 16}
                width={82}
                height={15}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.85}
                stroke={col}
                strokeWidth={0.8}
              />
              <text
                x={toolStartX + 9}
                y={fvg.y - 5.5}
                fontSize={9}
                fontWeight={700}
                fill={col}
              >
                {fvg.type === "bullish" ? "Fair Value Gap ↑" : "Fair Value Gap ↓"}
              </text>
            </g>
          );
        })}

        {visibleSR.map((sr, idx) => {
          const col = sr.type === "support" ? "#14b8a6" : "#fb7185";
          return (
            <g key={`sr-${idx}`}>
              <line
                x1={toolStartX}
                y1={sr.y}
                x2={toolStartX + toolWidth * stage1Tools}
                y2={sr.y}
                stroke={col}
                strokeWidth={1.3}
                strokeDasharray="4 4"
              />
              <rect
                x={toolStartX + 4}
                y={sr.y - 16}
                width={106}
                height={15}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.88}
                stroke={col}
                strokeWidth={0.8}
              />
              <text
                x={toolStartX + 9}
                y={sr.y - 5.5}
                fontSize={9}
                fontWeight={700}
                fill={col}
              >
                {sr.type === "support" ? "Key Support" : "Key Resistance"} $
                {fmtPrice(sr.price)}
              </text>
            </g>
          );
        })}
      </g>

      {/* ─── STEP 2: Risk / Reward Position Zones (Smoothly Expanding) ─── */}
      {stage2Box > 0 && (
        <g opacity={stage2Box}>
          {slY !== null && (
            <rect
              x={startX}
              y={Math.min(Number(entryY), Number(slY))}
              width={boxWidth * stage2Box}
              height={Math.max(4, Math.abs(Number(slY) - Number(entryY)))}
              fill="#f43f5e"
              fillOpacity={0.16}
              stroke="#f43f5e"
              strokeOpacity={0.55}
              strokeWidth={1.2}
              rx={3}
            />
          )}

          {(tp2Y ?? tp1Y) !== null && (
            <rect
              x={startX}
              y={Math.min(Number(entryY), Number(tp2Y ?? tp1Y))}
              width={boxWidth * stage2Box}
              height={Math.max(
                4,
                Math.abs(Number(tp2Y ?? tp1Y) - Number(entryY))
              )}
              fill="#10b981"
              fillOpacity={0.16}
              stroke="#10b981"
              strokeOpacity={0.6}
              strokeWidth={1.2}
              rx={3}
            />
          )}
        </g>
      )}

      {/* ─── STEP 3: Highlighted Animated Prediction Path (Start -> End) ─── */}
      {stage3Path > 0 && totalPathLen > 0 && (
        <g>
          {barsSincePrediction > 0 && stage3Path >= 0.99 ? (
            <>
              {/* Already-elapsed prediction footprint rendered as a clean dashed line */}
              <path
                d={pathD}
                fill="none"
                stroke={pathColor}
                strokeWidth={2.5}
                strokeOpacity={0.8}
                strokeDasharray="6 4"
                strokeLinecap="round"
                strokeLinejoin="round"
                clipPath="url(#ai-clip-past)"
              />

              {/* Remaining future prediction path stays glowing & solid */}
              {Number(xLast) < boxEndX && (
                <g clipPath="url(#ai-clip-future)">
                  <path
                    d={pathD}
                    fill="none"
                    stroke={glowColor}
                    strokeOpacity={0.35}
                    strokeWidth={7}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    filter="url(#ai-glow)"
                  />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={pathColor}
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd="url(#ai-arrow-head)"
                  />
                </g>
              )}
            </>
          ) : (
            <>
              {/* Soft neon highlight halo underneath so path stands out from candles & grid */}
              <path
                d={pathD}
                fill="none"
                stroke={glowColor}
                strokeOpacity={0.35}
                strokeWidth={7}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={totalPathLen}
                strokeDashoffset={totalPathLen * (1 - stage3Path)}
                filter="url(#ai-glow)"
              />

              {/* Crisp foreground projected trajectory path */}
              <path
                d={pathD}
                fill="none"
                stroke={pathColor}
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray={totalPathLen}
                strokeDashoffset={totalPathLen * (1 - stage3Path)}
                markerEnd={
                  stage3Path >= 0.96 ? "url(#ai-arrow-head)" : undefined
                }
              />
            </>
          )}

          {/* Glowing drawing pen tip while animating */}
          {stage3Path < 0.99 && (
            <circle
              cx={tipX}
              cy={tipY}
              r={5.5}
              fill="#fde047"
              stroke="#0b0f17"
              strokeWidth={1.5}
              filter="url(#ai-glow)"
            />
          )}

          {/* Compare Mode: Actual / Current Price Path as Bold Dotted Line */}
          {actualPathD && (
            <g>
              <path
                d={actualPathD}
                fill="none"
                stroke="#0b0f17"
                strokeOpacity={0.65}
                strokeWidth={6}
                strokeDasharray="1 8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={actualPathD}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={4}
                strokeDasharray="1 8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {actualEndPoint && (
                <circle
                  cx={actualEndPoint[0]}
                  cy={actualEndPoint[1]}
                  r={5}
                  fill="#38bdf8"
                  stroke="#0b0f17"
                  strokeWidth={1.8}
                  filter="url(#ai-glow)"
                />
              )}
            </g>
          )}

          {/* Start Entry Node */}
          <circle
            cx={startX}
            cy={Number(entryY)}
            r={4.5}
            fill="#f5a623"
            stroke="#0b0f17"
            strokeWidth={1.8}
          />

          {/* TP1 Milestone Node */}
          {tp1Y !== null && stage3Path >= 0.65 && (
            <circle
              cx={tp1X}
              cy={Number(tp1Y)}
              r={4.5}
              fill="#22c55e"
              stroke="#0b0f17"
              strokeWidth={1.8}
            />
          )}
        </g>
      )}

      {/* ─── STEP 4: Non-Overlapping Crisp Target Callout Badges (Docked Cleanly Right of Path) ─── */}
      {stage4Badges > 0 && (
        <g opacity={stage4Badges}>
          {/* ENTRY Callout */}
          {(() => {
            const y = resolvedYs.get("entry") ?? Number(entryY);
            return (
              <g>
                <line
                  x1={boxEndX}
                  y1={Number(entryY)}
                  x2={labelColX}
                  y2={y}
                  stroke="#f5a623"
                  strokeWidth={1}
                  strokeDasharray="2 2"
                  strokeOpacity={0.7}
                />
                <g transform={`translate(${labelColX}, ${y})`}>
                  <rect
                    x={0}
                    y={-9}
                    width={122}
                    height={18}
                    rx={4}
                    fill="#f5a623"
                  />
                  <text
                    x={7}
                    y={3.5}
                    fontSize={10}
                    fontWeight={800}
                    fill="#0b0f17"
                  >
                    ENTRY ${fmtPrice(overlay.entry)}
                  </text>
                </g>
              </g>
            );
          })()}

          {/* STOP-LOSS Callout */}
          {slY !== null &&
            overlay.stopLoss !== null &&
            (() => {
              const y = resolvedYs.get("sl") ?? Number(slY);
              return (
                <g>
                  <line
                    x1={boxEndX}
                    y1={Number(slY)}
                    x2={labelColX}
                    y2={y}
                    stroke="#f43f5e"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                    strokeOpacity={0.7}
                  />
                  <g transform={`translate(${labelColX}, ${y})`}>
                    <rect
                      x={0}
                      y={-9}
                      width={114}
                      height={18}
                      rx={4}
                      fill="#e11d48"
                    />
                    <text
                      x={7}
                      y={3.5}
                      fontSize={10}
                      fontWeight={800}
                      fill="#ffffff"
                    >
                      SL ${fmtPrice(overlay.stopLoss)}
                    </text>
                  </g>
                </g>
              );
            })()}

          {/* TP1 Callout */}
          {tp1 &&
            tp1Y !== null &&
            (() => {
              const y = resolvedYs.get("tp1") ?? Number(tp1Y);
              return (
                <g>
                  <line
                    x1={tp1X}
                    y1={Number(tp1Y)}
                    x2={labelColX}
                    y2={y}
                    stroke="#34d399"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                    strokeOpacity={0.7}
                  />
                  <g transform={`translate(${labelColX}, ${y})`}>
                    <rect
                      x={0}
                      y={-9}
                      width={140}
                      height={18}
                      rx={4}
                      fill="#059669"
                      stroke="#34d399"
                      strokeWidth={0.8}
                    />
                    <text
                      x={7}
                      y={3.5}
                      fontSize={10}
                      fontWeight={800}
                      fill="#ffffff"
                    >
                      TP1 ${fmtPrice(tp1.price)} ({tp1.risk_reward}R)
                    </text>
                  </g>
                </g>
              );
            })()}

          {/* TP2 Callout */}
          {tp2 &&
            tp2Y !== null &&
            (() => {
              const y = resolvedYs.get("tp2") ?? Number(tp2Y);
              return (
                <g>
                  <line
                    x1={tp2X}
                    y1={Number(tp2Y)}
                    x2={labelColX}
                    y2={y}
                    stroke="#10b981"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                    strokeOpacity={0.75}
                  />
                  <g transform={`translate(${labelColX}, ${y})`}>
                    <rect
                      x={0}
                      y={-9}
                      width={140}
                      height={18}
                      rx={4}
                      fill="#10b981"
                      stroke="#bbf7d0"
                      strokeWidth={0.9}
                    />
                    <text
                      x={7}
                      y={3.5}
                      fontSize={10}
                      fontWeight={800}
                      fill="#052e16"
                    >
                      TP2 ${fmtPrice(tp2.price)} ({tp2.risk_reward}R)
                    </text>
                  </g>
                </g>
              );
            })()}
        </g>
      )}
    </svg>
    </>
  );
}
