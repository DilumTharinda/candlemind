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

export interface EntryZone {
  low: number;
  high: number;
  mode: "market" | "wait_for_retest";
  basis: string;
}

export interface StructuralTradeSetup {
  direction: "long" | "short";
  entry: number;
  stopLoss: number;
  target1: number;
  target2: number;
  riskReward1: number;
  riskReward2: number;
  invalidationBasis: string;
  /** Phase C: Pullback retest entry zone when price is extended */
  entryZone: EntryZone;
  /** Phase C: Expected holding horizon scaled by timeframe & volatility */
  timeHorizonHours: number;
  timeHorizonBars: number;
  /** Phase C: Scenario framing instead of illustrative-only path */
  scenario: {
    baseCase: string;
    invalidationCase: string;
  };
}

export function timeframeToSeconds(tf: Timeframe): number {
  switch (tf) {
    case "1m": return 60;
    case "3m": return 180;
    case "5m": return 300;
    case "15m": return 900;
    case "30m": return 1800;
    case "1h": return 3600;
    case "2h": return 7200;
    case "4h": return 14400;
    case "6h": return 21600;
    case "8h": return 28800;
    case "12h": return 43200;
    case "1d": return 86400;
    case "3d": return 259200;
    case "1w": return 604800;
    case "1M": return 2592000;
    default: return 3600;
  }
}

/**
 * Phase B: Strips the currently-forming live candle so signals, indicators,
 * and SMC structure only evaluate finalized closed candles (eliminating intra-bar flipping!).
 */
export function dropFormingCandle(
  bars: OhlcvBar[],
  timeframe: Timeframe,
  nowSec: number = Math.floor(Date.now() / 1000)
): { closedBars: OhlcvBar[]; formingBar: OhlcvBar | null } {
  if (bars.length < 3) {
    return { closedBars: bars, formingBar: null };
  }
  const last = bars[bars.length - 1];
  const tfSec = timeframeToSeconds(timeframe);
  if (nowSec < last.time + tfSec) {
    return { closedBars: bars.slice(0, -1), formingBar: last };
  }
  return { closedBars: bars, formingBar: null };
}

export interface TechnicalSignalsReport {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  analyzedAt: string;
  barsAnalyzed: number;
  disclaimer: string;
  summary: {
    rating: RatingLabel;
    score: number;
    bias: "bullish" | "bearish" | "neutral";
    headline: string;
  };
  indicators: IndicatorSummaryReport;
  patterns: DetectedPattern[];
  smc: SmcAnalysisReport;
  fibonacci: FibonacciAnalysisReport | null;
  tradeFraming: {
    long: StructuralTradeSetup;
    short: StructuralTradeSetup;
  };
}

export interface MtfTimeframeBias {
  timeframe: Timeframe;
  rating: RatingLabel;
  score: number;
  bias: "bullish" | "bearish" | "neutral";
  rsi14: number | null;
  marketStructure: "bullish" | "bearish" | "ranging";
}

export interface MultiTimeframeAlignmentReport {
  symbol: string;
  market: MarketCategory;
  analyzedAt: string;
  overallBias: "bullish" | "bearish" | "mixed";
  confluenceScore: number; // 0 to 100
  timeframes: MtfTimeframeBias[];
}

function round(val: number, decimals = 6): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

export function dtoToBars(candles: CandleDto[]): OhlcvBar[] {
  return candles.map((c) => ({
    time: c.time,
    open: Number(c.open),
    high: Number(c.high),
    low: Number(c.low),
    close: Number(c.close),
    volume: Number(c.volume),
  }));
}

