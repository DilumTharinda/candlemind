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
import { buildEntryConfirmationPlan } from "../green-light";
function zonesOverlap(
  aLow: number,
  aHigh: number,
  bLow: number,
  bHigh: number
): boolean {
  return Math.max(aLow, bLow) <= Math.min(aHigh, bHigh);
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

