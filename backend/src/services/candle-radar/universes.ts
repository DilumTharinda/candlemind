import { createSupabaseAdminClient } from "../../db/supabase";
import { TtlCache } from "../../lib/ttlCache";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  fetchCandlesFromExchange,
  fetchSupportedSymbolsWithTickers,
} from "../exchange/marketData";
import type { OhlcvBar } from "../indicators";
import { fetchAggregatedNews } from "../news";
import {
  analyzeMultiTimeframeAlignment,
  analyzeTechnicalSignals,
  dropFormingCandle,
  dtoToBars,
  type EntryZone,
  type MultiTimeframeAlignmentReport,
  type TradeExecutionPlan,
} from "../trend-follower";
import {
  fetchSupportingMarketData,
  type SupportingMarketDataDto,
} from "../supporting";
import { DEFAULT_ENGINE_WEIGHTS } from "../flame-guard/calibration";
import { callGeminiAnalystChat, DEFAULT_GEMINI_MODEL } from "../vector-engine/gemini";
import {
  buildMultiAgentBriefs,
  evaluateMtfAgreement,
  type AgentStepDto,
  type MtfAgreementSummary,
} from "../vector-engine/multiAgentPipeline";
import {
  analyzeMacroFundamentals,
  evaluateAssetWithFullParity,
  evaluateUnifiedAssetDecision,
  UNIFIED_ASSET_NEWS_LIMIT,
  UNIFIED_CANDLE_LIMIT,
  UNIFIED_MACRO_NEWS_LIMIT,
} from "../vector-engine";
import {
  buildBtcLeaderContext,
  computeReturnCorrelation,
} from "../vector-engine/traderContext";


export type ScreenerTier = "top_pick" | "watchlist" | "avoid";

export interface ScreenerCandidateDto {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  selected: boolean;
  tier: ScreenerTier;
  direction: "long" | "short" | "no_trade";
  price: number;
  composite_score: number;
  setup_quality: number; // 0..100 ranked quality score
  confidence: number;
  technical_score: number;
  technical_rating: string;
  scoring_mode: "trend_following" | "mean_reversion" | "neutral_chop";
  market_structure: string;
  wyckoff_phase: string;
  regime: string;
  relative_strength_pct: number | null;
  volume_ratio: number;
  trend_efficiency: number; // 0..1 (1 = clean trend, 0 = pure chop)
  entry_price: number;
  entry_zone: EntryZone | null;
  time_horizon_hours: number | null;
  stop_loss: number | null;
  target1: number | null;
  target2: number | null;
  risk_reward_1: number | null;
  risk_reward_2: number | null;
  expected_r?: number | null;
  correlation_with_leader?: {
    symbol: string;
    correlation: number;
    is_high_correlation_clone: boolean;
  } | null;
  execution_plan?: TradeExecutionPlan | null;
  oi_price_regime?: string | null;
  trigger_condition: string | null;
  mtf_agreement: MtfAgreementSummary | null;
  risk_warnings: string[];
  why_not_reasons: string[];
}

export interface ScreenerResponseDto {
  market: MarketCategory;
  timeframe: Timeframe;
  min_risk_reward: number;
  benchmark_symbol: string | null;
  scanned_at: string;
  scanned_count: number;
  cached?: boolean;
  macro_summary: {
    score: number;
    war_geopolitical_risk: "high" | "moderate" | "low";
    oil_impact: "bullish" | "bearish" | "neutral";
    finance_policy_bias: "bullish" | "bearish" | "neutral";
    stock_market_bias: "bullish" | "bearish" | "neutral";
  };
  top_picks: ScreenerCandidateDto[];
  watchlist: ScreenerCandidateDto[];
  not_selected: ScreenerCandidateDto[];
  disclaimer: string;
}

export interface WhyNotResponseDto {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  min_risk_reward: number;
  selected: boolean;
  direction: "long" | "short" | "no_trade";
  price: number;
  composite_score: number;
  confidence: number;
  why_not_reasons: string[];
  plain_english_summary: string;
  mtf_agreement: MtfAgreementSummary | null;
  agent_steps: AgentStepDto[];
  model_used: string;
  disclaimer: string;
}

export const DISCLAIMER =
  "Quantitative multi-factor screening & AI explanations for decision support only — not financial advice. CandleMind never places trades.";

