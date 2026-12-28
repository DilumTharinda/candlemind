import type { Timeframe } from "../../schemas/market";
import type { IndicatorSummaryReport, OhlcvBar } from "../indicators";
import type { DetectedPattern } from "../patterns";
import type { SmcAnalysisReport } from "../smc";

import {
  getConfirmationHorizonBars,
  round,
  timeframeToSeconds,
  type EntryConfirmationIndicatorMetrics,
  type EntryConfirmationPlan,
  type EntryConfirmationRule,
  type EntryConfirmationTrendline,
  type EntryZone,
} from "./types";

function detectLocalTrendline(
  bars: OhlcvBar[],
  direction: "long" | "short",
  price: number,
  atr: number
): EntryConfirmationTrendline | null {
  if (bars.length < 15) return null;
  const window = bars.slice(-45);
  const lastTime = window[window.length - 1].time;

  if (direction === "long") {
    // Descending resistance trendline from recent swing highs
    const swingHighs: Array<{ idx: number; time: number; price: number }> = [];
    for (let i = 2; i < window.length - 2; i++) {
      if (
        window[i].high >= window[i - 1].high &&
        window[i].high >= window[i - 2].high &&
        window[i].high >= window[i + 1].high &&
        window[i].high >= window[i + 2].high
      ) {
        swingHighs.push({ idx: i, time: window[i].time, price: window[i].high });
      }
    }
    if (swingHighs.length >= 2) {
      const p2 = swingHighs[swingHighs.length - 1];
      const p1 = [...swingHighs]
        .slice(0, -1)
        .reverse()
        .find((s) => s.price > p2.price && p2.idx - s.idx >= 4);
      if (p1 && p2.time > p1.time) {
        const slope = (p2.price - p1.price) / (p2.time - p1.time);
        const projected = p2.price + slope * (lastTime - p2.time);
        if (
          projected > 0 &&
          projected >= price - atr * 0.7 &&
          projected <= price + atr * 1.35
        ) {
          return {
            p1: { time: p1.time, price: round(p1.price) },
            p2: { time: p2.time, price: round(p2.price) },
            breakoutPrice: round(projected),
          };
        }
      }
    }
  } else {
    // Ascending support trendline from recent swing lows
    const swingLows: Array<{ idx: number; time: number; price: number }> = [];
    for (let i = 2; i < window.length - 2; i++) {
      if (
        window[i].low <= window[i - 1].low &&
        window[i].low <= window[i - 2].low &&
        window[i].low <= window[i + 1].low &&
        window[i].low <= window[i + 2].low
      ) {
        swingLows.push({ idx: i, time: window[i].time, price: window[i].low });
      }
    }
    if (swingLows.length >= 2) {
      const p2 = swingLows[swingLows.length - 1];
      const p1 = [...swingLows]
        .slice(0, -1)
        .reverse()
        .find((s) => s.price < p2.price && p2.idx - s.idx >= 4);
      if (p1 && p2.time > p1.time) {
        const slope = (p2.price - p1.price) / (p2.time - p1.time);
        const projected = p2.price + slope * (lastTime - p2.time);
        if (
          projected > 0 &&
          projected <= price + atr * 0.7 &&
          projected >= price - atr * 1.35
        ) {
          return {
            p1: { time: p1.time, price: round(p1.price) },
            p2: { time: p2.time, price: round(p2.price) },
            breakoutPrice: round(projected),
          };
        }
      }
    }
  }
  return null;
}


function fmtLevel(v: number): string {
  if (!Number.isFinite(v)) return "0";
  if (Math.abs(v) >= 1000) return v.toFixed(2);
  if (Math.abs(v) >= 1) return v.toFixed(2);
  if (Math.abs(v) >= 0.01) return v.toFixed(4);
  return v.toFixed(6);
}

