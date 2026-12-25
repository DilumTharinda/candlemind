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
        ? "Retest & Hold Entry"
        : isLong
          ? "Zone Retest / Liquidity Sweep"
          : "Resistance Reject / Sweep",
      detail: `${retestDesc} (low pullback vol ≤ ${maxPullbackVolumeRatio}× or sweep wick)`,
      required: true,
    };
    const closeRule: EntryConfirmationRule = {
      id: "candle_close",
      label: isBreakFirst
        ? isLong
          ? "Breakout Bullish Close"
          : "Breakdown Bearish Close"
        : isLong
          ? "Strong Bullish Close"
          : "Strong Bearish Close",
      detail: `${closeDesc} (close in ${isLong ? "top" : "bottom"} 35% of candle body)`,
      required: true,
    };
    const sharedTail: EntryConfirmationRule[] = [
      {
        id: "volume_expansion",
        label: "Expansion Volume",
        detail: `${isBreakFirst ? "Breakout" : "Confirming"} candle volume ≥ ${minConfirmVolumeRatio}× 20-bar average`,
        required: true,
      },
      {
        id: "leader_alignment",
        label: "Market Leader Alignment",
        detail: isLong
          ? "BTC/market leader holding structure (not breaking down)"
          : "BTC/market leader weak or rejecting resistance",
        required: false,
      },
      {
        id: "invalidation_freshness",
        label: "Stop-Loss & Window Intact",
        detail: `SL ${isLong ? "below" : "above"} $${fmtLevel(stopLoss)} (+${stopHuntBufferAtr}× ATR buffer) · expires in ${maxConfirmationBars} bars`,
        required: true,
      },
    ];
    return isBreakFirst
      ? [closeRule, retestRule, ...sharedTail]
      : [retestRule, closeRule, ...sharedTail];
  };

  const makeEntryActionSummary = (
    style: EntryConfirmationPlan["setupStyle"],
    retestLvl: number,
    confirmLvl: number
  ): string => {
    if (style === "trendline_break" || style === "break_and_retest") {
      return isLong
        ? `After candle closes above $${fmtLevel(confirmLvl)}, enter LONG on retest at $${fmtLevel(retestLvl)}.`
        : `After candle closes below $${fmtLevel(confirmLvl)}, enter SHORT on retest at $${fmtLevel(retestLvl)}.`;
    }
    return isLong
      ? `After zone retest near $${fmtLevel(retestLvl)}, enter LONG on confirmed close at $${fmtLevel(confirmLvl)}.`
      : `After zone retest near $${fmtLevel(retestLvl)}, enter SHORT on confirmed close at $${fmtLevel(confirmLvl)}.`;
  };

  // 1. Trendline Break & Retest
  if (trendline && entryZone.mode === "market") {
    const confirmPrice = isLong
      ? round(Math.max(price + atr * 0.22, trendline.breakoutPrice + atr * 0.14))
      : round(Math.max(0.000001, Math.min(price - atr * 0.22, trendline.breakoutPrice - atr * 0.14)));
    const retestLevel = round(trendline.breakoutPrice);
    const zoneLow = round(Math.min(entryZone.low, retestLevel - atr * 0.15));
    const zoneHigh = round(Math.max(entryZone.high, retestLevel + atr * 0.15));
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

  if (hasAlignedBreak && entryZone.mode === "market") {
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
  bars: OhlcvBar[] = []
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
    price - sweptLow <= atr * 2.8
  ) {
    longSl = sweptLow - atr * 0.4;
    longBasis = "Below swept sell-side liquidity wick";
  } else if (
    bullOb &&
    price - bullOb.bottom >= noiseFloorRisk * 0.75 &&
    price - bullOb.bottom <= atr * 2.8
  ) {
    longSl = bullOb.bottom - atr * 0.4;
    longBasis = "Below unmitigated Bullish Order Block";
  } else if (
    nearestDemand &&
    price - nearestDemand.bottom >= noiseFloorRisk * 0.75 &&
    price - nearestDemand.bottom <= atr * 2.8
  ) {
    longSl = nearestDemand.bottom - atr * 0.4;
    longBasis = `Below ${nearestDemand.fresh ? "fresh " : ""}Demand Zone (${nearestDemand.pattern})`;
  } else if (
    nearestSupport &&
    price - nearestSupport.bottom >= noiseFloorRisk * 0.75 &&
    price - nearestSupport.bottom <= atr * 2.8
  ) {
    longSl = nearestSupport.bottom - atr * 0.4;
    longBasis = "Below structural Support Zone";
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
    sweptHigh - price <= atr * 2.8
  ) {
    shortSl = sweptHigh + atr * 0.4;
    shortBasis = "Above swept buy-side liquidity wick";
  } else if (
    bearOb &&
    bearOb.top - price >= noiseFloorRisk * 0.75 &&
    bearOb.top - price <= atr * 2.8
  ) {
    shortSl = bearOb.top + atr * 0.4;
    shortBasis = "Above unmitigated Bearish Order Block";
  } else if (
    nearestSupply &&
    nearestSupply.top - price >= noiseFloorRisk * 0.75 &&
    nearestSupply.top - price <= atr * 2.8
  ) {
    shortSl = nearestSupply.top + atr * 0.4;
    shortBasis = `Above ${nearestSupply.fresh ? "fresh " : ""}Supply Zone (${nearestSupply.pattern})`;
  } else if (
    nearResForSl &&
    nearResForSl.top - price >= noiseFloorRisk * 0.75 &&
    nearResForSl.top - price <= atr * 2.8
  ) {
    shortSl = nearResForSl.top + atr * 0.4;
    shortBasis = "Above structural Resistance Zone";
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
  const rLongTp1 = round(longTp1);
  const rLongTp2 = round(longTp2);

  const rShortSl = round(shortSl);
  const rShortTp1 = round(shortTp1);
  const rShortTp2 = round(shortTp2);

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
  });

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

  const rawShortPostEntry = shortConfirmation.postConfirmationEntryPrice;
  const rShortEntry = round(
    rawShortPostEntry < rShortSl && rawShortPostEntry > rShortTp1
      ? rawShortPostEntry
      : price
  );
  shortConfirmation.postConfirmationEntryPrice = rShortEntry;
  const shortPostRisk = Math.max(rShortSl - rShortEntry, 1e-6);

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
    bars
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
    tradeFraming,
  };
}

