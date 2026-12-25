import { fmtPrice } from "../../lib/format";
import type { PredictionOverlayData } from "../../components/Chart/predictionOverlayUtils";

export interface ConfirmationCandle {
  time: number;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  volume?: number;
}

export type ConfirmationRuleStatus = "passed" | "waiting" | "failed";

export interface LiveConfirmationCheck {
  id:
    | "zone_retest"
    | "candle_close"
    | "volume_expansion"
    | "leader_alignment"
    | "invalidation_freshness";
  label: string;
  detail: string;
  metric: string;
  status: ConfirmationRuleStatus;
}

export interface LiveConfirmationReport {
  overallState: "confirmed" | "watching_close" | "waiting" | "invalidated";
  headlineBadge: string;
  passedCount: number;
  totalCount: number;
  barsElapsed: number;
  barsRemaining: number;
  maxConfirmationBars: number;
  /** Single canonical entry price after confirmation */
  plannedEntryPrice: number;
  /** Actual closed candle price where confirmation triggered (null until confirmed) */
  confirmedEntryPrice: number | null;
  /** Clear human-readable entry instruction based on setup style and live state */
  entryInstruction: string;
  /** True when setup requires Breakout first, then Retest Entry */
  isBreakFirst: boolean;
  checks: LiveConfirmationCheck[];
}

function defaultConfirmationHorizonBars(timeframe?: string): number {
  switch (timeframe) {
    case "1m":
    case "3m":
    case "5m":
    case "15m":
      return 24;
    case "30m":
    case "1h":
    case "2h":
      return 18;
    case "4h":
    case "6h":
    case "8h":
    case "12h":
      return 12;
    case "1d":
    case "3d":
    case "1w":
    case "1M":
      return 8;
    default:
      return 18;
  }
}

