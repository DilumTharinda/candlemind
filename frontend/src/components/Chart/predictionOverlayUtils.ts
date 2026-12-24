export interface PredictionOverlayData {
  id: string;
  direction: "long" | "short" | "no_trade";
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
      setupStyle: "support_retest" | "break_and_retest" | "trendline_break";
      label: string;
      retestLevel: number;
      confirmationPrice: number;
      trendline: {
        p1: { time: number; price: number };
        p2: { time: number; price: number };
        breakoutPrice: number;
      } | null;
      checklist: string[];
    };
  } | null;
  /** When opened via Track Record "Compare on Chart", overlay actual candle closes as a bold dotted path */
  compareMode?: boolean;
  chartTools?: {
    orderBlocks: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      mitigated: boolean;
    }>;
    fairValueGaps: Array<{
      type: "bullish" | "bearish";
      top: number;
      bottom: number;
      filled: boolean;
    }>;
    supportResistance: Array<{
      type: "support" | "resistance";
      price: number;
      strength: string;
    }>;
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
