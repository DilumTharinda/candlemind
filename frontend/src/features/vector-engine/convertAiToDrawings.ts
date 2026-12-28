import { DEFAULT_DRAWING_STYLE } from "../../components/Chart/chartConstants";
import type { OhlcvCandle } from "../../components/Chart/indicators";
import {
  findPredictionAnchorIndex,
  resolveEffectiveTargets,
  type PredictionOverlayData,
} from "../../components/Chart/predictionOverlayUtils";
import { fmtPrice } from "../../lib/format";
import type { ChartDrawing, ChartPoint } from "../../pages/chart/drawing/geometry";
import { timeframeHours } from "./overlay/helpers";

export interface ConvertAiDrawingsResult {
  drawings: ChartDrawing[];
  primaryPositionId: string | null;
}

function makeStyle(overrides: Partial<typeof DEFAULT_DRAWING_STYLE>) {
  return {
    ...DEFAULT_DRAWING_STYLE,
    ...overrides,
  };
}

/**
 * Exact algebraic inverse of `TradingChart.tsx`'s `toPixel` conversion for any
 * logical bar index (including future bars past `lastIdx`).
 */
function buildLogicalToTime(
  candles: OhlcvCandle[],
  tfSec: number
): (logicalIdx: number) => number {
  const lastIdx = candles.length - 1;
  const lastTime = Number(candles[lastIdx].time);
  const firstTime = Number(candles[0].time);

  return (logicalIdx: number): number => {
    if (logicalIdx <= 0) {
      return Math.round(firstTime + logicalIdx * tfSec);
    }
    if (logicalIdx >= lastIdx) {
      return Math.round(lastTime + (logicalIdx - lastIdx) * tfSec);
    }
    const i0 = Math.floor(logicalIdx);
    const i1 = Math.min(lastIdx, i0 + 1);
    const frac = logicalIdx - i0;
    const t0 = Number(candles[i0].time);
    const t1 = Number(candles[i1].time);
    return Math.round(t0 + frac * (t1 - t0));
  };
}

/**
 * Converts an active AI prediction overlay into unlocked, fully editable
 * native Drawing Mode `ChartDrawing` objects matching `AiPredictionOverlay.tsx`
 * pixel-for-pixel across every active analysis tool.
 */
