import type { Timeframe } from "../../schemas/market";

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
    case "3M":
    case "6M":
    case "12M":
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
    case "3M": return 7776000;
    case "6M": return 15552000;
    case "12M": return 31536000;
    default: return 3600;
  }
}

export function round(val: number, decimals = 6): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}
