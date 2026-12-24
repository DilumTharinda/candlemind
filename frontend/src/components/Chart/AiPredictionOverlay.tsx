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
  timeframe?: string;
  timeHorizonHours?: number | null;
  entryZone?: {
    low: number;
    high: number;
    mode: "market" | "wait_for_retest";
    basis: string;
  } | null;
  executionPlan?: {
    tp1AllocationPercent: number;
    tp2AllocationPercent: number;
    moveStopToBreakEvenAtTp1: boolean;
    trailMethod: string;
    entryTrigger: string;
    target1Basis: string;
    target2Basis: string;
    summary: string;
    entryConfirmation?: {
      setupStyle: "support_retest" | "break_and_retest" | "trendline_break";
      label: string;
      retestLevel: number;
      confirmationPrice: number;
      trendline: {
        p1: { time: number; price: number };
        p2: { time: number; price: number };
        breakoutPrice: number;
      } | null;
      checklist: string[];
    };
  } | null;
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
 * Normalizes prediction targets and synthesizes fallback TP1 (1.65R) / TP2 (2.6R) levels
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
          price: Math.max(0.000001, overlay.entry + dir * risk * 1.65),
          risk_reward: 1.65,
        },
        {
          label: "TP2 (Extended)",
          price: Math.max(0.000001, overlay.entry + dir * risk * 2.6),
          risk_reward: 2.6,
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

  for (let i = lastIdx; i >= 0; i--) {
    if (candles[i].time <= predSec) {
      return i;
    }
  }
  return 0;
}

function timeframeHours(tf?: string): number {
  switch (tf) {
    case "1m":
      return 1 / 60;
    case "5m":
      return 5 / 60;
    case "15m":
      return 0.25;
    case "30m":
      return 0.5;
    case "1h":
      return 1;
    case "2h":
      return 2;
    case "4h":
      return 4;
    case "12h":
      return 12;
    case "1d":
      return 24;
    case "1w":
      return 168;
    default:
      return 1;
  }
}

function shortBasisTag(basis?: string | null): string {
  if (!basis) return "";
  const lower = basis.toLowerCase();
  if (lower.includes("pdh")) return "PDH";
  if (lower.includes("pdl")) return "PDL";
  if (lower.includes("pwh")) return "PWH";
  if (lower.includes("pwl")) return "PWL";
  if (lower.includes("equal high") || lower.includes("eqh")) return "EQH";
  if (lower.includes("equal low") || lower.includes("eql")) return "EQL";
  if (lower.includes("fvg")) return "FVG";
  if (lower.includes("order block") || lower.includes("ob")) return "OB";
  if (lower.includes("resistance")) return "Res";
  if (lower.includes("support")) return "Sup";
  if (lower.includes("127.2")) return "Fib 1.27";
  if (lower.includes("161.8")) return "Fib 1.62";
  return "";
}