export function buildEntryConfirmationPlan(params: {
  direction: "long" | "short";
  price: number;
  stopLoss: number;
  atr: number;
  entryZone: EntryZone;
  smc: SmcAnalysisReport;
  bars: OhlcvBar[];
  nearestKeyLevel: number | null;
  timeframe: Timeframe;
  indicators?: IndicatorSummaryReport;
  patterns?: DetectedPattern[];
}): EntryConfirmationPlan {
  const {
    direction,
    price,
    stopLoss,
    atr,
    entryZone,
    smc,
    bars,
    nearestKeyLevel,
    timeframe,
    indicators,
    patterns,
  } = params;
  const isLong = direction === "long";
  const trendline = detectLocalTrendline(bars, direction, price, atr);
  const recent6 = bars.slice(-6);
  const localHigh =
    recent6.length > 0 ? Math.max(...recent6.map((b) => b.high)) : price + atr * 0.4;
  const localLow =
    recent6.length > 0 ? Math.min(...recent6.map((b) => b.low)) : price - atr * 0.4;
  const lastBar = bars[bars.length - 1];
  const lastBarTime = lastBar?.time ?? Math.floor(Date.now() / 1000);
  const tfSec = timeframeToSeconds(timeframe);
  const maxConfirmationBars = getConfirmationHorizonBars(timeframe);
  const expiresAtEpochSec = lastBarTime + tfSec * maxConfirmationBars;
  const minConfirmVolumeRatio = 1.35;
  const maxPullbackVolumeRatio = 0.85;
  const stopHuntBufferAtr = 0.4;

  const makeRules = (
    style: EntryConfirmationPlan["setupStyle"],
    retestLvl: number,
    confirmLvl: number,
    retestDesc: string,
    closeDesc: string
  ): EntryConfirmationRule[] => {
    const isBreakFirst =
      style === "trendline_break" || style === "break_and_retest";
    const retestRule: EntryConfirmationRule = {
      id: "zone_retest",
      label: isBreakFirst
        ? "3. Retest & Hold Entry"
        : isLong
          ? "1. Zone Retest / Liquidity Sweep"
          : "1. Resistance Reject / Sweep",
      detail: `${retestDesc} (low pullback vol ≤ ${maxPullbackVolumeRatio}× or sweep wick)`,
      required: true,
    };
    const closeRule: EntryConfirmationRule = {
      id: "candle_close",
      label: isBreakFirst
        ? isLong
          ? "1. Breakout Bullish Close"
          : "1. Breakdown Bearish Close"
        : isLong
          ? "2. Strong Bullish Close"
          : "2. Strong Bearish Close",
      detail: `${closeDesc} (close in ${isLong ? "top" : "bottom"} 35% of candle body)`,
      required: true,
    };
    const volumeRule: EntryConfirmationRule = {
      id: "volume_expansion",
      label: isBreakFirst ? "2. Breakout Volume" : "3. Expansion Volume",
      detail: `${isBreakFirst ? "Breakout" : "Confirming"} candle volume ≥ ${minConfirmVolumeRatio}× 20-bar average`,
      required: true,
    };
    const leaderRule: EntryConfirmationRule = {
      id: "leader_alignment",
      label: "Trend & Leader Gate",
      detail: isLong
        ? "BTC/market leader holding structure (not breaking down)"
        : "BTC/market leader weak or rejecting resistance",
      required: false,
    };
    const invalidationRule: EntryConfirmationRule = {
      id: "invalidation_freshness",
      label: "Stop-Loss & Window Intact",
      detail: `SL ${isLong ? "below" : "above"} $${fmtLevel(stopLoss)} (+${stopHuntBufferAtr}× ATR buffer) · expires in ${maxConfirmationBars} bars`,
      required: true,
    };
    return isBreakFirst
      ? [closeRule, volumeRule, retestRule, leaderRule, invalidationRule]
      : [retestRule, closeRule, volumeRule, leaderRule, invalidationRule];
  };

  const makeEntryActionSummary = (
    style: EntryConfirmationPlan["setupStyle"],
    retestLvl: number,
    confirmLvl: number
  ): string => {
    if (style === "momentum_continuation") {
      return isLong
        ? `Pullback already held near $${fmtLevel(retestLvl)} — enter LONG on continuation hold above $${fmtLevel(confirmLvl)}.`
        : `Pullback already rejected near $${fmtLevel(retestLvl)} — enter SHORT on continuation hold below $${fmtLevel(confirmLvl)}.`;
    }
    if (style === "squeeze_breakout") {
      return isLong
        ? `Enter LONG on squeeze/range breakout close above $${fmtLevel(confirmLvl)} with expanding volume.`
        : `Enter SHORT on squeeze/range breakdown close below $${fmtLevel(confirmLvl)} with expanding volume.`;
    }
    if (style === "liquidity_sweep_reversal") {
      return isLong
        ? `SSL sweep detected — enter LONG on displacement close above $${fmtLevel(confirmLvl)}.`
        : `BSL sweep detected — enter SHORT on displacement close below $${fmtLevel(confirmLvl)}.`;
    }
    if (style === "mean_reversion_fade") {
      return isLong
        ? `Price stretched at range extreme — enter LONG on re-entry close inside $${fmtLevel(confirmLvl)}.`
        : `Price stretched at range extreme — enter SHORT on re-entry close inside $${fmtLevel(confirmLvl)}.`;
    }
    if (style === "trendline_break" || style === "break_and_retest") {
      return isLong
        ? `After candle closes above $${fmtLevel(confirmLvl)}, enter LONG on retest at $${fmtLevel(retestLvl)}.`
        : `After candle closes below $${fmtLevel(confirmLvl)}, enter SHORT on retest at $${fmtLevel(retestLvl)}.`;
    }
    return isLong
      ? `After zone retest near $${fmtLevel(retestLvl)}, enter LONG on confirmed close at $${fmtLevel(confirmLvl)}.`
      : `After zone retest near $${fmtLevel(retestLvl)}, enter SHORT on confirmed close at $${fmtLevel(confirmLvl)}.`;
  };

  // --- LIVE INDICATOR METRICS SNAPSHOT (Drives real per-playbook checklist badges) ---
  const bbUpper = indicators?.volatility.bollinger.upper ?? null;
  const bbLower = indicators?.volatility.bollinger.lower ?? null;
  const bbPosition: EntryConfirmationIndicatorMetrics["bbPosition"] =
    bbUpper !== null && price >= bbUpper - atr * 0.35
      ? "upper"
      : bbLower !== null && price <= bbLower + atr * 0.35
        ? "lower"
        : bbUpper !== null && bbLower !== null
          ? "middle"
          : null;
  const stDir = indicators?.extended?.supertrend.direction ?? "neutral";
  const indicatorMetrics: EntryConfirmationIndicatorMetrics = {
    adx:
      indicators?.regime.adx !== null && indicators?.regime.adx !== undefined
        ? round(indicators.regime.adx, 1)
        : indicators?.oscillators.adx14 !== null &&
            indicators?.oscillators.adx14 !== undefined
          ? round(indicators.oscillators.adx14, 1)
          : null,
    mfi:
      indicators?.extended?.mfi14 !== null &&
      indicators?.extended?.mfi14 !== undefined
        ? round(indicators.extended.mfi14, 1)
        : null,
    rsi:
      indicators?.oscillators.rsi14 !== null &&
      indicators?.oscillators.rsi14 !== undefined
        ? round(indicators.oscillators.rsi14, 1)
        : null,
    stochRsi:
      indicators?.extended?.stochRsiK !== null &&
      indicators?.extended?.stochRsiK !== undefined
        ? round(indicators.extended.stochRsiK, 1)
        : null,
    cmf:
      indicators?.extended?.cmf20 !== null &&
      indicators?.extended?.cmf20 !== undefined
        ? round(indicators.extended.cmf20, 2)
        : null,
    supertrendAligned:
      stDir === "neutral"
        ? null
        : isLong
          ? stDir === "bullish"
          : stDir === "bearish",
    bbPosition,
    squeezeActive: Boolean(indicators?.regime.squeeze),
  };

  // --- ADAPTIVE PLAYBOOK SELECTION (Context-Aware, Lookback-Enabled) ---

  // Playbook A: Fresh Liquidity Sweep Reversal (4-step sweep sequence)
  const wantedSweepSide = isLong ? "sell_side" : "buy_side";
  const freshSweep = (smc.liquiditySweeps ?? []).find(
    (sw) =>
      sw.side === wantedSweepSide &&
      sw.hasDisplacement &&
      Math.abs((sw.wickExtreme ?? sw.level) - price) <= atr * 3.0
  );
  if (freshSweep && bars.length >= 6) {
    const sweepExtreme = round(freshSweep.wickExtreme ?? freshSweep.level);
    const confirmPrice = isLong
      ? round(Math.max(price - atr * 0.05, Math.min(localHigh, price + atr * 0.25)))
      : round(Math.max(0.000001, Math.min(price + atr * 0.05, Math.max(localLow, price - atr * 0.25))));
    const zoneLow = round(Math.min(entryZone.low, sweepExtreme));
    const zoneHigh = round(Math.max(entryZone.high, sweepExtreme + atr * 0.2));
    const mfiText = indicatorMetrics.mfi !== null ? `MFI ${indicatorMetrics.mfi}` : "MFI";
    const rsiText = indicatorMetrics.rsi !== null ? `RSI ${indicatorMetrics.rsi}` : "RSI";
    const rules: EntryConfirmationRule[] = [
      {
        id: "sweep_wick",
        label: isLong ? "1. SSL Sweep Wick Verified" : "1. BSL Sweep Wick Verified",
        detail: `Stop-hunt sweep already printed near $${fmtLevel(sweepExtreme)} with displacement`,
        required: true,
      },
      {
        id: "displacement_close",
        label: isLong ? "2. LTF Displacement Close" : "2. Bearish Displacement Close",
        detail: `Closed candle holding ${isLong ? "above" : "below"} $${fmtLevel(confirmPrice)} confirming reversal`,
        required: true,
      },
      {
        id: "flow_divergence",
        label: "3. Flow Divergence (MFI / OBV / RSI)",
        detail: `Absorption / divergence confirming reversal (${mfiText} · ${rsiText} · OBV ${indicators?.oscillators.obvTrend ?? "flat"})`,
        required: true,
      },
      {
        id: "invalidation_freshness",
        label: "4. SL Beyond Sweep Extreme",
        detail: `SL ${isLong ? "below" : "above"} $${fmtLevel(stopLoss)} (+${stopHuntBufferAtr}× ATR buffer) · expires in ${maxConfirmationBars} bars`,
        required: true,
      },
    ];
    return {
      setupStyle: "liquidity_sweep_reversal",
      label: isLong ? "Liquidity Sweep Reversal" : "Liquidity Sweep Rejection",
      retestLevel: sweepExtreme,
      confirmationPrice: confirmPrice,
      postConfirmationEntryPrice: confirmPrice,
      entryActionSummary: makeEntryActionSummary("liquidity_sweep_reversal", sweepExtreme, confirmPrice),
      zoneLow,
      zoneHigh,
      stopLoss,
      minConfirmVolumeRatio,
      maxPullbackVolumeRatio,
      maxConfirmationBars,
      expiresAtEpochSec,
      stopHuntBufferAtr,
      trendline,
      preConfirmedStep: {
        label: isLong ? "SSL Sweep Verified" : "BSL Sweep Verified",
        basis: `${freshSweep.side === "sell_side" ? "Sell-Side" : "Buy-Side"} Liquidity Sweep`,
        time: lastBarTime,
        price: sweepExtreme,
      },
      indicatorMetrics,
      selectedIndicators: ["MFI (14)", "RSI/MACD Divergence", "OBV", "A/D Line", "StochRSI"],
      selectedDrawingTools: ["liquidity_sweep", "structure_event", "supply_demand", "vpvr_poc"],
      rules,
      checklist: rules.map((r) => r.detail),
    };
  }

  // Playbook B: Volatility Squeeze, Donchian Breakout, or Consolidation Pattern Breakout (5-step direct breakout)
  const isSqueezeBreakout =
    indicators?.regime.regime === "volatility_squeeze" ||
    (isLong
      ? indicators?.extended?.donchian.breakout === "upper"
      : indicators?.extended?.donchian.breakout === "lower");
  const compressionPatternRe = /triangle|wedge|flag|pennant|channel|rectangle|box/i;
  const alignedBreakoutPattern = (patterns ?? []).find(
    (p) =>
      p.confidence >= 65 &&
      compressionPatternRe.test(p.name) &&
      (p.bias === (isLong ? "bullish" : "bearish") || p.bias === "neutral")
  );
  if ((isSqueezeBreakout || Boolean(alignedBreakoutPattern)) && bars.length >= 20) {
    const donchLvl = isLong
      ? indicators?.extended?.donchian.upper ?? localHigh
      : indicators?.extended?.donchian.lower ?? localLow;
    const confirmPrice = isLong
      ? round(Math.max(price - atr * 0.05, Math.min(donchLvl, price + atr * 0.45)))
      : round(Math.max(0.000001, Math.min(price + atr * 0.05, Math.max(donchLvl, price - atr * 0.45))));
    const retestLevel = round(
      isLong
        ? Math.max(stopLoss + atr * 0.3, Math.min(price - atr * 0.1, confirmPrice - atr * 0.2))
        : Math.min(stopLoss - atr * 0.3, Math.max(price + atr * 0.1, confirmPrice + atr * 0.2))
    );
    const usePatternMeta = Boolean(alignedBreakoutPattern);
    const adxText = indicatorMetrics.adx !== null ? `ADX ${indicatorMetrics.adx}` : "ADX";
    const cmfText = indicatorMetrics.cmf !== null ? `CMF ${indicatorMetrics.cmf}` : "CMF";
    const metricsWithPattern: EntryConfirmationIndicatorMetrics = {
      ...indicatorMetrics,
      patternName: alignedBreakoutPattern?.name ?? null,
      patternConfidence: alignedBreakoutPattern?.confidence ?? null,
    };
    const rules: EntryConfirmationRule[] = [
      {
        id: "squeeze_armed",
        label: usePatternMeta
          ? `1. ${alignedBreakoutPattern!.name} (${alignedBreakoutPattern!.confidence}%)`
          : "1. Volatility Squeeze Armed",
        detail: usePatternMeta
          ? isSqueezeBreakout
            ? "Pattern boundary + volatility squeeze compressing — watch for directional release"
            : "Pattern boundary compressing — watch for directional release"
          : "Bollinger/Keltner compression or Donchian boundary armed for breakout",
        required: true,
      },
      {
        id: "candle_close",
        label: isLong ? "2. Boundary Breakout Close" : "2. Boundary Breakdown Close",
        detail: `Closed candle ${isLong ? "above" : "below"} $${fmtLevel(confirmPrice)} confirming directional release`,
        required: true,
      },
      {
        id: "volume_expansion",
        label: "3. Breakout Volume & CMF Surge",
        detail: `Breakout volume ≥ ${minConfirmVolumeRatio}× avg · money flow ${cmfText}`,
        required: true,
      },
      {
        id: "volatility_release",
        label: "4. Volatility Release (ADX / ATR)",
        detail: `Trend strength expanding (${adxText} · ${stDir !== "neutral" ? `Supertrend ${stDir}` : "ATR release"})`,
        required: false,
      },
      {
        id: "invalidation_freshness",
        label: "5. SL Inside Opposite Boundary",
        detail: `SL ${isLong ? "below" : "above"} $${fmtLevel(stopLoss)} (+${stopHuntBufferAtr}× ATR buffer) · expires in ${maxConfirmationBars} bars`,
        required: true,
      },
    ];
    return {
      setupStyle: "squeeze_breakout",
      label: usePatternMeta
        ? `${alignedBreakoutPattern!.name} ${isLong ? "Breakout" : "Breakdown"}`
        : isLong
          ? "Volatility Squeeze Breakout"
          : "Volatility Squeeze Breakdown",
      retestLevel,
      confirmationPrice: confirmPrice,
      postConfirmationEntryPrice: confirmPrice,
      entryActionSummary: makeEntryActionSummary("squeeze_breakout", retestLevel, confirmPrice),
      zoneLow: round(Math.min(entryZone.low, retestLevel)),
      zoneHigh: round(Math.max(entryZone.high, confirmPrice)),
      stopLoss,
      minConfirmVolumeRatio,
      maxPullbackVolumeRatio,
      maxConfirmationBars,
      expiresAtEpochSec,
      stopHuntBufferAtr,
      trendline,
      indicatorMetrics: metricsWithPattern,
      selectedIndicators: ["Bollinger Bands", "Keltner Channels", "Donchian (20)", "ATR", "CMF (20)", "Volume"],
      selectedDrawingTools: usePatternMeta
        ? ["trendline", "structure_event", "liquidity_pool", "fib_extensions"]
        : ["structure_event", "liquidity_pool", "fib_extensions", "supertrend"],
      rules,
      checklist: rules.map((r) => r.detail),
    };
  }

  // Playbook C: Momentum Continuation (POST-RETEST — solves false "Missed Move" when pullback already completed!)
  if (lastBar && bars.length >= 10) {
    const prevBar = bars[bars.length - 2];
    const isBarImpulse = (b: OhlcvBar) =>
      isLong
        ? b.close > b.open && b.close - b.open >= atr * 0.25
        : b.close < b.open && b.open - b.close >= atr * 0.25;
    const impulseBar = isBarImpulse(lastBar)
      ? lastBar
      : prevBar &&
          isBarImpulse(prevBar) &&
          (isLong
            ? lastBar.close >= prevBar.open + (prevBar.close - prevBar.open) * 0.45
            : lastBar.close <= prevBar.open - (prevBar.open - prevBar.close) * 0.45)
        ? prevBar
        : null;
    const impulseIdx = impulseBar === lastBar ? bars.length - 1 : bars.length - 2;
    const recentPullbackBars = bars.slice(Math.max(0, impulseIdx - 4), impulseIdx);
    const ema20Val = indicators?.ema.ema20 ?? null;
    const aboveOrBelowEma =
      ema20Val === null
        ? true
        : isLong
          ? lastBar.close > ema20Val
          : lastBar.close < ema20Val;

    let touchedBar: OhlcvBar | null = null;
    let touchedBasis = "";
    const tol = atr * 0.35;
    for (const b of recentPullbackBars) {
      const hitOb = (smc.orderBlocks ?? []).find(
        (ob) =>
          !ob.mitigated &&
          (isLong ? ob.type === "bullish" : ob.type === "bearish") &&
          (isLong ? b.low <= ob.top + tol && b.high >= ob.bottom : b.high >= ob.bottom - tol && b.low <= ob.top)
      );
      if (hitOb) {
        touchedBar = b;
        touchedBasis = isLong ? "Bullish OB" : "Bearish OB";
        break;
      }
      const hitSd = (smc.supplyDemandZones ?? []).find(
        (z) =>
          !z.broken &&
          (isLong ? z.type === "demand" : z.type === "supply") &&
          (isLong ? b.low <= z.top + tol && b.high >= z.bottom : b.high >= z.bottom - tol && b.low <= z.top)
      );
      if (hitSd) {
        touchedBar = b;
        touchedBasis = `${hitSd.fresh ? "Fresh " : ""}${hitSd.type === "demand" ? "Demand" : "Supply"} (${hitSd.pattern})`;
        break;
      }
      const hitFvg = (smc.fairValueGaps ?? []).find(
        (f) =>
          !f.filled &&
          (isLong ? f.type === "bullish" : f.type === "bearish") &&
          (isLong ? b.low <= f.top + tol && b.high >= f.bottom : b.high >= f.bottom - tol && b.low <= f.top)
      );
      if (hitFvg) {
        touchedBar = b;
        touchedBasis = isLong ? "Bullish FVG" : "Bearish FVG";
        break;
      }
      const hitEma =
        ema20Val !== null &&
        (isLong ? b.low <= ema20Val + tol && b.close >= ema20Val - tol : b.high >= ema20Val - tol && b.close <= ema20Val + tol);
      if (hitEma) {
        touchedBar = b;
        touchedBasis = "EMA 20";
        break;
      }
    }

    if (touchedBar && impulseBar && aboveOrBelowEma) {
      const retestLevel = round(isLong ? touchedBar.low : touchedBar.high);
      const confirmPrice = isLong
        ? round(Math.max(impulseBar.open + (impulseBar.close - impulseBar.open) * 0.5, lastBar.close - atr * 0.15))
        : round(Math.max(0.000001, Math.min(impulseBar.open - (impulseBar.open - impulseBar.close) * 0.5, lastBar.close + atr * 0.15)));
      const postEntry = round(lastBar.close);
      const adxText = indicatorMetrics.adx !== null ? `ADX ${indicatorMetrics.adx}` : "ADX";
      const rules: EntryConfirmationRule[] = [
        {
          id: "zone_retest",
          label: "1. Recent Pullback Verified",
          detail: `Price already retested & bounced off ${touchedBasis} near $${fmtLevel(retestLevel)}`,
          required: true,
        },
        {
          id: "trend_ribbon",
          label: "2. Trend Ribbon & ADX Gate",
          detail: `Supertrend ${stDir} + EMA 20/50 aligned (${adxText})`,
          required: true,
        },
        {
          id: "candle_close",
          label: isLong ? "3. Continuation Hold Close" : "3. Continuation Drop Close",
          detail: `Follow-through close holding ${isLong ? "above" : "below"} $${fmtLevel(confirmPrice)} (steady vol ≥ 0.90×)`,
          required: true,
        },
        {
          id: "invalidation_freshness",
          label: "4. Trailing SL & Window Intact",
          detail: `SL ${isLong ? "below" : "above"} $${fmtLevel(stopLoss)} (+${stopHuntBufferAtr}× ATR buffer) · expires in ${maxConfirmationBars} bars`,
          required: true,
        },
      ];
      return {
        setupStyle: "momentum_continuation",
        label: isLong ? "Momentum Continuation" : "Bearish Continuation",
        retestLevel,
        confirmationPrice: confirmPrice,
        postConfirmationEntryPrice: postEntry,
        entryActionSummary: makeEntryActionSummary("momentum_continuation", retestLevel, confirmPrice),
        zoneLow: round(Math.min(retestLevel, entryZone.low)),
        zoneHigh: round(Math.max(retestLevel, entryZone.high)),
        stopLoss,
        minConfirmVolumeRatio,
        maxPullbackVolumeRatio,
        maxConfirmationBars,
        expiresAtEpochSec,
        stopHuntBufferAtr,
        trendline,
        preConfirmedStep: {
          label: "Recent Pullback Verified",
          basis: touchedBasis,
          time: touchedBar.time,
          price: retestLevel,
        },
        indicatorMetrics,
        selectedIndicators: ["Supertrend", "EMA 20/50", "ADX (14)", "MACD", "TSI", "Volume"],
        selectedDrawingTools: ["supertrend", "fvg", "regression_channel", "fib_extensions"],
        rules,
        checklist: rules.map((r) => r.detail),
      };
    }
  }

  // Playbook F: Range Mean-Reversion Fade (4-step outer-extreme reversal in choppy/ranging markets)
  const isRanging = indicators?.regime.regime === "ranging";
  const stretchedLong =
    (indicatorMetrics.rsi != null && indicatorMetrics.rsi <= 38) ||
    (indicatorMetrics.stochRsi != null && indicatorMetrics.stochRsi <= 25) ||
    bbPosition === "lower";
  const stretchedShort =
    (indicatorMetrics.rsi != null && indicatorMetrics.rsi >= 62) ||
    (indicatorMetrics.stochRsi != null && indicatorMetrics.stochRsi >= 75) ||
    bbPosition === "upper";
  if (isRanging && (isLong ? stretchedLong : stretchedShort) && bars.length >= 20) {
    const bandEdge = isLong
      ? bbLower ?? localLow
      : bbUpper ?? localHigh;
    const retestLevel = round(
      isLong
        ? Math.max(stopLoss + atr * 0.25, Math.min(price, bandEdge))
        : Math.min(stopLoss - atr * 0.25, Math.max(price, bandEdge))
    );
    const confirmPrice = isLong
      ? round(Math.max(price + atr * 0.08, bandEdge + atr * 0.22))
      : round(Math.max(0.000001, Math.min(price - atr * 0.08, bandEdge - atr * 0.22)));
    const oscSummary = [
      indicatorMetrics.rsi !== null ? `RSI ${indicatorMetrics.rsi}` : null,
      indicatorMetrics.stochRsi !== null ? `StochRSI ${indicatorMetrics.stochRsi}` : null,
    ]
      .filter(Boolean)
      .join(" / ");
    const rules: EntryConfirmationRule[] = [
      {
        id: "range_extreme",
        label: isLong ? "1. Lower Band / Range Edge Touch" : "1. Upper Band / Range Edge Touch",
        detail: `Outer Bollinger / range extreme tested near $${fmtLevel(retestLevel)}`,
        required: true,
      },
      {
        id: "oscillator_exhaustion",
        label: "2. Oscillator Exhaustion",
        detail: `Momentum stretched (${oscSummary || (isLong ? "oversold" : "overbought")}) curling back inside range`,
        required: true,
      },
      {
        id: "candle_close",
        label: "3. Re-Entry Rejection Close",
        detail: `Closed candle back ${isLong ? "above" : "below"} $${fmtLevel(confirmPrice)} confirming fade (vol ≥ 0.90×)`,
        required: true,
      },
      {
        id: "invalidation_freshness",
        label: "4. Tight Range SL (Target VWAP / POC)",
        detail: `SL ${isLong ? "below" : "above"} $${fmtLevel(stopLoss)} · mean-revert toward VWAP/POC`,
        required: true,
      },
    ];
    return {
      setupStyle: "mean_reversion_fade",
      label: isLong ? "Range Support Mean-Reversion" : "Range Resistance Mean-Reversion",
      retestLevel,
      confirmationPrice: confirmPrice,
      postConfirmationEntryPrice: confirmPrice,
      entryActionSummary: makeEntryActionSummary("mean_reversion_fade", retestLevel, confirmPrice),
      zoneLow: round(Math.min(entryZone.low, retestLevel - atr * 0.1)),
      zoneHigh: round(Math.max(entryZone.high, retestLevel + atr * 0.1)),
      stopLoss,
      minConfirmVolumeRatio,
      maxPullbackVolumeRatio,
      maxConfirmationBars,
      expiresAtEpochSec,
      stopHuntBufferAtr,
      trendline,
      indicatorMetrics,
      selectedIndicators: ["Bollinger Bands", "VWAP", "VPVR POC", "RSI (14)", "StochRSI"],
      selectedDrawingTools: ["support_resistance", "vpvr_poc", "supply_demand", "liquidity_pool"],
      rules,
      checklist: rules.map((r) => r.detail),
    };
  }

  // Helper: detect if a recent CLOSED bar (1–6 bars ago) genuinely crossed and closed
  // decisively beyond breakLvl (the true structural/trendline level) with directional conviction
  // and no subsequent stop-loss breach through the latest bar.
  const findHistoricalBreakBar = (breakLvl: number): OhlcvBar | null => {
    const endIdx = bars.length - 1; // exclude current/last bar
    const startIdx = Math.max(0, endIdx - 6);
    if (endIdx <= startIdx) return null;
    for (let i = endIdx - 1; i >= startIdx; i--) {
      const b = bars[i];
      const prev = i > 0 ? bars[i - 1] : null;
      const startedUnbroken = isLong
        ? b.open < breakLvl || (prev !== null && prev.close < breakLvl)
        : b.open > breakLvl || (prev !== null && prev.close > breakLvl);
      if (!startedUnbroken) continue;

      const cleared = isLong
        ? b.close >= breakLvl + atr * 0.08
        : b.close <= breakLvl - atr * 0.08;
      if (!cleared) continue;

      const bRange = Math.max(1e-9, b.high - b.low);
      const bClosePos = (b.close - b.low) / bRange;
      const directional = isLong
        ? b.close > b.open && bClosePos >= 0.55
        : b.close < b.open && bClosePos <= 0.45;
      if (!directional) continue;

      const slBreachedAfter = bars
        .slice(i + 1)
        .some((sb) => (isLong ? sb.low <= stopLoss : sb.high >= stopLoss));
      if (!slBreachedAfter) return b;
    }
    return null;
  };

  // 1. Trendline Break & Retest
  if (
    trendline &&
    (entryZone.mode === "market" || Math.abs(price - trendline.breakoutPrice) <= atr * 0.9)
  ) {
    const confirmPrice = isLong
      ? round(Math.max(price + atr * 0.22, trendline.breakoutPrice + atr * 0.14))
      : round(Math.max(0.000001, Math.min(price - atr * 0.22, trendline.breakoutPrice - atr * 0.14)));
    const retestLevel = round(trendline.breakoutPrice);
    const zoneLow = round(Math.min(entryZone.low, retestLevel - atr * 0.15));
    const zoneHigh = round(Math.max(entryZone.high, retestLevel + atr * 0.15));
    const histBreakBar = findHistoricalBreakBar(trendline.breakoutPrice);
    const rules = makeRules(
      "trendline_break",
      retestLevel,
      confirmPrice,
      `Retest broken trendline near $${fmtLevel(retestLevel)}`,
      `Closed candle ${isLong ? "above" : "below"} $${fmtLevel(confirmPrice)}`
    );
    return {
      setupStyle: "trendline_break",
      label: isLong ? "Trendline Break & Retest" : "Trendline Breakdown & Retest",
      retestLevel,
      confirmationPrice: confirmPrice,
      postConfirmationEntryPrice: retestLevel,
      entryActionSummary: makeEntryActionSummary("trendline_break", retestLevel, confirmPrice),
      zoneLow,
      zoneHigh,
      stopLoss,
      minConfirmVolumeRatio,
      maxPullbackVolumeRatio,
      maxConfirmationBars,
      expiresAtEpochSec,
      stopHuntBufferAtr,
      trendline,
      preConfirmedStep: histBreakBar
        ? {
            label: isLong ? "Breakout Close Verified" : "Breakdown Close Verified",
            basis: "Trendline broken",
            time: histBreakBar.time,
            price: round(histBreakBar.close),
          }
        : null,
      indicatorMetrics,
      selectedIndicators: ["ADX (14)", "MACD", "Parabolic SAR", "EMA 20/50", "Volume"],
      selectedDrawingTools: ["trendline", "liquidity_pool", "pivot", "fib_extensions"],
      rules,
      checklist: rules.map((r) => r.detail),
    };
  }

  // 2. Structure / Block Break & Retest (when a recent BOS/CHoCH or local swing block sits near price)
  const hasAlignedBreak =
    smc.lastEvent &&
    ((isLong && smc.lastEvent.bias === "bullish") ||
      (!isLong && smc.lastEvent.bias === "bearish")) &&
    Math.abs(smc.lastEvent.level - price) <= atr * 1.4;

  if (
    hasAlignedBreak &&
    (entryZone.mode === "market" || Math.abs(smc.lastEvent!.level - price) <= atr * 1.0)
  ) {
    const breakLvl = smc.lastEvent!.level;
    const confirmPrice = isLong
      ? round(Math.max(price + atr * 0.24, Math.min(localHigh, price + atr * 0.65)))
      : round(Math.max(0.000001, Math.min(price - atr * 0.24, Math.max(localLow, price - atr * 0.65))));
    const retestLevel = round(
      isLong
        ? Math.max(stopLoss + atr * 0.4, Math.min(price - atr * 0.12, breakLvl))
        : Math.min(stopLoss - atr * 0.4, Math.max(price + atr * 0.12, breakLvl))
    );
    const zoneLow = round(Math.min(entryZone.low, retestLevel - atr * 0.15));
    const zoneHigh = round(Math.max(entryZone.high, retestLevel + atr * 0.15));
    const histBreakBar = findHistoricalBreakBar(breakLvl);
    const rules = makeRules(
      "break_and_retest",
      retestLevel,
      confirmPrice,
      `Hold retest near $${fmtLevel(retestLevel)} (${smc.lastEvent!.type} level)`,
      `Closed candle ${isLong ? "above" : "below"} $${fmtLevel(confirmPrice)}`
    );
    return {
      setupStyle: "break_and_retest",
      label: isLong ? "Structure Break & Retest" : "Structure Breakdown & Retest",
      retestLevel,
      confirmationPrice: confirmPrice,
      postConfirmationEntryPrice: retestLevel,
      entryActionSummary: makeEntryActionSummary("break_and_retest", retestLevel, confirmPrice),
      zoneLow,
      zoneHigh,
      stopLoss,
      minConfirmVolumeRatio,
      maxPullbackVolumeRatio,
      maxConfirmationBars,
      expiresAtEpochSec,
      stopHuntBufferAtr,
      trendline,
      preConfirmedStep: histBreakBar
        ? {
            label: isLong ? "Breakout Close Verified" : "Breakdown Close Verified",
            basis: `${smc.lastEvent!.type} broken`,
            time: histBreakBar.time,
            price: round(histBreakBar.close),
          }
        : null,
      indicatorMetrics,
      selectedIndicators: ["ADX (14)", "MACD", "Parabolic SAR", "EMA 20/50", "Volume"],
      selectedDrawingTools: ["structure_event", "liquidity_pool", "pivot", "fib_extensions"],
      rules,
      checklist: rules.map((r) => r.detail),
    };
  }

  // 3. Support / Order Block / FVG Retest & Confirmation Close
  const zoneMid = (entryZone.low + entryZone.high) / 2;
  const keyCandidate =
    nearestKeyLevel !== null && Math.abs(price - nearestKeyLevel) <= atr * 1.25
      ? nearestKeyLevel
      : zoneMid;
  const retestLevel = round(
    isLong
      ? Math.max(stopLoss + atr * 0.35, Math.min(price - atr * 0.12, keyCandidate))
      : Math.min(stopLoss - atr * 0.35, Math.max(price + atr * 0.12, keyCandidate))
  );
  const confirmPrice = isLong
    ? round(Math.max(price + atr * 0.22, (lastBar?.high ?? price) + atr * 0.08))
    : round(Math.max(0.000001, Math.min(price - atr * 0.22, (lastBar?.low ?? price) - atr * 0.08)));
  const zoneLow = round(Math.min(entryZone.low, retestLevel - atr * 0.15));
  const zoneHigh = round(Math.max(entryZone.high, retestLevel + atr * 0.15));

  // Historical Step-1 lookback for Support / Resistance zone tap:
  // Only anchor historically when price is STILL reacting from the zone and a prior CLOSED
  // bar printed a strict touch + real rejection candle without breaching stopLoss afterward.
  let histRetestBar: OhlcvBar | null = null;
  const priceReactingFromZone = isLong
    ? price >= retestLevel && price < confirmPrice && price - retestLevel <= atr * 0.85
    : price <= retestLevel && price > confirmPrice && retestLevel - price <= atr * 0.85;
  if (priceReactingFromZone) {
    const endTapIdx = bars.length - 1; // exclude current/last bar
    const startTapIdx = Math.max(0, endTapIdx - 5);
    for (let i = endTapIdx - 1; i >= startTapIdx; i--) {
      const b = bars[i];
      const bRange = Math.max(1e-9, b.high - b.low);
      const tappedAndRejected = isLong
        ? b.low <= retestLevel + atr * 0.12 &&
          b.low > stopLoss &&
          b.close >= retestLevel &&
          (b.close > b.open || (Math.min(b.open, b.close) - b.low) / bRange >= 0.35)
        : b.high >= retestLevel - atr * 0.12 &&
          b.high < stopLoss &&
          b.close <= retestLevel &&
          (b.close < b.open || (b.high - Math.max(b.open, b.close)) / bRange >= 0.35);
      if (!tappedAndRejected) continue;
      const slBreachedAfter = bars
        .slice(i + 1)
        .some((sb) => (isLong ? sb.low <= stopLoss : sb.high >= stopLoss));
      if (!slBreachedAfter) {
        histRetestBar = b;
        break;
      }
    }
  }

  const rules = makeRules(
    "support_retest",
    retestLevel,
    confirmPrice,
    `${isLong ? "Retest & hold" : "Retest & reject"} near $${fmtLevel(retestLevel)} (${entryZone.basis})`,
    `${isLong ? "Bullish" : "Bearish"} candle close ${isLong ? "above" : "below"} $${fmtLevel(confirmPrice)}`
  );

  return {
    setupStyle: "support_retest",
    label: isLong ? "Support / Zone Retest & Confirm" : "Resistance / Zone Retest & Confirm",
    retestLevel,
    confirmationPrice: confirmPrice,
    postConfirmationEntryPrice: confirmPrice,
    entryActionSummary: makeEntryActionSummary("support_retest", retestLevel, confirmPrice),
    zoneLow,
    zoneHigh,
    stopLoss,
    minConfirmVolumeRatio,
    maxPullbackVolumeRatio,
    maxConfirmationBars,
    expiresAtEpochSec,
    stopHuntBufferAtr,
    trendline,
    preConfirmedStep: histRetestBar
      ? {
          label: isLong ? "Support Retest Verified" : "Resistance Reject Verified",
          basis: entryZone.basis,
          time: histRetestBar.time,
          price: round(isLong ? histRetestBar.low : histRetestBar.high),
        }
      : null,
    indicatorMetrics,
    selectedIndicators: ["EMA 20/50", "VWAP", "VPVR POC", "RSI (14)", "Volume"],
    selectedDrawingTools: ["order_block", "supply_demand", "fvg", "fib_ote", "support_resistance"],
    rules,
    checklist: rules.map((r) => r.detail),
  };
}


