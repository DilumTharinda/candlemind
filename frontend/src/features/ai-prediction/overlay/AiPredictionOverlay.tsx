import type {
  IChartApi,
  ISeriesApi,
  Logical,
  SeriesType,
  UTCTimestamp,
} from "lightweight-charts";
import { memo, useEffect, useMemo, useState } from "react";

import { fmtPrice } from "../../../lib/format";
import {
  evaluateLiveEntryConfirmation,
  type ConfirmationRuleStatus,
} from "../entryConfirmationEvaluator";

import {
  findPredictionAnchorIndex,
  resolveEffectiveTargets,
  type PredictionOverlayData,
} from "../../../components/Chart/predictionOverlayUtils";


import {
  buildSmoothBezierPath,
  resolveLabelCollisions,
  shortBasisTag,
  timeframeHours,
} from "./helpers";

export type { PredictionOverlayData };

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

/** Resolve vertical collisions so callout badges never overlap each other */

export const AiPredictionOverlay = memo(function AiPredictionOverlay({
  overlay,
  chart,
  series,
  candles,
  candleCount,
  chartWidth,
  chartHeight,
}: Props) {
  const [progress, setProgress] = useState(0);
  const [checklistOpen, setChecklistOpen] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );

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

  // Memoize confirmation evaluation ABOVE early return (Rules of Hooks) so pan/zoom frames stay 60fps
  const anchorIdxMemo = useMemo(
    () => findPredictionAnchorIndex(candles, overlay.createdAt),
    [candles, overlay.createdAt]
  );
  const entryConfirmMemo = useMemo(() => {
    const isLongMemo = overlay.direction === "long";
    const riskApproxMemo =
      overlay.stopLoss !== null
        ? Math.abs(overlay.entry - overlay.stopLoss)
        : overlay.entry * 0.015;
    const nearestSupportMemo = (overlay.chartTools?.supportResistance ?? []).find(
      (z) => (isLongMemo ? z.type === "support" : z.type === "resistance")
    )?.price;
    const fallbackRetestMemo = overlay.entryZone
      ? (overlay.entryZone.low + overlay.entryZone.high) / 2
      : nearestSupportMemo ??
        (isLongMemo ? overlay.entry - riskApproxMemo * 0.25 : overlay.entry + riskApproxMemo * 0.25);
    const fallbackConfirmMemo = isLongMemo
      ? overlay.entry + riskApproxMemo * 0.22
      : Math.max(0.000001, overlay.entry - riskApproxMemo * 0.22);
    return (
      overlay.executionPlan?.entryConfirmation ?? {
        setupStyle: "support_retest" as const,
        label: isLongMemo
          ? "Support / Zone Retest & Confirm"
          : "Resistance / Zone Retest & Confirm",
        retestLevel: fallbackRetestMemo,
        confirmationPrice: fallbackConfirmMemo,
        trendline: null,
        checklist: isLongMemo
          ? [
              `Retest & hold Support / Zone near $${fmtPrice(fallbackRetestMemo)}`,
              `Bullish candle close above $${fmtPrice(fallbackConfirmMemo)}`,
              `Stop-Loss intact below $${fmtPrice(overlay.stopLoss ?? overlay.entry)}`,
            ]
          : [
              `Retest & reject Resistance / Zone near $${fmtPrice(fallbackRetestMemo)}`,
              `Bearish candle close below $${fmtPrice(fallbackConfirmMemo)}`,
              `Stop-Loss intact above $${fmtPrice(overlay.stopLoss ?? overlay.entry)}`,
            ],
      }
    );
  }, [overlay]);

  const liveConfirmReportMemo = useMemo(
    () =>
      evaluateLiveEntryConfirmation({
        overlay,
        candles,
        anchorIndex: anchorIdxMemo,
        retestLevel: entryConfirmMemo.retestLevel,
        confirmationPrice: entryConfirmMemo.confirmationPrice,
      }),
    [
      overlay,
      candles,
      anchorIdxMemo,
      entryConfirmMemo.retestLevel,
      entryConfirmMemo.confirmationPrice,
    ]
  );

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

  // Reuse memoized anchor index, entryConfirm & liveConfirmReport for 60fps pan/zoom
  const anchorIdx = anchorIdxMemo;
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
  // Defensively clamp visual retest zone strictly inside SL so even legacy records never invert Retest vs SL
  const clampedRetestZone = overlay.entryZone
    ? (() => {
        if (overlay.stopLoss === null) {
          return { low: overlay.entryZone.low, high: overlay.entryZone.high };
        }
        const buf = Math.abs(overlay.entry - overlay.stopLoss) * 0.06;
        if (isLong) {
          const low = Math.max(overlay.entryZone.low, overlay.stopLoss + buf);
          const high = Math.max(overlay.entryZone.high, low);
          return { low, high };
        }
        const high = Math.min(overlay.entryZone.high, overlay.stopLoss - buf);
        const low = Math.min(overlay.entryZone.low, high);
        return { low, high };
      })()
    : null;
  const retestZoneTopY = clampedRetestZone
    ? series.priceToCoordinate(clampedRetestZone.high)
    : null;
  const retestZoneBotY = clampedRetestZone
    ? series.priceToCoordinate(clampedRetestZone.low)
    : null;
  const hasRetestZoneCoords =
    isWaitRetest && retestZoneTopY !== null && retestZoneBotY !== null;

  const entryConfirm = entryConfirmMemo;

  const isBreakFirst =
    entryConfirm.setupStyle === "break_and_retest" ||
    entryConfirm.setupStyle === "trendline_break";
  const isDirectContinuation =
    entryConfirm.setupStyle === "momentum_continuation" ||
    entryConfirm.setupStyle === "squeeze_breakout" ||
    entryConfirm.setupStyle === "liquidity_sweep_reversal" ||
    entryConfirm.setupStyle === "mean_reversion_fade";

  const step1BarOffset = Math.max(2, Math.round(horizonBars * 0.16));
  const step2BarOffset = Math.max(5, Math.round(horizonBars * 0.32));
  const tp1BarOffset = Math.max(9, Math.round(horizonBars * 0.66));
  const tp2BarOffset = Math.max(14, horizonBars);

  const liveConfirmReport = liveConfirmReportMemo;

  // Single canonical post-confirmation trade entry price (never duplicate with pre-confirm price)
  const effectiveEntryPrice =
    liveConfirmReport.overallState === "confirmed" &&
    liveConfirmReport.confirmedEntryPrice !== null
      ? liveConfirmReport.confirmedEntryPrice
      : entryConfirm.postConfirmationEntryPrice ??
        (isBreakFirst
          ? entryConfirm.retestLevel
          : entryConfirm.confirmationPrice) ??
        overlay.entry;
  const tradeEntryCoord = series.priceToCoordinate(effectiveEntryPrice);
  const tradeEntryY =
    tradeEntryCoord !== null ? Number(tradeEntryCoord) : Number(entryY);

  // Origin dot stays at the anchor candle close (pre-entry market reference)
  const anchorClosePrice = candles[anchorIdx]?.close ?? overlay.entry;
  const originCoord = series.priceToCoordinate(anchorClosePrice);
  const originY =
    originCoord !== null ? Number(originCoord) : Number(entryY);

  // Recalculate true Risk/Reward from the single post-confirmation entry point
  const effectiveRiskAbs =
    overlay.stopLoss !== null
      ? Math.max(1e-9, Math.abs(effectiveEntryPrice - overlay.stopLoss))
      : 0;
  const calcEffectiveRR = (targetPrice: number, fallbackRR: number): number => {
    if (effectiveRiskAbs <= 0) return fallbackRR;
    const reward = isLong
      ? targetPrice - effectiveEntryPrice
      : effectiveEntryPrice - targetPrice;
    if (reward <= 0) return 0;
    return Number((reward / effectiveRiskAbs).toFixed(2));
  };

  // Resolve optional historical Step-1 anchor when confirmation started BEFORE analysis time
  const preStep = entryConfirm.preConfirmedStep ?? null;
  let histStep1Point: [number, number] | null = null;
  if (preStep && typeof preStep.time === "number") {
    const hxCoord = ts.timeToCoordinate(preStep.time as UTCTimestamp);
    let hx: number | null = hxCoord !== null ? Number(hxCoord) : null;
    if (hx === null) {
      const hIdx = candles.findIndex((c) => c.time >= preStep.time);
      if (hIdx >= 0 && hIdx <= anchorIdx) hx = logicalToX(hIdx);
    }
    const hPrice =
      typeof preStep.price === "number" && Number.isFinite(preStep.price)
        ? preStep.price
        : isBreakFirst
          ? entryConfirm.confirmationPrice
          : entryConfirm.retestLevel;
    const hyCoord = series.priceToCoordinate(hPrice);
    if (hx !== null && hyCoord !== null && hx <= startX + 2) {
      histStep1Point = [hx, Number(hyCoord)];
    }
  }
  const hasHistoricalStep1 = histStep1Point !== null;

  const retestX = logicalToX(anchorIdx + step1BarOffset);
  const distToStep2 = Math.abs(anchorClosePrice - effectiveEntryPrice);
  const step2X = hasHistoricalStep1
    ? effectiveRiskAbs > 0 && distToStep2 <= effectiveRiskAbs * 0.25
      ? logicalToX(anchorIdx + 2)
      : logicalToX(anchorIdx + Math.max(4, Math.round(step2BarOffset * 0.65)))
    : logicalToX(anchorIdx + step2BarOffset);
  const tp1X = logicalToX(anchorIdx + tp1BarOffset);
  const tp2X = logicalToX(anchorIdx + tp2BarOffset);
  const invalX = logicalToX(anchorIdx + Math.max(5, Math.round(horizonBars * 0.36)));
  const boxEndX = tp2 ? tp2X : tp1X;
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
      : tradeEntryY;
  const confirmY =
    confirmLineY !== null
      ? Number(confirmLineY)
      : tradeEntryY + (isLong ? -14 : 14);

  // Stage animation curves
  const stage1Tools = Math.min(1, progress / 0.25);
  const stage2Box = Math.max(0, Math.min(1, (progress - 0.22) / 0.28));
  const stage3Path = Math.max(0, Math.min(1, (progress - 0.45) / 0.43));
  const stage4Badges = Math.max(0, Math.min(1, (progress - 0.78) / 0.22));

  // Build structural confirmation scenario waypoints:
  // - If Step 1 already happened historically, plot (1) on that historical candle and project Now -> (2) -> TP1 -> TP2!
  // - Otherwise keep future Now -> 1 -> 2 -> TP1 -> TP2 unchanged.
  const step1Point: [number, number] = histStep1Point
    ? histStep1Point
    : isBreakFirst
      ? [retestX, confirmY]
      : [retestX, retestMidY];
  const step2Point: [number, number] = [step2X, tradeEntryY];
  const step1Label = isBreakFirst ? "1. Break" : "1. Retest";

  const historicalBridgeD = histStep1Point
    ? buildSmoothBezierPath([histStep1Point, [startX, originY]])
    : null;

  // Anchor the red/green R:R position box horizontally at Step 2 (actual entry after confirmation)
  const rrBoxStartX = step2Point[0];
  const rrBoxWidth = Math.max(28, boxEndX - rrBoxStartX);

  const pathPoints: Array<[number, number]> = [[startX, originY]];
  if (tp1Y !== null) {
    if (!isDirectContinuation && !hasHistoricalStep1) {
      pathPoints.push(step1Point);
    }
    pathPoints.push(step2Point);
    pathPoints.push([tp1X, Number(tp1Y)]);
    if (tp2Y !== null) {
      const postTp1X = logicalToX(
        anchorIdx + Math.round((tp1BarOffset + tp2BarOffset) / 2)
      );
      const postTp1Y =
        Number(tp1Y) + (tradeEntryY - Number(tp1Y)) * 0.14;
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

  // Anchor probability cone & invalidation branch cleanly to the actual entry/pivot point
  const branchOrigin: [number, number] =
    !isBreakFirst && !isDirectContinuation && hasRetestZoneCoords
      ? [retestX, retestMidY]
      : step2Point;
  const invalEndX = Math.max(
    invalX,
    branchOrigin[0] + Math.max(28, rrBoxWidth * 0.42)
  );

  // Subtle translucent scenario uncertainty cone fanning from origin toward TP1/TP2
  let conePolygon: string | null = null;
  if (tp1Y !== null) {
    const endX = tp2Y !== null ? tp2X : tp1X;
    const endY = tp2Y !== null ? Number(tp2Y) : Number(tp1Y);
    const halfSpread = Math.max(
      14,
      Math.min(48, Math.abs(endY - Number(entryY)) * 0.24)
    );
    conePolygon = `${branchOrigin[0].toFixed(1)},${branchOrigin[1].toFixed(1)} ${endX.toFixed(1)},${(endY - halfSpread).toFixed(1)} ${endX.toFixed(1)},${(endY + halfSpread).toFixed(1)}`;
  }

  // Clear dashed Invalidation scenario branch curving from Entry/Pivot to Stop-Loss
  const invalidationBranchD =
    slY !== null
      ? buildSmoothBezierPath([
          branchOrigin,
          [invalEndX, Number(slY)],
        ])
      : null;

  // Live actual-vs-predicted tracking (always computed when barsSincePrediction >= 1)
  const actualPathPoints: Array<[number, number]> = [];
  let retestTouched = false;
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

  // Live Scenario Tracking HUD badge state — strictly unified with liveConfirmReport
  const liveStatus: { text: string; dotCls: string; textCls: string } | null =
    barsSincePrediction >= 1
      ? liveConfirmReport.overallState === "invalidated"
        ? {
            text:
              liveConfirmReport.headlineBadge === "MISSED MOVE"
                ? "Missed Move · No Entry Taken"
                : liveConfirmReport.headlineBadge === "EXPIRED"
                  ? "Confirmation Window Expired"
                  : "Invalidated · SL Reached Before Entry",
            dotCls: "bg-rose-500",
            textCls: "text-rose-400",
          }
        : liveConfirmReport.overallState === "confirmed" && liveTp2Hit
          ? {
              text: `Confirmed · TP2 Reached (${tp2 ? `+${tp2.risk_reward}R` : "Target Hit"})`,
              dotCls: "bg-emerald-400",
              textCls: "text-emerald-400",
            }
          : liveConfirmReport.overallState === "confirmed" && liveTp1Hit
            ? {
                text: overlay.executionPlan?.moveStopToBreakEvenAtTp1
                  ? `Confirmed · TP1 Hit · SL → Break-Even`
                  : `Confirmed · TP1 Reached (${tp1 ? `+${tp1.risk_reward}R` : "Target Hit"})`,
                dotCls: "bg-emerald-400",
                textCls: "text-emerald-400",
              }
            : liveSlHit && liveConfirmReport.overallState === "confirmed"
              ? {
                  text: "Confirmed · Stop-Loss Reached (-1.0R)",
                  dotCls: "bg-rose-500",
                  textCls: "text-rose-400",
                }
              : liveConfirmReport.stagnationWarning
                ? {
                    text: `Stalling · Absorption Risk (${liveConfirmReport.barsSinceConfirm ?? 10}b)`,
                    dotCls: "bg-amber-400",
                    textCls: "text-amber-300",
                  }
                : liveConfirmReport.overextendedPullbackWait
                  ? {
                      text: `Wait Pullback (${liveConfirmReport.realizedRr1 ?? "low"}R left)`,
                      dotCls: "bg-amber-400",
                      textCls: "text-amber-300",
                    }
                  : isWaitRetest && !retestTouched && overlay.entryZone && liveConfirmReport.overallState !== "confirmed"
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

  // Filter relevant SMC/S&R tools so NO two zones vertically overlap,
  // NO zone floats in empty space far from the trade, and NO zone covers the bottom volume histogram.
  const tools = overlay.chartTools;
  const volumeFloorY = plotH * 0.84;

  // Price relevance band around the active trade (prevents stale ancient zones from floating far below/above)
  const tradeRefPrices = [
    effectiveEntryPrice,
    overlay.stopLoss ?? effectiveEntryPrice,
    tp1?.price ?? effectiveEntryPrice,
    tp2?.price ?? effectiveEntryPrice,
  ];
  const tradeMinP = Math.min(...tradeRefPrices);
  const tradeMaxP = Math.max(...tradeRefPrices);
  const tradeSpan = Math.max(effectiveRiskAbs, effectiveEntryPrice * 0.01);
  const isPriceRelevant = (midPrice: number) =>
    midPrice >= tradeMinP - tradeSpan * 2.2 &&
    midPrice <= tradeMaxP + tradeSpan * 2.2;

  // Anchor OB/FVG left edge strictly to the exact candle where it formed (ICT/SMC standard)
  const resolveOriginX = (originTime?: number): number | null => {
    if (typeof originTime === "number" && Number.isFinite(originTime)) {
      const exactX = ts.timeToCoordinate(originTime as UTCTimestamp);
      if (exactX !== null) {
        return Math.max(8, Math.min(extendedToolEndX - 18, Number(exactX)));
      }
      // If candle timestamp is older than the leftmost visible candle, clamp to left edge
      const firstVisibleTime = candles[0]?.time;
      if (firstVisibleTime !== undefined && originTime <= firstVisibleTime) {
        return 8;
      }
      // Match nearest candle index if exact timestamp isn't on the time scale
      const nearIdx = candles.findIndex((c) => c.time >= originTime);
      if (nearIdx >= 0) {
        return Math.max(8, Math.min(extendedToolEndX - 18, logicalToX(nearIdx)));
      }
    }
    return toolStartX;
  };

  // Unified vertical clearance tracker — guarantees ZERO crashing labels or stacked zones
  const occupiedYs: number[] = [tradeEntryY];
  if (slY !== null) occupiedYs.push(Number(slY));
  if (tp1Y !== null) occupiedYs.push(Number(tp1Y));
  if (tp2Y !== null) occupiedYs.push(Number(tp2Y));
  if (hasRetestZoneCoords && Number.isFinite(retestMidY)) occupiedYs.push(retestMidY);

  const claimLevel = (y: number, minGap = 28): boolean => {
    if (!Number.isFinite(y)) return false;
    if (y < 20 || y > volumeFloorY - 8) return false;
    if (occupiedYs.some((oy) => Math.abs(oy - y) < minGap)) return false;
    occupiedYs.push(y);
    return true;
  };

  // ── DYNAMIC DRAWING TOOL PRIORITY (Follows AI playbook selectedDrawingTools order) ──
  const preferredTools =
    tools?.selectedDrawingTools && tools.selectedDrawingTools.length > 0
      ? tools.selectedDrawingTools
      : (entryConfirm.selectedDrawingTools ?? []);
  const toolRank = (key: string, defaultRank: number): number => {
    const idx = preferredTools.indexOf(key);
    return idx >= 0 ? idx : 100 + defaultRank;
  };

  // ── PRIMARY ZONES (Strict max 2 total across OB / Supply-Demand / FVG / Fib OTE) ──
  let zonesClaimed = 0;
  const basisLower = (overlay.entryZone?.basis ?? "").toLowerCase();

  type ObItem = NonNullable<typeof tools>["orderBlocks"][number] & {
    x: number;
    w: number;
    y: number;
    h: number;
  };
  type SdItem = NonNullable<NonNullable<typeof tools>["supplyDemandZones"]>[number] & {
    x: number;
    w: number;
    y: number;
    h: number;
  };
  type FvgItem = NonNullable<typeof tools>["fairValueGaps"][number] & {
    x: number;
    w: number;
    y: number;
    h: number;
  };
  type FibOteItem = NonNullable<NonNullable<typeof tools>["fibonacci"]> & {
    y: number;
    h: number;
  };

  let visibleOB: ObItem[] = [];
  let visibleSD: SdItem[] = [];
  let visibleFVG: FvgItem[] = [];
  let visibleFibOte: FibOteItem | null = null;

  const candidateOB = (tools?.orderBlocks ?? [])
    .filter((ob) => {
      if (ob.mitigated) return false;
      if (isLong ? ob.type !== "bullish" : ob.type !== "bearish") return false;
      return isPriceRelevant((ob.top + ob.bottom) / 2);
    })
    .sort(
      (a, b) =>
        Math.abs((a.top + a.bottom) / 2 - effectiveEntryPrice) -
        Math.abs((b.top + b.bottom) / 2 - effectiveEntryPrice)
    )[0];

  const candidateSD = (tools?.supplyDemandZones ?? [])
    .filter((z) => {
      const aligned = (isLong && z.type === "demand") || (!isLong && z.type === "supply");
      return aligned && isPriceRelevant((z.top + z.bottom) / 2);
    })
    .sort((a, b) => {
      if (a.fresh !== b.fresh) return a.fresh ? -1 : 1;
      return (
        Math.abs((a.top + a.bottom) / 2 - effectiveEntryPrice) -
        Math.abs((b.top + b.bottom) / 2 - effectiveEntryPrice)
      );
    })[0];

  const zoneOrder = ["order_block", "supply_demand", "fvg", "fib_ote"]
    .map((key, idx) => ({ key, rank: toolRank(key, idx) }))
    .sort((a, b) => a.rank - b.rank);

  for (const { key } of zoneOrder) {
    if (zonesClaimed >= 2) break;
    if (key === "order_block") {
      if (visibleSD.length > 0 || !candidateOB) continue;
      const yTop = series.priceToCoordinate(candidateOB.top);
      const yBot = series.priceToCoordinate(candidateOB.bottom);
      if (yTop === null || yBot === null) continue;
      const y = Math.min(Number(yTop), Number(yBot));
      const h = Math.max(8, Math.abs(Number(yBot) - Number(yTop)));
      if (y + h > volumeFloorY || !claimLevel(y + h / 2, 32)) continue;
      zonesClaimed += 1;
      const x = resolveOriginX(candidateOB.time) ?? toolStartX;
      const w = Math.max(24, extendedToolEndX - x);
      visibleOB = [{ ...candidateOB, x, w, y, h }];
    } else if (key === "supply_demand") {
      if (visibleOB.length > 0 || !candidateSD) continue;
      const yTop = series.priceToCoordinate(candidateSD.top);
      const yBot = series.priceToCoordinate(candidateSD.bottom);
      if (yTop === null || yBot === null) continue;
      const y = Math.min(Number(yTop), Number(yBot));
      const h = Math.max(8, Math.abs(Number(yBot) - Number(yTop)));
      if (y + h > volumeFloorY || !claimLevel(y + h / 2, 32)) continue;
      zonesClaimed += 1;
      const x = resolveOriginX(candidateSD.time) ?? toolStartX;
      const w = Math.max(26, extendedToolEndX - x);
      visibleSD = [{ ...candidateSD, x, w, y, h }];
    } else if (key === "fvg") {
      const fvg = (tools?.fairValueGaps ?? [])
        .filter((f) => {
          if (f.filled) return false;
          if (isLong ? f.type !== "bullish" : f.type !== "bearish") return false;
          return isPriceRelevant((f.top + f.bottom) / 2);
        })
        .sort(
          (a, b) =>
            Math.abs((a.top + a.bottom) / 2 - effectiveEntryPrice) -
            Math.abs((b.top + b.bottom) / 2 - effectiveEntryPrice)
        )[0];
      if (!fvg) continue;
      const yTop = series.priceToCoordinate(fvg.top);
      const yBot = series.priceToCoordinate(fvg.bottom);
      if (yTop === null || yBot === null) continue;
      const y = Math.min(Number(yTop), Number(yBot));
      const h = Math.max(6, Math.abs(Number(yBot) - Number(yTop)));
      if (y + h > volumeFloorY || !claimLevel(y + h / 2, 32)) continue;
      zonesClaimed += 1;
      const x = resolveOriginX(fvg.time) ?? toolStartX;
      const w = Math.max(24, extendedToolEndX - x);
      visibleFVG = [{ ...fvg, x, w, y, h }];
    } else if (key === "fib_ote") {
      const fib = tools?.fibonacci;
      if (!fib) continue;
      const relevant =
        fib.inGoldenPocket ||
        basisLower.includes("ote") ||
        basisLower.includes("fib") ||
        preferredTools.includes("fib_ote");
      if (!relevant) continue;
      const yTop = series.priceToCoordinate(fib.oteTop);
      const yBot = series.priceToCoordinate(fib.oteBottom);
      if (yTop === null || yBot === null) continue;
      const y = Math.min(Number(yTop), Number(yBot));
      const h = Math.max(8, Math.abs(Number(yBot) - Number(yTop)));
      if (!claimLevel(y + h / 2, 34)) continue;
      zonesClaimed += 1;
      visibleFibOte = { ...fib, y, h };
    }
  }

  // ── SECONDARY REFERENCE LINES (Strict max 2 total in playbook priority order, >=28px clear) ──
  let linesClaimed = 0;
  const MAX_REF_LINES = 2;

  type LiqPoolItem = NonNullable<NonNullable<typeof tools>["liquidityPools"]>[number] & { y: number };
  type StructEvItem = NonNullable<NonNullable<typeof tools>["structureEvent"]> & { y: number };
  type SupertrendItem = NonNullable<NonNullable<typeof tools>["supertrend"]> & { y: number };
  type PocItem = { price: number; y: number };
  type SweepItem = NonNullable<NonNullable<typeof tools>["liquiditySweep"]> & { y: number };
  type SrItem = NonNullable<typeof tools>["supportResistance"][number] & { y: number };
  type PivotItem = { label: string; price: number; y: number };
  type FibExtItem = { ratio: number; price: number; y: number };

  let visibleLiquidityPool: LiqPoolItem | null = null;
  let visibleStructure: StructEvItem | null = null;
  let visibleSupertrend: SupertrendItem | null = null;
  let visiblePoc: PocItem | null = null;
  let visibleSweep: SweepItem | null = null;
  let visibleSR: SrItem[] = [];
  let visiblePivot: PivotItem | null = null;
  let visibleFibExts: FibExtItem[] = [];

  const lineOrder = [
    "liquidity_pool",
    "structure_event",
    "supertrend",
    "vpvr_poc",
    "liquidity_sweep",
    "support_resistance",
    "pivot",
    "fib_extensions",
  ]
    .map((key, idx) => ({ key, rank: toolRank(key, idx) }))
    .sort((a, b) => a.rank - b.rank);

  for (const { key } of lineOrder) {
    if (linesClaimed >= MAX_REF_LINES) break;
    if (key === "liquidity_pool") {
      const pools = tools?.liquidityPools ?? [];
      const targetSide = isLong ? "buy_side" : "sell_side";
      const pool =
        pools.find(
          (p) =>
            p.side === targetSide &&
            (isLong ? p.price > effectiveEntryPrice : p.price < effectiveEntryPrice)
        ) ?? null;
      if (!pool) continue;
      const y = series.priceToCoordinate(pool.price);
      if (y === null || !claimLevel(Number(y), 28)) continue;
      linesClaimed += 1;
      visibleLiquidityPool = { ...pool, y: Number(y) };
    } else if (key === "structure_event") {
      const ev = tools?.structureEvent;
      if (!ev) continue;
      const aligned = (isLong && ev.bias === "bullish") || (!isLong && ev.bias === "bearish");
      if (!aligned) continue;
      const y = series.priceToCoordinate(ev.level);
      if (y === null || !claimLevel(Number(y), 28)) continue;
      linesClaimed += 1;
      visibleStructure = { ...ev, y: Number(y) };
    } else if (key === "supertrend") {
      const st = tools?.supertrend;
      if (!st) continue;
      const aligned = (isLong && st.direction === "bullish") || (!isLong && st.direction === "bearish");
      if (!aligned) continue;
      const y = series.priceToCoordinate(st.value);
      if (y === null || !claimLevel(Number(y), 28)) continue;
      linesClaimed += 1;
      visibleSupertrend = { ...st, y: Number(y) };
    } else if (key === "vpvr_poc") {
      const poc = tools?.vpvrPoc;
      if (poc === null || poc === undefined) continue;
      const y = series.priceToCoordinate(poc);
      if (y === null || !claimLevel(Number(y), 28)) continue;
      linesClaimed += 1;
      visiblePoc = { price: poc, y: Number(y) };
    } else if (key === "liquidity_sweep") {
      const sw = tools?.liquiditySweep;
      if (!sw) continue;
      const y = series.priceToCoordinate(sw.wickExtreme);
      if (y === null || !claimLevel(Number(y), 28)) continue;
      linesClaimed += 1;
      visibleSweep = { ...sw, y: Number(y) };
    } else if (key === "support_resistance") {
      const sr = (tools?.supportResistance ?? []).find((s) =>
        isLong ? s.type === "support" : s.type === "resistance"
      );
      if (!sr) continue;
      const y = series.priceToCoordinate(sr.price);
      if (y === null || !claimLevel(Number(y), 28)) continue;
      linesClaimed += 1;
      visibleSR = [{ ...sr, y: Number(y) }];
    } else if (key === "pivot") {
      const pv = tools?.pivots;
      if (!pv) continue;
      const label = isLong ? "Pivot R1" : "Pivot S1";
      const price = isLong ? pv.r1 : pv.s1;
      const y = series.priceToCoordinate(price);
      if (y === null || !claimLevel(Number(y), 28)) continue;
      linesClaimed += 1;
      visiblePivot = { label, price, y: Number(y) };
    } else if (key === "fib_extensions") {
      for (const f of tools?.fibExtensions ?? []) {
        if (f.ratio !== 1.272 && f.ratio !== 1.618) continue;
        if (isLong ? f.price <= effectiveEntryPrice : f.price >= effectiveEntryPrice) continue;
        const y = series.priceToCoordinate(f.price);
        if (y === null || !claimLevel(Number(y), 28)) continue;
        linesClaimed += 1;
        visibleFibExts = [{ ratio: f.ratio, price: f.price, y: Number(y) }];
        break;
      }
    }
  }

  const visibleEquilibrium = (() => {
    if (linesClaimed >= MAX_REF_LINES || visibleFibOte || visibleOB.length > 0) return null;
    const dr = tools?.dealingRange;
    if (!dr || !basisLower.includes("dealing")) return null;
    const y = series.priceToCoordinate(dr.equilibrium);
    if (y === null || !claimLevel(Number(y), 28)) return null;
    linesClaimed += 1;
    return { ...dr, y: Number(y) };
  })();

  // ── BACKGROUND CONTEXT (Ultra-subtle, never crashes labels) ──
  const visibleRegChannel = (() => {
    const rc = tools?.regressionChannel;
    if (!rc || Math.abs(rc.r) < 0.62) return null;
    const x1 = ts.timeToCoordinate(rc.startTime as UTCTimestamp);
    const x2 = ts.timeToCoordinate(rc.endTime as UTCTimestamp);
    const ym1 = series.priceToCoordinate(rc.midStart);
    const ym2 = series.priceToCoordinate(rc.midEnd);
    const yu1 = series.priceToCoordinate(rc.upperStart);
    const yu2 = series.priceToCoordinate(rc.upperEnd);
    const yl1 = series.priceToCoordinate(rc.lowerStart);
    const yl2 = series.priceToCoordinate(rc.lowerEnd);
    if (
      x1 === null || x2 === null ||
      ym1 === null || ym2 === null ||
      yu1 === null || yu2 === null ||
      yl1 === null || yl2 === null
    ) return null;
    const showLabel = occupiedYs.every((oy) => Math.abs(oy - (Number(yu1) - 10)) >= 24);
    return {
      x1: Number(x1), x2: Number(x2),
      ym1: Number(ym1), ym2: Number(ym2),
      yu1: Number(yu1), yu2: Number(yu2),
      yl1: Number(yl1), yl2: Number(yl2),
      r: rc.r,
      showLabel,
    };
  })();

  // Linked Swing Wave Polyline — ONLY render when a strong chart pattern (>=70%) is confirmed
  const visibleSwingWave = (() => {
    if (!tools?.chartPattern || tools.chartPattern.confidence < 70) return null;
    const sw = tools?.swingWave;
    if (!sw || sw.length < 3) return null;
    const pts = sw
      .map((pt) => {
        const x = ts.timeToCoordinate(pt.time as UTCTimestamp);
        const y = series.priceToCoordinate(pt.price);
        if (x === null || y === null) return null;
        return { x: Number(x), y: Number(y), label: pt.label };
      })
      .filter((p): p is { x: number; y: number; label: string } => p !== null);
    return pts.length >= 3 ? pts : null;
  })();

  // Concise legend of active drawing tools rendered for this specific prediction
  const activeToolTags: string[] = [];
  if (trendlineCoords) {
    activeToolTags.push(isLong ? "Resistance Trendline" : "Support Trendline");
  }
  if (visibleStructure) {
    activeToolTags.push(
      `${visibleStructure.bias === "bullish" ? "Bullish" : "Bearish"} ${visibleStructure.type}`
    );
  }
  if (visibleOB.length > 0) {
    activeToolTags.push(isLong ? "Bullish OB" : "Bearish OB");
  }
  if (visibleFVG.length > 0) {
    activeToolTags.push(isLong ? "Bullish FVG" : "Bearish FVG");
  }
  for (const sd of visibleSD) {
    activeToolTags.push(
      `${sd.fresh ? "Fresh " : ""}${sd.type === "demand" ? "Demand" : "Supply"} (${sd.pattern})`
    );
  }
  if (visibleFibOte) {
    activeToolTags.push("Fib OTE 61.8–78.6%");
  }
  if (visibleSR.length > 0) {
    activeToolTags.push(isLong ? "Key Support" : "Key Resistance");
  }
  if (visibleLiquidityPool) {
    activeToolTags.push(`${visibleLiquidityPool.label} Liquidity`);
  }
  if (visibleSweep) {
    activeToolTags.push(visibleSweep.side === "sell_side" ? "SSL Sweep" : "BSL Sweep");
  }
  if (visibleEquilibrium) {
    activeToolTags.push("50% Equilibrium");
  }
  if (tools?.chartPattern) {
    activeToolTags.push(
      `${tools.chartPattern.name} (${tools.chartPattern.confidence}%)`
    );
  }
  if (visibleRegChannel) {
    activeToolTags.push(`Reg Channel (R=${visibleRegChannel.r.toFixed(2)})`);
  }
  if (visibleFibExts.length > 0) {
    activeToolTags.push("Fib Extensions");
  }
  if (visiblePoc) {
    activeToolTags.push("VPVR POC");
  }
  if (visibleSupertrend) {
    activeToolTags.push(`Supertrend ${visibleSupertrend.direction}`);
  }
  if (visiblePivot) {
    activeToolTags.push(visiblePivot.label);
  }
  if (visibleSwingWave) {
    activeToolTags.push("Swing Wave");
  }
  if (tools?.parabolicSar) {
    activeToolTags.push(`SAR ${tools.parabolicSar.direction}`);
  }
  // Dedicated playbook indicator chips (never hidden by drawing tool tag truncation)
  const selectedIndicatorChips = (
    tools?.selectedIndicators && tools.selectedIndicators.length > 0
      ? tools.selectedIndicators
      : (entryConfirm.selectedIndicators ?? [])
  ).slice(0, 4);
  // Ensure legend still lists key confirmed tools even when visually pruned to prevent clutter
  if (tools?.activeIndicatorsUsed) {
    for (const ind of tools.activeIndicatorsUsed.slice(0, 6)) {
      if (!activeToolTags.some((t) => t.toLowerCase().includes(ind.split(" ")[0].toLowerCase()))) {
        activeToolTags.push(ind);
      }
    }
  }

  // Resolve vertical collisions for ENTRY / SL / TP1 / TP2 callout pills
  const badgeCandidates: Array<{ id: string; y: number }> = [
    { id: "entry", y: tradeEntryY },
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

  const renderStatusIcon = (status: ConfirmationRuleStatus) => {
    if (status === "passed") {
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-0.5 shrink-0 text-emerald-400"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    }
    if (status === "failed") {
      return (
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-0.5 shrink-0 text-rose-400"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="m15 9-6 6" />
          <path d="m9 9 6 6" />
        </svg>
      );
    }
    return (
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="mt-0.5 shrink-0 text-amber-400"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="10" />
        <polyline points="12 6 12 12 16 14" />
      </svg>
    );
  };

  const readinessTone =
    liveConfirmReport.overallState === "confirmed"
      ? {
          border: "border-emerald-500/45",
          badge: "bg-emerald-500/15 text-emerald-400 border-emerald-500/35",
          bar: "bg-emerald-400",
          iconCls: "text-emerald-400",
        }
      : liveConfirmReport.overallState === "invalidated"
        ? {
            border: "border-rose-500/45",
            badge: "bg-rose-500/15 text-rose-400 border-rose-500/35",
            bar: "bg-rose-400",
            iconCls: "text-rose-400",
          }
        : liveConfirmReport.overallState === "watching_close"
          ? {
              border: "border-sky-500/45",
              badge: "bg-sky-500/15 text-sky-400 border-sky-500/35",
              bar: "bg-sky-400",
              iconCls: "text-sky-400",
            }
          : {
              border: "border-subtle/90",
              badge: "bg-amber-500/15 text-amber-400 border-amber-500/35",
              bar: "bg-amber-400",
              iconCls: "text-amber-400",
            };

  return (
    <>
      {/* Modern Collapsible Live 5-Point Entry Confirmation Checklist */}
      {!overlay.hideConfirmationHud && progress >= 0.7 && (
        <div
          className={`pointer-events-auto absolute left-2 top-14 z-20 max-h-[62%] w-[272px] max-w-[calc(100%-16px)] overflow-y-auto rounded-xl border sm:left-3 sm:max-h-none sm:w-[286px] sm:max-w-[calc(100%-24px)] sm:overflow-hidden ${readinessTone.border} bg-surface/95 text-[10px] shadow-xl backdrop-blur-md`}
        >
          <button
            type="button"
            onClick={() => setChecklistOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left transition hover:bg-surface-muted/40"
          >
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`shrink-0 ${readinessTone.iconCls}`}
                aria-hidden="true"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
                <path d="m9 12 2 2 4-4" />
              </svg>
              <span className="truncate font-bold text-ink">
                {entryConfirm.label}
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5">
              <span
                className={`rounded-md border px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-tight ${readinessTone.badge}`}
              >
                {liveConfirmReport.headlineBadge}
              </span>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`text-ink-muted transition-transform ${checklistOpen ? "rotate-180" : ""}`}
                aria-hidden="true"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </span>
          </button>

          {/* Readiness Progress Bar */}
          <div className="h-[2px] w-full bg-surface-muted/80">
            <div
              className={`h-full transition-all duration-300 ${readinessTone.bar}`}
              style={{
                width: `${Math.round((liveConfirmReport.passedCount / liveConfirmReport.totalCount) * 100)}%`,
              }}
            />
          </div>

          {checklistOpen && (
            <ul className="divide-y divide-subtle/50 px-3 py-1">
              {liveConfirmReport.checks.map((check) => (
                <li
                  key={check.id}
                  className="flex items-start justify-between gap-2 py-1.5"
                >
                  <div className="flex min-w-0 items-start gap-2">
                    {renderStatusIcon(check.status)}
                    <div className="min-w-0">
                      <p
                        className={`truncate font-semibold leading-tight ${
                          check.status === "passed"
                            ? "text-ink"
                            : check.status === "failed"
                              ? "text-rose-400"
                              : "text-ink-secondary"
                        }`}
                      >
                        {check.label}
                      </p>
                      <p className="mt-0.5 leading-snug text-[9.5px] text-ink-muted">
                        {check.detail}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold ${
                      check.status === "passed"
                        ? "bg-emerald-500/12 text-emerald-400"
                        : check.status === "failed"
                          ? "bg-rose-500/12 text-rose-400"
                          : "bg-surface-muted/80 text-ink-muted"
                    }`}
                  >
                    {check.metric}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {/* Explicit Post-Confirmation Trade Entry Point Strip */}
          {checklistOpen && (
            <div
              className={`border-t px-3 py-2 ${
                liveConfirmReport.overallState === "confirmed"
                  ? "border-emerald-500/30 bg-emerald-500/10"
                  : liveConfirmReport.overallState === "invalidated"
                    ? "border-rose-500/30 bg-rose-500/10"
                    : "border-subtle/70 bg-surface-muted/45"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-wider text-ink-muted">
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className={readinessTone.iconCls}
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <circle cx="12" cy="12" r="3" />
                  </svg>
                  {liveConfirmReport.overallState === "confirmed"
                    ? "Confirmed Entry"
                    : liveConfirmReport.overallState === "invalidated"
                      ? "Entry Cancelled"
                      : "Entry After Confirm"}
                </span>
                <span
                  className={`font-mono text-[11px] font-extrabold ${
                    liveConfirmReport.overallState === "confirmed"
                      ? "text-emerald-400"
                      : liveConfirmReport.overallState === "invalidated"
                        ? "text-rose-400 line-through"
                        : "text-brand-text"
                  }`}
                >
                  {liveConfirmReport.overallState === "confirmed" &&
                  liveConfirmReport.confirmedEntryPrice !== null
                    ? `$${fmtPrice(liveConfirmReport.confirmedEntryPrice)}`
                    : liveConfirmReport.isBreakFirst
                      ? `$${fmtPrice(liveConfirmReport.plannedEntryPrice)}`
                      : `${isLong ? "≥" : "≤"} $${fmtPrice(liveConfirmReport.plannedEntryPrice)}`}
                </span>
              </div>
              <p className="mt-1 text-[9.5px] leading-snug text-ink-secondary">
                {liveConfirmReport.entryInstruction}
              </p>
              {liveConfirmReport.stagnationWarning && (
                <p className="mt-1.5 rounded border border-amber-500/35 bg-amber-500/12 px-2 py-1 text-[9px] font-medium leading-snug text-amber-300">
                  ⚠ {liveConfirmReport.stagnationWarning}
                </p>
              )}
              {(activeToolTags.length > 0 || selectedIndicatorChips.length > 0) && (
                <div className="mt-1.5 space-y-1 border-t border-subtle/50 pt-1.5">
                  {activeToolTags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="mr-0.5 font-mono text-[8px] font-bold uppercase tracking-wide text-ink-muted">
                        Tools
                      </span>
                      {activeToolTags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="rounded border border-subtle/70 bg-surface/80 px-1.5 py-0.5 text-[8.5px] font-medium text-ink-secondary"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  {selectedIndicatorChips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="mr-0.5 font-mono text-[8px] font-bold uppercase tracking-wide text-brand-text/80">
                        Ind
                      </span>
                      {selectedIndicatorChips.map((ind) => (
                        <span
                          key={ind}
                          className="rounded border border-brand/30 bg-brand/10 px-1.5 py-0.5 text-[8.5px] font-semibold text-brand-text"
                        >
                          {ind}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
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
        <div className="pointer-events-none absolute bottom-10 left-2 z-30 flex max-w-[calc(100%-120px)] flex-wrap items-center gap-2 rounded-full border border-subtle bg-surface/95 px-2.5 py-1 text-[10px] font-semibold text-ink shadow-lg backdrop-blur-sm sm:left-3 sm:max-w-none sm:gap-3 sm:px-3 sm:text-[11px]">
          {liveStatus && (
            <span className={`inline-flex min-w-0 items-center gap-1.5 ${liveStatus.textCls}`}>
              <span className={`h-2 w-2 shrink-0 rounded-full ${liveStatus.dotCls}`} />
              <span className="truncate">{liveStatus.text}</span>
            </span>
          )}
          {actualPathD && (
            <>
              <span className="hidden items-center gap-1.5 text-ink-secondary sm:inline-flex">
                <span
                  className="inline-block h-0.5 w-3.5 border-t-2 border-dashed"
                  style={{ borderColor: pathColor }}
                />
                <span>Scenario</span>
              </span>
              <span className="hidden items-center gap-1.5 text-sky-400 sm:inline-flex">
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
            const label = `${ob.type === "bullish" ? "Bullish OB" : "Bearish OB"} $${fmtPrice(ob.bottom)}–$${fmtPrice(ob.top)}`;
            const lw = Math.max(110, Math.round(label.length * 5.2 + 12));
            return (
              <g key={`ob-${idx}`}>
                <rect
                  x={ob.x}
                  y={ob.y}
                  width={ob.w * stage1Tools}
                  height={ob.h}
                  fill={col}
                  fillOpacity={0.14}
                  stroke={col}
                  strokeWidth={1.1}
                  strokeDasharray="4 2"
                  rx={2}
                />
                <rect
                  x={ob.x + 4}
                  y={ob.y - 16}
                  width={lw}
                  height={15}
                  rx={3}
                  fill="#0b0f17"
                  fillOpacity={0.88}
                  stroke={col}
                  strokeWidth={0.8}
                />
                <text
                  x={ob.x + 9}
                  y={ob.y - 5.5}
                  fontSize={8.5}
                  fontWeight={700}
                  fill={col}
                >
                  {label}
                </text>
              </g>
            );
          })}

          {visibleFVG.map((fvg, idx) => {
            const col = fvg.type === "bullish" ? "#38bdf8" : "#f59e0b";
            const label = `${fvg.type === "bullish" ? "Bullish FVG" : "Bearish FVG"} $${fmtPrice(fvg.bottom)}–$${fmtPrice(fvg.top)}`;
            const lw = Math.max(112, Math.round(label.length * 5.2 + 12));
            return (
              <g key={`fvg-${idx}`}>
                <rect
                  x={fvg.x}
                  y={fvg.y}
                  width={fvg.w * stage1Tools}
                  height={fvg.h}
                  fill={col}
                  fillOpacity={0.13}
                  stroke={col}
                  strokeWidth={1}
                  strokeDasharray="2 3"
                  rx={2}
                />
                <rect
                  x={fvg.x + 4}
                  y={fvg.y - 16}
                  width={lw}
                  height={15}
                  rx={3}
                  fill="#0b0f17"
                  fillOpacity={0.88}
                  stroke={col}
                  strokeWidth={0.8}
                />
                <text
                  x={fvg.x + 9}
                  y={fvg.y - 5.5}
                  fontSize={8.5}
                  fontWeight={700}
                  fill={col}
                >
                  {label}
                </text>
              </g>
            );
          })}

          {visibleSD.map((sd, idx) => {
            const isDemand = sd.type === "demand";
            const col = isDemand ? "#14b8a6" : "#fb7185";
            const label = `${sd.fresh ? "Fresh " : ""}${isDemand ? "Demand" : "Supply"} (${sd.pattern}) $${fmtPrice(sd.bottom)}–$${fmtPrice(sd.top)}`;
            const lw = Math.max(134, Math.round(label.length * 5.2 + 12));
            return (
              <g key={`sd-${idx}`}>
                <rect
                  x={sd.x}
                  y={sd.y}
                  width={sd.w * stage1Tools}
                  height={sd.h}
                  fill={col}
                  fillOpacity={0.14}
                  stroke={col}
                  strokeWidth={1.15}
                  rx={2}
                />
                <rect
                  x={sd.x + 4}
                  y={sd.y - 16}
                  width={lw}
                  height={15}
                  rx={3}
                  fill="#0b0f17"
                  fillOpacity={0.9}
                  stroke={col}
                  strokeWidth={0.8}
                />
                <text
                  x={sd.x + 9}
                  y={sd.y - 5.5}
                  fontSize={8.5}
                  fontWeight={700}
                  fill={col}
                >
                  {label}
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
                width={108}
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
                {isLong ? "Resistance Trendline" : "Support Trendline"}
              </text>
            </g>
          )}

          {/* Fibonacci OTE Golden Pocket (61.8%–78.6%) when active */}
          {visibleFibOte && (
            <g>
              <rect
                x={toolStartX}
                y={visibleFibOte.y}
                width={toolWidth * stage1Tools}
                height={visibleFibOte.h}
                fill="#818cf8"
                fillOpacity={0.11}
                stroke="#818cf8"
                strokeWidth={1}
                strokeDasharray="3 3"
                rx={2}
              />
              <rect
                x={toolStartX + 4}
                y={visibleFibOte.y - 15}
                width={118}
                height={14}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.88}
                stroke="#818cf8"
                strokeWidth={0.8}
              />
              <text
                x={toolStartX + 9}
                y={visibleFibOte.y - 5}
                fontSize={8.5}
                fontWeight={700}
                fill="#a5b4fc"
              >
                Fib OTE 61.8%–78.6%
              </text>
            </g>
          )}

          {/* Market Structure Event Line (BOS / CHoCH) */}
          {visibleStructure && (
            <g>
              <line
                x1={toolStartX}
                y1={visibleStructure.y}
                x2={toolStartX + toolWidth * stage1Tools}
                y2={visibleStructure.y}
                stroke="#22d3ee"
                strokeWidth={1.2}
                strokeDasharray="6 3"
              />
              <rect
                x={toolStartX + 4}
                y={visibleStructure.y - 15}
                width={116}
                height={14}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.88}
                stroke="#22d3ee"
                strokeWidth={0.8}
              />
              <text
                x={toolStartX + 9}
                y={visibleStructure.y - 5}
                fontSize={8.5}
                fontWeight={700}
                fill="#67e8f9"
              >
                {visibleStructure.bias === "bullish" ? "Bullish" : "Bearish"}{" "}
                {visibleStructure.type} ${fmtPrice(visibleStructure.level)}
              </text>
            </g>
          )}

          {/* Target Liquidity Pool Line (PWH / PDH / EQH / EQL / PDL / PWL) */}
          {visibleLiquidityPool && (
            <g>
              <line
                x1={toolStartX}
                y1={visibleLiquidityPool.y}
                x2={boxEndX}
                y2={visibleLiquidityPool.y}
                stroke="#2dd4bf"
                strokeWidth={1.1}
                strokeDasharray="2 4"
                strokeOpacity={0.7}
              />
              <rect
                x={toolStartX + 4}
                y={visibleLiquidityPool.y - 15}
                width={132}
                height={14}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.86}
                stroke="#2dd4bf"
                strokeWidth={0.75}
              />
              <text
                x={toolStartX + 9}
                y={visibleLiquidityPool.y - 5}
                fontSize={8.5}
                fontWeight={700}
                fill="#5eead4"
              >
                {visibleLiquidityPool.label} Liquidity $
                {fmtPrice(visibleLiquidityPool.price)}
              </text>
            </g>
          )}

          {/* Liquidity Sweep Marker (SSL / BSL Stop-Hunt Wick) */}
          {visibleSweep && (
            <g>
              <line
                x1={toolStartX}
                y1={visibleSweep.y}
                x2={startX}
                y2={visibleSweep.y}
                stroke="#fb923c"
                strokeWidth={1.1}
                strokeDasharray="2 3"
              />
              <rect
                x={toolStartX + 4}
                y={visibleSweep.y + 3}
                width={106}
                height={14}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.88}
                stroke="#fb923c"
                strokeWidth={0.75}
              />
              <text
                x={toolStartX + 9}
                y={visibleSweep.y + 13}
                fontSize={8.5}
                fontWeight={700}
                fill="#fdba74"
              >
                {visibleSweep.side === "sell_side" ? "SSL Sweep" : "BSL Sweep"} $
                {fmtPrice(visibleSweep.wickExtreme)}
              </text>
            </g>
          )}

          {/* 50% Dealing Range Equilibrium (only when no OB/Fib dominates) */}
          {visibleEquilibrium && (
            <g>
              <line
                x1={toolStartX}
                y1={visibleEquilibrium.y}
                x2={toolStartX + toolWidth * stage1Tools}
                y2={visibleEquilibrium.y}
                stroke="#94a3b8"
                strokeWidth={1}
                strokeDasharray="4 4"
                strokeOpacity={0.65}
              />
              <rect
                x={toolStartX + 4}
                y={visibleEquilibrium.y - 15}
                width={108}
                height={14}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.85}
                stroke="#94a3b8"
                strokeWidth={0.75}
              />
              <text
                x={toolStartX + 9}
                y={visibleEquilibrium.y - 5}
                fontSize={8.5}
                fontWeight={700}
                fill="#cbd5e1"
              >
                50% EQ ${fmtPrice(visibleEquilibrium.equilibrium)}
              </text>
            </g>
          )}

          {/* Linked OLS Linear Regression Channel (subtle background context) */}
          {visibleRegChannel && (
            <g opacity={0.7}>
              <polygon
                points={`${visibleRegChannel.x1},${visibleRegChannel.yu1} ${visibleRegChannel.x2},${visibleRegChannel.yu2} ${visibleRegChannel.x2},${visibleRegChannel.ym2} ${visibleRegChannel.x1},${visibleRegChannel.ym1}`}
                fill="#2962ff"
                fillOpacity={0.04}
              />
              <polygon
                points={`${visibleRegChannel.x1},${visibleRegChannel.ym1} ${visibleRegChannel.x2},${visibleRegChannel.ym2} ${visibleRegChannel.x2},${visibleRegChannel.yl2} ${visibleRegChannel.x1},${visibleRegChannel.yl1}`}
                fill="#f23645"
                fillOpacity={0.04}
              />
              <line x1={visibleRegChannel.x1} y1={visibleRegChannel.yu1} x2={visibleRegChannel.x2} y2={visibleRegChannel.yu2} stroke="#2962ff" strokeWidth={0.9} strokeOpacity={0.4} />
              <line x1={visibleRegChannel.x1} y1={visibleRegChannel.ym1} x2={visibleRegChannel.x2} y2={visibleRegChannel.ym2} stroke="#94a3b8" strokeWidth={0.9} strokeDasharray="4 4" strokeOpacity={0.4} />
              <line x1={visibleRegChannel.x1} y1={visibleRegChannel.yl1} x2={visibleRegChannel.x2} y2={visibleRegChannel.yl2} stroke="#f23645" strokeWidth={0.9} strokeOpacity={0.4} />
              {visibleRegChannel.showLabel && (
                <>
                  <rect x={visibleRegChannel.x1 + 4} y={visibleRegChannel.yu1 - 15} width={104} height={14} rx={3} fill="#0b0f17" fillOpacity={0.85} stroke="#2962ff" strokeWidth={0.7} />
                  <text x={visibleRegChannel.x1 + 9} y={visibleRegChannel.yu1 - 5} fontSize={8} fontWeight={700} fill="#93c5fd">
                    Reg Ch (R={visibleRegChannel.r.toFixed(2)})
                  </text>
                </>
              )}
            </g>
          )}

          {/* Linked Swing Wave (Elliott / Harmonic Pivots) */}
          {visibleSwingWave && (
            <g opacity={0.8}>
              <polyline
                points={visibleSwingWave.map((p) => `${p.x},${p.y}`).join(" ")}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={1.1}
                strokeDasharray="3 3"
                strokeOpacity={0.7}
              />
              {visibleSwingWave.map((p, idx) => {
                const tooCloseToWaypoint =
                  Math.hypot(p.x - step1Point[0], p.y - step1Point[1]) < 16 ||
                  Math.hypot(p.x - step2Point[0], p.y - step2Point[1]) < 16;
                return (
                  <g key={`sw-${idx}`}>
                    <circle cx={p.x} cy={p.y} r={2.5} fill="#38bdf8" />
                    {!tooCloseToWaypoint && (
                      <>
                        <circle cx={p.x} cy={p.y - 11} r={7} fill="#0b0f17" fillOpacity={0.9} stroke="#38bdf8" strokeWidth={0.8} />
                        <text x={p.x} y={p.y - 8} textAnchor="middle" fontSize={7.5} fontWeight={700} fill="#7dd3fc">
                          {p.label}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}
              {tools?.chartPattern &&
                tools.chartPattern.confidence >= 65 &&
                (() => {
                  const lastSw = visibleSwingWave[visibleSwingWave.length - 1];
                  const hitsWaypoint = (cy: number) =>
                    (Math.abs(lastSw.x - step1Point[0]) < 96 &&
                      Math.abs(cy - step1Point[1]) < 36) ||
                    (Math.abs(lastSw.x - step2Point[0]) < 96 &&
                      Math.abs(cy - step2Point[1]) < 36);
                  const belowY = lastSw.y + 8;
                  const aboveY = lastSw.y - 34;
                  const badgeY = !hitsWaypoint(belowY + 7)
                    ? belowY
                    : !hitsWaypoint(aboveY + 7) &&
                        aboveY > 18 &&
                        (slY === null || Math.abs(aboveY - Number(slY)) > 20)
                      ? aboveY
                      : null;
                  if (badgeY === null) return null;
                  return (
                    <g>
                      <rect
                        x={lastSw.x - 54}
                        y={badgeY}
                        width={108}
                        height={14}
                        rx={3}
                        fill="#0b0f17"
                        fillOpacity={0.9}
                        stroke="#38bdf8"
                        strokeWidth={0.75}
                      />
                      <text
                        x={lastSw.x}
                        y={badgeY + 10}
                        textAnchor="middle"
                        fontSize={8}
                        fontWeight={700}
                        fill="#7dd3fc"
                      >
                        {tools.chartPattern.name}
                      </text>
                    </g>
                  );
                })()}
            </g>
          )}

          {/* Linked Volume Profile POC */}
          {visiblePoc && (
            <g opacity={0.8}>
              <line
                x1={toolStartX}
                y1={visiblePoc.y}
                x2={toolStartX + toolWidth * stage1Tools}
                y2={visiblePoc.y}
                stroke="#a855f7"
                strokeWidth={1.1}
                strokeDasharray="5 3"
                strokeOpacity={0.7}
              />
              <rect x={toolStartX + 4} y={visiblePoc.y - 14} width={96} height={13} rx={3} fill="#0b0f17" fillOpacity={0.88} stroke="#a855f7" strokeWidth={0.75} />
              <text x={toolStartX + 9} y={visiblePoc.y - 4.5} fontSize={8} fontWeight={700} fill="#d8b4fe">
                POC ${fmtPrice(visiblePoc.price)}
              </text>
            </g>
          )}

          {/* Linked Supertrend Stop Line */}
          {visibleSupertrend && (
            <g opacity={0.85}>
              <line
                x1={Math.max(toolStartX, startX - barSpacing * 10)}
                y1={visibleSupertrend.y}
                x2={Math.min(boxEndX, startX + barSpacing * 6)}
                y2={visibleSupertrend.y}
                stroke={visibleSupertrend.direction === "bullish" ? "#10b981" : "#f43f5e"}
                strokeWidth={1.3}
                strokeDasharray="4 2"
              />
              <rect
                x={Math.max(toolStartX + 4, startX - barSpacing * 10)}
                y={visibleSupertrend.y + 3}
                width={106}
                height={13}
                rx={3}
                fill="#0b0f17"
                fillOpacity={0.88}
                stroke={visibleSupertrend.direction === "bullish" ? "#10b981" : "#f43f5e"}
                strokeWidth={0.75}
              />
              <text
                x={Math.max(toolStartX + 9, startX - barSpacing * 10 + 5)}
                y={visibleSupertrend.y + 12.5}
                fontSize={8}
                fontWeight={700}
                fill={visibleSupertrend.direction === "bullish" ? "#6ee7b7" : "#fda4af"}
              >
                Supertrend ${fmtPrice(visibleSupertrend.value)}
              </text>
            </g>
          )}

          {/* Linked Key Pivot Point (R1 / S1) */}
          {visiblePivot && (
            <g opacity={0.75}>
              <line
                x1={toolStartX}
                y1={visiblePivot.y}
                x2={toolStartX + toolWidth * stage1Tools}
                y2={visiblePivot.y}
                stroke="#f59e0b"
                strokeWidth={0.95}
                strokeDasharray="2 4"
                strokeOpacity={0.65}
              />
              <text
                x={toolStartX + 6}
                y={visiblePivot.y - 3.5}
                fontSize={8}
                fontWeight={700}
                fill="#fbbf24"
              >
                {visiblePivot.label} ${fmtPrice(visiblePivot.price)}
              </text>
            </g>
          )}

          {/* Linked Fibonacci Extension Target Rays (1.272 / 1.618) */}
          {visibleFibExts.map((fx) => (
            <g key={`fext-${fx.ratio}`} opacity={0.75}>
              <line
                x1={startX}
                y1={fx.y}
                x2={boxEndX}
                y2={fx.y}
                stroke={fx.ratio === 1.618 ? "#9c27b0" : "#2962ff"}
                strokeWidth={0.95}
                strokeDasharray="3 3"
              />
              <text
                x={startX + 4}
                y={fx.y - 3.5}
                fontSize={8}
                fontWeight={700}
                fill={fx.ratio === 1.618 ? "#d8b4fe" : "#93c5fd"}
              >
                Fib {fx.ratio} (${fmtPrice(fx.price)})
              </text>
            </g>
          ))}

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

          {/* Dedicated Amber Retest Zone Band (only on support/resistance retest playbooks) */}
          {!isBreakFirst && !isDirectContinuation && hasRetestZoneCoords && overlay.entryZone && (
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

        {/* ─── STEP 2: Risk / Reward Position Zones (Anchored to Single Post-Confirmation Entry) ─── */}
        {stage2Box > 0 && (
          <g opacity={stage2Box}>
            {slY !== null && (
              <rect
                x={rrBoxStartX}
                y={Math.min(tradeEntryY, Number(slY))}
                width={rrBoxWidth * stage2Box}
                height={Math.max(4, Math.abs(Number(slY) - tradeEntryY))}
                fill="#f43f5e"
                fillOpacity={0.14}
                stroke="#f43f5e"
                strokeOpacity={0.5}
                strokeWidth={1.1}
                rx={3}
              />
            )}

            {(tp2Y ?? tp1Y) !== null && (
              <rect
                x={rrBoxStartX}
                y={Math.min(tradeEntryY, Number(tp2Y ?? tp1Y))}
                width={rrBoxWidth * stage2Box}
                height={Math.max(
                  4,
                  Math.abs(Number(tp2Y ?? tp1Y) - tradeEntryY)
                )}
                fill="#10b981"
                fillOpacity={0.13}
                stroke="#10b981"
                strokeOpacity={0.52}
                strokeWidth={1.1}
                rx={3}
              />
            )}

            {/* Single horizontal Entry divider line spanning the R:R box */}
            <line
              x1={rrBoxStartX}
              y1={tradeEntryY}
              x2={rrBoxStartX + rrBoxWidth * stage2Box}
              y2={tradeEntryY}
              stroke={
                liveConfirmReport.overallState === "confirmed"
                  ? "#10b981"
                  : "#f5a623"
              }
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />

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
            {/* Dotted historical bridge connecting verified Step-1 candle to current bar */}
            {historicalBridgeD && (
              <path
                d={historicalBridgeD}
                fill="none"
                stroke="#10b981"
                strokeWidth={1.8}
                strokeDasharray="3 3"
                strokeOpacity={0.85}
                strokeLinecap="round"
              />
            )}

            {/* High-Contrast Dashed Invalidation Branch toward Stop-Loss */}
            {invalidationBranchD && stage3Path >= 0.45 && (
              <g opacity={Math.min(0.92, (stage3Path - 0.45) * 2.2)}>
                <path
                  d={invalidationBranchD}
                  fill="none"
                  stroke="#fb7185"
                  strokeWidth={1.9}
                  strokeDasharray="5 4"
                  strokeLinecap="round"
                />
                {slY !== null && (
                  <>
                    <circle
                      cx={invalEndX}
                      cy={Number(slY)}
                      r={3.8}
                      fill="#0b0f17"
                      stroke="#fb7185"
                      strokeWidth={1.8}
                    />
                    <rect
                      x={invalEndX + 6}
                      y={Number(slY) + (isLong ? 4 : -17)}
                      width={58}
                      height={14}
                      rx={3}
                      fill="#0b0f17"
                      fillOpacity={0.9}
                      stroke="#f43f5e"
                      strokeOpacity={0.75}
                      strokeWidth={0.8}
                    />
                    <text
                      x={invalEndX + 35}
                      y={Number(slY) + (isLong ? 14 : -7)}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={700}
                      fill="#fda4af"
                    >
                      Invalidation
                    </text>
                  </>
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

            {/* Subtle Pre-Entry Reference Dot at Anchor Candle (not an entry point) */}
            <circle
              cx={startX}
              cy={originY}
              r={3.5}
              fill="#94a3b8"
              stroke="#0b0f17"
              strokeWidth={1.5}
            />

            {/* Numbered Entry Confirmation Waypoint 1 (green ✓ on historical candle, amber in future) */}
            {(!isDirectContinuation || hasHistoricalStep1) &&
              (hasHistoricalStep1 || stage3Path >= 0.22) &&
              (() => {
                const text1 = hasHistoricalStep1
                  ? `${step1Label} ✓ $${fmtPrice(
                      typeof preStep?.price === "number"
                        ? preStep.price
                        : isBreakFirst
                          ? entryConfirm.confirmationPrice
                          : entryConfirm.retestLevel
                    )}`
                  : !isBreakFirst && hasRetestZoneCoords && overlay.entryZone
                    ? `1. Retest $${fmtPrice(overlay.entryZone.low)}–$${fmtPrice(overlay.entryZone.high)}`
                    : `${step1Label} $${fmtPrice(
                        isBreakFirst
                          ? entryConfirm.confirmationPrice
                          : entryConfirm.retestLevel
                      )}`;
                const w1 = Math.max(76, Math.round(text1.length * 5.2 + 14));
                const boxX1 = Math.max(
                  8,
                  Math.min(
                    labelColX - w1 - 6,
                    isBreakFirst ? step1Point[0] - w1 - 8 : step1Point[0] - w1 / 2
                  )
                );
                const boxY1 = isBreakFirst
                  ? step1Point[1] + (isLong ? -25 : 11)
                  : step1Point[1] + (isLong ? 11 : -26);
                const nodeFill = hasHistoricalStep1 ? "#10b981" : "#f59e0b";
                const textFill = hasHistoricalStep1 ? "#6ee7b7" : "#fbbf24";
                return (
                  <g>
                    <circle
                      cx={step1Point[0]}
                      cy={step1Point[1]}
                      r={6.5}
                      fill={nodeFill}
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
                      stroke={nodeFill}
                      strokeWidth={0.85}
                    />
                    <text
                      x={boxX1 + w1 / 2}
                      y={boxY1 + 10.5}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={800}
                      fill={textFill}
                    >
                      {text1}
                    </text>
                  </g>
                );
              })()}

            {/* Numbered Entry Confirmation Waypoint 2 — Single Actionable Entry Point */}
            {stage3Path >= 0.42 &&
              (() => {
                const text2 = isBreakFirst
                  ? `2. Entry (Retest) $${fmtPrice(effectiveEntryPrice)}`
                  : `2. Entry (Confirm) $${fmtPrice(effectiveEntryPrice)}`;
                const w2 = Math.max(96, Math.round(text2.length * 5.2 + 14));
                const boxX2 = Math.max(
                  8,
                  Math.min(labelColX - w2 - 6, step2Point[0] - w2 / 2)
                );
                const boxY2 = isBreakFirst
                  ? step2Point[1] + (isLong ? 11 : -25)
                  : step2Point[1] + (isLong ? -25 : 11);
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
            {/* Single Post-Confirmation ENTRY Callout (aligned with R:R box divider) */}
            {(() => {
              const y = resolvedYs.get("entry") ?? tradeEntryY;
              const isConfirmed = liveConfirmReport.overallState === "confirmed";
              const entryLabel = isConfirmed
                ? `CONFIRMED $${fmtPrice(effectiveEntryPrice)}`
                : `ENTRY $${fmtPrice(effectiveEntryPrice)}`;
              const ew = Math.max(118, Math.round(entryLabel.length * 6.2 + 16));
              const badgeFill = isConfirmed ? "#10b981" : "#f5a623";
              return (
                <g>
                  <line
                    x1={boxEndX}
                    y1={tradeEntryY}
                    x2={labelColX}
                    y2={y}
                    stroke={badgeFill}
                    strokeWidth={1}
                    strokeDasharray="2 2"
                    strokeOpacity={0.75}
                  />
                  <g transform={`translate(${labelColX}, ${y})`}>
                    <rect
                      x={0}
                      y={-9}
                      width={ew}
                      height={18}
                      rx={4}
                      fill={badgeFill}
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

            {/* TP1 Callout with Liquidity Basis Tag & True Post-Confirmation R:R */}
            {tp1 &&
              tp1Y !== null &&
              (() => {
                const y = resolvedYs.get("tp1") ?? Number(tp1Y);
                const effRr1 = calcEffectiveRR(tp1.price, tp1.risk_reward);
                const text = `TP1 $${fmtPrice(tp1.price)} (${effRr1}R${tp1Tag ? ` · ${tp1Tag}` : ""})`;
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

            {/* TP2 Callout with Liquidity Basis Tag & True Post-Confirmation R:R */}
            {tp2 &&
              tp2Y !== null &&
              (() => {
                const y = resolvedYs.get("tp2") ?? Number(tp2Y);
                const effRr2 = calcEffectiveRR(tp2.price, tp2.risk_reward);
                const text = `TP2 $${fmtPrice(tp2.price)} (${effRr2}R${tp2Tag ? ` · ${tp2Tag}` : ""})`;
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
});