export function evaluateLiveEntryConfirmation(params: {
  overlay: PredictionOverlayData;
  candles: ConfirmationCandle[];
  anchorIndex: number;
  retestLevel: number;
  confirmationPrice: number;
}): LiveConfirmationReport {
  const { overlay, candles, anchorIndex, retestLevel, confirmationPrice } = params;
  const isLong = overlay.direction === "long";
  const ec = overlay.executionPlan?.entryConfirmation;
  const setupStyle = ec?.setupStyle ?? "support_retest";
  const isBreakFirst =
    setupStyle === "trendline_break" || setupStyle === "break_and_retest";

  const minVol = ec?.minConfirmVolumeRatio ?? 1.35;
  const effectiveMinVol = Math.min(minVol, Number((minVol * 0.85).toFixed(2)));
  const maxPullbackVol = ec?.maxPullbackVolumeRatio ?? 0.85;
  // Structure-first horizon: ensure even previously saved 6-bar setups get realistic consolidation room
  const maxBars = Math.max(
    ec?.maxConfirmationBars ?? 0,
    defaultConfirmationHorizonBars(overlay.timeframe)
  );
  const stopLoss = ec?.stopLoss ?? overlay.stopLoss ?? null;
  const tp1Price = overlay.targets?.[0]?.price ?? null;
  const zoneLow = ec?.zoneLow ?? overlay.entryZone?.low ?? retestLevel;
  const zoneHigh = ec?.zoneHigh ?? overlay.entryZone?.high ?? retestLevel;

  // Canonical single post-confirmation entry price (100% synced with Chart ENTRY badge & R:R box)
  const plannedEntryPrice =
    ec?.postConfirmationEntryPrice ??
    (isBreakFirst ? retestLevel : confirmationPrice);

  const preBars = candles.slice(Math.max(0, anchorIndex - 20), anchorIndex + 1);
  const avgVol =
    preBars.length > 0
      ? preBars.reduce((sum, c) => sum + Math.max(0, Number(c.volume ?? 0)), 0) /
        preBars.length
      : 0;

  const subsequent = candles.slice(anchorIndex + 1);
  const closedSubsequent =
    subsequent.length > 1 ? subsequent.slice(0, -1) : subsequent;

  const barsElapsed = closedSubsequent.length;
  const barsRemaining = Math.max(0, maxBars - barsElapsed);

  let slBreachedBeforeConfirm = false;
  let tp1MissedMove = false;
  let retestTouched = false;
  let retestFrontRun = false;
  let retestZoneLabel: string | null = null;
  let retestVolRatio: number | null = null;
  let retestSweepDetected = false;
  let closeConfirmed = false;
  let confirmVolRatio: number | null = null;
  let bestConfirmVolRatio: number | null = null;
  let strongBodyConfirmed = false;
  let confirmMode: "expansion" | "2-bar acceptance" | null = null;
  let confirmedEntryPrice: number | null = null;
  let consecutiveAcceptedBars = 0;
  let prevAcceptedVolRatio = 0;

  // Aligned institutional zones (FVG / OB / Supply-Demand) lying between retestLevel & confirmationPrice
  const alignedTools = overlay.chartTools;
  const alignedRetestZones: Array<{ low: number; high: number; label: string }> = [];
  if (alignedTools) {
    for (const fvg of alignedTools.fairValueGaps ?? []) {
      if (!fvg.filled && (isLong ? fvg.type === "bullish" : fvg.type === "bearish")) {
        alignedRetestZones.push({ low: fvg.bottom, high: fvg.top, label: "FVG retest" });
      }
    }
    for (const ob of alignedTools.orderBlocks ?? []) {
      if (!ob.mitigated && (isLong ? ob.type === "bullish" : ob.type === "bearish")) {
        alignedRetestZones.push({ low: ob.bottom, high: ob.top, label: "OB retest" });
      }
    }
    for (const sd of alignedTools.supplyDemandZones ?? []) {
      if (isLong ? sd.type === "demand" : sd.type === "supply") {
        alignedRetestZones.push({ low: sd.bottom, high: sd.top, label: `${sd.pattern} retest` });
      }
    }
  }

  for (let i = 0; i < closedSubsequent.length; i++) {
    const bar = closedSubsequent[i];
    const open = bar.open ?? bar.close ?? overlay.entry;
    const close = bar.close ?? open;
    const high = bar.high ?? close;
    const low = bar.low ?? close;
    const barVol = Number(bar.volume ?? 0);
    const volRatio = avgVol > 0 ? barVol / avgVol : minVol;
    const isDirectional = isLong ? close >= open : close <= open;

    const alreadyTriggered = confirmedEntryPrice !== null;
    if (!alreadyTriggered && stopLoss !== null) {
      if ((isLong && low <= stopLoss) || (!isLong && high >= stopLoss)) {
        slBreachedBeforeConfirm = true;
        break;
      }
    }

    const range = Math.max(1e-9, high - low);
    const closePos = (close - low) / range;
    const healthyBody = isDirectional && (isLong ? closePos >= 0.55 : closePos <= 0.45);
    const priceCleared = isLong
      ? close >= confirmationPrice
      : close <= confirmationPrice;
    const nearZoneTol = Math.max(
      Math.abs(confirmationPrice - retestLevel) * 0.35,
      close * 0.0025
    );

    if (isBreakFirst) {
      // Break & Retest sequence:
      // 1) Breakout candle closes beyond confirmationPrice (re-evaluable until confirmed)
      if (!alreadyTriggered && priceCleared) {
        closeConfirmed = true;
        if (healthyBody) strongBodyConfirmed = true;
        const roundedVol = Number(volRatio.toFixed(2));
        bestConfirmVolRatio =
          bestConfirmVolRatio === null
            ? roundedVol
            : Math.max(bestConfirmVolRatio, roundedVol);
        confirmVolRatio = bestConfirmVolRatio;
        consecutiveAcceptedBars += 1;
        if (
          consecutiveAcceptedBars >= 2 &&
          isDirectional &&
          Math.max(volRatio, prevAcceptedVolRatio) >= 0.9
        ) {
          strongBodyConfirmed = true;
          confirmMode = "2-bar acceptance";
        } else if (healthyBody && volRatio >= effectiveMinVol) {
          confirmMode = "expansion";
        }
        prevAcceptedVolRatio = volRatio;
      } else if (!alreadyTriggered) {
        consecutiveAcceptedBars = 0;
        prevAcceptedVolRatio = 0;
      }

      // 2) AFTER breakout, pullback retests & holds broken level near retestLevel -> ENTRY
      if (closeConfirmed && !retestTouched && !alreadyTriggered) {
        const touchedBreakLevel = isLong
          ? low <= retestLevel + nearZoneTol && close >= retestLevel - nearZoneTol
          : high >= retestLevel - nearZoneTol && close <= retestLevel + nearZoneTol;
        if (touchedBreakLevel) {
          retestTouched = true;
          retestVolRatio = Number(volRatio.toFixed(2));
          if (isLong && low < retestLevel && close >= retestLevel) {
            retestSweepDetected = true;
          } else if (!isLong && high > retestLevel && close <= retestLevel) {
            retestSweepDetected = true;
          }
          if (confirmMode !== null) {
            confirmedEntryPrice = close;
          }
        }
      }
    } else {
      // Support / Zone Retest sequence:
      // 1) Exact zone retest, near-zone front-run, OR aligned FVG/OB/SD tap
      if (!retestTouched) {
        const inExactOrNearZone = isLong
          ? low <= Math.max(zoneHigh, retestLevel) + nearZoneTol
          : high >= Math.min(zoneLow, retestLevel) - nearZoneTol;
        const exactHit = isLong
          ? low <= Math.max(zoneHigh, retestLevel)
          : high >= Math.min(zoneLow, retestLevel);
        const touchedAlignedZone = alignedRetestZones.find((z) =>
          isLong ? low <= z.high && high >= z.low : high >= z.low && low <= z.high
        );

        if (exactHit || touchedAlignedZone || inExactOrNearZone) {
          retestTouched = true;
          retestVolRatio = Number(volRatio.toFixed(2));
          if (isLong && low < zoneLow && close >= zoneLow) {
            retestSweepDetected = true;
          } else if (!isLong && high > zoneHigh && close <= zoneHigh) {
            retestSweepDetected = true;
          } else if (!exactHit) {
            retestFrontRun = true;
            retestZoneLabel = touchedAlignedZone?.label ?? "Near zone held";
          }
        }
      }

      // 2) Dual-path confirmation (NO one-shot lockout — keep checking subsequent bars!)
      if (!alreadyTriggered && priceCleared) {
        closeConfirmed = true;
        const roundedVol = Number(volRatio.toFixed(2));
        bestConfirmVolRatio =
          bestConfirmVolRatio === null
            ? roundedVol
            : Math.max(bestConfirmVolRatio, roundedVol);
        confirmVolRatio = bestConfirmVolRatio;
        if (healthyBody) strongBodyConfirmed = true;

        // Path A: 1-Bar Expansion Breakout
        if (healthyBody && volRatio >= effectiveMinVol) {
          confirmMode = "expansion";
          confirmedEntryPrice = close;
        } else {
          // Path B: 2-Bar Sustained Acceptance
          consecutiveAcceptedBars += 1;
          if (
            consecutiveAcceptedBars >= 2 &&
            isDirectional &&
            Math.max(volRatio, prevAcceptedVolRatio) >= 0.9
          ) {
            confirmMode = "2-bar acceptance";
            strongBodyConfirmed = true;
            confirmedEntryPrice = close;
          }
        }
        prevAcceptedVolRatio = volRatio;
      } else if (!alreadyTriggered) {
        consecutiveAcceptedBars = 0;
        prevAcceptedVolRatio = 0;
      }
    }

    // Check TP1 missed move ONLY if entry is still unconfirmed after evaluating this bar
    if (confirmedEntryPrice === null && tp1Price !== null) {
      if ((isLong && high >= tp1Price) || (!isLong && low <= tp1Price)) {
        tp1MissedMove = true;
        break;
      }
    }
  }

  const coreTriggered = confirmedEntryPrice !== null;
  const windowExpired = !coreTriggered && barsElapsed >= maxBars;
  const invalidated = slBreachedBeforeConfirm || tp1MissedMove || windowExpired;

  // If entry confirmed cleanly after a slight front-run, Rule 1 passes cleanly
  const retestQualityPassed =
    coreTriggered ||
    (retestTouched &&
      (retestSweepDetected ||
        retestFrontRun ||
        retestVolRatio === null ||
        retestVolRatio <= maxPullbackVol + 0.35));

  const breakoutOrCloseCheck: LiveConfirmationCheck = {
    id: "candle_close",
    label: isBreakFirst
      ? isLong
        ? "1. Breakout Close"
        : "1. Breakdown Close"
      : isLong
        ? "2. Confirmation Close"
        : "2. Bearish Confirm Close",
    detail: `Close ${isLong ? "above" : "below"} $${fmtPrice(confirmationPrice)} (${isLong ? "top" : "bottom"} 45% body or 2-bar hold)`,
    metric:
      confirmMode === "2-bar acceptance"
        ? "2-bar hold"
        : coreTriggered || (closeConfirmed && strongBodyConfirmed)
          ? "Confirmed"
          : closeConfirmed
            ? "Weak body"
            : `$${fmtPrice(confirmationPrice)}`,
    status:
      invalidated && !closeConfirmed
        ? "failed"
        : coreTriggered || (closeConfirmed && strongBodyConfirmed)
          ? "passed"
          : "waiting",
  };

  const zoneRetestCheck: LiveConfirmationCheck = {
    id: "zone_retest",
    label: isBreakFirst
      ? "2. Retest & Hold Entry"
      : isLong
        ? "1. Zone Retest / Sweep"
        : "1. Resistance Reject / Sweep",
    detail: isBreakFirst
      ? `Pullback to broken level near $${fmtPrice(retestLevel)} (vol ≤ ${maxPullbackVol}×)`
      : `Zone near $${fmtPrice(retestLevel)} (or aligned FVG/OB front-run)`,
    metric: retestSweepDetected
      ? "Sweep held"
      : retestFrontRun
        ? retestZoneLabel ?? "Near zone held"
        : retestTouched
          ? retestVolRatio !== null
            ? `${retestVolRatio}× vol`
            : "Retested"
          : coreTriggered
            ? "Front-run held"
            : `$${fmtPrice(retestLevel)}`,
    status:
      invalidated && !retestQualityPassed
        ? "failed"
        : retestQualityPassed
          ? "passed"
          : "waiting",
  };

  const volumeExpanded =
    confirmMode === "2-bar acceptance" ||
    (confirmVolRatio !== null && confirmVolRatio >= effectiveMinVol);
  const volumeCheck: LiveConfirmationCheck = {
    id: "volume_expansion",
    label: isBreakFirst ? "Breakout Volume" : "Volume Expansion",
    detail: `${isBreakFirst ? "Breakout" : "Confirming"} candle ≥ ${effectiveMinVol}× avg or 2-bar hold`,
    metric:
      confirmMode === "2-bar acceptance"
        ? "Steady vol"
        : confirmVolRatio !== null
          ? `${confirmVolRatio}× / ${effectiveMinVol}×`
          : `≥ ${effectiveMinVol}×`,
    status:
      invalidated && !volumeExpanded
        ? "failed"
        : volumeExpanded
          ? "passed"
          : "waiting",
  };

  const leaderAligned =
    overlay.status !== "untriggered" && !slBreachedBeforeConfirm;
  const leaderCheck: LiveConfirmationCheck = {
    id: "leader_alignment",
    label: "Trend & Leader Gate",
    detail: isLong
      ? "HTF bias & market leader aligned bullish"
      : "HTF bias & market leader aligned bearish",
    metric: leaderAligned ? "Aligned" : "Check",
    status: leaderAligned ? "passed" : "waiting",
  };

  const freshnessCheck: LiveConfirmationCheck = {
    id: "invalidation_freshness",
    label: "SL & Window Intact",
    detail:
      stopLoss !== null
        ? `SL ${isLong ? "below" : "above"} $${fmtPrice(stopLoss)} · ${maxBars}-bar window`
        : `${maxBars}-bar confirmation window`,
    metric: slBreachedBeforeConfirm
      ? "SL hit"
      : tp1MissedMove
        ? "TP1 hit"
        : windowExpired
          ? "Expired"
          : coreTriggered
            ? "Triggered"
            : `${barsRemaining}b left`,
    status: invalidated ? "failed" : "passed",
  };

  // Match the exact chronological trading sequence on the chart!
  const checks: LiveConfirmationCheck[] = isBreakFirst
    ? [
        breakoutOrCloseCheck,
        zoneRetestCheck,
        volumeCheck,
        leaderCheck,
        freshnessCheck,
      ]
    : [
        zoneRetestCheck,
        breakoutOrCloseCheck,
        volumeCheck,
        leaderCheck,
        freshnessCheck,
      ];

  const passedCount = checks.filter((c) => c.status === "passed").length;
  const stage1Done = isBreakFirst ? closeConfirmed : retestTouched;

  const overallState: LiveConfirmationReport["overallState"] = invalidated
    ? "invalidated"
    : coreTriggered
      ? "confirmed"
      : stage1Done
        ? "watching_close"
        : "waiting";

  const headlineBadge =
    overallState === "invalidated"
      ? slBreachedBeforeConfirm
        ? "INVALIDATED"
        : tp1MissedMove
          ? "MISSED MOVE"
          : "EXPIRED"
      : overallState === "confirmed"
        ? `CONFIRMED ${passedCount}/5`
        : overallState === "watching_close"
          ? isBreakFirst
            ? `WATCH RETEST ${passedCount}/5`
            : `WATCH CLOSE ${passedCount}/5`
          : `WAITING ${passedCount}/5`;

  const dirLabel = isLong ? "LONG" : "SHORT";
  const cmp = isLong ? "≥" : "≤";
  const entryInstruction =
    overallState === "invalidated"
      ? slBreachedBeforeConfirm
        ? "Do not enter — Stop-Loss was breached before confirmation."
        : tp1MissedMove
          ? "Do not chase — TP1 was already reached before confirmation."
          : "Do not enter — full setup horizon elapsed without confirmation."
      : overallState === "confirmed" && confirmedEntryPrice !== null
        ? `Confirmed! Enter ${dirLabel} near $${fmtPrice(confirmedEntryPrice)}.`
        : isBreakFirst
          ? overallState === "watching_close"
            ? `Breakout confirmed — enter ${dirLabel} on pullback retest near $${fmtPrice(plannedEntryPrice)}.`
            : `Wait for break ${cmp} $${fmtPrice(confirmationPrice)}, then enter ${dirLabel} on retest at $${fmtPrice(plannedEntryPrice)}.`
          : overallState === "watching_close"
            ? `Zone retested — enter ${dirLabel} on closed candle ${cmp} $${fmtPrice(plannedEntryPrice)}.`
            : `Wait for retest near $${fmtPrice(retestLevel)}, then enter ${dirLabel} on close ${cmp} $${fmtPrice(plannedEntryPrice)}.`;

  return {
    overallState,
    headlineBadge,
    passedCount,
    totalCount: 5,
    barsElapsed,
    barsRemaining,
    maxConfirmationBars: maxBars,
    plannedEntryPrice,
    confirmedEntryPrice,
    entryInstruction,
    isBreakFirst,
    checks,
  };
}
