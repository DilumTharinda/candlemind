import type { CandleDto, MarketCategory, Timeframe } from "../../schemas/market";
import { fetchCandlesFromExchange } from "../exchange/marketData";
import { analyzeFibonacci, type FibonacciAnalysisReport } from "../fibonacci";
import {
  computeIndicatorSummary,
  type IndicatorSummaryReport,
  type OhlcvBar,
  type RatingLabel,
} from "../indicators";
import { detectAllPatterns, type DetectedPattern } from "../patterns";
import { analyzeSmc, type SmcAnalysisReport } from "../smc";


import {
  dropFormingCandle,
  dtoToBars,
  getConfirmationHorizonBars,
  round,
  timeframeToSeconds,
  type EntryConfirmationIndicatorMetrics,
  type EntryConfirmationPlan,
  type EntryConfirmationRule,
  type EntryConfirmationRuleId,
  type EntryConfirmationTrendline,
  type EntryZone,
  type StructuralTradeSetup,
  type TechnicalSignalsReport,
  type TradeExecutionPlan,
} from "./types";
function zonesOverlap(
  aLow: number,
  aHigh: number,
  bLow: number,
  bHigh: number
): boolean {
  return Math.max(aLow, bLow) <= Math.min(aHigh, bHigh);
}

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

function detectExhaustionBase(
  bars: OhlcvBar[],
  atr: number,
  drPositionPct: number | null
): TechnicalSignalsReport["exhaustionBase"] {
  if (bars.length < 25 || !Number.isFinite(atr) || atr <= 0) return null;
  const prior = bars.slice(-22, -5);
  const stall = bars.slice(-5);
  const volWindow = bars.slice(-25, -5);
  if (prior.length < 10 || stall.length < 5 || volWindow.length < 10) return null;

  const avgVol20 =
    volWindow.reduce((sum, b) => sum + Math.max(0, Number(b.volume)), 0) /
    volWindow.length;
  const stallAvgVol =
    stall.reduce((sum, b) => sum + Math.max(0, Number(b.volume)), 0) /
    stall.length;
  if (avgVol20 > 0 && stallAvgVol > avgVol20 * 0.95) return null;

  const recentCloses = stall.map((b) => b.close);
  const closeSpread = Math.max(...recentCloses) - Math.min(...recentCloses);
  if (closeSpread > atr * 0.65) return null;

  const lastClose = stall[stall.length - 1].close;
  const firstTwo = stall.slice(0, 2);
  const lastThree = stall.slice(-3);

  const priorHigh = Math.max(...prior.map((b) => b.high));
  const dropFromHigh = priorHigh - lastClose;
  const firstTwoMinClose = Math.min(...firstTwo.map((b) => b.close));
  const noNewLowerClose = lastThree.every((b) => b.close >= firstTwoMinClose - atr * 0.05);
  if (
    dropFromHigh >= atr * 2.2 &&
    (drPositionPct === null || drPositionPct <= 24) &&
    noNewLowerClose
  ) {
    const impulseAtr = round(dropFromHigh / atr, 2);
    return {
      kind: "seller_absorption_floor",
      impulseAtr,
      flatBars: stall.length,
      reason: `Seller exhaustion / flat base forming after ${impulseAtr}× ATR drop (${stall.length} flat low-volume bars) — wait for rally retest into Supply/EMA20 before shorting.`,
    };
  }

  const priorLow = Math.min(...prior.map((b) => b.low));
  const rallyFromLow = lastClose - priorLow;
  const firstTwoMaxClose = Math.max(...firstTwo.map((b) => b.close));
  const noNewHigherClose = lastThree.every((b) => b.close <= firstTwoMaxClose + atr * 0.05);
  if (
    rallyFromLow >= atr * 2.2 &&
    (drPositionPct === null || drPositionPct >= 76) &&
    noNewHigherClose
  ) {
    const impulseAtr = round(rallyFromLow / atr, 2);
    return {
      kind: "buyer_exhaustion_ceiling",
      impulseAtr,
      flatBars: stall.length,
      reason: `Buyer exhaustion / flat ceiling forming after ${impulseAtr}× ATR rally (${stall.length} flat low-volume bars) — wait for pullback into Demand/EMA20 before longing.`,
    };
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

function buildEntryConfirmationPlan(params: {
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

function computeStructuralTradeFraming(
  price: number,
  indicators: IndicatorSummaryReport,
  smc: SmcAnalysisReport,
  fib: FibonacciAnalysisReport | null,
  timeframe: Timeframe = "1h",
  bars: OhlcvBar[] = [],
  patterns: DetectedPattern[] = []
): { long: StructuralTradeSetup; short: StructuralTradeSetup } {
  const atr = indicators.volatility.atr14 ?? price * 0.015;
  const minRisk = Math.max(atr * 1.15, price * 0.004);
  const tfSec = timeframeToSeconds(timeframe);
  const timeHorizonBars =
    indicators.regime.regime === "trending_up" ||
    indicators.regime.regime === "trending_down"
      ? 24
      : 16;
  const timeHorizonHours = Math.max(
    1,
    Math.round((tfSec * timeHorizonBars) / 3600)
  );
  // Realistic reachable price range within the holding horizon (sqrt-time scaled ATR)
  const maxReachableMove = atr * Math.sqrt(timeHorizonBars) * 1.2;
  const ema20 = indicators.ema.ema20;
  const pools = smc.liquidityPools ?? [];
  const sdZones = smc.supplyDemandZones ?? [];

  // ───────────────────────── LONG SETUP (SMC + Liquidity Draw + Supply/Demand + OTE) ─────────────────────────
  const sellSideSweep = smc.liquiditySweeps.find((s) => s.side === "sell_side");
  const bullOb = smc.orderBlocks
    .filter((ob) => ob.type === "bullish" && ob.bottom < price)
    .sort((a, b) => b.bottom - a.bottom)[0];
  const bullFvg = smc.fairValueGaps
    .filter((f) => f.type === "bullish" && f.bottom < price)
    .sort((a, b) => b.top - a.top)[0];
  const nearestDemand = sdZones
    .filter((z) => z.type === "demand" && !z.broken && z.bottom < price)
    .sort((a, b) => (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) || b.top - a.top)[0];
  const nearestSupport = smc.supportResistanceZones
    .filter((z) => z.type === "support" && z.bottom < price)
    .sort((a, b) => b.price - a.price)[0];

  // Stop-loss hierarchy: 1) Beyond swept sell-side liquidity wick, 2) Below Bullish OB, 3) Below S/R swing, 4) 1.85x ATR
  // Uses noise-proof 0.40x ATR buffer + 1.15x ATR floor so routine 1h break-and-retest wicks don't trigger premature stop-outs
  const noiseFloorRisk = Math.max(minRisk, atr * 1.15);
  let longSl = price - atr * 1.85;
  let longBasis = "1.85× ATR volatility buffer";
  const sweptLow = sellSideSweep?.wickExtreme ?? sellSideSweep?.level ?? null;

  if (
    sweptLow !== null &&
    sweptLow < price &&
    price - sweptLow >= noiseFloorRisk * 0.7 &&
    price - sweptLow <= atr * 3.0
  ) {
    longSl = sweptLow - atr * 0.4;
    longBasis = "Below swept sell-side liquidity wick";
  } else if (
    bullOb &&
    price - bullOb.bottom >= noiseFloorRisk * 0.75 &&
    price - bullOb.bottom <= atr * 3.0
  ) {
    longSl = bullOb.bottom - atr * 0.4;
    longBasis = "Below unmitigated Bullish Order Block";
  } else if (
    nearestDemand &&
    price - nearestDemand.bottom >= noiseFloorRisk * 0.75 &&
    price - nearestDemand.bottom <= atr * 3.0
  ) {
    longSl = nearestDemand.bottom - atr * 0.4;
    longBasis = `Below ${nearestDemand.fresh ? "fresh " : ""}Demand Zone (${nearestDemand.pattern})`;
  } else if (
    nearestSupport &&
    price - nearestSupport.bottom >= noiseFloorRisk * 0.75 &&
    price - nearestSupport.bottom <= atr * 3.0
  ) {
    longSl = nearestSupport.bottom - atr * 0.4;
    longBasis = "Below structural Support Zone";
  }
  // Magnetic Demand / Bullish OB clearance pass: never leave SL unprotected just above a real zone
  const longShieldOb = smc.orderBlocks.find(
    (ob) =>
      ob.type === "bullish" &&
      !ob.mitigated &&
      ob.top >= longSl - atr * 0.75 &&
      ob.bottom >= price - atr * 2.9 &&
      ob.bottom < longSl
  );
  if (longShieldOb) {
    longSl = Math.min(longSl, longShieldOb.bottom - atr * 0.35);
    longBasis = "Below unmitigated Bullish Order Block";
  }
  const longShieldDemand = sdZones.find(
    (z) =>
      z.type === "demand" &&
      !z.broken &&
      z.fresh &&
      z.top >= longSl - atr * 0.75 &&
      z.bottom >= price - atr * 2.9 &&
      z.bottom < longSl
  );
  if (longShieldDemand) {
    longSl = Math.min(longSl, longShieldDemand.bottom - atr * 0.35);
    longBasis = `Below fresh Demand Zone (${longShieldDemand.pattern})`;
  }
  const longRisk = Math.max(price - longSl, noiseFloorRisk, 1e-6);
  longSl = Math.min(longSl, price - longRisk);

  // Draw-on-liquidity candidates above price (EQH, PDH, PWH, opposing Bearish FVG/OB, S/R, Fib extensions)
  const longMagnets: Array<{ price: number; label: string }> = [];
  for (const p of pools) {
    if (p.side === "buy_side" && p.price > price + longRisk * 1.25) {
      longMagnets.push({ price: p.price, label: p.label });
    }
  }
  const opposingBearFvg = smc.fairValueGaps
    .filter((f) => f.type === "bearish" && f.bottom > price + longRisk * 1.3)
    .sort((a, b) => a.bottom - b.bottom)[0];
  if (opposingBearFvg) {
    longMagnets.push({
      price: opposingBearFvg.bottom,
      label: "Opposing Bearish FVG fill",
    });
  }
  const opposingSupply = sdZones
    .filter((z) => z.type === "supply" && !z.broken && z.bottom > price + longRisk * 1.25)
    .sort((a, b) => a.bottom - b.bottom)[0];
  if (opposingSupply) {
    longMagnets.push({
      price: opposingSupply.bottom,
      label: `${opposingSupply.fresh ? "Fresh " : ""}Supply Zone (${opposingSupply.pattern})`,
    });
  }
  const opposingBearOb = smc.orderBlocks
    .filter((o) => o.type === "bearish" && o.bottom > price + longRisk * 1.35)
    .sort((a, b) => a.bottom - b.bottom)[0];
  if (opposingBearOb) {
    longMagnets.push({
      price: opposingBearOb.bottom,
      label: "Opposing Bearish Order Block",
    });
  }
  for (const z of smc.supportResistanceZones) {
    if (z.type === "resistance" && z.price > price + longRisk * 1.3) {
      longMagnets.push({ price: z.price, label: "Structural Resistance Zone" });
    }
  }
  const fibExt127 = fib?.extensions.find((e) => e.ratio === 1.272)?.price;
  const fibExt161 = fib?.extensions.find((e) => e.ratio === 1.618)?.price;
  if (fibExt127 && fibExt127 > price + longRisk * 1.4) {
    longMagnets.push({ price: fibExt127, label: "127.2% Fibonacci Extension" });
  }
  if (fibExt161 && fibExt161 > price + longRisk * 1.8) {
    longMagnets.push({ price: fibExt161, label: "161.8% Fibonacci Extension" });
  }

  const reachableLongMagnets = longMagnets
    .filter((m) => m.price <= price + maxReachableMove * 1.15)
    .sort((a, b) => a.price - b.price);

  const tp1LongMagnet = reachableLongMagnets.find(
    (m) => m.price >= price + longRisk * 1.15 && m.price <= price + maxReachableMove * 0.78
  );
  const longTp1 = tp1LongMagnet
    ? tp1LongMagnet.price
    : Math.max(
        price + longRisk * 1.15,
        Math.min(price + longRisk * 1.65, price + maxReachableMove * 0.78)
      );
  const longTp1Basis = tp1LongMagnet
    ? tp1LongMagnet.label
    : "1.65R ATR-capped structural target";

  const tp2LongMagnet = reachableLongMagnets.find(
    (m) => m.price >= longTp1 + longRisk * 0.5
  );
  const longTp2 = tp2LongMagnet
    ? tp2LongMagnet.price
    : Math.max(
        longTp1 + longRisk * 0.55,
        Math.min(price + longRisk * 2.6, price + maxReachableMove * 1.15)
      );
  const longTp2Basis = tp2LongMagnet
    ? tp2LongMagnet.label
    : "Extended ATR horizon target";

  // OTE (61.8–78.6% Fib) + OB/FVG retest entry zone
  const oteBull =
    fib && fib.direction === "uptrend" ? fib.oteZone : null;
  const obOteOverlap =
    bullOb &&
    oteBull &&
    zonesOverlap(bullOb.bottom, bullOb.top, oteBull.bottom, oteBull.top);
  const fvgOteOverlap =
    bullFvg &&
    oteBull &&
    zonesOverlap(bullFvg.bottom, bullFvg.top, oteBull.bottom, oteBull.top);
  const longExtended = ema20 !== null && price - ema20 > atr * 0.8;

  let longEntryZone: EntryZone;
  if (
    obOteOverlap &&
    bullOb &&
    oteBull &&
    bullOb.top < price &&
    price - bullOb.top <= atr * 2.4
  ) {
    longEntryZone = {
      low: round(Math.max(bullOb.bottom, oteBull.bottom)),
      high: round(Math.min(bullOb.top, oteBull.top)),
      mode: "wait_for_retest",
      basis: "Bullish OB + OTE (61.8%–78.6% Fib) confluence",
    };
  } else if (
    fvgOteOverlap &&
    bullFvg &&
    oteBull &&
    bullFvg.top < price &&
    price - bullFvg.top <= atr * 2.2
  ) {
    longEntryZone = {
      low: round(Math.max(bullFvg.bottom, oteBull.bottom)),
      high: round(Math.min(bullFvg.top, oteBull.top)),
      mode: "wait_for_retest",
      basis: "Bullish FVG + OTE (61.8%–78.6% Fib) confluence",
    };
  } else if (
    bullOb &&
    bullOb.top < price &&
    price - bullOb.top <= atr * 2.2
  ) {
    longEntryZone = {
      low: round(bullOb.bottom),
      high: round(bullOb.top),
      mode: "wait_for_retest",
      basis: "Unmitigated Bullish Order Block retest",
    };
  } else if (longExtended && ema20 !== null) {
    longEntryZone = {
      low: round(ema20 - atr * 0.2),
      high: round(ema20 + atr * 0.2),
      mode: "wait_for_retest",
      basis: "Pullback to EMA20 equilibrium (avoid chasing extension)",
    };
  } else {
    longEntryZone = {
      low: round(price - atr * 0.22),
      high: round(price + atr * 0.1),
      mode: "market",
      basis: oteBull?.inOte
        ? "Inside OTE discount zone (61.8%–78.6% Fib)"
        : smc.dealingRange?.zone === "discount"
          ? "Inside dealing-range discount (<50% equilibrium)"
          : "Current close near structural value",
    };
  }

  const longTrigger =
    sellSideSweep?.hasDisplacement
      ? "Sell-side liquidity sweep + bullish displacement confirmed"
      : smc.lastEvent?.bias === "bullish" && smc.lastEvent.type === "CHoCH"
        ? `Bullish CHoCH confirmed above $${smc.lastEvent.level}`
        : longEntryZone.mode === "wait_for_retest"
          ? `Wait for bullish rejection / LTF CHoCH inside $${longEntryZone.low}–$${longEntryZone.high}`
          : "Bullish structure & volume alignment on closed candle";

  // ───────────────────────── SHORT SETUP (SMC + Liquidity Draw + OTE) ─────────────────────────
  const buySideSweep = smc.liquiditySweeps.find((s) => s.side === "buy_side");
  const bearOb = smc.orderBlocks
    .filter((ob) => ob.type === "bearish" && ob.top > price)
    .sort((a, b) => a.top - b.top)[0];
  const bearFvg = smc.fairValueGaps
    .filter((f) => f.type === "bearish" && f.top > price)
    .sort((a, b) => a.bottom - b.bottom)[0];
  const nearestSupply = sdZones
    .filter((z) => z.type === "supply" && !z.broken && z.top > price)
    .sort((a, b) => (b.fresh ? 1 : 0) - (a.fresh ? 1 : 0) || a.bottom - b.bottom)[0];
  const nearResForSl = smc.supportResistanceZones
    .filter((z) => z.type === "resistance" && z.top > price)
    .sort((a, b) => a.price - b.price)[0];

  let shortSl = price + atr * 1.85;
  let shortBasis = "1.85× ATR volatility buffer";
  const sweptHigh = buySideSweep?.wickExtreme ?? buySideSweep?.level ?? null;

  if (
    sweptHigh !== null &&
    sweptHigh > price &&
    sweptHigh - price >= noiseFloorRisk * 0.7 &&
    sweptHigh - price <= atr * 3.0
  ) {
    shortSl = sweptHigh + atr * 0.4;
    shortBasis = "Above swept buy-side liquidity wick";
  } else if (
    bearOb &&
    bearOb.top - price >= noiseFloorRisk * 0.75 &&
    bearOb.top - price <= atr * 3.0
  ) {
    shortSl = bearOb.top + atr * 0.4;
    shortBasis = "Above unmitigated Bearish Order Block";
  } else if (
    nearestSupply &&
    nearestSupply.top - price >= noiseFloorRisk * 0.75 &&
    nearestSupply.top - price <= atr * 3.0
  ) {
    shortSl = nearestSupply.top + atr * 0.4;
    shortBasis = `Above ${nearestSupply.fresh ? "fresh " : ""}Supply Zone (${nearestSupply.pattern})`;
  } else if (
    nearResForSl &&
    nearResForSl.top - price >= noiseFloorRisk * 0.75 &&
    nearResForSl.top - price <= atr * 3.0
  ) {
    shortSl = nearResForSl.top + atr * 0.4;
    shortBasis = "Above structural Resistance Zone";
  }
  // Magnetic Supply / Bearish OB clearance pass: never leave SL unprotected just below a real zone
  const shortShieldOb = smc.orderBlocks.find(
    (ob) =>
      ob.type === "bearish" &&
      !ob.mitigated &&
      ob.bottom <= shortSl + atr * 0.75 &&
      ob.top <= price + atr * 2.9 &&
      ob.top > shortSl
  );
  if (shortShieldOb) {
    shortSl = Math.max(shortSl, shortShieldOb.top + atr * 0.35);
    shortBasis = "Above unmitigated Bearish Order Block";
  }
  const shortShieldSupply = sdZones.find(
    (z) =>
      z.type === "supply" &&
      !z.broken &&
      z.fresh &&
      z.bottom <= shortSl + atr * 0.75 &&
      z.top <= price + atr * 2.9 &&
      z.top > shortSl
  );
  if (shortShieldSupply) {
    shortSl = Math.max(shortSl, shortShieldSupply.top + atr * 0.35);
    shortBasis = `Above fresh Supply Zone (${shortShieldSupply.pattern})`;
  }
  const shortRisk = Math.max(shortSl - price, noiseFloorRisk, 1e-6);
  shortSl = Math.max(shortSl, price + shortRisk);

  // Draw-on-liquidity candidates below price (EQL, PDL, PWL, opposing Bullish FVG/OB, S/R)
  const shortMagnets: Array<{ price: number; label: string }> = [];
  for (const p of pools) {
    if (p.side === "sell_side" && p.price < price - shortRisk * 1.25) {
      shortMagnets.push({ price: p.price, label: p.label });
    }
  }
  const opposingBullFvg = smc.fairValueGaps
    .filter((f) => f.type === "bullish" && f.top < price - shortRisk * 1.3)
    .sort((a, b) => b.top - a.top)[0];
  if (opposingBullFvg) {
    shortMagnets.push({
      price: opposingBullFvg.top,
      label: "Opposing Bullish FVG fill",
    });
  }
  const opposingBullOb = smc.orderBlocks
    .filter((o) => o.type === "bullish" && o.top < price - shortRisk * 1.35)
    .sort((a, b) => b.top - a.top)[0];
  if (opposingBullOb) {
    shortMagnets.push({
      price: opposingBullOb.top,
      label: "Opposing Bullish Order Block",
    });
  }
  for (const z of smc.supportResistanceZones) {
    if (z.type === "support" && z.price < price - shortRisk * 1.3) {
      shortMagnets.push({ price: z.price, label: "Structural Support Zone" });
    }
  }
  if (fib?.direction === "downtrend") {
    if (fibExt127 && fibExt127 > 0 && fibExt127 < price - shortRisk * 1.4) {
      shortMagnets.push({ price: fibExt127, label: "127.2% Fibonacci Extension" });
    }
    if (fibExt161 && fibExt161 > 0 && fibExt161 < price - shortRisk * 1.8) {
      shortMagnets.push({ price: fibExt161, label: "161.8% Fibonacci Extension" });
    }
  }

  const minReachableShortPrice = Math.max(
    0.000001,
    price - maxReachableMove * 1.15
  );
  const reachableShortMagnets = shortMagnets
    .filter((m) => m.price >= minReachableShortPrice && m.price > 0)
    .sort((a, b) => b.price - a.price);

  const tp1ShortMagnet = reachableShortMagnets.find(
    (m) =>
      m.price <= price - shortRisk * 1.15 &&
      m.price >= Math.max(0.000001, price - maxReachableMove * 0.78)
  );
  const shortTp1 = tp1ShortMagnet
    ? tp1ShortMagnet.price
    : Math.max(
        0.000001,
        Math.min(
          price - shortRisk * 1.15,
          Math.max(price - shortRisk * 1.65, price - maxReachableMove * 0.78)
        )
      );
  const shortTp1Basis = tp1ShortMagnet
    ? tp1ShortMagnet.label
    : "1.65R ATR-capped structural target";

  const tp2ShortMagnet = reachableShortMagnets.find(
    (m) => m.price <= shortTp1 - shortRisk * 0.5
  );
  const shortTp2 = tp2ShortMagnet
    ? tp2ShortMagnet.price
    : Math.max(
        0.000001,
        Math.min(
          shortTp1 - shortRisk * 0.55,
          Math.max(price - shortRisk * 2.6, price - maxReachableMove * 1.15)
        )
      );
  const shortTp2Basis = tp2ShortMagnet
    ? tp2ShortMagnet.label
    : "Extended ATR horizon target";

  const oteBear =
    fib && fib.direction === "downtrend" ? fib.oteZone : null;
  const bearObOteOverlap =
    bearOb &&
    oteBear &&
    zonesOverlap(bearOb.bottom, bearOb.top, oteBear.bottom, oteBear.top);
  const bearFvgOteOverlap =
    bearFvg &&
    oteBear &&
    zonesOverlap(bearFvg.bottom, bearFvg.top, oteBear.bottom, oteBear.top);
  const shortExtended = ema20 !== null && ema20 - price > atr * 0.8;

  let shortEntryZone: EntryZone;
  if (
    bearObOteOverlap &&
    bearOb &&
    oteBear &&
    bearOb.bottom > price &&
    bearOb.bottom - price <= atr * 2.4
  ) {
    shortEntryZone = {
      low: round(Math.max(bearOb.bottom, oteBear.bottom)),
      high: round(Math.min(bearOb.top, oteBear.top)),
      mode: "wait_for_retest",
      basis: "Bearish OB + OTE (61.8%–78.6% Fib) confluence",
    };
  } else if (
    bearFvgOteOverlap &&
    bearFvg &&
    oteBear &&
    bearFvg.bottom > price &&
    bearFvg.bottom - price <= atr * 2.2
  ) {
    shortEntryZone = {
      low: round(Math.max(bearFvg.bottom, oteBear.bottom)),
      high: round(Math.min(bearFvg.top, oteBear.top)),
      mode: "wait_for_retest",
      basis: "Bearish FVG + OTE (61.8%–78.6% Fib) confluence",
    };
  } else if (
    bearOb &&
    bearOb.bottom > price &&
    bearOb.bottom - price <= atr * 2.2
  ) {
    shortEntryZone = {
      low: round(bearOb.bottom),
      high: round(bearOb.top),
      mode: "wait_for_retest",
      basis: "Unmitigated Bearish Order Block retest",
    };
  } else if (shortExtended && ema20 !== null) {
    shortEntryZone = {
      low: round(ema20 - atr * 0.2),
      high: round(ema20 + atr * 0.2),
      mode: "wait_for_retest",
      basis: "Rally retest to EMA20 equilibrium (avoid chasing drop)",
    };
  } else {
    shortEntryZone = {
      low: round(price - atr * 0.1),
      high: round(price + atr * 0.22),
      mode: "market",
      basis: oteBear?.inOte
        ? "Inside OTE premium zone (61.8%–78.6% Fib)"
        : smc.dealingRange?.zone === "premium"
          ? "Inside dealing-range premium (>50% equilibrium)"
          : "Current close near structural value",
    };
  }

  const shortTrigger =
    buySideSweep?.hasDisplacement
      ? "Buy-side liquidity sweep + bearish displacement confirmed"
      : smc.lastEvent?.bias === "bearish" && smc.lastEvent.type === "CHoCH"
        ? `Bearish CHoCH confirmed below $${smc.lastEvent.level}`
        : shortEntryZone.mode === "wait_for_retest"
          ? `Wait for bearish rejection / LTF CHoCH inside $${shortEntryZone.low}–$${shortEntryZone.high}`
          : "Bearish structure & volume alignment on closed candle";

  const rLongSl = round(Math.max(0, longSl));
  let rLongTp1 = round(longTp1);
  let rLongTp2 = round(longTp2);

  const rShortSl = round(shortSl);
  let rShortTp1 = round(shortTp1);
  let rShortTp2 = round(shortTp2);

  // Strict monotonic entry-zone clamp before building confirmation plan (never invert Retest vs SL)
  if (longEntryZone.low <= rLongSl + atr * 0.25) {
    longEntryZone = {
      ...longEntryZone,
      low: round(Math.min(price, rLongSl + atr * 0.3)),
    };
    longEntryZone.high = round(Math.max(longEntryZone.high, longEntryZone.low));
  }
  if (shortEntryZone.high >= rShortSl - atr * 0.25) {
    shortEntryZone = {
      ...shortEntryZone,
      high: round(Math.max(price, rShortSl - atr * 0.3)),
    };
    shortEntryZone.low = round(Math.min(shortEntryZone.low, shortEntryZone.high));
  }

  const longConfirmation = buildEntryConfirmationPlan({
    direction: "long",
    price,
    stopLoss: rLongSl,
    atr,
    entryZone: longEntryZone,
    smc,
    bars,
    nearestKeyLevel:
      bullOb?.top ?? nearestSupport?.price ?? bullFvg?.top ?? ema20 ?? null,
    timeframe,
    indicators,
    patterns,
  });

  const shortConfirmation = buildEntryConfirmationPlan({
    direction: "short",
    price,
    stopLoss: rShortSl,
    atr,
    entryZone: shortEntryZone,
    smc,
    bars,
    nearestKeyLevel:
      bearOb?.bottom ?? nearResForSl?.price ?? bearFvg?.bottom ?? ema20 ?? null,
    timeframe,
    indicators,
    patterns,
  });

  // Strict monotonic level invariant (guarantees SL is always outside Retest & Entry Zone)
  longConfirmation.retestLevel = round(
    Math.max(longConfirmation.retestLevel, rLongSl + atr * 0.25)
  );
  longConfirmation.zoneLow = round(
    Math.max(longConfirmation.zoneLow, rLongSl + atr * 0.2)
  );
  longConfirmation.zoneHigh = round(
    Math.max(longConfirmation.zoneHigh, longConfirmation.zoneLow)
  );

  shortConfirmation.retestLevel = round(
    Math.min(shortConfirmation.retestLevel, rShortSl - atr * 0.25)
  );
  shortConfirmation.zoneHigh = round(
    Math.min(shortConfirmation.zoneHigh, rShortSl - atr * 0.2)
  );
  shortConfirmation.zoneLow = round(
    Math.min(shortConfirmation.zoneLow, shortConfirmation.zoneHigh)
  );

  // Single canonical post-confirmation trade entry point for each direction.
  // Recompute real risk and TP1/TP2 R:R strictly from this post-confirmation entry.
  const rawLongPostEntry = longConfirmation.postConfirmationEntryPrice;
  const rLongEntry = round(
    rawLongPostEntry > rLongSl && rawLongPostEntry < rLongTp1
      ? rawLongPostEntry
      : price
  );
  longConfirmation.postConfirmationEntryPrice = rLongEntry;
  const longPostRisk = Math.max(rLongEntry - rLongSl, 1e-6);
  if (!tp1LongMagnet && (rLongTp1 - rLongEntry) / longPostRisk < 1.1) {
    rLongTp1 = round(
      Math.max(
        rLongTp1,
        Math.min(price + maxReachableMove * 0.88, rLongEntry + longPostRisk * 1.15)
      )
    );
    if (rLongTp2 < rLongTp1 + longPostRisk * 0.45) {
      rLongTp2 = round(rLongTp1 + longPostRisk * 0.45);
    }
  }

  const rawShortPostEntry = shortConfirmation.postConfirmationEntryPrice;
  const rShortEntry = round(
    rawShortPostEntry < rShortSl && rawShortPostEntry > rShortTp1
      ? rawShortPostEntry
      : price
  );
  shortConfirmation.postConfirmationEntryPrice = rShortEntry;
  const shortPostRisk = Math.max(rShortSl - rShortEntry, 1e-6);
  if (!tp1ShortMagnet && (rShortEntry - rShortTp1) / shortPostRisk < 1.1) {
    rShortTp1 = round(
      Math.max(
        0.000001,
        Math.min(
          rShortTp1,
          Math.max(price - maxReachableMove * 0.88, rShortEntry - shortPostRisk * 1.15)
        )
      )
    );
    if (rShortTp2 > rShortTp1 - shortPostRisk * 0.45) {
      rShortTp2 = round(Math.max(0.000001, rShortTp1 - shortPostRisk * 0.45));
    }
  }

  return {
    long: {
      direction: "long",
      entry: rLongEntry,
      stopLoss: rLongSl,
      target1: rLongTp1,
      target2: rLongTp2,
      riskReward1: round(Math.max(0, (rLongTp1 - rLongEntry) / longPostRisk), 2),
      riskReward2: round(Math.max(0, (rLongTp2 - rLongEntry) / longPostRisk), 2),
      invalidationBasis: longBasis,
      entryZone: longEntryZone,
      timeHorizonHours,
      timeHorizonBars,
      executionPlan: {
        tp1AllocationPercent: 50,
        tp2AllocationPercent: 50,
        moveStopToBreakEvenAtTp1: true,
        trailMethod: "Move stop to entry ($" + rLongEntry + ") at TP1; trail under 1h higher lows",
        entryTrigger: longTrigger,
        target1Basis: longTp1Basis,
        target2Basis: longTp2Basis,
        summary: `Take 50% profit at TP1 ($${rLongTp1} · ${longTp1Basis}), shift stop-loss to break-even ($${rLongEntry}), and hold 50% runner for TP2 ($${rLongTp2} · ${longTp2Basis}).`,
        entryConfirmation: longConfirmation,
      },
      scenario: {
        baseCase: `Hold above $${rLongSl} and draw toward TP1 ($${rLongTp1} · ${longTp1Basis}) within ~${timeHorizonHours}h.`,
        invalidationCase: `Closed candle below $${rLongSl} (${longBasis}) invalidates the long setup.`,
      },
    },
    short: {
      direction: "short",
      entry: rShortEntry,
      stopLoss: rShortSl,
      target1: rShortTp1,
      target2: rShortTp2,
      riskReward1: round(Math.max(0, (rShortEntry - rShortTp1) / shortPostRisk), 2),
      riskReward2: round(Math.max(0, (rShortEntry - rShortTp2) / shortPostRisk), 2),
      invalidationBasis: shortBasis,
      entryZone: shortEntryZone,
      timeHorizonHours,
      timeHorizonBars,
      executionPlan: {
        tp1AllocationPercent: 50,
        tp2AllocationPercent: 50,
        moveStopToBreakEvenAtTp1: true,
        trailMethod: "Move stop to entry ($" + rShortEntry + ") at TP1; trail above 1h lower highs",
        entryTrigger: shortTrigger,
        target1Basis: shortTp1Basis,
        target2Basis: shortTp2Basis,
        summary: `Take 50% profit at TP1 ($${rShortTp1} · ${shortTp1Basis}), shift stop-loss to break-even ($${rShortEntry}), and hold 50% runner for TP2 ($${rShortTp2} · ${shortTp2Basis}).`,
        entryConfirmation: shortConfirmation,
      },
      scenario: {
        baseCase: `Stay capped below $${rShortSl} and draw toward TP1 ($${rShortTp1} · ${shortTp1Basis}) within ~${timeHorizonHours}h.`,
        invalidationCase: `Closed candle above $${rShortSl} (${shortBasis}) invalidates the short setup.`,
      },
    },
  };
}

export function analyzeTechnicalSignals(
  symbol: string,
  market: MarketCategory,
  timeframe: Timeframe,
  bars: OhlcvBar[]
): TechnicalSignalsReport {
  const indicators = computeIndicatorSummary(bars);
  const patterns = detectAllPatterns(bars);
  const smc = analyzeSmc(bars);
  const fibonacci = analyzeFibonacci(bars);
  const tradeFraming = computeStructuralTradeFraming(
    indicators.lastPrice,
    indicators,
    smc,
    fibonacci,
    timeframe,
    bars,
    patterns
  );

  const bias: "bullish" | "bearish" | "neutral" =
    indicators.rating.score >= 15
      ? "bullish"
      : indicators.rating.score <= -15
        ? "bearish"
        : "neutral";

  const ratingLabel = indicators.rating.overall.replace("_", " ").toUpperCase();
  const topPattern = patterns[0]?.name;
  const headline = topPattern
    ? `${ratingLabel} (${indicators.rating.score > 0 ? "+" : ""}${indicators.rating.score}) · ${smc.wyckoffPhase.toUpperCase()} · ${topPattern} detected`
    : `${ratingLabel} (${indicators.rating.score > 0 ? "+" : ""}${indicators.rating.score}) · Structure: ${smc.marketStructure} · Wyckoff: ${smc.wyckoffPhase}`;

  const fibAtr = indicators.volatility.atr14 ?? indicators.lastPrice * 0.015;
  const exhaustionBase = detectExhaustionBase(
    bars,
    fibAtr,
    smc.dealingRange?.positionPct ?? null
  );

  return {
    symbol,
    market,
    timeframe,
    analyzedAt: new Date().toISOString(),
    barsAnalyzed: bars.length,
    disclaimer:
      "Deterministic technical signals for decision support only — not financial advice.",
    summary: {
      rating: indicators.rating.overall,
      score: indicators.rating.score,
      bias,
      headline,
    },
    indicators,
    patterns,
    smc,
    fibonacci,
    exhaustionBase,
    tradeFraming,
  };
}