function computeStructuralTradeFraming(
  price: number,
  indicators: IndicatorSummaryReport,
  smc: SmcAnalysisReport,
  fib: FibonacciAnalysisReport | null,
  timeframe: Timeframe = "1h"
): { long: StructuralTradeSetup; short: StructuralTradeSetup } {
  const atr = indicators.volatility.atr14 ?? price * 0.015;
  const minRisk = Math.max(atr * 1.2, price * 0.004);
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
  const maxReachableMove = atr * Math.sqrt(timeHorizonBars) * 1.15;
  const ema20 = indicators.ema.ema20;

  // LONG setup: Stop-loss below nearest bullish Order Block or support zone (fallback 1.5 * ATR)
  const bullOb = smc.orderBlocks
    .filter((ob) => ob.type === "bullish" && ob.bottom < price)
    .sort((a, b) => b.bottom - a.bottom)[0];
  const nearestSupport = smc.supportResistanceZones
    .filter((z) => z.type === "support" && z.bottom < price)
    .sort((a, b) => b.price - a.price)[0];

  let longSl = price - atr * 1.5;
  let longBasis = "1.5× ATR volatility buffer";
  if (bullOb && price - bullOb.bottom >= minRisk * 0.5 && price - bullOb.bottom <= atr * 4) {
    longSl = bullOb.bottom - atr * 0.25;
    longBasis = "Below nearest Bullish Order Block";
  } else if (
    nearestSupport &&
    price - nearestSupport.bottom >= minRisk * 0.5 &&
    price - nearestSupport.bottom <= atr * 4
  ) {
    longSl = nearestSupport.bottom - atr * 0.25;
    longBasis = "Below nearest Support Zone";
  }
  const longRisk = Math.max(price - longSl, 1e-6);

  const nearestRes = smc.supportResistanceZones
    .filter((z) => z.type === "resistance" && z.price > price + longRisk * 1.2)
    .sort((a, b) => a.price - b.price)[0];
  const fibExt127 = fib?.extensions.find((e) => e.ratio === 1.272)?.price;
  const fibExt161 = fib?.extensions.find((e) => e.ratio === 1.618)?.price;

  const longTp1Raw =
    nearestRes && nearestRes.price > price + longRisk * 1.4
      ? nearestRes.price
      : price + longRisk * 2;
  const longTp1 = Math.min(longTp1Raw, price + maxReachableMove * 0.8);
  const longTp2Raw =
    fibExt161 && fibExt161 > longTp1
      ? fibExt161
      : fibExt127 && fibExt127 > longTp1
        ? fibExt127
        : price + longRisk * 3;
  const longTp2 = Math.max(
    longTp1 + longRisk * 0.4,
    Math.min(longTp2Raw, price + maxReachableMove * 1.1)
  );

  // Retest entry zone for LONG when price is extended > 0.8 ATR above EMA20
  const longExtended = ema20 !== null && price - ema20 > atr * 0.8;
  const longEntryZone: EntryZone =
    bullOb && bullOb.top < price && price - bullOb.top <= atr * 2.2
      ? {
          low: round(bullOb.bottom),
          high: round(bullOb.top),
          mode: "wait_for_retest",
          basis: "Bullish Order Block retest zone",
        }
      : longExtended && ema20 !== null
        ? {
            low: round(ema20 - atr * 0.2),
            high: round(ema20 + atr * 0.2),
            mode: "wait_for_retest",
            basis: "Pullback to EMA20 mean (avoid chasing extended price)",
          }
        : {
            low: round(price - atr * 0.25),
            high: round(price + atr * 0.1),
            mode: "market",
            basis: "Current close near value",
          };

  // SHORT setup: Stop-loss above nearest bearish Order Block or resistance zone
  const bearOb = smc.orderBlocks
    .filter((ob) => ob.type === "bearish" && ob.top > price)
    .sort((a, b) => a.top - b.top)[0];
  const nearResForSl = smc.supportResistanceZones
    .filter((z) => z.type === "resistance" && z.top > price)
    .sort((a, b) => a.price - b.price)[0];

  let shortSl = price + atr * 1.5;
  let shortBasis = "1.5× ATR volatility buffer";
  if (bearOb && bearOb.top - price >= minRisk * 0.5 && bearOb.top - price <= atr * 4) {
    shortSl = bearOb.top + atr * 0.25;
    shortBasis = "Above nearest Bearish Order Block";
  } else if (
    nearResForSl &&
    nearResForSl.top - price >= minRisk * 0.5 &&
    nearResForSl.top - price <= atr * 4
  ) {
    shortSl = nearResForSl.top + atr * 0.25;
    shortBasis = "Above nearest Resistance Zone";
  }
  const shortRisk = Math.max(shortSl - price, 1e-6);

  const shortTargetSup = smc.supportResistanceZones
    .filter((z) => z.type === "support" && z.price < price - shortRisk * 1.2)
    .sort((a, b) => b.price - a.price)[0];

  const shortTp1Raw = Math.max(
    0.000001,
    shortTargetSup && shortTargetSup.price < price - shortRisk * 1.4
      ? shortTargetSup.price
      : price - shortRisk * 2
  );
  const shortTp1 = Math.max(shortTp1Raw, price - maxReachableMove * 0.8);
  const shortTp2Raw = Math.max(
    0.000001,
    Math.min(shortTp1 - shortRisk * 0.5, price - shortRisk * 3)
  );
  const shortTp2 = Math.max(
    0.000001,
    Math.min(
      shortTp1 - shortRisk * 0.4,
      Math.max(shortTp2Raw, price - maxReachableMove * 1.1)
    )
  );

  // Retest entry zone for SHORT when price is extended > 0.8 ATR below EMA20
  const shortExtended = ema20 !== null && ema20 - price > atr * 0.8;
  const shortEntryZone: EntryZone =
    bearOb && bearOb.bottom > price && bearOb.bottom - price <= atr * 2.2
      ? {
          low: round(bearOb.bottom),
          high: round(bearOb.top),
          mode: "wait_for_retest",
          basis: "Bearish Order Block retest zone",
        }
      : shortExtended && ema20 !== null
        ? {
            low: round(ema20 - atr * 0.2),
            high: round(ema20 + atr * 0.2),
            mode: "wait_for_retest",
            basis: "Rally retest to EMA20 mean (avoid chasing extended drop)",
          }
        : {
            low: round(price - atr * 0.1),
            high: round(price + atr * 0.25),
            mode: "market",
            basis: "Current close near value",
          };

  return {
    long: {
      direction: "long",
      entry: round(price),
      stopLoss: round(Math.max(0, longSl)),
      target1: round(longTp1),
      target2: round(longTp2),
      riskReward1: round((longTp1 - price) / longRisk, 2),
      riskReward2: round((longTp2 - price) / longRisk, 2),
      invalidationBasis: longBasis,
      entryZone: longEntryZone,
      timeHorizonHours,
      timeHorizonBars,
      scenario: {
        baseCase: `Hold above $${round(Math.max(0, longSl))} and reach TP1 ($${round(longTp1)}) within ~${timeHorizonHours}h (ATR-scaled range).`,
        invalidationCase: `Close below $${round(Math.max(0, longSl))} (${longBasis}) invalidates the long thesis.`,
      },
    },
    short: {
      direction: "short",
      entry: round(price),
      stopLoss: round(shortSl),
      target1: round(shortTp1),
      target2: round(shortTp2),
      riskReward1: round((price - shortTp1) / shortRisk, 2),
      riskReward2: round((price - shortTp2) / shortRisk, 2),
      invalidationBasis: shortBasis,
      entryZone: shortEntryZone,
      timeHorizonHours,
      timeHorizonBars,
      scenario: {
        baseCase: `Stay capped below $${round(shortSl)} and reach TP1 ($${round(shortTp1)}) within ~${timeHorizonHours}h (ATR-scaled range).`,
        invalidationCase: `Close above $${round(shortSl)} (${shortBasis}) invalidates the short thesis.`,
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
    timeframe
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

const MTF_LIST: Timeframe[] = ["15m", "1h", "4h", "1d"];

export async function analyzeMultiTimeframeAlignment(
  symbol: string,
  market: MarketCategory
): Promise<MultiTimeframeAlignmentReport> {
  const settled = await Promise.allSettled(
    MTF_LIST.map(async (tf) => {
      const candles = await fetchCandlesFromExchange(symbol, tf, 220, market);
      const bars = dtoToBars(candles);
      if (bars.length < 20) {
        return {
          timeframe: tf,
          rating: "neutral" as RatingLabel,
          score: 0,
          bias: "neutral" as const,
          rsi14: null,
          marketStructure: "ranging" as const,
        };
      }
      const ind = computeIndicatorSummary(bars);
      const smc = analyzeSmc(bars);
      const bias: "bullish" | "bearish" | "neutral" =
        ind.rating.score >= 15
          ? "bullish"
          : ind.rating.score <= -15
            ? "bearish"
            : "neutral";
      return {
        timeframe: tf,
        rating: ind.rating.overall,
        score: ind.rating.score,
        bias,
        rsi14: ind.oscillators.rsi14,
        marketStructure: smc.marketStructure,
      };
    })
  );

  const timeframes: MtfTimeframeBias[] = settled.map((res, idx) =>
    res.status === "fulfilled"
      ? res.value
      : {
          timeframe: MTF_LIST[idx],
          rating: "neutral",
          score: 0,
          bias: "neutral",
          rsi14: null,
          marketStructure: "ranging",
        }
  );

  const bullCount = timeframes.filter((t) => t.bias === "bullish").length;
  const bearCount = timeframes.filter((t) => t.bias === "bearish").length;
  const dominant = Math.max(bullCount, bearCount);
  const confluenceScore = Math.round((dominant / timeframes.length) * 100);
  const overallBias: "bullish" | "bearish" | "mixed" =
    bullCount > bearCount && bullCount >= 2
      ? "bullish"
      : bearCount > bullCount && bearCount >= 2
        ? "bearish"
        : "mixed";

  return {
    symbol,
    market,
    analyzedAt: new Date().toISOString(),
    overallBias,
    confluenceScore,
    timeframes,
  };
}
