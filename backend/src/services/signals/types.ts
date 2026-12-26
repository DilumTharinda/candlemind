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

export interface EntryConfirmationTrendline {
  p1: { time: number; price: number };
  p2: { time: number; price: number };
  breakoutPrice: number;
}

export type EntryConfirmationRuleId =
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

export interface EntryConfirmationRule {
  id: EntryConfirmationRuleId;
  label: string;
  detail: string;
  required: boolean;
}

export interface EntryConfirmationIndicatorMetrics {
  adx?: number | null;
  mfi?: number | null;
  rsi?: number | null;
  stochRsi?: number | null;
  cmf?: number | null;
  supertrendAligned?: boolean | null;
  bbPosition?: "upper" | "lower" | "middle" | null;
  squeezeActive?: boolean;
  patternName?: string | null;
  patternConfidence?: number | null;
}

export interface EntryConfirmationPlan {
  setupStyle:
    | "support_retest"
    | "break_and_retest"
    | "trendline_break"
    | "momentum_continuation"
    | "squeeze_breakout"
    | "liquidity_sweep_reversal"
    | "mean_reversion_fade";
  label: string;
  retestLevel: number;
  confirmationPrice: number;
  /** Exact actionable entry price once the confirmation candle closes */
  postConfirmationEntryPrice: number;
  /** Clear execution instruction specifying where to enter after confirmation */
  entryActionSummary: string;
  zoneLow: number;
  zoneHigh: number;
  stopLoss: number;
  minConfirmVolumeRatio: number;
  maxPullbackVolumeRatio: number;
  maxConfirmationBars: number;
  expiresAtEpochSec: number;
  stopHuntBufferAtr: number;
  trendline: EntryConfirmationTrendline | null;
  /** Populated when a pullback, zone tap, or sweep wick already occurred prior to analysis */
  preConfirmedStep?: {
    label: string;
    basis: string;
    time: number;
    price?: number;
  } | null;
  /** Snapshot of key indicator metrics used by this playbook's dynamic checklist */
  indicatorMetrics?: EntryConfirmationIndicatorMetrics;
  /** Top indicators chosen specifically for this playbook */
  selectedIndicators?: string[];
  /** Preferred drawing tools ordered by relevance for this playbook */
  selectedDrawingTools?: string[];
  rules: EntryConfirmationRule[];
  checklist: string[];
}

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

export function getConfirmationHorizonBars(tf: Timeframe | string): number {
  switch (tf) {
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
 * Strips the currently-forming live candle so signals, indicators,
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

export function round(val: number, decimals = 6): number {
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

