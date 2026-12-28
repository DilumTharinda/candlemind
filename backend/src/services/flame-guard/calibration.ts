import type { MarketCategory } from "../../schemas/market";

/**
 * Versioned Engine Config, Honest Confidence Calibration, Model Health Guard & Position Sizing (Phases D & G).
 * Ensures displayed confidence is a conservative, empirically-shrinkable probability
 * rather than an inflated linear function of score, and enforces institutional risk sizing.
 */
export const ENGINE_VERSION = "v3.0-institutional-smc-calibrated";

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
  consecutiveLosses?: number;
  recentNetR?: number | null;
  recommendedSizeMultiplier?: number;
  warning: string | null;
}

export interface CalibrationOutcomeSample {
  symbol: string;
  timeframe: string;
  regime?: string | null;
  status: string;
  confidence: number;
  realizedR: number | null;
  createdAt?: string;
}

export interface PositionSizingPlanDto {
  defaultAccountEquityUsd: number;
  riskPercentPerTrade: number;
  effectiveRiskPercent: number;
  sizeMultiplier: number;
  riskAmountUsd: number;
  stopDistancePercent: number;
  positionUnits: number;
  positionNotionalUsd: number;
  suggestedMaxLeverage: number;
  dailyLossCapR: number;
  weeklyLossCapR: number;
  summary: string;
}

/**
 * Converts a raw composite score (-100..+100) into a conservative calibrated probability
 * using Bayesian shrinkage toward the 50% base rate, optionally blended with actual
 * historical closed-trade outcomes for that symbol/timeframe/regime when enough samples exist.
 */
export function calibrateConfidence(params: {
  compositeScore: number;
  direction: "long" | "short" | "no_trade";
  regime: string;
  mtfAligned: boolean;
  hasHighVolatility: boolean;
  hasVolumeConfirmation: boolean;
  confidencePenalty?: number;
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
    confidencePenalty = 0,
    historicalSamples = [],
  } = params;

  if (direction === "no_trade") {
    const neutralConf = Math.min(
      46,
      Math.max(20, Math.round(28 + Math.abs(compositeScore) * 0.35))
    );
    return {
      calibratedConfidence: neutralConf,
      priorNote: null,
    };
  }

  // Conservative sigmoid-like base mapping capped realistically (32%–88%)
  // rather than fake 95%+ certainty from uncalibrated indicators.
  const absScore = Math.abs(compositeScore);
  let prob = 42 + (absScore / 100) * 38; // 26 score -> ~51.9%, 60 score -> ~64.8%, 90 score -> ~76.2%

  if (mtfAligned) prob += 5;
  else prob -= 6;

  if (hasVolumeConfirmation) prob += 4;
  else prob -= 4;

  if (hasHighVolatility) prob -= 5;
  if (regime === "ranging" || regime === "volatility_squeeze") prob -= 3;
  if (confidencePenalty > 0) prob -= confidencePenalty;

  let priorNote: string | null = null;

  // Empirical Bayesian shrinkage when closed outcomes exist (preferring matching market regime)
  const decided = historicalSamples.filter(
    (s) => s.status === "hit_tp" || s.status === "hit_sl"
  );
  const regimeMatched = decided.filter((s) => s.regime && s.regime === regime);
  const calibrationPool = regimeMatched.length >= 4 ? regimeMatched : decided;
  const hasVerifiedHistory = calibrationPool.length >= 10;

  if (calibrationPool.length >= 4 && (regimeMatched.length >= 4 || decided.length >= 5)) {
    const wins = calibrationPool.filter((s) => s.status === "hit_tp").length;
    const empiricalWinRate = (wins / calibrationPool.length) * 100;
    // Blend weight grows with sample size, capped at 45% so small samples don't overfit
    const blendWeight = Math.min(0.45, calibrationPool.length / 36);
    prob = prob * (1 - blendWeight) + empiricalWinRate * blendWeight;
    priorNote = `Calibrated against ${calibrationPool.length} closed ${regimeMatched.length >= 4 ? `${regime.replace(/_/g, " ")} ` : ""}historical outcome(s) (${Math.round(empiricalWinRate)}% observed win rate).`;
  } else {
    priorNote = "Uncalibrated prior (fewer than 10 closed outcomes for this setup) — confidence capped at 82%.";
  }

  // Honest cap: never display >82% confidence without >=10 verified closed outcomes
  const maxCeiling = hasVerifiedHistory ? 88 : 82;
  const clamped = Math.round(Math.max(32, Math.min(maxCeiling, prob)));
  return {
    calibratedConfidence: clamped,
    priorNote,
  };
}