// 60-second in-memory scan cache per (market, timeframe, minRiskReward) aligned with
// the 45-60s candle/supporting caches so Screener picks stay in lockstep with AI Analysis.
export const SCREENER_CACHE_TTL_MS = 60 * 1000;
export const screenerCache = new TtlCache<string, ScreenerResponseDto>(60);

export function getDefaultUniverseForMarket(market: MarketCategory): string[] {
  if (market === "stocks") {
    return [
      "AAPL",
      "NVDA",
      "TSLA",
      "MSFT",
      "AMZN",
      "META",
      "GOOGL",
      "AMD",
      "NFLX",
      "AVGO",
      "JPM",
      "COIN",
      "CRM",
      "PLTR",
    ];
  }
  if (market === "commodities") {
    return ["GC=F", "SI=F", "CL=F", "BZ=F", "NG=F", "HG=F"];
  }
  if (market === "etfs") {
    return ["SPY", "QQQ", "DIA", "IWM", "GLD", "TLT", "IBIT"];
  }
  if (market === "forex") {
    return [
      "EUR/USD",
      "GBP/USD",
      "USD/JPY",
      "AUD/USD",
      "USD/CAD",
      "USD/CHF",
      "EUR/GBP",
    ];
  }
  if (market === "indices") {
    return ["^GSPC", "^IXIC", "^DJI", "^FTSE", "^N225", "DX-Y.NYB"];
  }
  if (market === "bonds") {
    return ["^TNX", "^TYX", "^IRX", "TLT"];
  }
  return [
    "BTC/USD",
    "ETH/USD",
    "SOL/USD",
    "BNB/USD",
    "XRP/USD",
    "DOGE/USD",
    "AVAX/USD",
    "LINK/USD",
    "SUI/USD",
    "ADA/USD",
    "NEAR/USD",
    "LTC/USD",
    "DOT/USD",
    "APT/USD",
    "ARB/USD",
    "INJ/USD",
    "OP/USD",
    "UNI/USD",
    "ATOM/USD",
    "TRX/USD",
  ];
}

export function getCrossMarketAllUniverse(
  _exchange?: string
): Array<{ symbol: string; market: MarketCategory; exchange?: string }> {
  return [
    { symbol: "BTC/USD", market: "spot", exchange: "usd_index" },
    { symbol: "ETH/USD", market: "spot", exchange: "usd_index" },
    { symbol: "SOL/USD", market: "futures", exchange: "usd_index" },
    { symbol: "BNB/USD", market: "spot", exchange: "usd_index" },
    { symbol: "XRP/USD", market: "futures", exchange: "usd_index" },
    { symbol: "AAPL", market: "stocks" },
    { symbol: "NVDA", market: "stocks" },
    { symbol: "MSFT", market: "stocks" },
    { symbol: "SPY", market: "etfs" },
    { symbol: "QQQ", market: "etfs" },
    { symbol: "EUR/USD", market: "forex" },
    { symbol: "GBP/USD", market: "forex" },
    { symbol: "^GSPC", market: "indices" },
    { symbol: "GC=F", market: "commodities" },
    { symbol: "CL=F", market: "commodities" },
    { symbol: "^TNX", market: "bonds" },
  ];
}

export function getBenchmarkSymbol(market: MarketCategory): string | null {
  if (market === "spot" || market === "futures" || market === "margin") {
    return "BTC/USD";
  }
  if (market === "stocks" || market === "etfs") {
    return "SPY";
  }
  return null;
}

/**
 * Computes percentage return over the last `lookback` closed bars.
 */
export function calcRecentReturnPct(bars: OhlcvBar[], lookback = 20): number | null {
  if (bars.length < 3) return null;
  const end = bars[bars.length - 1].close;
  const startIdx = Math.max(0, bars.length - 1 - lookback);
  const start = bars[startIdx].close;
  if (!Number.isFinite(start) || start <= 0 || !Number.isFinite(end)) return null;
  return Number((((end - start) / start) * 100).toFixed(2));
}

/**
 * Kaufman-style Efficiency Ratio (0..1): net price move ÷ total path traveled.
 * High values (>0.35) indicate clean directional trends; low values (<0.18) indicate chop.
 */
