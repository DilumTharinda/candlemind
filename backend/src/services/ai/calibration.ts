/**
 * Phase D — Versioned Engine Config, Honest Confidence Calibration & Model Health Guard.
 * Ensures displayed confidence is a conservative, empirically-shrinkable probability
 * rather than an inflated linear function of score.
 */
export const ENGINE_VERSION = "v2.0-regime-calibrated";

export interface EngineWeights {
  version: string;
  /** De-duplicated orthogonal pillar weights (sum = 1.0) */
  trend: number;
  momentum: number;
  structure: number;
  mtf: number;
  macroFundamentals: number;
  newsOrderFlow: number;
  /** Base conviction threshold required to leave NO TRADE */
  convictionThreshold: number;
  /** Elevated conviction threshold during geopolitical/war or macro-event shock */
  shockConvictionThreshold: number;
  /** Base volume ratio (latest closed bar / 20-bar avg) required for trend breakouts */
  minVolumeRatio: number;
}

export const DEFAULT_ENGINE_WEIGHTS: EngineWeights = {
  version: ENGINE_VERSION,
  trend: 0.28,
  momentum: 0.16,
  structure: 0.2,
  mtf: 0.16,
  macroFundamentals: 0.12,
  newsOrderFlow: 0.08,
  convictionThreshold: 26,
  shockConvictionThreshold: 34,
  minVolumeRatio: 0.65,
};

export interface ModelHealthStatus {
  status: "warm" | "neutral" | "cold";
  recentSampleCount: number;
  recentWinRatePercent: number | null;
  recentAvgR: number | null;
  warning: string | null;
}

export interface CalibrationOutcomeSample {
  symbol: string;
  timeframe: string;
  status: string;
  confidence: number;
  realizedR: number | null;
}

/**
 * Converts a raw composite score (-100..+100) into a conservative calibrated probability
 * using Bayesian shrinkage toward the 50% base rate, optionally blended with actual
 * historical closed-trade outcomes for that symbol/timeframe when enough samples exist.
 */
export function calibrateConfidence(params: {
  compositeScore: number;
  direction: "long" | "short" | "no_trade";
  regime: string;
  mtfAligned: boolean;
  hasHighVolatility: boolean;
  hasVolumeConfirmation: boolean;
  historicalSamples?: CalibrationOutcomeSample[];
}): {
  calibratedConfidence: number;
  priorNote: string | null;
} {
  const {
    compositeScore,
    direction,
    regime,
    mtfAligned,
    hasHighVolatility,
    hasVolumeConfirmation,
    historicalSamples = [],
  } = params;

  if (direction === "no_trade") {
    const neutralConf = Math.min(46, Math.max(20, Math.round(28 + Math.abs(compositeScore) * 0.35)));
    return {
      calibratedConfidence: neutralConf,
      priorNote: null,
    };
  }

  // Conservative sigmoid-like base mapping capped realistically (35%–74%)
  // rather than fake 90%+ certainty from uncalibrated indicators.
  const absScore = Math.abs(compositeScore);
  let prob = 46 + (absScore / 100) * 26; // 26 score -> ~52.8%, 70 score -> ~64.2%

  if (mtfAligned) prob += 4;
  else prob -= 5;

  if (hasVolumeConfirmation) prob += 3;
  else prob -= 3;

  if (hasHighVolatility) prob -= 5;
  if (regime === "ranging" || regime === "volatility_squeeze") prob -= 4;

  let priorNote: string | null = null;

  // Empirical Bayesian shrinkage when closed outcomes exist (Phase D feedback loop)
  const decided = historicalSamples.filter(
    (s) => s.status === "hit_tp" || s.status === "hit_sl"
  );
  if (decided.length >= 5) {
    const wins = decided.filter((s) => s.status === "hit_tp").length;
    const empiricalWinRate = (wins / decided.length) * 100;
    // Blend weight grows with sample size, capped at 45% so small samples don't overfit
    const blendWeight = Math.min(0.45, decided.length / 40);
    prob = prob * (1 - blendWeight) + empiricalWinRate * blendWeight;
    priorNote = `Calibrated against ${decided.length} closed historical outcome(s) (${Math.round(empiricalWinRate)}% observed win rate).`;
  }

  const clamped = Math.round(Math.max(32, Math.min(78, prob)));
  return {
    calibratedConfidence: clamped,
    priorNote,
  };
}

/**
 * Computes "model temperature / cold warning" guard from recent closed outcomes.
 */
export function assessModelHealth(
  recentClosed: CalibrationOutcomeSample[]
): ModelHealthStatus {
  const decided = recentClosed
    .filter((s) => s.status === "hit_tp" || s.status === "hit_sl")
    .slice(0, 12);

  if (decided.length < 4) {
    return {
      status: "neutral",
      recentSampleCount: decided.length,
      recentWinRatePercent: null,
      recentAvgR: null,
      warning: null,
    };
  }

  const wins = decided.filter((s) => s.status === "hit_tp").length;
  const winRate = Math.round((wins / decided.length) * 100);
  const rVals = decided
    .map((s) => s.realizedR)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const avgR =
    rVals.length > 0
      ? Number((rVals.reduce((a, b) => a + b, 0) / rVals.length).toFixed(2))
      : null;

  if (winRate < 35 || (avgR !== null && avgR <= -0.35)) {
    return {
      status: "cold",
      recentSampleCount: decided.length,
      recentWinRatePercent: winRate,
      recentAvgR: avgR,
      warning: `Model Cold Warning: recent ${decided.length} closed setups won ${winRate}%${avgR !== null ? ` (${avgR}R avg)` : ""}. Reduce position size or wait for cleaner trends.`,
    };
  }

  if (winRate >= 55 && (avgR === null || avgR > 0.25)) {
    return {
      status: "warm",
      recentSampleCount: decided.length,
      recentWinRatePercent: winRate,
      recentAvgR: avgR,
      warning: null,
    };
  }

  return {
    status: "neutral",
    recentSampleCount: decided.length,
    recentWinRatePercent: winRate,
    recentAvgR: avgR,
    warning: null,
  };
}