export function convertAiOverlayToDrawings(params: {
  overlay: PredictionOverlayData;
  candles: OhlcvCandle[];
  timeframe: string;
}): ConvertAiDrawingsResult {
  const { overlay, candles, timeframe } = params;
  if (overlay.direction === "no_trade" || candles.length < 2) {
    return { drawings: [], primaryPositionId: null };
  }

  const isLong = overlay.direction === "long";
  const lastIdx = candles.length - 1;
  const anchorIdx = findPredictionAnchorIndex(candles, overlay.createdAt);
  const anchorCandle = candles[Math.min(lastIdx, Math.max(0, anchorIdx))];

  // Match TradingChart.tsx's exact tfSec calculation so future coordinates align pixel-for-pixel
  const tfSec = Math.max(
    60,
    Math.round(timeframeHours(overlay.timeframe ?? timeframe) * 3600)
  );
  const logicalToTime = buildLogicalToTime(candles, tfSec);
  const anchorTime = Number(anchorCandle?.time ?? candles[lastIdx].time);

  // Match AiPredictionOverlay.tsx's exact horizon & step offsets
  const rawHorizonBars = overlay.timeHorizonHours
    ? Math.round(overlay.timeHorizonHours / timeframeHours(overlay.timeframe ?? timeframe))
    : 18;
  const horizonBars = Math.max(14, Math.min(24, rawHorizonBars));
  const step1BarOffset = Math.max(2, Math.round(horizonBars * 0.16));
  const step2BarOffset = Math.max(5, Math.round(horizonBars * 0.32));
  const tp1BarOffset = Math.max(9, Math.round(horizonBars * 0.66));
  const tp2BarOffset = Math.max(14, horizonBars);

  const effectiveTargets = resolveEffectiveTargets(overlay);
  const tp1 = effectiveTargets[0] ?? null;
  const tp2 = effectiveTargets[1] ?? null;

  const ec = overlay.executionPlan?.entryConfirmation;
  const isBreakFirst =
    ec?.setupStyle === "break_and_retest" ||
    ec?.setupStyle === "trendline_break";
  const isDirectContinuation =
    ec?.setupStyle === "momentum_continuation" ||
    ec?.setupStyle === "squeeze_breakout" ||
    ec?.setupStyle === "liquidity_sweep_reversal" ||
    ec?.setupStyle === "mean_reversion_fade";

  // Match AiPredictionOverlay's exact single canonical post-confirmation entry price
  const effectiveEntryPrice =
    ec?.postConfirmationEntryPrice ??
    (isBreakFirst ? ec?.retestLevel : ec?.confirmationPrice) ??
    overlay.entry;

  const fallbackRisk = Math.max(effectiveEntryPrice * 0.015, 0.000001);
  const stopPrice =
    overlay.stopLoss !== null && Number.isFinite(overlay.stopLoss)
      ? overlay.stopLoss
      : isLong
        ? effectiveEntryPrice - fallbackRisk
        : effectiveEntryPrice + fallbackRisk;

  const effectiveRiskAbs = Math.max(1e-9, Math.abs(effectiveEntryPrice - stopPrice));
  const tp1Price =
    tp1 && Number.isFinite(tp1.price)
      ? tp1.price
      : isLong
        ? effectiveEntryPrice + effectiveRiskAbs * 1.65
        : Math.max(0.000001, effectiveEntryPrice - effectiveRiskAbs * 1.65);

  const anchorClosePrice = Number(anchorCandle?.close ?? effectiveEntryPrice);

  // Match AiPredictionOverlay's exact historical Step-1 check
  const preStep = ec?.preConfirmedStep ?? null;
  let hasHistoricalStep1 = false;
  let histStep1Point: ChartPoint | null = null;
  if (preStep && typeof preStep.time === "number" && preStep.time <= anchorTime + 2) {
    const hPrice =
      typeof preStep.price === "number" && Number.isFinite(preStep.price)
        ? preStep.price
        : isBreakFirst
          ? (ec?.confirmationPrice ?? effectiveEntryPrice)
          : (ec?.retestLevel ?? effectiveEntryPrice);
    hasHistoricalStep1 = true;
    histStep1Point = { time: preStep.time, price: hPrice };
  }

  const distToStep2 = Math.abs(anchorClosePrice - effectiveEntryPrice);
  const step1Idx = anchorIdx + step1BarOffset;
  const step2Idx = hasHistoricalStep1
    ? effectiveRiskAbs > 0 && distToStep2 <= effectiveRiskAbs * 0.25
      ? anchorIdx + 2
      : anchorIdx + Math.max(4, Math.round(step2BarOffset * 0.65))
    : anchorIdx + step2BarOffset;
  const tp1Idx = anchorIdx + tp1BarOffset;
  const tp2Idx = anchorIdx + tp2BarOffset;
  const invalIdx = anchorIdx + Math.max(5, Math.round(horizonBars * 0.36));
  const boxEndIdx = tp2 ? tp2Idx : tp1Idx;
  const toolStartIdx = Math.max(0, anchorIdx - 32);
  const extendedToolEndIdx = Math.min(boxEndIdx, step2Idx + 1.5);

  const boxStartTime = logicalToTime(step2Idx);
  const boxEndTime = logicalToTime(boxEndIdx);
  const toolStartTime = logicalToTime(toolStartIdx);
  const extendedToolEndTime = logicalToTime(extendedToolEndIdx);

  const drawings: ChartDrawing[] = [];

  // 1. Retest / Entry Zone rectangle (clamped safely inside SL just like AiPredictionOverlay)
  const rawZoneLow = overlay.entryZone?.low ?? ec?.zoneLow;
  const rawZoneHigh = overlay.entryZone?.high ?? ec?.zoneHigh;
  const clampedRetestZone =
    typeof rawZoneLow === "number" &&
    typeof rawZoneHigh === "number" &&
    Number.isFinite(rawZoneLow) &&
    Number.isFinite(rawZoneHigh)
      ? (() => {
          const buf = Math.abs(overlay.entry - stopPrice) * 0.06;
          if (isLong) {
            const low = Math.max(rawZoneLow, stopPrice + buf);
            const high = Math.max(rawZoneHigh, low);
            return { low, high };
          }
          const high = Math.min(rawZoneHigh, stopPrice - buf);
          const low = Math.min(rawZoneLow, high);
          return { low, high };
        })()
      : null;
  const retestMidPrice = clampedRetestZone
    ? (clampedRetestZone.low + clampedRetestZone.high) / 2
    : ec?.retestLevel ?? effectiveEntryPrice;

  if (clampedRetestZone && clampedRetestZone.high > clampedRetestZone.low) {
    drawings.push({
      id: crypto.randomUUID(),
      tool: "rectangle",
      p1: { time: logicalToTime(Math.max(0, anchorIdx - 2)), price: clampedRetestZone.high },
      p2: { time: logicalToTime(step2Idx + 2), price: clampedRetestZone.low },
      text: "AI Entry / Retest Zone",
      hidden: false,
      locked: false,
      style: makeStyle({
        color: "#f59e0b",
        lineWidth: 1.2,
        lineStyle: "dashed",
        fillOpacity: 0.14,
        showLabel: true,
      }),
    });
  }

  // 2. Active Order Blocks (unmitigated)
  for (const ob of overlay.chartTools?.orderBlocks ?? []) {
    if (ob.mitigated || !Number.isFinite(ob.top) || !Number.isFinite(ob.bottom) || ob.top <= ob.bottom) {
      continue;
    }
    const startT = ob.time && ob.time > 0 ? ob.time : toolStartTime;
    drawings.push({
      id: crypto.randomUUID(),
      tool: "rectangle",
      p1: { time: startT, price: ob.top },
      p2: { time: extendedToolEndTime, price: ob.bottom },
      text: ob.type === "bullish" ? "Bullish OB" : "Bearish OB",
      hidden: false,
      locked: false,
      style: makeStyle({
        color: ob.type === "bullish" ? "#10b981" : "#ef4444",
        lineWidth: 1,
        lineStyle: "solid",
        fillOpacity: 0.12,
        showLabel: true,
      }),
    });
  }

  // 3. Active Supply & Demand Zones (fresh)
  for (const sd of overlay.chartTools?.supplyDemandZones ?? []) {
    if (!sd.fresh || !Number.isFinite(sd.top) || !Number.isFinite(sd.bottom) || sd.top <= sd.bottom) {
      continue;
    }
    const startT = sd.time && sd.time > 0 ? sd.time : toolStartTime;
    drawings.push({
      id: crypto.randomUUID(),
      tool: "rectangle",
      p1: { time: startT, price: sd.top },
      p2: { time: extendedToolEndTime, price: sd.bottom },
      text: sd.type === "demand" ? `Demand (${sd.pattern})` : `Supply (${sd.pattern})`,
      hidden: false,
      locked: false,
      style: makeStyle({
        color: sd.type === "demand" ? "#14b8a6" : "#f97316",
        lineWidth: 1,
        lineStyle: "solid",
        fillOpacity: 0.12,
        showLabel: true,
      }),
    });
  }

  // 4. Unfilled Fair Value Gaps (FVG)
  for (const fvg of overlay.chartTools?.fairValueGaps ?? []) {
    if (fvg.filled || !Number.isFinite(fvg.top) || !Number.isFinite(fvg.bottom) || fvg.top <= fvg.bottom) {
      continue;
    }
    const startT = fvg.time && fvg.time > 0 ? fvg.time : toolStartTime;
    drawings.push({
      id: crypto.randomUUID(),
      tool: "rectangle",
      p1: { time: startT, price: fvg.top },
      p2: { time: extendedToolEndTime, price: fvg.bottom },
      text: fvg.type === "bullish" ? "Bull FVG" : "Bear FVG",
      hidden: false,
      locked: false,
      style: makeStyle({
        color: fvg.type === "bullish" ? "#38bdf8" : "#a855f7",
        lineWidth: 1,
        lineStyle: "dashed",
        fillOpacity: 0.12,
        showLabel: true,
      }),
    });
  }

  // 5. Linear Regression Channel (Upper, Mid, Lower)
  const rc = overlay.chartTools?.regressionChannel;
  if (
    rc &&
    Number.isFinite(rc.startTime) &&
    Number.isFinite(rc.endTime) &&
    rc.endTime > rc.startTime
  ) {
    drawings.push(
      {
        id: crypto.randomUUID(),
        tool: "trendline",
        p1: { time: rc.startTime, price: rc.upperStart },
        p2: { time: rc.endTime, price: rc.upperEnd },
        text: "Reg Upper",
        hidden: false,
        locked: false,
        style: makeStyle({
          color: "#38bdf8",
          lineWidth: 1.2,
          lineStyle: "dashed",
          showLabel: false,
        }),
      },
      {
        id: crypto.randomUUID(),
        tool: "trendline",
        p1: { time: rc.startTime, price: rc.midStart },
        p2: { time: rc.endTime, price: rc.midEnd },
        text: "Reg Mid",
        hidden: false,
        locked: false,
        style: makeStyle({
          color: "#38bdf8",
          lineWidth: 1,
          lineStyle: "dotted",
          showLabel: false,
        }),
      },
      {
        id: crypto.randomUUID(),
        tool: "trendline",
        p1: { time: rc.startTime, price: rc.lowerStart },
        p2: { time: rc.endTime, price: rc.lowerEnd },
        text: "Reg Lower",
        hidden: false,
        locked: false,
        style: makeStyle({
          color: "#38bdf8",
          lineWidth: 1.2,
          lineStyle: "dashed",
          showLabel: false,
        }),
      }
    );
  }

  // 6. Structure Event (BOS / CHoCH) horizontal ray
  const se = overlay.chartTools?.structureEvent;
  if (se && Number.isFinite(se.level) && se.level > 0 && Number.isFinite(se.time)) {
    drawings.push({
      id: crypto.randomUUID(),
      tool: "horizontal_ray",
      p1: { time: se.time, price: se.level },
      text: `${se.type} (${se.bias === "bullish" ? "Bull" : "Bear"})`,
      hidden: false,
      locked: false,
      style: makeStyle({
        color: se.bias === "bullish" ? "#22c55e" : "#f43f5e",
        lineWidth: 1.4,
        lineStyle: "dashed",
        showLabel: true,
      }),
    });
  }

  // 7. Support & Resistance levels
  for (const sr of overlay.chartTools?.supportResistance ?? []) {
    if (!Number.isFinite(sr.price) || sr.price <= 0) continue;
    const isSup = sr.type === "support";
    drawings.push({
      id: crypto.randomUUID(),
      tool: "horizontal",
      p1: { time: anchorTime, price: sr.price },
      text: `AI ${isSup ? "Support" : "Resistance"}`,
      hidden: false,
      locked: false,
      style: makeStyle({
        color: isSup ? "#22c55e" : "#f43f5e",
        lineWidth: 1.1,
        lineStyle: "dotted",
        showLabel: true,
      }),
    });
  }

  // 8. Liquidity Pools (top 3 nearest)
  const pools = (overlay.chartTools?.liquidityPools ?? [])
    .filter((p) => Number.isFinite(p.price) && p.price > 0)
    .sort(
      (a, b) =>
        Math.abs(a.price - effectiveEntryPrice) -
        Math.abs(b.price - effectiveEntryPrice)
    )
    .slice(0, 3);
  for (const pool of pools) {
    drawings.push({
      id: crypto.randomUUID(),
      tool: "horizontal",
      p1: { time: anchorTime, price: pool.price },
      text: pool.label || (pool.side === "buy_side" ? "BSL" : "SSL"),
      hidden: false,
      locked: false,
      style: makeStyle({
        color: pool.side === "buy_side" ? "#fb7185" : "#38bdf8",
        lineWidth: 1,
        lineStyle: "dotted",
        showLabel: true,
      }),
    });
  }

  // 9. VPVR Point of Control (POC)
  if (
    typeof overlay.chartTools?.vpvrPoc === "number" &&
    Number.isFinite(overlay.chartTools.vpvrPoc) &&
    overlay.chartTools.vpvrPoc > 0
  ) {
    drawings.push({
      id: crypto.randomUUID(),
      tool: "horizontal",
      p1: { time: anchorTime, price: overlay.chartTools.vpvrPoc },
      text: "VPVR POC",
      hidden: false,
      locked: false,
      style: makeStyle({
        color: "#f59e0b",
        lineWidth: 1.3,
        lineStyle: "dashed",
        showLabel: true,
      }),
    });
  }

  // 10. Fibonacci Retracement (when present)
  const fib = overlay.chartTools?.fibonacci;
  if (
    fib &&
    Number.isFinite(fib.swingHigh) &&
    Number.isFinite(fib.swingLow) &&
    fib.swingHigh !== fib.swingLow
  ) {
    const isUp = fib.direction === "uptrend";
    drawings.push({
      id: crypto.randomUUID(),
      tool: "fibonacci",
      p1: { time: logicalToTime(Math.max(0, anchorIdx - 28)), price: isUp ? fib.swingLow : fib.swingHigh },
      p2: { time: logicalToTime(Math.max(0, anchorIdx - 4)), price: isUp ? fib.swingHigh : fib.swingLow },
      text: "AI Fibonacci",
      hidden: false,
      locked: false,
      style: makeStyle({
        color: "#f59e0b",
        lineWidth: 1.1,
        lineStyle: "solid",
        showLabel: true,
      }),
    });
  }

  // 11. Chart Pattern / Swing Wave pivots (0 -> 1 -> 2 -> 3)
  const wave = overlay.chartTools?.swingWave;
  if (Array.isArray(wave) && wave.length >= 2) {
    const wavePts: ChartPoint[] = wave
      .filter((p) => Number.isFinite(p.time) && Number.isFinite(p.price))
      .map((p) => ({ time: p.time, price: p.price }));
    if (wavePts.length >= 2) {
      drawings.push({
        id: crypto.randomUUID(),
        tool: "brush",
        p1: wavePts[0],
        p2: wavePts[wavePts.length - 1],
        points: wavePts,
        text: overlay.chartTools?.chartPattern?.name || "AI Swing Pattern",
        hidden: false,
        locked: false,
        style: makeStyle({
          color: "#94a3b8",
          lineWidth: 1.4,
          lineStyle: "dashed",
          showLabel: true,
        }),
      });
    }
  }

  // 12. Confirmation Trendline
  if (ec?.trendline?.p1 && ec?.trendline?.p2) {
    drawings.push({
      id: crypto.randomUUID(),
      tool: "trendline",
      p1: { time: ec.trendline.p1.time, price: ec.trendline.p1.price },
      p2: { time: ec.trendline.p2.time, price: ec.trendline.p2.price },
      text: "AI Trendline",
      hidden: false,
      locked: false,
      style: makeStyle({
        color: "#fbbf24",
        lineWidth: 2,
        lineStyle: "solid",
        showLabel: true,
      }),
    });
  }

  // 13. Primary Position Box (Long / Short) — exact pixel alignment with AiPredictionOverlay
  const positionId = crypto.randomUUID();
  drawings.push({
    id: positionId,
    tool: isLong ? "long_position" : "short_position",
    p1: { time: boxStartTime, price: effectiveEntryPrice },
    p2: { time: boxEndTime, price: tp1Price },
    stopPrice,
    text: `AI ${isLong ? "Long" : "Short"} Setup`,
    hidden: false,
    locked: false,
    style: makeStyle({
      color: isLong ? "#089981" : "#f23645",
      lineWidth: 1.5,
      lineStyle: "solid",
      fillOpacity: 0.2,
      showLabel: true,
    }),
  });

  // 14. TP2 Target Horizontal Line
  if (tp2 && Number.isFinite(tp2.price)) {
    drawings.push({
      id: crypto.randomUUID(),
      tool: "horizontal",
      p1: { time: boxEndTime, price: tp2.price },
      text: `TP2 (${tp2.risk_reward.toFixed(2)}R)`,
      hidden: false,
      locked: false,
      style: makeStyle({
        color: "#10b981",
        lineWidth: 1.4,
        lineStyle: "dashed",
        showLabel: true,
      }),
    });
  }

  // 15. Invalidation Path (dashed rose arrow to Stop-Loss level)
  const invalStartPt: ChartPoint = histStep1Point ?? {
    time: logicalToTime(step1Idx),
    price: isBreakFirst
      ? (ec?.confirmationPrice ?? effectiveEntryPrice)
      : retestMidPrice,
  };
  const invalEndPt: ChartPoint = {
    time: logicalToTime(invalIdx),
    price: stopPrice,
  };
  drawings.push({
    id: crypto.randomUUID(),
    tool: "arrow",
    p1: invalStartPt,
    p2: invalEndPt,
    text: "Invalidation Path",
    hidden: false,
    locked: false,
    style: makeStyle({
      color: "#fb7185",
      lineWidth: 1.6,
      lineStyle: "dashed",
      showLabel: true,
    }),
  });

  // 16. Exact Projected Scenario Path (brush path + directional arrow tip on final leg)
  const pathPoints: ChartPoint[] = [];
  if (histStep1Point) {
    pathPoints.push(histStep1Point);
  }
  pathPoints.push({ time: anchorTime, price: anchorClosePrice });
  if (!isDirectContinuation && !hasHistoricalStep1) {
    pathPoints.push({
      time: logicalToTime(step1Idx),
      price: isBreakFirst
        ? (ec?.confirmationPrice ?? effectiveEntryPrice)
        : retestMidPrice,
    });
  }
  pathPoints.push({ time: boxStartTime, price: effectiveEntryPrice });
  pathPoints.push({ time: logicalToTime(tp1Idx), price: tp1Price });
  if (tp2 && Number.isFinite(tp2.price)) {
    const postTp1Idx = Math.round((tp1BarOffset + tp2BarOffset) / 2);
    const postTp1Price =
      tp1Price + (effectiveEntryPrice - tp1Price) * 0.14;
    pathPoints.push({
      time: logicalToTime(anchorIdx + postTp1Idx),
      price: postTp1Price,
    });
    pathPoints.push({ time: logicalToTime(tp2Idx), price: tp2.price });
  }

  const scenarioColor = isLong ? "#22c55e" : "#f43f5e";
  drawings.push({
    id: crypto.randomUUID(),
    tool: "brush",
    p1: pathPoints[0],
    p2: pathPoints[pathPoints.length - 1],
    points: pathPoints,
    text: "AI Scenario Path",
    hidden: false,
    locked: false,
    style: makeStyle({
      color: scenarioColor,
      lineWidth: 2.2,
      lineStyle: "dashed",
      showLabel: false,
    }),
  });

  // Directional arrowhead on final leg of the scenario path so it matches AI Mode clearly
  if (pathPoints.length >= 2) {
    const arrowStart = pathPoints[pathPoints.length - 2];
    const arrowEnd = pathPoints[pathPoints.length - 1];
    drawings.push({
      id: crypto.randomUUID(),
      tool: "arrow",
      p1: arrowStart,
      p2: arrowEnd,
      text: "AI Target Arrow",
      hidden: false,
      locked: false,
      style: makeStyle({
        color: scenarioColor,
        lineWidth: 2.2,
        lineStyle: "solid",
        showLabel: false,
      }),
    });
  }

  // 17. Editable AI Text & Callout Badges (double-click to edit, drag to reposition)
  const addTextBadge = (
    point: ChartPoint,
    text: string,
    color: string,
    fontSize = 11
  ) => {
    drawings.push({
      id: crypto.randomUUID(),
      tool: "text",
      p1: point,
      text,
      hidden: false,
      locked: false,
      style: makeStyle({
        color,
        fontSize,
        showLabel: true,
      }),
    });
  };

  if (!isDirectContinuation) {
    const step1Label = isBreakFirst
      ? `1. Break $${fmtPrice(ec?.confirmationPrice ?? effectiveEntryPrice)}`
      : clampedRetestZone
        ? `1. Retest $${fmtPrice(clampedRetestZone.low)}-$${fmtPrice(clampedRetestZone.high)}`
        : `1. Retest $${fmtPrice(retestMidPrice)}`;
    addTextBadge(
      invalStartPt,
      hasHistoricalStep1 ? `${step1Label} ✓` : step1Label,
      hasHistoricalStep1 ? "#10b981" : "#f59e0b",
      11
    );
  }

  addTextBadge(
    { time: boxStartTime, price: effectiveEntryPrice },
    `2. Entry (Confirm) $${fmtPrice(effectiveEntryPrice)}`,
    "#38bdf8",
    11
  );

  addTextBadge(invalEndPt, "Invalidation", "#fb7185", 10);

  if (overlay.executionPlan?.moveStopToBreakEvenAtTp1 !== false) {
    addTextBadge(
      { time: logicalToTime(tp1Idx), price: tp1Price },
      "50% Out · SL → BE",
      "#34d399",
      10
    );
  }

  // Right-column level callout badges matching AI Mode
  const calloutTime = logicalToTime(boxEndIdx + 1);
  const calcRR = (targetPrice: number, fallbackRR: number) => {
    const reward = isLong
      ? targetPrice - effectiveEntryPrice
      : effectiveEntryPrice - targetPrice;
    return reward > 0 && effectiveRiskAbs > 0
      ? Number((reward / effectiveRiskAbs).toFixed(2))
      : fallbackRR;
  };
  addTextBadge({ time: calloutTime, price: stopPrice }, `SL $${fmtPrice(stopPrice)}`, "#f43f5e", 11);
  addTextBadge({ time: calloutTime, price: effectiveEntryPrice }, `ENTRY $${fmtPrice(effectiveEntryPrice)}`, "#f5a623", 11);
  addTextBadge(
    { time: calloutTime, price: tp1Price },
    `TP1 $${fmtPrice(tp1Price)} (${calcRR(tp1Price, tp1?.risk_reward ?? 1.65)}R)`,
    "#10b981",
    11
  );
  if (tp2 && Number.isFinite(tp2.price)) {
    addTextBadge(
      { time: calloutTime, price: tp2.price },
      `TP2 $${fmtPrice(tp2.price)} (${calcRR(tp2.price, tp2.risk_reward)}R)`,
      "#34d399",
      11
    );
  }

  // Chart Pattern badge when detected
  const pattern = overlay.chartTools?.chartPattern;
  if (pattern?.name && Array.isArray(wave) && wave.length > 0) {
    const lastPivot = wave[wave.length - 1];
    if (Number.isFinite(lastPivot.time) && Number.isFinite(lastPivot.price)) {
      addTextBadge(
        { time: lastPivot.time, price: lastPivot.price },
        `${pattern.name} (${Math.round(pattern.confidence)}%)`,
        "#38bdf8",
        11
      );
    }
  }

  return { drawings, primaryPositionId: positionId };
}