export function computeTrendEfficiency(bars: OhlcvBar[], lookback = 20): number {
  if (bars.length < 4) return 0.25;
  const slice = bars.slice(Math.max(0, bars.length - 1 - lookback));
  if (slice.length < 3) return 0.25;
  const netMove = Math.abs(slice[slice.length - 1].close - slice[0].close);
  let totalPath = 0;
  for (let i = 1; i < slice.length; i++) {
    totalPath += Math.abs(slice[i].close - slice[i - 1].close);
  }
  if (totalPath <= 0) return 0;
  return Number(Math.min(1, netMove / totalPath).toFixed(2));
}

/**
 * Horizon-weighted Multi-Timeframe Alignment score (-100..+100).
 * Prevents noisy 15m pullbacks from vetoing clean 1h/4h swing setups.
 */
export function computeHorizonWeightedMtf(
  mtf: MultiTimeframeAlignmentReport | null,
  scanTimeframe: Timeframe
): { weightedScore: number; alignedRatio: number; dominantBias: "bullish" | "bearish" | "mixed" } {
  if (!mtf || mtf.timeframes.length === 0) {
    return { weightedScore: 0, alignedRatio: 0.5, dominantBias: "mixed" };
  }

  const weights: Record<string, number> =
    scanTimeframe === "15m" || scanTimeframe === "5m" || scanTimeframe === "1m"
      ? { "15m": 0.4, "1h": 0.32, "4h": 0.16, "1d": 0.08, "1w": 0.04 }
      : scanTimeframe === "4h" || scanTimeframe === "1d" || scanTimeframe === "1w"
        ? { "15m": 0.04, "1h": 0.12, "4h": 0.32, "1d": 0.34, "1w": 0.18 }
        : { "15m": 0.08, "1h": 0.34, "4h": 0.3, "1d": 0.18, "1w": 0.1 }; // Default 1h swing weighting

  let sum = 0;
  let wTotal = 0;
  for (const tf of mtf.timeframes) {
    const w = weights[tf.timeframe] ?? 0.15;
    sum += tf.score * w;
    wTotal += w;
  }
  const weightedScore = wTotal > 0 ? Math.round(sum / wTotal) : 0;
  const dominantBias: "bullish" | "bearish" | "mixed" =
    weightedScore >= 14 ? "bullish" : weightedScore <= -14 ? "bearish" : "mixed";

  const alignedWeight = mtf.timeframes.reduce((acc, tf) => {
    const w = weights[tf.timeframe] ?? 0.15;
    if (dominantBias !== "mixed" && tf.bias === dominantBias) return acc + w;
    return acc;
  }, 0);
  const alignedRatio = wTotal > 0 ? Number((alignedWeight / wTotal).toFixed(2)) : 0;

  return { weightedScore, alignedRatio, dominantBias };
}

/**
 * Strips asset-specific order book & derivatives from BTC so altcoins never inherit BTC's order flow.
 */
export function toGlobalMacroOnlySupporting(
  supporting: SupportingMarketDataDto | null
): SupportingMarketDataDto | null {
  if (!supporting) return null;
  return {
    ...supporting,
    orderBook: null,
    derivatives: null,
  };
}

/**
 * Estimates conservative net per-trade R-multiple expectancy after round-trip fees,
 * slippage & partial TP1 execution using shrinkage toward a 48% base rate so
 * uncalibrated setups never advertise inflated expectancy.
 */
export function estimateCandidateExpectancyR(params: {
  confidence: number;
  riskReward1: number;
  riskReward2: number;
  market: MarketCategory;
}): number {
  const rawProb = Math.max(0.25, Math.min(0.7, params.confidence / 100));
  const winProb = Math.min(0.58, 0.48 * 0.45 + rawProb * 0.55);
  const blendedRewardR = params.riskReward1 * 0.65 + params.riskReward2 * 0.35;
  const costDragR =
    params.market === "futures" || params.market === "margin"
      ? 0.12
      : params.market === "spot"
        ? 0.14
        : 0.06;
  const netExp = winProb * blendedRewardR - (1 - winProb) * 1.0 - costDragR;
  return Number(netExp.toFixed(2));
}

