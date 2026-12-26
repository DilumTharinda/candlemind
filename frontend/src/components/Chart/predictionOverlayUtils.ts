export interface PredictionOverlayData {
  id: string;
  direction: "long" | "short" | "no_trade";
  status?:
    | "pending_confirmation"
    | "active"
    | "skipped_low_rr"
    | "hit_tp"
    | "hit_sl"
    | "expired"
    | "untriggered";
  entry: number;
  stopLoss: number | null;
  targets: Array<{ label: string; price: number; risk_reward: number }>;
  /** ISO timestamp when the prediction was created; used to lock the origin footprint to that bar */
  createdAt?: string;
  timeframe?: string;
  timeHorizonHours?: number | null;
  entryZone?: {
    low: number;
    high: number;
    mode: "market" | "wait_for_retest";
    basis: string;
  } | null;
  executionPlan?: {
    tp1AllocationPercent: number;
    tp2AllocationPercent: number;
    moveStopToBreakEvenAtTp1: boolean;
    trailMethod: string;
    entryTrigger: string;
    target1Basis: string;
    target2Basis: string;
    summary: string;
    entryConfirmation?: {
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
      postConfirmationEntryPrice?: number;
      entryActionSummary?: string;
      zoneLow?: number;
      zoneHigh?: number;
      stopLoss?: number;
      minConfirmVolumeRatio?: number;
      maxPullbackVolumeRatio?: number;
      maxConfirmationBars?: number;
      expiresAtEpochSec?: number;
      stopHuntBufferAtr?: number;
      preConfirmedStep?: {
        label: string;
        basis: string;
        time: number;
        price?: number;
      } | null;
      indicatorMetrics?: {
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
      };
      selectedIndicators?: string[];
      selectedDrawingTools?: string[];
      trendline: {
        p1: { time: number; price: number };
        p2: { time: number; price: number };
        breakoutPrice: number;
      } | null;
      rules?: Array<{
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
        required: boolean;
      }>;
      checklist: string[];
    };
  } | null;
  /** When opened via Track Record "Compare on Chart", overlay actual candle closes as a bold dotted path */
  compareMode?: boolean;
  /** Hide the floating Entry Confirmation checklist HUD (e.g. Track Record detail sub-page) */
  hideConfirmationHud?: boolean;
  chartTools?: {
    orderBlocks: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      time?: number;
      mitigated: boolean;
    }>;
    fairValueGaps: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      time?: number;
      filled: boolean;
    }>;
    supplyDemandZones?: Array<{
      type: "demand" | "supply";
      pattern: "DBR" | "RBR" | "RBD" | "DBD";
      top: number;
      bottom: number;
      time: number;
      fresh: boolean;
      testCount: number;
      strength: "strong" | "moderate";
    }>;
    supportResistance: Array<{
      type: "support" | "resistance";
      price: number;
      strength: string;
    }>;
    fibonacci?: {
      direction: "uptrend" | "downtrend";
      swingHigh: number;
      swingLow: number;
      level50: number;
      oteTop: number;
      oteBottom: number;
      inGoldenPocket: boolean;
    } | null;
    structureEvent?: {
      type: "BOS" | "CHoCH";
      bias: "bullish" | "bearish";
      level: number;
      time: number;
    } | null;
    liquidityPools?: Array<{
      label: string;
      side: "buy_side" | "sell_side";
      price: number;
    }>;
    liquiditySweep?: {
      side: "buy_side" | "sell_side";
      level: number;
      wickExtreme: number;
      hasDisplacement: boolean;
    } | null;
    dealingRange?: {
      high: number;
      low: number;
      equilibrium: number;
      zone: "discount" | "premium" | "equilibrium";
    } | null;
    chartPattern?: {
      name: string;
      bias: "bullish" | "bearish" | "neutral";
      confidence: number;
    } | null;
    regressionChannel?: {
      startTime: number;
      endTime: number;
      midStart: number;
      midEnd: number;
      upperStart: number;
      upperEnd: number;
      lowerStart: number;
      lowerEnd: number;
      r: number;
    } | null;
    fibExtensions?: Array<{ ratio: number; price: number }> | null;
    pivots?: { p: number; r1: number; s1: number } | null;
    vpvrPoc?: number | null;
    supertrend?: { value: number; direction: "bullish" | "bearish" } | null;
    parabolicSar?: { value: number; direction: "bullish" | "bearish" } | null;
    swingWave?: Array<{ time: number; price: number; label: string }> | null;
    activeIndicatorsUsed?: string[];
    playbook?: string;
    selectedIndicators?: string[];
    selectedDrawingTools?: string[];
  } | null;
}

/**
 * Normalizes prediction targets and synthesizes fallback TP1 (1.65R) / TP2 (2.6R) levels
 * when a saved long/short prediction is missing persisted target rows.
 */
export function resolveEffectiveTargets(
  overlay: PredictionOverlayData
): Array<{ label: string; price: number; risk_reward: number }> {
  const valid = (overlay.targets ?? [])
    .map((t) => ({
      label: t.label,
      price: Number(t.price),
      risk_reward: Number(t.risk_reward),
    }))
    .filter((t) => Number.isFinite(t.price) && t.price > 0);

  if (valid.length > 0) return valid;

  if (
    (overlay.direction === "long" || overlay.direction === "short") &&
    overlay.stopLoss !== null &&
    Number.isFinite(overlay.stopLoss) &&
    Number.isFinite(overlay.entry)
  ) {
    const risk = Math.abs(overlay.entry - overlay.stopLoss);
    if (risk > 0) {
      const dir = overlay.direction === "long" ? 1 : -1;
      return [
        {
          label: "TP1 (Conservative)",
          price: Math.max(0.000001, overlay.entry + dir * risk * 1.65),
          risk_reward: 1.65,
        },
        {
          label: "TP2 (Extended)",
          price: Math.max(0.000001, overlay.entry + dir * risk * 2.6),
          risk_reward: 2.6,
        },
      ];
    }
  }

  return [];
}

/**
 * Finds the exact candle index where a prediction originated so the prediction
 * footprint stays locked on that bar even as new candles form to the right.
 */
export function findPredictionAnchorIndex(
  candles: Array<{ time: number }>,
  createdAt?: string
): number {
  const lastIdx = candles.length - 1;
  if (lastIdx <= 0 || !createdAt) return Math.max(0, lastIdx);
  const parsedMs = new Date(createdAt).getTime();
  if (!Number.isFinite(parsedMs)) return lastIdx;
  const predSec = Math.floor(parsedMs / 1000);

  for (let i = lastIdx; i >= 0; i--) {
    if (candles[i].time <= predSec) {
      return i;
    }
  }
  return 0;
}
