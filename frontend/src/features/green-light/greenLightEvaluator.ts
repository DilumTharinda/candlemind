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
    | "invalidation_freshness"
    | "sweep_wick"
    | "displacement_close"
    | "flow_divergence"
    | "squeeze_armed"
    | "volatility_release"
    | "trend_ribbon"
    | "range_extreme"
    | "oscillator_exhaustion";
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
  /** True when breakout candle ate remaining R:R and we wait for pullback */
  overextendedPullbackWait?: boolean;
  /** Remaining R:R to TP1 on the latest blocked/confirming close */
  realizedRr1?: number | null;
  /** Post-entry dead-floor / absorption warning when trade stalls >= 10 bars below +0.45R */
  stagnationWarning?: string | null;
  /** Number of closed bars elapsed after confirmation fired */
  barsSinceConfirm?: number;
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
    case "3M":
    case "6M":
    case "12M":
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
  const isContinuationOrSweep =
    setupStyle === "momentum_continuation" ||
    setupStyle === "liquidity_sweep_reversal" ||
    setupStyle === "mean_reversion_fade";
  const isBreakoutDirect = setupStyle === "squeeze_breakout";
  const isRangeFade = setupStyle === "mean_reversion_fade";
  const preConfirmedBreak = isBreakFirst && Boolean(ec?.preConfirmedStep);
  const preConfirmedRetest =
    !isBreakFirst &&
    (Boolean(ec?.preConfirmedStep) ||
      setupStyle === "momentum_continuation" ||
      setupStyle === "liquidity_sweep_reversal");
  const metrics = ec?.indicatorMetrics;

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
  const tp2Price = overlay.targets?.[1]?.price ?? null;
  const zoneLow = ec?.zoneLow ?? overlay.entryZone?.low ?? retestLevel;
  const zoneHigh = ec?.zoneHigh ?? overlay.entryZone?.high ?? retestLevel;
  const anchorClose = Number(candles[anchorIndex]?.close ?? overlay.entry);
  const setupRiskAbs =
    stopLoss !== null ? Math.abs(overlay.entry - stopLoss) : Math.abs(confirmationPrice - retestLevel);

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
  let retestTouched = preConfirmedRetest || isBreakoutDirect;
  let retestFrontRun = false;
  let retestZoneLabel: string | null = ec?.preConfirmedStep?.basis ?? (isBreakoutDirect ? "Squeeze Armed" : null);
  let retestVolRatio: number | null = null;
  let retestSweepDetected = setupStyle === "liquidity_sweep_reversal";
  let closeConfirmed = preConfirmedBreak;
  let confirmVolRatio: number | null = null;
  let bestConfirmVolRatio: number | null = null;
  let strongBodyConfirmed = preConfirmedBreak;
  let confirmMode: "expansion" | "2-bar acceptance" | null = preConfirmedBreak ? "expansion" : null;
  let confirmedEntryPrice: number | null = null;
  let confirmBarIdx: number | null = null;
  let overextendedPullbackWait = false;
  let blockedRr1: number | null = null;
  let consecutiveAcceptedBars = 0;
  let prevAcceptedVolRatio = 0;
  let prevAcceptedClose: number | null = null;

  const computeRealizedRr = (closePx: number) => {
    if (stopLoss === null || tp1Price === null) {
      return { ok: true, rr1: null as number | null };
    }
    const risk = isLong ? closePx - stopLoss : stopLoss - closePx;
    if (risk <= 0) return { ok: false, rr1: 0 };
    const reward1 = isLong ? tp1Price - closePx : closePx - tp1Price;
    const rr1 = Number((reward1 / risk).toFixed(2));
    if (rr1 < 0.85) return { ok: false, rr1 };
    if (tp2Price !== null) {
      const reward2 = isLong ? tp2Price - closePx : closePx - tp2Price;
      const rr2 = reward2 / risk;
      if (rr2 < 1.15) return { ok: false, rr1 };
    }
    return { ok: true, rr1 };
  };

  // Only count institutional zones sitting on the RETEST side of confirmationPrice
  // (prevents mid-drop FVGs below entry from triggering fake short retests)
  const alignedTools = overlay.chartTools;
  const alignedRetestZones: Array<{ low: number; high: number; label: string }> = [];
  if (alignedTools) {
    for (const fvg of alignedTools.fairValueGaps ?? []) {
      const onRetestSide = isLong
        ? fvg.top <= confirmationPrice
        : fvg.bottom >= confirmationPrice;
      if (!fvg.filled && onRetestSide && (isLong ? fvg.type === "bullish" : fvg.type === "bearish")) {
        alignedRetestZones.push({ low: fvg.bottom, high: fvg.top, label: "FVG retest" });
      }
    }
    for (const ob of alignedTools.orderBlocks ?? []) {
      const onRetestSide = isLong
        ? ob.top <= confirmationPrice
        : ob.bottom >= confirmationPrice;
      if (!ob.mitigated && onRetestSide && (isLong ? ob.type === "bullish" : ob.type === "bearish")) {
        alignedRetestZones.push({ low: ob.bottom, high: ob.top, label: "OB retest" });
      }
    }
    for (const sd of alignedTools.supplyDemandZones ?? []) {
      const onRetestSide = isLong
        ? sd.top <= confirmationPrice
        : sd.bottom >= confirmationPrice;
      if (onRetestSide && (isLong ? sd.type === "demand" : sd.type === "supply")) {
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
    const bodyRatio = Math.abs(close - open) / range;
    const closePos = (close - low) / range;
    const healthyBody = isDirectional && (isLong ? closePos >= 0.55 : closePos <= 0.45);
    const priceCleared = isLong
      ? close >= confirmationPrice
      : close <= confirmationPrice;
    const nearZoneTol = Math.max(
      Math.abs(confirmationPrice - retestLevel) * 0.22,
      close * 0.0018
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
        const madeProgress =
          prevAcceptedClose === null
            ? false
            : isLong
              ? close > prevAcceptedClose
              : close < prevAcceptedClose;
        if (
          consecutiveAcceptedBars >= 2 &&
          isDirectional &&
          madeProgress &&
          bodyRatio >= 0.3 &&
          Math.max(volRatio, prevAcceptedVolRatio) >= 0.95
        ) {
          strongBodyConfirmed = true;
          confirmMode = "2-bar acceptance";
        } else if (healthyBody && volRatio >= effectiveMinVol) {
          confirmMode = "expansion";
        }
        prevAcceptedVolRatio = volRatio;
        prevAcceptedClose = close;
      } else if (!alreadyTriggered) {
        consecutiveAcceptedBars = 0;
        prevAcceptedVolRatio = 0;
        prevAcceptedClose = null;
      }

      // 2) AFTER breakout, pullback retests & holds broken level with a directional rejection close -> ENTRY
      if (closeConfirmed && !retestTouched && !alreadyTriggered) {
        const touchedBreakLevel = isLong
          ? low <= retestLevel + nearZoneTol && close >= retestLevel - nearZoneTol
          : high >= retestLevel - nearZoneTol && close <= retestLevel + nearZoneTol;
        if (touchedBreakLevel && isDirectional) {
          retestTouched = true;
          retestVolRatio = Number(volRatio.toFixed(2));
          if (isLong && low < retestLevel && close >= retestLevel) {
            retestSweepDetected = true;
          } else if (!isLong && high > retestLevel && close <= retestLevel) {
            retestSweepDetected = true;
          }
          if (confirmMode !== null) {
            const rrCheck = computeRealizedRr(close);
            if (rrCheck.ok) {
              confirmedEntryPrice = close;
              confirmBarIdx = i;
              overextendedPullbackWait = false;
            } else {
              overextendedPullbackWait = true;
              blockedRr1 = rrCheck.rr1;
            }
          }
        }
      }
    } else {
      // Support / Zone Retest sequence:
      // 1) Require genuine directional pullback movement toward the zone before crediting retest
      if (!retestTouched) {
        const needsPullbackMove = isLong
          ? anchorClose > retestLevel + setupRiskAbs * 0.1
          : anchorClose < retestLevel - setupRiskAbs * 0.1;
        const didPullback = !needsPullbackMove
          ? true
          : isLong
            ? low < anchorClose - setupRiskAbs * 0.15
            : high > anchorClose + setupRiskAbs * 0.15;

        const inExactOrNearZone =
          didPullback &&
          (isLong
            ? low <= Math.max(zoneHigh, retestLevel) + nearZoneTol
            : high >= Math.min(zoneLow, retestLevel) - nearZoneTol);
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

      // 2) Dual-path confirmation with post-confirmation R:R floor (blocks chasing climax candles!)
      if (!alreadyTriggered && priceCleared) {
        closeConfirmed = true;
        const roundedVol = Number(volRatio.toFixed(2));
        bestConfirmVolRatio =
          bestConfirmVolRatio === null
            ? roundedVol
            : Math.max(bestConfirmVolRatio, roundedVol);
        confirmVolRatio = bestConfirmVolRatio;
        if (healthyBody) strongBodyConfirmed = true;

        const rrCheck = computeRealizedRr(close);
        const tryConfirm = (mode: "expansion" | "2-bar acceptance") => {
          if (!rrCheck.ok) {
            overextendedPullbackWait = true;
            blockedRr1 = rrCheck.rr1;
            return;
          }
          confirmMode = mode;
          strongBodyConfirmed = true;
          confirmedEntryPrice = close;
          confirmBarIdx = i;
          overextendedPullbackWait = false;
        };

        // Path A: 1-Bar Expansion Breakout
        if (healthyBody && volRatio >= effectiveMinVol) {
          tryConfirm("expansion");
        } else if (
          // Playbook-aware path: post-retest continuation, sweep reversals & range fades
          isContinuationOrSweep &&
          isDirectional &&
          (isLong ? closePos >= 0.5 : closePos <= 0.5) &&
          volRatio >= 0.9
        ) {
          tryConfirm("expansion");
        } else {
          // Path B: Hardened 2-Bar Sustained Acceptance (must make further directional progress)
          consecutiveAcceptedBars += 1;
          const madeProgress =
            prevAcceptedClose === null
              ? false
              : isLong
                ? close > prevAcceptedClose
                : close < prevAcceptedClose;
          if (
            consecutiveAcceptedBars >= 2 &&
            isDirectional &&
            madeProgress &&
            bodyRatio >= 0.3 &&
            Math.max(volRatio, prevAcceptedVolRatio) >= 0.95
          ) {
            tryConfirm("2-bar acceptance");
          }
        }
        prevAcceptedVolRatio = volRatio;
        prevAcceptedClose = close;
      } else if (!alreadyTriggered) {
        consecutiveAcceptedBars = 0;
        prevAcceptedVolRatio = 0;
        prevAcceptedClose = null;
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
    id: setupStyle === "liquidity_sweep_reversal" ? "displacement_close" : "candle_close",
    label: isBreakFirst
      ? isLong
        ? "1. Breakout Close"
        : "1. Breakdown Close"
      : setupStyle === "liquidity_sweep_reversal"
        ? isLong
          ? "2. LTF Displacement Close"
          : "2. Bearish Displacement Close"
        : setupStyle === "squeeze_breakout"
          ? isLong
            ? "2. Boundary Breakout Close"
            : "2. Boundary Breakdown Close"
          : setupStyle === "momentum_continuation"
            ? isLong
              ? "3. Continuation Hold Close"
              : "3. Continuation Drop Close"
            : isRangeFade
              ? "3. Re-Entry Rejection Close"
              : isLong
                ? "2. Confirmation Close"
                : "2. Bearish Confirm Close",
    detail: isRangeFade
      ? `Close back inside $${fmtPrice(confirmationPrice)} confirming range rejection`
      : `Close ${isLong ? "above" : "below"} $${fmtPrice(confirmationPrice)} (${isLong ? "top" : "bottom"} 45% body or 2-bar hold)`,
    metric: preConfirmedBreak && !coreTriggered
      ? "Verified"
      : confirmMode === "2-bar acceptance"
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
      ? "3. Retest & Hold Entry"
      : setupStyle === "momentum_continuation"
        ? "1. Recent Pullback Verified"
        : isLong
          ? "1. Zone Retest / Sweep"
          : "1. Resistance Reject / Sweep",
    detail: isBreakFirst
      ? `Pullback to broken level near $${fmtPrice(retestLevel)} (vol ≤ ${maxPullbackVol}×)`
      : setupStyle === "momentum_continuation"
        ? `Completed prior to analysis (${ec?.preConfirmedStep?.basis ?? "Zone"})`
        : `Zone near $${fmtPrice(retestLevel)} (or aligned FVG/OB front-run)`,
    metric: retestSweepDetected
      ? "Sweep verified"
      : setupStyle === "momentum_continuation"
        ? ec?.preConfirmedStep?.basis ?? "Already held"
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
    preConfirmedBreak ||
    confirmMode === "2-bar acceptance" ||
    (confirmVolRatio !== null && confirmVolRatio >= effectiveMinVol);
  const volumeCheck: LiveConfirmationCheck = {
    id: "volume_expansion",
    label: isBreakFirst
      ? "2. Breakout Volume"
      : isBreakoutDirect
        ? "3. Volume & CMF Surge"
        : "3. Volume Expansion",
    detail: isBreakoutDirect
      ? `Breakout candle ≥ ${effectiveMinVol}× avg${metrics?.cmf !== null && metrics?.cmf !== undefined ? ` · CMF ${metrics.cmf}` : ""}`
      : `${isBreakFirst ? "Breakout" : "Confirming"} candle ≥ ${effectiveMinVol}× avg or 2-bar hold`,
    metric: preConfirmedBreak && confirmVolRatio === null
      ? "Verified"
      : confirmMode === "2-bar acceptance"
        ? "Steady vol"
        : confirmVolRatio !== null
          ? `${confirmVolRatio}× / ${effectiveMinVol}×`
          : metrics?.cmf !== null && metrics?.cmf !== undefined && isBreakoutDirect
            ? `CMF ${metrics.cmf}`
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
    label:
      setupStyle === "liquidity_sweep_reversal"
        ? "4. SL Beyond Sweep Extreme"
        : isBreakoutDirect
          ? "5. SL Inside Opposite Edge"
          : setupStyle === "momentum_continuation"
            ? "4. Trailing SL & Window"
            : isRangeFade
              ? "4. Tight Range SL"
              : "SL & Window Intact",
    detail: isRangeFade
      ? `SL ${isLong ? "below" : "above"} $${fmtPrice(stopLoss ?? retestLevel)} · target VWAP / POC`
      : stopLoss !== null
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

  // Build exact concept-accurate checklist & step count (4 or 5) for each playbook
  let checks: LiveConfirmationCheck[];
  if (setupStyle === "liquidity_sweep_reversal") {
    const flowAligned =
      (metrics?.mfi !== null && metrics?.mfi !== undefined
        ? isLong
          ? metrics.mfi <= 45
          : metrics.mfi >= 55
        : false) ||
      (metrics?.rsi !== null && metrics?.rsi !== undefined
        ? isLong
          ? metrics.rsi <= 45
          : metrics.rsi >= 55
        : false) ||
      coreTriggered;
    const flowMetric =
      metrics?.mfi !== null && metrics?.mfi !== undefined
        ? `MFI ${metrics.mfi}`
        : metrics?.rsi !== null && metrics?.rsi !== undefined
          ? `RSI ${metrics.rsi}`
          : "Flow";
    checks = [
      {
        id: "sweep_wick",
        label: isLong ? "1. SSL Sweep Wick Verified" : "1. BSL Sweep Wick Verified",
        detail: `Stop-hunt wick swept near $${fmtPrice(retestLevel)} with displacement`,
        metric: ec?.preConfirmedStep?.basis ? "Verified" : "Sweep",
        status: invalidated && !retestQualityPassed ? "failed" : "passed",
      },
      breakoutOrCloseCheck,
      {
        id: "flow_divergence",
        label: "3. Flow Divergence (MFI / OBV / RSI)",
        detail: "Institutional absorption / oscillator divergence supporting reversal",
        metric: flowMetric,
        status: invalidated && !flowAligned ? "failed" : flowAligned ? "passed" : "waiting",
      },
      freshnessCheck,
    ];
  } else if (setupStyle === "squeeze_breakout") {
    const patLabel = metrics?.patternName
      ? `1. ${metrics.patternName}${metrics.patternConfidence ? ` (${metrics.patternConfidence}%)` : ""}`
      : "1. Volatility Squeeze Armed";
    const volReleaseOk =
      (metrics?.adx !== null && metrics?.adx !== undefined && metrics.adx >= 18) ||
      metrics?.supertrendAligned === true ||
      coreTriggered;
    const volMetric =
      metrics?.adx !== null && metrics?.adx !== undefined
        ? `ADX ${metrics.adx}`
        : metrics?.supertrendAligned
          ? "ST Aligned"
          : "Pending";
    checks = [
      {
        id: "squeeze_armed",
        label: patLabel,
        detail: metrics?.patternName
          ? "Chart compression boundary armed for directional breakout"
          : "Bollinger/Keltner compression or Donchian boundary armed",
        metric: metrics?.squeezeActive ? "Squeeze" : "Armed",
        status: "passed",
      },
      breakoutOrCloseCheck,
      volumeCheck,
      {
        id: "volatility_release",
        label: "4. Volatility Release (ADX / ATR)",
        detail: "Trend momentum expanding out of compression",
        metric: volMetric,
        status: invalidated && !volReleaseOk ? "failed" : volReleaseOk ? "passed" : "waiting",
      },
      freshnessCheck,
    ];
  } else if (setupStyle === "momentum_continuation") {
    const ribbonOk =
      metrics?.supertrendAligned === true ||
      (metrics?.adx !== null && metrics?.adx !== undefined && metrics.adx >= 20) ||
      leaderAligned;
    const ribbonMetric =
      metrics?.adx !== null && metrics?.adx !== undefined
        ? `ADX ${metrics.adx}`
        : metrics?.supertrendAligned
          ? "ST Aligned"
          : "Aligned";
    checks = [
      zoneRetestCheck,
      {
        id: "trend_ribbon",
        label: "2. Trend Ribbon & ADX Gate",
        detail: "Supertrend + EMA 20/50 trend structure supporting continuation",
        metric: ribbonMetric,
        status: ribbonOk ? "passed" : "waiting",
      },
      breakoutOrCloseCheck,
      freshnessCheck,
    ];
  } else if (setupStyle === "mean_reversion_fade") {
    const edgeTouched =
      retestTouched ||
      metrics?.bbPosition === (isLong ? "lower" : "upper") ||
      coreTriggered;
    const oscStretched =
      (metrics?.rsi !== null && metrics?.rsi !== undefined
        ? isLong
          ? metrics.rsi <= 40
          : metrics.rsi >= 60
        : false) ||
      (metrics?.stochRsi !== null && metrics?.stochRsi !== undefined
        ? isLong
          ? metrics.stochRsi <= 28
          : metrics.stochRsi >= 72
        : false) ||
      coreTriggered;
    const oscMetric =
      metrics?.rsi !== null && metrics?.rsi !== undefined
        ? `RSI ${metrics.rsi}`
        : metrics?.stochRsi !== null && metrics?.stochRsi !== undefined
          ? `SRSI ${metrics.stochRsi}`
          : "Stretched";
    checks = [
      {
        id: "range_extreme",
        label: isLong ? "1. Lower Range Extreme Touch" : "1. Upper Range Extreme Touch",
        detail: `Price stretched near outer BB / range edge $${fmtPrice(retestLevel)}`,
        metric: edgeTouched ? "Touched" : `$${fmtPrice(retestLevel)}`,
        status: invalidated && !edgeTouched ? "failed" : edgeTouched ? "passed" : "waiting",
      },
      {
        id: "oscillator_exhaustion",
        label: "2. Oscillator Exhaustion",
        detail: "RSI / StochRSI stretched and curling back toward equilibrium",
        metric: oscMetric,
        status: invalidated && !oscStretched ? "failed" : oscStretched ? "passed" : "waiting",
      },
      breakoutOrCloseCheck,
      freshnessCheck,
    ];
  } else if (isBreakFirst) {
    // Chronological Break -> Volume -> Low-Vol Retest -> Gate -> SL
    checks = [
      breakoutOrCloseCheck,
      volumeCheck,
      zoneRetestCheck,
      leaderCheck,
      freshnessCheck,
    ];
  } else {
    // Institutional Zone Retest -> Close -> Volume -> Gate -> SL
    checks = [
      zoneRetestCheck,
      breakoutOrCloseCheck,
      volumeCheck,
      leaderCheck,
      freshnessCheck,
    ];
  }

  const totalCount = checks.length;
  const passedCount = checks.filter((c) => c.status === "passed").length;
  const stage1Done = isBreakFirst ? closeConfirmed : retestTouched;

  // Post-entry stagnation / absorption time-stop alert (>= 10 bars without reaching +0.45R)
  let stagnationWarning: string | null = null;
  let barsSinceConfirm = 0;
  if (coreTriggered && confirmBarIdx !== null && confirmedEntryPrice !== null && stopLoss !== null) {
    barsSinceConfirm = Math.max(0, closedSubsequent.length - 1 - confirmBarIdx);
    const entryRisk = Math.abs(confirmedEntryPrice - stopLoss);
    let maxFavorableR = 0;
    let postSlHit = false;
    let postTp1Hit = false;
    if (entryRisk > 0) {
      for (let j = confirmBarIdx + 1; j < closedSubsequent.length; j++) {
        const b = closedSubsequent[j];
        const bHigh = b.high ?? b.close ?? confirmedEntryPrice;
        const bLow = b.low ?? b.close ?? confirmedEntryPrice;
        if ((isLong && bLow <= stopLoss) || (!isLong && bHigh >= stopLoss)) {
          postSlHit = true;
          break;
        }
        if (tp1Price !== null && ((isLong && bHigh >= tp1Price) || (!isLong && bLow <= tp1Price))) {
          postTp1Hit = true;
          break;
        }
        const fav = isLong ? bHigh - confirmedEntryPrice : confirmedEntryPrice - bLow;
        maxFavorableR = Math.max(maxFavorableR, fav / entryRisk);
      }
    }
    if (barsSinceConfirm >= 10 && maxFavorableR < 0.45 && !postSlHit && !postTp1Hit) {
      stagnationWarning = `Momentum stalled for ${barsSinceConfirm} bars (+${maxFavorableR.toFixed(2)}R max) — absorption risk; tighten SL to break-even or reduce exposure.`;
    }
  }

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
        ? `CONFIRMED ${passedCount}/${totalCount}`
        : overextendedPullbackWait
          ? "WAIT PULLBACK"
          : overallState === "watching_close"
            ? isBreakFirst
              ? `WATCH RETEST ${passedCount}/${totalCount}`
              : `WATCH CLOSE ${passedCount}/${totalCount}`
            : `WAITING ${passedCount}/${totalCount}`;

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
        : overextendedPullbackWait
          ? `Candle overextended (${blockedRr1 !== null ? `${blockedRr1}R` : "low R:R"} left) — do not chase; wait for pullback toward $${fmtPrice(plannedEntryPrice)}.`
          : isRangeFade
            ? `Price stretched at range edge — enter ${dirLabel} on re-entry close ${cmp} $${fmtPrice(plannedEntryPrice)}.`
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
    totalCount,
    barsElapsed,
    barsRemaining,
    maxConfirmationBars: maxBars,
    plannedEntryPrice,
    confirmedEntryPrice,
    overextendedPullbackWait,
    realizedRr1: blockedRr1,
    stagnationWarning,
    barsSinceConfirm,
    entryInstruction,
    isBreakFirst,
    checks,
  };
}