/**
 * Composite Setup Quality Rank (0..100):
 * - Pullback value / anti-chase entry location (20%)
 * - Conviction & calibrated confidence (22%)
 * - Net R-multiple expectancy (16%)
 * - Horizon-weighted MTF agreement (18%)
 * - Relative strength vs benchmark (10%)
 * - Volume confirmation & trend cleanliness (8%)
 * - Reachable Risk/Reward ratio (6%)
 */
export function computeSetupQuality(params: {
  compositeScore: number;
  confidence: number;
  alignedRatio: number;
  relativeStrengthPct: number | null;
  direction: "long" | "short" | "no_trade";
  volumeRatio: number;
  trendEfficiency: number;
  bestRR: number;
  expectedR?: number | null;
  ema20StretchAtr?: number | null;
  orderFlowConflict?: boolean;
}): number {
  const convScore = Math.min(
    100,
    Math.abs(params.compositeScore) * 0.75 + params.confidence * 0.45
  );
  const mtfScore = Math.min(100, Math.max(0, params.alignedRatio * 100));

  // Pullback value: rewards entries near EMA20 (0..0.65 ATR) and penalizes climax chases (>1.15 ATR)
  let pullbackScore = 65;
  if (typeof params.ema20StretchAtr === "number") {
    const absStretch = Math.abs(params.ema20StretchAtr);
    if (absStretch <= 0.65) {
      pullbackScore = 98 - absStretch * 12;
    } else if (absStretch <= 1.15) {
      pullbackScore = Math.max(45, 90 - (absStretch - 0.65) * 90);
    } else {
      pullbackScore = Math.max(5, 45 - (absStretch - 1.15) * 45);
    }
  }

  let rsScore = 50;
  if (params.relativeStrengthPct !== null) {
    const dir = params.direction === "short" ? -1 : 1;
    // Cap oriented RS reward so already-pumped/dumped outliers don't dominate ranking
    const orientedRs = Math.max(-4, Math.min(4, params.relativeStrengthPct * dir));
    rsScore = Math.max(0, Math.min(100, 50 + orientedRs * 8));
  }

  const volScore = Math.min(100, params.volumeRatio * 65);
  const effScore = Math.min(100, params.trendEfficiency * 150);
  const qualityCleanliness = volScore * 0.55 + effScore * 0.45;
  const rrScore = Math.min(100, (Math.max(0, params.bestRR) / 2.6) * 100);
  const expR = params.expectedR ?? 0.15;
  const expScore = Math.max(0, Math.min(100, 45 + expR * 60));

  const rawQuality = Math.round(
    pullbackScore * 0.28 +
      convScore * 0.2 +
      expScore * 0.14 +
      mtfScore * 0.16 +
      rsScore * 0.08 +
      qualityCleanliness * 0.08 +
      rrScore * 0.06
  );
  return Math.max(
    0,
    Math.min(100, rawQuality - (params.orderFlowConflict ? 6 : 0))
  );
}

/**
 * Pearson Return Correlation Diversification Pass (Phase F).
 * Ranks uncorrelated directional leaders ahead of redundant high-beta clones (>0.85 correlation)
 * and warns traders not to double-stack full 1R exposure on near-identical setups.
 */
