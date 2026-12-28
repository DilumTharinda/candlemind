import type { CandleDto, MarketCategory, Timeframe } from "../../schemas/market";
import { type FibonacciAnalysisReport } from "../fibonacci";
import {
  type IndicatorSummaryReport,
  type OhlcvBar,
  type RatingLabel,
} from "../indicators";
import { type DetectedPattern } from "../patterns";
import { type SmcAnalysisReport } from "../smc";
import {
  getConfirmationHorizonBars,
  round,
  timeframeToSeconds,
  type EntryConfirmationIndicatorMetrics,
  type EntryConfirmationPlan,
  type EntryConfirmationRule,
  type EntryConfirmationRuleId,
  type EntryConfirmationTrendline,
  type EntryZone,
} from "../green-light";

export {
  getConfirmationHorizonBars,
  round,
  timeframeToSeconds,
  type EntryConfirmationIndicatorMetrics,
  type EntryConfirmationPlan,
  type EntryConfirmationRule,
  type EntryConfirmationRuleId,
  type EntryConfirmationTrendline,
  type EntryZone,
};

export interface TradeExecutionPlan {
  tp1AllocationPercent: number;
  tp2AllocationPercent: number;
  moveStopToBreakEvenAtTp1: boolean;
  trailMethod: string;
  entryTrigger: string;
  target1Basis: string;
  target2Basis: string;
  summary: string;
  entryConfirmation?: EntryConfirmationPlan;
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
  /** Pullback retest entry zone (OB/FVG + OTE 61.8–78.6% confluence) */
  entryZone: EntryZone;
  /** Expected holding horizon scaled by timeframe & volatility */
  timeHorizonHours: number;
  timeHorizonBars: number;
  /** Institutional execution plan: partial TP1, break-even stop shift, draw-on-liquidity basis */
  executionPlan: TradeExecutionPlan;
  /** Scenario framing instead of illustrative-only path */
  scenario: {
    baseCase: string;
    invalidationCase: string;
  };
}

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
  exhaustionBase?: {
    kind: "seller_absorption_floor" | "buyer_exhaustion_ceiling";
    impulseAtr: number;
    flatBars: number;
    reason: string;
  } | null;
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