/**
 * Computes "model temperature / cold warning" & Streak / Drawdown Size Multiplier Guard (Phase G)
 * from recent closed outcomes (ordered newest first).
 */
export function assessModelHealth(
  recentClosed: CalibrationOutcomeSample[]
): ModelHealthStatus {
  const decided = recentClosed
    .filter((s) => s.status === "hit_tp" || s.status === "hit_sl")
    .slice(0, 12);

  let consecutiveLosses = 0;
  for (const s of decided) {
    if (s.status === "hit_sl") consecutiveLosses += 1;
    else break;
  }

  const recentWindowR = decided
    .slice(0, 6)
    .map((s) => (typeof s.realizedR === "number" && Number.isFinite(s.realizedR) ? s.realizedR : s.status === "hit_sl" ? -1 : 1.5));
  const recentNetR =
    recentWindowR.length > 0
      ? Number(recentWindowR.reduce((a, b) => a + b, 0).toFixed(2))
      : null;

  if (decided.length < 4) {
    const sizeMult = consecutiveLosses >= 2 ? 0.5 : 1.0;
    return {
      status: "neutral",
      recentSampleCount: decided.length,
      recentWinRatePercent: null,
      recentAvgR: null,
      consecutiveLosses,
      recentNetR,
      recommendedSizeMultiplier: sizeMult,
      warning:
        consecutiveLosses >= 2
          ? `${consecutiveLosses} consecutive losses recorded — recommended risk size reduced to 0.5x until a winning setup closes.`
          : null,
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

  if (winRate < 35 || (avgR !== null && avgR <= -0.35) || consecutiveLosses >= 3) {
    const severeCapHit =
      (recentNetR !== null && recentNetR <= -3.0) || consecutiveLosses >= 4;
    const mult = severeCapHit ? 0.25 : 0.5;
    return {
      status: "cold",
      recentSampleCount: decided.length,
      recentWinRatePercent: winRate,
      recentAvgR: avgR,
      consecutiveLosses,
      recentNetR,
      recommendedSizeMultiplier: mult,
      warning: `Model Cold Warning: recent ${decided.length} closed setups won ${winRate}%${avgR !== null ? ` (${avgR}R avg)` : ""}${consecutiveLosses >= 2 ? `, ${consecutiveLosses} losses in a row` : ""}. Recommended position risk reduced to ${mult}x (3R daily loss cap guard).`,
    };
  }

  if (winRate >= 55 && (avgR === null || avgR > 0.25) && consecutiveLosses < 2) {
    return {
      status: "warm",
      recentSampleCount: decided.length,
      recentWinRatePercent: winRate,
      recentAvgR: avgR,
      consecutiveLosses,
      recentNetR,
      recommendedSizeMultiplier: 1.0,
      warning: null,
    };
  }

  const mult = consecutiveLosses >= 2 ? 0.5 : 1.0;
  return {
    status: "neutral",
    recentSampleCount: decided.length,
    recentWinRatePercent: winRate,
    recentAvgR: avgR,
    consecutiveLosses,
    recentNetR,
    recommendedSizeMultiplier: mult,
    warning:
      consecutiveLosses >= 2
        ? `${consecutiveLosses} consecutive losses — position risk scaled to 0.5x to protect equity curve.`
        : null,
  };
}

/**
 * Institutional Position-Size & Safe Leverage Calculator (Phase G).
 * Computes exact unit size, USD notional, and capped safe leverage from 1R stop distance
 * and applies any active cold-streak / drawdown size multiplier.
 */
export function computePositionSizingPlan(params: {
  entryPrice: number;
  stopLoss: number | null;
  market: MarketCategory;
  accountEquityUsd?: number;
  riskPercent?: number;
  sizeMultiplier?: number;
}): PositionSizingPlanDto | null {
  const {
    entryPrice,
    stopLoss,
    market,
    accountEquityUsd = 10000,
    riskPercent = 1.0,
    sizeMultiplier = 1.0,
  } = params;

  if (
    stopLoss === null ||
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(stopLoss) ||
    entryPrice <= 0
  ) {
    return null;
  }

  const stopDistance = Math.abs(entryPrice - stopLoss);
  if (stopDistance <= 0) return null;

  const clampedMult = Math.max(0.25, Math.min(1.0, sizeMultiplier));
  const clampedRiskPct = Math.max(0.25, Math.min(3.0, riskPercent));
  const effectiveRiskPercent = Number((clampedRiskPct * clampedMult).toFixed(2));
  const riskAmountUsd = Number(
    ((accountEquityUsd * effectiveRiskPercent) / 100).toFixed(2)
  );
  const stopDistancePercent = Number(
    ((stopDistance / entryPrice) * 100).toFixed(2)
  );

  const rawUnits = riskAmountUsd / stopDistance;
  const positionUnits = Number(
    rawUnits >= 100
      ? rawUnits.toFixed(2)
      : rawUnits >= 1
        ? rawUnits.toFixed(4)
        : rawUnits.toFixed(6)
  );
  const positionNotionalUsd = Number((rawUnits * entryPrice).toFixed(2));

  const isLeveragedMarket =
    market === "futures" || market === "margin" || market === "forex";
  const rawLeverage = positionNotionalUsd / Math.max(1, accountEquityUsd);
  const suggestedMaxLeverage = isLeveragedMarket
    ? Math.min(5, Math.max(1, Math.ceil(rawLeverage)))
    : 1;

  return {
    defaultAccountEquityUsd: accountEquityUsd,
    riskPercentPerTrade: clampedRiskPct,
    effectiveRiskPercent,
    sizeMultiplier: clampedMult,
    riskAmountUsd,
    stopDistancePercent,
    positionUnits,
    positionNotionalUsd,
    suggestedMaxLeverage,
    dailyLossCapR: 3.0,
    weeklyLossCapR: 6.0,
    summary: `Risk ${effectiveRiskPercent}% ($${riskAmountUsd} on $${accountEquityUsd.toLocaleString("en-US")}) across ${stopDistancePercent}% stop → ${positionUnits} units ($${positionNotionalUsd.toLocaleString("en-US")} notional, max ${suggestedMaxLeverage}x leverage).`,
  };
}

export interface ExpectancyGateResult {
  sampleCount: number;
  winRatePercent: number | null;
  avgR: number | null;
  convictionThresholdDelta: number;
  warning: string | null;
}

/**
 * Self-Calibrating Expectancy Gate:
 * Evaluates closed historical outcomes for a given (timeframe × regime) bucket.
 * Requires at least 8 closed trades so small-sample variance never distorts decisions.
 * When realized expectancy is negative (<-0.15R) or win rate < 35%, raises the required
 * conviction threshold by +6 and surfaces a transparent warning.
 */
export function evaluateHistoricalExpectancyGate(
  historicalSamples: CalibrationOutcomeSample[],
  context: { timeframe: string; regime: string }
): ExpectancyGateResult {
  const closed = historicalSamples.filter(
    (s) => s.status === "hit_tp" || s.status === "hit_sl"
  );
  const regimeMatched = closed.filter(
    (s) =>
      s.timeframe === context.timeframe &&
      (!s.regime || s.regime === context.regime)
  );
  const bucket =
    regimeMatched.length >= 8
      ? regimeMatched
      : closed.filter((s) => s.timeframe === context.timeframe);

  if (bucket.length < 8) {
    return {
      sampleCount: bucket.length,
      winRatePercent: null,
      avgR: null,
      convictionThresholdDelta: 0,
      warning: null,
    };
  }

  const wins = bucket.filter((s) => s.status === "hit_tp").length;
  const winRate = wins / bucket.length;
  const rValues = bucket
    .map((s) =>
      s.realizedR !== null && Number.isFinite(s.realizedR)
        ? s.realizedR
        : s.status === "hit_tp"
          ? 1.5
          : -1.0
    );
  const avgR =
    rValues.reduce((sum, r) => sum + r, 0) / Math.max(1, rValues.length);
  const winRatePercent = Math.round(winRate * 100);
  const roundedAvgR = Number(avgR.toFixed(2));

  if (roundedAvgR < -0.15 || winRate < 0.35) {
    return {
      sampleCount: bucket.length,
      winRatePercent,
      avgR: roundedAvgR,
      convictionThresholdDelta: 6,
      warning: `Self-calibration guard: historical ${context.timeframe} ${context.regime.replace(/_/g, " ")} bucket has ${winRatePercent}% win rate (${roundedAvgR >= 0 ? "+" : ""}${roundedAvgR}R over ${bucket.length} trades) — conviction bar raised +6.`,
    };
  }

  return {
    sampleCount: bucket.length,
    winRatePercent,
    avgR: roundedAvgR,
    convictionThresholdDelta: 0,
    warning: null,
  };
}