export function applyCorrelationDiversification(
  candidates: ScreenerCandidateDto[],
  barsBySymbol: Map<string, OhlcvBar[]>
): ScreenerCandidateDto[] {
  const sorted = [...candidates].sort(
    (a, b) =>
      b.setup_quality - a.setup_quality ||
      (b.expected_r ?? -9) - (a.expected_r ?? -9) ||
      Math.abs(b.composite_score) - Math.abs(a.composite_score)
  );

  const acceptedLeaders: ScreenerCandidateDto[] = [];
  const adjusted = sorted.map((cand) => {
    const candBars = barsBySymbol.get(cand.symbol);
    if (!candBars || cand.direction === "no_trade") {
      acceptedLeaders.push(cand);
      return { ...cand, correlation_with_leader: null };
    }

    let highestCorr: { symbol: string; corr: number } | null = null;
    let highCorrCloneCount = 0;

    for (const leader of acceptedLeaders) {
      if (leader.direction !== cand.direction) continue;
      const leaderBars = barsBySymbol.get(leader.symbol);
      if (!leaderBars) continue;
      const corr = computeReturnCorrelation(candBars, leaderBars, 30);
      if (corr === null) continue;
      if (!highestCorr || corr > highestCorr.corr) {
        highestCorr = { symbol: leader.symbol, corr };
      }
      if (corr >= 0.82) {
        highCorrCloneCount += 1;
      }
    }

    acceptedLeaders.push(cand);

    if (!highestCorr) {
      return { ...cand, correlation_with_leader: null };
    }

    const isClone = highestCorr.corr >= 0.82;
    const demoteToWatchlist = isClone && highCorrCloneCount >= 2;
    const penalty = isClone ? (demoteToWatchlist ? 12 : 6) : 0;
    const cloneWarning = demoteToWatchlist
      ? `Correlated clone (${highestCorr.corr.toFixed(2)} with ${highestCorr.symbol}) — moved to Watchlist to prevent concentrated squeeze risk.`
      : `High return correlation (${highestCorr.corr.toFixed(2)} with ${highestCorr.symbol}) — scale risk if trading both.`;
    const updatedWarnings = isClone
      ? Array.from(new Set([cloneWarning, ...cand.risk_warnings])).slice(0, 4)
      : cand.risk_warnings;

    return {
      ...cand,
      tier: demoteToWatchlist ? "watchlist" : cand.tier,
      trigger_condition: demoteToWatchlist
        ? cloneWarning
        : cand.trigger_condition,
      setup_quality: Math.max(1, cand.setup_quality - penalty),
      risk_warnings: updatedWarnings,
      correlation_with_leader: {
        symbol: highestCorr.symbol,
        correlation: highestCorr.corr,
        is_high_correlation_clone: isClone,
      },
    };
  });

  return adjusted.sort(
    (a, b) =>
      b.setup_quality - a.setup_quality ||
      (b.expected_r ?? -9) - (a.expected_r ?? -9) ||
      Math.abs(b.composite_score) - Math.abs(a.composite_score)
  );
}

/**
 * Classifies candidates into 3 actionable tiers instead of a rigid binary filter.
 */
export function classifyCandidateTier(params: {
  selected: boolean;
  compositeScore: number;
  warRisk: "high" | "moderate" | "low";
  alignedRatio: number;
  squeeze: boolean;
  volumeRatio: number;
  bestRR: number;
  minRiskReward: number;
  highPrice: number;
  lowPrice: number;
  ema20: number | null;
}): { tier: ScreenerTier; triggerCondition: string | null } {
  if (params.selected) {
    return { tier: "top_pick", triggerCondition: null };
  }

  const absScore = Math.abs(params.compositeScore);
  const isBull = params.compositeScore >= 0;
  const watchThreshold = Math.max(17, DEFAULT_ENGINE_WEIGHTS.convictionThreshold - 8);

  // Pre-breakout volatility squeeze readiness even when directional score is coiled (absScore >= 12)
  if (params.squeeze && absScore >= 12 && params.bestRR >= params.minRiskReward * 0.85) {
    const level = isBull ? params.highPrice : params.lowPrice;
    return {
      tier: "watchlist",
      triggerCondition: `Coiled volatility squeeze (${params.volumeRatio}x vol) — wait for closed candle ${isBull ? "above" : "below"} $${level} with >1.1x volume expansion.`,
    };
  }

  if (absScore >= watchThreshold && params.bestRR >= params.minRiskReward * 0.85) {
    if (params.volumeRatio < DEFAULT_ENGINE_WEIGHTS.minVolumeRatio) {
      return {
        tier: "watchlist",
        triggerCondition: `Directional bias ready (${params.compositeScore > 0 ? "+" : ""}${params.compositeScore}) — wait for volume surge above ${DEFAULT_ENGINE_WEIGHTS.minVolumeRatio}x average.`,
      };
    }
    if (params.alignedRatio < 0.65 && params.ema20 !== null) {
      return {
        tier: "watchlist",
        triggerCondition: `Strong ${isBull ? "bullish" : "bearish"} score — wait for higher-timeframe alignment or retest of EMA20 ($${Number(params.ema20.toFixed(4))}).`,
      };
    }
    return {
      tier: "watchlist",
      triggerCondition: `Close to clearing ±${DEFAULT_ENGINE_WEIGHTS.convictionThreshold} threshold (currently ${params.compositeScore > 0 ? "+" : ""}${params.compositeScore}). Monitor next closed bar.`,
    };
  }

  return { tier: "avoid", triggerCondition: null };
}