/** Builds a smooth Catmull-Rom-style cubic Bezier SVG path through waypoints */
function buildSmoothBezierPath(points: Array<[number, number]>): string {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  if (points.length === 2) {
    return `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)} L ${points[1][0].toFixed(1)} ${points[1][1].toFixed(1)}`;
  }

  let d = `M ${points[0][0].toFixed(1)} ${points[0][1].toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

interface Props {
  overlay: PredictionOverlayData;
  chart: IChartApi | null;
  series: ISeriesApi<SeriesType> | null;
  candles: Array<{ time: number; high?: number; low?: number; close?: number }>;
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
  const [progress, setProgress] = useState(0);
  const [checklistOpen, setChecklistOpen] = useState(true);

  useEffect(() => {
    setProgress(0);
    const duration = 3000;
    let rafId = 0;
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

  // Freeze prediction origin at the exact bar where it was created
  const anchorIdx = findPredictionAnchorIndex(candles, overlay.createdAt);
  const barsSincePrediction = Math.max(0, lastIdx - anchorIdx);
  const anchorTime = candles[anchorIdx]?.time;
  const anchorTimeX =
    anchorTime !== undefined
      ? ts.timeToCoordinate(anchorTime as UTCTimestamp)
      : null;
  const startX =
    anchorTimeX !== null ? Number(anchorTimeX) : logicalToX(anchorIdx);

  // Dynamic horizon scaled from timeHorizonHours & timeframe (clamped 14..24 bars)
  const rawHorizonBars = overlay.timeHorizonHours
    ? Math.round(overlay.timeHorizonHours / timeframeHours(overlay.timeframe))
    : 18;
  const horizonBars = Math.max(14, Math.min(24, rawHorizonBars));

  const isWaitRetest = overlay.entryZone?.mode === "wait_for_retest";
  const retestZoneTopY = overlay.entryZone
    ? series.priceToCoordinate(overlay.entryZone.high)
    : null;
  const retestZoneBotY = overlay.entryZone
    ? series.priceToCoordinate(overlay.entryZone.low)
    : null;
  const hasRetestZoneCoords =
    isWaitRetest && retestZoneTopY !== null && retestZoneBotY !== null;

  // Derive real or fallback Entry Confirmation geometry (works for both new & older saved predictions)
  const riskApprox =
    overlay.stopLoss !== null
      ? Math.abs(overlay.entry - overlay.stopLoss)
      : overlay.entry * 0.015;
  const nearestChartSupport = (overlay.chartTools?.supportResistance ?? []).find(
    (z) => (isLong ? z.type === "support" : z.type === "resistance")
  )?.price;
  const fallbackRetest =
    overlay.entryZone
      ? (overlay.entryZone.low + overlay.entryZone.high) / 2
      : nearestChartSupport ??
        (isLong ? overlay.entry - riskApprox * 0.25 : overlay.entry + riskApprox * 0.25);
  const fallbackConfirm = isLong
    ? overlay.entry + riskApprox * 0.22
    : Math.max(0.000001, overlay.entry - riskApprox * 0.22);

  const entryConfirm = overlay.executionPlan?.entryConfirmation ?? {
    setupStyle: "support_retest" as const,
    label: isLong ? "Support / Zone Retest & Confirm" : "Resistance / Zone Retest & Confirm",
    retestLevel: fallbackRetest,
    confirmationPrice: fallbackConfirm,
    trendline: null,
    checklist: isLong
      ? [
          `Retest & hold Support / Zone near $${fmtPrice(fallbackRetest)}`,
          `Bullish candle close above $${fmtPrice(fallbackConfirm)}`,
          `Stop-Loss intact below $${fmtPrice(overlay.stopLoss ?? overlay.entry)}`,
        ]
      : [
          `Retest & reject Resistance / Zone near $${fmtPrice(fallbackRetest)}`,
          `Bearish candle close below $${fmtPrice(fallbackConfirm)}`,
          `Stop-Loss intact above $${fmtPrice(overlay.stopLoss ?? overlay.entry)}`,
        ],
  };

  const isBreakFirst =
    entryConfirm.setupStyle === "break_and_retest" ||
    entryConfirm.setupStyle === "trendline_break";

  const step1BarOffset = Math.max(2, Math.round(horizonBars * 0.16));
  const step2BarOffset = Math.max(5, Math.round(horizonBars * 0.32));
  const tp1BarOffset = Math.max(9, Math.round(horizonBars * 0.66));
  const tp2BarOffset = Math.max(14, horizonBars);

  const retestX = logicalToX(anchorIdx + step1BarOffset);
  const step2X = logicalToX(anchorIdx + step2BarOffset);
  const tp1X = logicalToX(anchorIdx + tp1BarOffset);
  const tp2X = logicalToX(anchorIdx + tp2BarOffset);
  const invalX = logicalToX(anchorIdx + Math.max(5, Math.round(horizonBars * 0.36)));
  const boxEndX = tp2 ? tp2X : tp1X;
  const boxWidth = Math.max(24, boxEndX - startX);
  const toolStartX = Math.max(8, logicalToX(Math.max(0, anchorIdx - 32)));
  // Extend active Support / OB / FVG zones slightly INTO the confirmation window so retests visually connect!
  const extendedToolEndX = Math.min(boxEndX, step2X + barSpacing * 1.5);
  const toolWidth = Math.max(20, extendedToolEndX - toolStartX);
  const labelColX = Math.min(plotW - 154, Math.max(boxEndX + 10, startX + 36));

  const confirmLineY = series.priceToCoordinate(entryConfirm.confirmationPrice);
  const retestLevelY = series.priceToCoordinate(entryConfirm.retestLevel);
  const retestMidY = hasRetestZoneCoords
    ? (Number(retestZoneTopY) + Number(retestZoneBotY)) / 2
    : retestLevelY !== null
      ? Number(retestLevelY)
      : Number(entryY);
  const confirmY =
    confirmLineY !== null
      ? Number(confirmLineY)
      : Number(entryY) + (isLong ? -14 : 14);

  // Stage animation curves
  const stage1Tools = Math.min(1, progress / 0.25);
  const stage2Box = Math.max(0, Math.min(1, (progress - 0.22) / 0.28));
  const stage3Path = Math.max(0, Math.min(1, (progress - 0.45) / 0.43));
  const stage4Badges = Math.max(0, Math.min(1, (progress - 0.78) / 0.22));

  // Build structural confirmation scenario waypoints:
  // - support_retest: Origin -> 1. Retest (Support/OB/FVG) -> 2. Confirm Close -> TP1 -> pullback -> TP2
  // - break_and_retest / trendline_break: Origin -> 1. Break -> 2. Retest Broken Level -> TP1 -> pullback -> TP2
  const step1Point: [number, number] = isBreakFirst
    ? [retestX, confirmY]
    : [retestX, retestMidY];
  const step2Point: [number, number] = isBreakFirst
    ? [step2X, retestMidY]
    : [step2X, confirmY];
  const step1Label = isBreakFirst ? "1. Break" : "1. Retest";

  const pathPoints: Array<[number, number]> = [[startX, Number(entryY)]];
  if (tp1Y !== null) {
    pathPoints.push(step1Point);
    pathPoints.push(step2Point);
    pathPoints.push([tp1X, Number(tp1Y)]);
    if (tp2Y !== null) {
      const postTp1X = logicalToX(
        anchorIdx + Math.round((tp1BarOffset + tp2BarOffset) / 2)
      );
      const postTp1Y =
        Number(tp1Y) + (Number(entryY) - Number(tp1Y)) * 0.14;
      pathPoints.push([postTp1X, postTp1Y]);
      pathPoints.push([tp2X, Number(tp2Y)]);
    }
  }

  // Diagonal trendline coordinates (when detected from recent swing highs/lows)
  let trendlineCoords: { x1: number; y1: number; x2: number; y2: number; bx: number; by: number } | null =
    null;
  if (entryConfirm.trendline) {
    const tl = entryConfirm.trendline;
    const x1c = ts.timeToCoordinate(tl.p1.time as UTCTimestamp);
    const x2c = ts.timeToCoordinate(tl.p2.time as UTCTimestamp);
    const y1c = series.priceToCoordinate(tl.p1.price);
    const y2c = series.priceToCoordinate(tl.p2.price);
    const byc = series.priceToCoordinate(tl.breakoutPrice);
    if (
      x1c !== null &&
      x2c !== null &&
      y1c !== null &&
      y2c !== null &&
      byc !== null
    ) {
      // Extend trendline smoothly to step2X so it visually intersects the confirmation break
      const dx = Number(x2c) - Number(x1c);
      const dy = Number(y2c) - Number(y1c);
      const extX = Math.max(retestX, step2X);
      const extY =
        Math.abs(dx) > 1 ? Number(y2c) + (dy / dx) * (extX - Number(x2c)) : Number(byc);
      trendlineCoords = {
        x1: Number(x1c),
        y1: Number(y1c),
        x2: Number(x2c),
        y2: Number(y2c),
        bx: extX,
        by: Math.max(18, Math.min(plotH - 18, extY)),
      };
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
  // Smooth curves are slightly longer than straight chords
  const strokePathLen = totalPathLen * 1.12;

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

  const pathD = buildSmoothBezierPath(pathPoints);

  // Subtle translucent scenario uncertainty cone fanning from origin toward TP1/TP2
  let conePolygon: string | null = null;
  if (tp1Y !== null) {
    const endX = tp2Y !== null ? tp2X : tp1X;
    const endY = tp2Y !== null ? Number(tp2Y) : Number(tp1Y);
    const halfSpread = Math.max(
      14,
      Math.min(48, Math.abs(endY - Number(entryY)) * 0.24)
    );
    const pivotX = hasRetestZoneCoords ? retestX : startX;
    const pivotY = hasRetestZoneCoords ? retestMidY : Number(entryY);
    conePolygon = `${pivotX.toFixed(1)},${pivotY.toFixed(1)} ${endX.toFixed(1)},${(endY - halfSpread).toFixed(1)} ${endX.toFixed(1)},${(endY + halfSpread).toFixed(1)}`;
  }

  // Subtle dashed Invalidation scenario branch toward Stop-Loss
  const invalidationBranchD =
    slY !== null
      ? buildSmoothBezierPath([
          [hasRetestZoneCoords ? retestX : startX, hasRetestZoneCoords ? retestMidY : Number(entryY)],
          [invalX, Number(slY)],
        ])
      : null;

  // Live actual-vs-predicted tracking (always computed when barsSincePrediction >= 1)
  const actualPathPoints: Array<[number, number]> = [];
  let retestTouched = false;
  let confirmClosed = false;
  let liveSlHit = false;
  let liveTp1Hit = false;
  let liveTp2Hit = false;
  let liveR: number | null = null;

  if (barsSincePrediction > 0) {
    actualPathPoints.push([startX, Number(entryY)]);
    const riskAbs =
      overlay.stopLoss !== null ? Math.abs(overlay.entry - overlay.stopLoss) : 0;

    for (let i = anchorIdx + 1; i <= lastIdx; i++) {
      const bar = candles[i];
      const hi = bar?.high ?? bar?.close;
      const lo = bar?.low ?? bar?.close;
      const cl = bar?.close;

      if (typeof lo === "number" && typeof hi === "number") {
        const retestTol = riskAbs > 0 ? riskAbs * 0.15 : overlay.entry * 0.002;
        if (
          lo <= entryConfirm.retestLevel + retestTol &&
          hi >= entryConfirm.retestLevel - retestTol
        ) {
          retestTouched = true;
        }
      }
      if (typeof cl === "number" && Number.isFinite(cl)) {
        if (
          (isLong && cl >= entryConfirm.confirmationPrice) ||
          (!isLong && cl <= entryConfirm.confirmationPrice)
        ) {
          confirmClosed = true;
        }
      }

      if (overlay.stopLoss !== null && typeof lo === "number" && typeof hi === "number") {
        const hitSlBar = isLong
          ? lo <= overlay.stopLoss
          : hi >= overlay.stopLoss;
        if (hitSlBar && !liveTp1Hit) liveSlHit = true;
      }
      if (tp1 && typeof lo === "number" && typeof hi === "number") {
        const hitTp1Bar = isLong ? hi >= tp1.price : lo <= tp1.price;
        if (hitTp1Bar && !liveSlHit) liveTp1Hit = true;
      }
      if (tp2 && typeof lo === "number" && typeof hi === "number") {
        const hitTp2Bar = isLong ? hi >= tp2.price : lo <= tp2.price;
        if (hitTp2Bar && !liveSlHit) liveTp2Hit = true;
      }

      if (typeof cl === "number" && Number.isFinite(cl)) {
        const y = series.priceToCoordinate(cl);
        if (y !== null) {
          actualPathPoints.push([logicalToX(i), Number(y)]);
        }
        if (i === lastIdx && riskAbs > 0) {
          const dir = isLong ? 1 : -1;
          liveR = Number((((cl - overlay.entry) * dir) / riskAbs).toFixed(2));
        }
      }
    }
  }

  const showActualTrail =
    actualPathPoints.length >= 2 &&
    (Boolean(overlay.compareMode) || barsSincePrediction >= 2);
  const actualPathD = showActualTrail
    ? actualPathPoints
        .map(
          ([x, y], idx) =>
            `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`
        )
        .join(" ")
    : null;
  const actualEndPoint = showActualTrail
    ? actualPathPoints[actualPathPoints.length - 1]
    : null;

  // Live Scenario Tracking HUD badge state
  const liveStatus: { text: string; dotCls: string; textCls: string } | null =
    barsSincePrediction >= 1
      ? liveTp2Hit
        ? {
            text: `TP2 Reached (${tp2 ? `+${tp2.risk_reward}R` : "Target Hit"})`,
            dotCls: "bg-emerald-400",
            textCls: "text-emerald-400",
          }
        : liveTp1Hit
          ? {
              text: overlay.executionPlan?.moveStopToBreakEvenAtTp1
                ? `TP1 Hit · 50% Secured · SL → Break-Even`
                : `TP1 Reached (${tp1 ? `+${tp1.risk_reward}R` : "Target Hit"})`,
              dotCls: "bg-emerald-400",
              textCls: "text-emerald-400",
            }
          : liveSlHit
            ? {
                text: "Invalidated · Stop-Loss Reached (-1.0R)",
                dotCls: "bg-rose-500",
                textCls: "text-rose-400",
              }
            : isWaitRetest && !retestTouched && overlay.entryZone
              ? {
                  text: `Awaiting Retest ($${fmtPrice(overlay.entryZone.low)}–$${fmtPrice(overlay.entryZone.high)})`,
                  dotCls: "bg-amber-400",
                  textCls: "text-amber-300",
                }
              : liveR !== null && liveR >= 0.15
                ? {
                    text: `Tracking On-Plan (+${liveR}R toward TP1)`,
                    dotCls: "bg-emerald-400",
                    textCls: "text-emerald-400",
                  }
                : liveR !== null && liveR <= -0.25
                  ? {
                      text: `Diverging Against Plan (${liveR}R)`,
                      dotCls: "bg-amber-400",
                      textCls: "text-amber-300",
                    }
                  : {
                      text: `Active Near Entry (${liveR !== null ? `${liveR >= 0 ? "+" : ""}${liveR}R` : "0.0R"})`,
                      dotCls: "bg-sky-400",
                      textCls: "text-sky-300",
                    }
      : null;

  // Filter relevant SMC/S&R tools so NO two zones vertically overlap
  const tools = overlay.chartTools;
  const placedZoneYs: number[] = [];
  if (hasRetestZoneCoords) {
    placedZoneYs.push(retestMidY);
  }
  const isZoneClear = (y: number) => {
    if (y < 14 || y > plotH - 14) return false;
    if (placedZoneYs.some((py) => Math.abs(py - y) < 26)) return false;
    placedZoneYs.push(y);
    return true;
  };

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
    72,
    plotH - 22
  );

  const stepLabel =
    progress < 0.25
      ? isWaitRetest
        ? "Step 1/4 · Mapping Order Block & Retest Zone..."
        : "Step 1/4 · Mapping Order Block & Key Zones..."
      : progress < 0.5
        ? "Step 2/4 · Framing Risk/Reward & Scenario Envelope..."
        : progress < 0.88
          ? "Step 3/4 · Drawing Scenario Path & Invalidation Branch..."
          : progress < 0.99
            ? "Step 4/4 · Placing Liquidity Targets & Break-Even Milestone..."
            : null;

  const tp1Tag = shortBasisTag(overlay.executionPlan?.target1Basis);
  const tp2Tag = shortBasisTag(overlay.executionPlan?.target2Basis);

  return (
    <>
      {/* Collapsible On-Chart Entry Confirmation Checklist (Top-Left, clear of OHLC & path) */}
      {progress >= 0.7 && (
        <div className="pointer-events-auto absolute left-3 top-14 z-20 max-w-[265px] rounded-lg border border-subtle/90 bg-surface/92 text-[10px] shadow-lg backdrop-blur-sm">
          <button
            type="button"
            onClick={() => setChecklistOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left font-bold text-ink"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
              <span className="truncate">{entryConfirm.label}</span>
            </span>
            <span className="shrink-0 text-[9px] font-semibold text-ink-muted">
              {checklistOpen ? "Hide" : "Show"}
            </span>
          </button>
          {checklistOpen && (
            <ul className="space-y-1 border-t border-subtle/70 px-2.5 py-1.5 text-[10px] leading-snug text-ink-secondary">
              {entryConfirm.checklist.slice(0, 3).map((stepText, idx) => {
                const done =
                  idx === 0
                    ? isBreakFirst
                      ? confirmClosed
                      : retestTouched
                    : idx === 1
                      ? isBreakFirst
                        ? retestTouched
                        : confirmClosed
                      : !liveSlHit && barsSincePrediction > 0;
                return (
                  <li key={idx} className="flex items-start gap-1.5">
                    <span
                      className={`mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full text-[8px] font-extrabold ${
                        done
                          ? "bg-emerald-500/20 text-emerald-400"
                          : "bg-amber-500/15 text-amber-400"
                      }`}
                    >
                      {done ? "✓" : idx + 1}
                    </span>
                    <span className={done ? "text-ink" : ""}>{stepText}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {stepLabel && (
        <div className="pointer-events-none absolute bottom-10 left-3 z-30 inline-flex items-center gap-2 rounded-full border border-brand/50 bg-surface/95 px-3 py-1 text-[11px] font-semibold text-brand-text shadow-lg backdrop-blur-sm">
          <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
          <span>{stepLabel}</span>
        </div>
      )}
      {!stepLabel && (liveStatus || (overlay.compareMode && actualPathD)) && (
        <div className="pointer-events-none absolute bottom-10 left-3 z-30 flex flex-wrap items-center gap-3 rounded-full border border-subtle bg-surface/95 px-3 py-1 text-[11px] font-semibold text-ink shadow-lg backdrop-blur-sm">
          {liveStatus && (
            <span className={`inline-flex items-center gap-1.5 ${liveStatus.textCls}`}>
              <span className={`h-2 w-2 rounded-full ${liveStatus.dotCls}`} />
              <span>{liveStatus.text}</span>
            </span>
          )}
          {actualPathD && (
            <>
              <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                <span
                  className="inline-block h-0.5 w-3.5 border-t-2 border-dashed"
                  style={{ borderColor: pathColor }}
                />
                <span>Scenario</span>
              </span>
              <span className="inline-flex items-center gap-1.5 text-sky-400">
                <span className="inline-block h-0.5 w-3.5 border-t-[3px] border-dotted border-sky-400" />
                <span>Actual</span>
              </span>
            </>
          )}
        </div>
      )}

      <svg
        width={plotW}
        height={plotH}
        className="pointer-events-none absolute left-0 top-0 z-[18] overflow-hidden"
      >
        <defs>
          <filter id="ai-glow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.2" result="blur" />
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

        {/* ─── STEP 1: Relevant SMC, S&R & Real Entry/Retest Zone ─── */}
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
                  fillOpacity={0.13}
                  stroke={col}
                  strokeWidth={1.1}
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
                  fillOpacity={0.12}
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
                  strokeWidth={1.2}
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

          {/* Active Diagonal Trendline (when detected from recent swing highs/lows) */}
          {trendlineCoords && (
            <g>
              <line
                x1={trendlineCoords.x1}
                y1={trendlineCoords.y1}
                x2={trendlineCoords.bx}
                y2={trendlineCoords.by}
                stroke="#a78bfa"
                strokeWidth={1.6}
                strokeDasharray="5 3"
              />
              <circle
                cx={trendlineCoords.x1}
                cy={trendlineCoords.y1}
                r={3}
                fill="#a78bfa"
              />
              <circle
                cx={trendlineCoords.x2}
                cy={trendlineCoords.y2}
                r={3}
                fill="#a78bfa"
              />
              <rect
                x={trendlineCoords.x2 + 4}
                y={trendlineCoords.y2 - 16}
                width={66}
                height={14}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.88}
                stroke="#a78bfa"
                strokeWidth={0.8}
              />
              <text
                x={trendlineCoords.x2 + 9}
                y={trendlineCoords.y2 - 6}
                fontSize={8.5}
                fontWeight={700}
                fill="#c4b5fd"
              >
                Trendline
              </text>
            </g>
          )}

          {/* Confirmation Candle Close Trigger Line (pill merged cleanly on Step 2 node to avoid overlap) */}
          {confirmLineY !== null && (
            <line
              x1={startX}
              y1={Number(confirmLineY)}
              x2={Math.min(boxEndX, step2X + barSpacing * 2.5)}
              y2={Number(confirmLineY)}
              stroke="#38bdf8"
              strokeWidth={1.2}
              strokeDasharray="3 3"
              strokeOpacity={0.85}
            />
          )}

          {/* Dedicated Amber Retest Zone Band (label merged cleanly on Step 1 node to prevent text collision) */}
          {hasRetestZoneCoords && overlay.entryZone && (
            <g>
              {(() => {
                const rzY = Math.min(Number(retestZoneTopY), Number(retestZoneBotY));
                const rzH = Math.max(
                  10,
                  Math.abs(Number(retestZoneBotY) - Number(retestZoneTopY))
                );
                const rzW = Math.max(36, retestX - startX + barSpacing * 2.5);
                return (
                  <rect
                    x={startX}
                    y={rzY}
                    width={rzW * stage1Tools}
                    height={rzH}
                    fill="#f59e0b"
                    fillOpacity={0.22}
                    stroke="#fbbf24"
                    strokeWidth={1.3}
                    strokeDasharray="4 2"
                    rx={3}
                  />
                );
              })()}
            </g>
          )}
        </g>

        {/* ─── STEP 2: Risk / Reward Position Zones + Scenario Uncertainty Cone ─── */}
        {stage2Box > 0 && (
          <g opacity={stage2Box}>
            {slY !== null && (
              <rect
                x={startX}
                y={Math.min(Number(entryY), Number(slY))}
                width={boxWidth * stage2Box}
                height={Math.max(4, Math.abs(Number(slY) - Number(entryY)))}
                fill="#f43f5e"
                fillOpacity={0.13}
                stroke="#f43f5e"
                strokeOpacity={0.45}
                strokeWidth={1.1}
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
                fillOpacity={0.12}
                stroke="#10b981"
                strokeOpacity={0.5}
                strokeWidth={1.1}
                rx={3}
              />
            )}

            {/* Translucent scenario probability cone */}
            {conePolygon && (
              <polygon
                points={conePolygon}
                fill={pathColor}
                fillOpacity={0.09}
              />
            )}
          </g>
        )}

        {/* ─── STEP 3: Smooth Curved Scenario Path + Invalidation Branch ─── */}
        {stage3Path > 0 && totalPathLen > 0 && (
          <g>
            {/* Subtle Dashed Invalidation Branch toward Stop-Loss */}
            {invalidationBranchD && stage3Path >= 0.45 && (
              <g opacity={Math.min(0.75, (stage3Path - 0.45) * 2)}>
                <path
                  d={invalidationBranchD}
                  fill="none"
                  stroke="#f43f5e"
                  strokeWidth={1.6}
                  strokeDasharray="4 4"
                  strokeLinecap="round"
                />
                {slY !== null && (
                  <text
                    x={invalX + 4}
                    y={Number(slY) + (isLong ? 11 : -5)}
                    fontSize={8.5}
                    fontWeight={700}
                    fill="#fb7185"
                  >
                    Invalidation
                  </text>
                )}
              </g>
            )}

            {barsSincePrediction > 0 && stage3Path >= 0.99 ? (
              <>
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

                {Number(xLast) < boxEndX && (
                  <g clipPath="url(#ai-clip-future)">
                    <path
                      d={pathD}
                      fill="none"
                      stroke={glowColor}
                      strokeOpacity={0.32}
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
                <path
                  d={pathD}
                  fill="none"
                  stroke={glowColor}
                  strokeOpacity={0.32}
                  strokeWidth={7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={strokePathLen}
                  strokeDashoffset={strokePathLen * (1 - stage3Path)}
                  filter="url(#ai-glow)"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke={pathColor}
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={strokePathLen}
                  strokeDashoffset={strokePathLen * (1 - stage3Path)}
                  markerEnd={
                    stage3Path >= 0.96 ? "url(#ai-arrow-head)" : undefined
                  }
                />
              </>
            )}

            {/* Animated Pen Tip */}
            {stage3Path < 0.99 && (
              <circle
                cx={tipX}
                cy={tipY}
                r={5.2}
                fill="#fde047"
                stroke="#0b0f17"
                strokeWidth={1.5}
                filter="url(#ai-glow)"
              />
            )}

            {/* Live / Compare Actual Price Path (Bold Dotted Sky-Blue Trail) */}
            {actualPathD && (
              <g>
                <path
                  d={actualPathD}
                  fill="none"
                  stroke="#0b0f17"
                  strokeOpacity={0.65}
                  strokeWidth={5.5}
                  strokeDasharray="1 7.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={actualPathD}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth={3.6}
                  strokeDasharray="1 7.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {actualEndPoint && (
                  <circle
                    cx={actualEndPoint[0]}
                    cy={actualEndPoint[1]}
                    r={4.8}
                    fill="#38bdf8"
                    stroke="#0b0f17"
                    strokeWidth={1.6}
                    filter="url(#ai-glow)"
                  />
                )}
              </g>
            )}

            {/* Origin Entry Node */}
            <circle
              cx={startX}
              cy={Number(entryY)}
              r={4.5}
              fill="#f5a623"
              stroke="#0b0f17"
              strokeWidth={1.8}
            />

            {/* Numbered Entry Confirmation Waypoint 1 (Merged dynamic-width pill, zero overlap) */}
            {stage3Path >= 0.22 &&
              (() => {
                const text1 =
                  !isBreakFirst && hasRetestZoneCoords && overlay.entryZone
                    ? `1. Retest $${fmtPrice(overlay.entryZone.low)}–$${fmtPrice(overlay.entryZone.high)}`
                    : `${step1Label} $${fmtPrice(
                        isBreakFirst
                          ? entryConfirm.confirmationPrice
                          : entryConfirm.retestLevel
                      )}`;
                const w1 = Math.max(76, Math.round(text1.length * 5.2 + 14));
                const boxX1 = Math.max(
                  8,
                  Math.min(labelColX - w1 - 6, step1Point[0] - w1 / 2)
                );
                const boxY1 = step1Point[1] + (isLong ? 11 : -26);
                return (
                  <g>
                    <circle
                      cx={step1Point[0]}
                      cy={step1Point[1]}
                      r={6.5}
                      fill="#f59e0b"
                      stroke="#0b0f17"
                      strokeWidth={1.6}
                    />
                    <text
                      x={step1Point[0]}
                      y={step1Point[1] + 3}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={900}
                      fill="#0b0f17"
                    >
                      1
                    </text>
                    <rect
                      x={boxX1}
                      y={boxY1}
                      width={w1}
                      height={15}
                      rx={3}
                      fill="#0b0f17"
                      fillOpacity={0.92}
                      stroke="#f59e0b"
                      strokeWidth={0.85}
                    />
                    <text
                      x={boxX1 + w1 / 2}
                      y={boxY1 + 10.5}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={800}
                      fill="#fbbf24"
                    >
                      {text1}
                    </text>
                  </g>
                );
              })()}

            {/* Numbered Entry Confirmation Waypoint 2 (Merged dynamic-width pill, zero overlap) */}
            {stage3Path >= 0.42 &&
              (() => {
                const text2 = isBreakFirst
                  ? `2. Retest $${fmtPrice(entryConfirm.retestLevel)}`
                  : `2. Confirm ${isLong ? ">" : "<"} $${fmtPrice(entryConfirm.confirmationPrice)}`;
                const w2 = Math.max(84, Math.round(text2.length * 5.2 + 14));
                const boxX2 = Math.max(
                  8,
                  Math.min(labelColX - w2 - 6, step2Point[0] - w2 / 2)
                );
                const boxY2 = step2Point[1] + (isLong ? -25 : 11);
                return (
                  <g>
                    <circle
                      cx={step2Point[0]}
                      cy={step2Point[1]}
                      r={6.5}
                      fill="#38bdf8"
                      stroke="#0b0f17"
                      strokeWidth={1.6}
                    />
                    <text
                      x={step2Point[0]}
                      y={step2Point[1] + 3}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={900}
                      fill="#0b0f17"
                    >
                      2
                    </text>
                    <rect
                      x={boxX2}
                      y={boxY2}
                      width={w2}
                      height={15}
                      rx={3}
                      fill="#0b0f17"
                      fillOpacity={0.92}
                      stroke="#38bdf8"
                      strokeWidth={0.85}
                    />
                    <text
                      x={boxX2 + w2 / 2}
                      y={boxY2 + 10.5}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={800}
                      fill="#7dd3fc"
                    >
                      {text2}
                    </text>
                  </g>
                );
              })()}

            {/* TP1 Milestone Node + 50% Scale-Out / Break-Even Pill */}
            {tp1Y !== null && stage3Path >= 0.65 && (
              <g>
                <circle
                  cx={tp1X}
                  cy={Number(tp1Y)}
                  r={4.8}
                  fill="#22c55e"
                  stroke="#0b0f17"
                  strokeWidth={1.8}
                />
                {overlay.executionPlan?.moveStopToBreakEvenAtTp1 && (
                  <g
                    transform={`translate(${Math.min(labelColX - 102, tp1X - 46)}, ${
                      Number(tp1Y) + (isLong ? -22 : 12)
                    })`}
                  >
                    <rect
                      x={0}
                      y={0}
                      width={96}
                      height={15}
                      rx={3}
                      fill="#064e3b"
                      fillOpacity={0.92}
                      stroke="#34d399"
                      strokeWidth={0.8}
                    />
                    <text
                      x={6}
                      y={10.5}
                      fontSize={8.5}
                      fontWeight={800}
                      fill="#a7f3d0"
                    >
                      50% Out · SL→BE
                    </text>
                  </g>
                )}
              </g>
            )}
          </g>
        )}

        {/* ─── STEP 4: Non-Overlapping Crisp Target Callout Badges ─── */}
        {stage4Badges > 0 && (
          <g opacity={stage4Badges}>
            {/* ENTRY Callout (matches the exact orange entry line price) */}
            {(() => {
              const y = resolvedYs.get("entry") ?? Number(entryY);
              const entryLabel = `ENTRY $${fmtPrice(overlay.entry)}`;
              const ew = Math.max(114, Math.round(entryLabel.length * 6.2 + 16));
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
                      width={ew}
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
                      {entryLabel}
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
                        width={122}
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

            {/* TP1 Callout with Liquidity Basis Tag */}
            {tp1 &&
              tp1Y !== null &&
              (() => {
                const y = resolvedYs.get("tp1") ?? Number(tp1Y);
                const text = `TP1 $${fmtPrice(tp1.price)} (${tp1.risk_reward}R${tp1Tag ? ` · ${tp1Tag}` : ""})`;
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
                        width={148}
                        height={18}
                        rx={4}
                        fill="#059669"
                        stroke="#34d399"
                        strokeWidth={0.8}
                      />
                      <text
                        x={6}
                        y={3.5}
                        fontSize={9.5}
                        fontWeight={800}
                        fill="#ffffff"
                      >
                        {text}
                      </text>
                    </g>
                  </g>
                );
              })()}

            {/* TP2 Callout with Liquidity Basis Tag */}
            {tp2 &&
              tp2Y !== null &&
              (() => {
                const y = resolvedYs.get("tp2") ?? Number(tp2Y);
                const text = `TP2 $${fmtPrice(tp2.price)} (${tp2.risk_reward}R${tp2Tag ? ` · ${tp2Tag}` : ""})`;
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
                        width={148}
                        height={18}
                        rx={4}
                        fill="#10b981"
                        stroke="#bbf7d0"
                        strokeWidth={0.9}
                      />
                      <text
                        x={6}
                        y={3.5}
                        fontSize={9.5}
                        fontWeight={800}
                        fill="#052e16"
                      >
                        {text}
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
