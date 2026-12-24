import { createSupabaseAdminClient } from "../../db/supabase";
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
} from "../signals";
import {
  fetchSupportingMarketData,
  type SupportingMarketDataDto,
} from "../supporting";
import { DEFAULT_ENGINE_WEIGHTS } from "./calibration";
import { callGeminiAnalystChat, DEFAULT_GEMINI_MODEL } from "./gemini";
import {
  buildMultiAgentBriefs,
  evaluateMtfAgreement,
  type AgentStepDto,
  type MtfAgreementSummary,
} from "./multiAgentPipeline";
import {
  analyzeMacroFundamentals,
  evaluateAssetWithFullParity,
  evaluateUnifiedAssetDecision,
  UNIFIED_ASSET_NEWS_LIMIT,
  UNIFIED_CANDLE_LIMIT,
  UNIFIED_MACRO_NEWS_LIMIT,
} from "./predictionEngine";
import {
  buildBtcLeaderContext,
  computeReturnCorrelation,
} from "./traderContext";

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

const DISCLAIMER =
  "Quantitative multi-factor screening & AI explanations for decision support only — not financial advice. CandleMind never places trades.";

// 60-second in-memory scan cache per (market, timeframe, minRiskReward) aligned with
// the 45-60s candle/supporting caches so Screener picks stay in lockstep with AI Analysis.
const SCREENER_CACHE_TTL_MS = 60 * 1000;
const screenerCache = new Map<
  string,
  { expiresAt: number; data: ScreenerResponseDto }
>();

function getDefaultUniverseForMarket(market: MarketCategory): string[] {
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
    return ["GC=F", "SI=F", "CL=F"];
  }
  if (market === "etfs") {
    return ["SPY", "QQQ", "DIA", "IWM", "GLD", "TLT"];
  }
  if (market === "forex") {
    return ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD", "USD/CHF"];
  }
  return [
    "BTC/USDT",
    "ETH/USDT",
    "SOL/USDT",
    "BNB/USDT",
    "XRP/USDT",
    "DOGE/USDT",
    "AVAX/USDT",
    "LINK/USDT",
    "SUI/USDT",
    "ADA/USDT",
    "NEAR/USDT",
    "LTC/USDT",
    "DOT/USDT",
    "APT/USDT",
    "ARB/USDT",
    "INJ/USDT",
    "OP/USDT",
    "UNI/USDT",
    "ATOM/USDT",
    "TRX/USDT",
  ];
}

function getBenchmarkSymbol(market: MarketCategory): string | null {
  if (market === "spot" || market === "futures" || market === "margin") {
    return "BTC/USDT";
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
}): number {
  const convScore = Math.min(
    100,
    Math.abs(params.compositeScore) * 0.75 + params.confidence * 0.45
  );
  const mtfScore = Math.min(100, Math.max(0, params.alignedRatio * 100));

  // Pullback value: rewards entries near EMA20 (0..0.85 ATR) and penalizes climax chases (>1.2 ATR)
  let pullbackScore = 65;
  if (typeof params.ema20StretchAtr === "number") {
    const absStretch = Math.abs(params.ema20StretchAtr);
    if (absStretch <= 0.85) {
      pullbackScore = 95 - absStretch * 15;
    } else if (absStretch <= 1.35) {
      pullbackScore = Math.max(35, 82 - (absStretch - 0.85) * 90);
    } else {
      pullbackScore = Math.max(5, 35 - (absStretch - 1.35) * 40);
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

  return Math.round(
    pullbackScore * 0.2 +
      convScore * 0.22 +
      expScore * 0.16 +
      mtfScore * 0.18 +
      rsScore * 0.1 +
      qualityCleanliness * 0.08 +
      rrScore * 0.06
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
      if (corr >= 0.85) {
        highCorrCloneCount += 1;
      }
    }

    acceptedLeaders.push(cand);

    if (!highestCorr) {
      return { ...cand, correlation_with_leader: null };
    }

    const isClone = highestCorr.corr >= 0.85;
    const penalty = isClone ? (highCorrCloneCount >= 2 ? 12 : 6) : 0;
    const updatedWarnings =
      isClone
        ? Array.from(
            new Set([
              `High return correlation (${highestCorr.corr.toFixed(2)} with ${highestCorr.symbol}) — scale risk if trading both.`,
              ...cand.risk_warnings,
            ])
          ).slice(0, 4)
        : cand.risk_warnings;

    return {
      ...cand,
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

function collectWhyNotReasons(params: {
  compositeScore: number;
  direction: "long" | "short" | "no_trade";
  warRisk: "high" | "moderate" | "low";
  mtfAgreement: MtfAgreementSummary | null;
  longRR1: number;
  longRR2: number;
  shortRR1: number;
  shortRR2: number;
  minRiskReward: number;
  highVolWarning: boolean;
  squeeze: boolean;
  volumeRatio: number;
  noTradeReason: string | null;
}): string[] {
  const reasons: string[] = [];
  const threshold =
    params.warRisk === "high"
      ? DEFAULT_ENGINE_WEIGHTS.shockConvictionThreshold
      : DEFAULT_ENGINE_WEIGHTS.convictionThreshold;

  if (params.direction === "no_trade") {
    if (Math.abs(params.compositeScore) < threshold) {
      reasons.push(
        `Low conviction score (${params.compositeScore > 0 ? "+" : ""}${params.compositeScore}/100; needs ±${threshold} to clear the threshold).`
      );
    }

    if (params.volumeRatio < DEFAULT_ENGINE_WEIGHTS.minVolumeRatio) {
      reasons.push(
        `Thin volume (${params.volumeRatio}x 20-bar average; min ${DEFAULT_ENGINE_WEIGHTS.minVolumeRatio}x).`
      );
    }

    if (params.mtfAgreement && params.mtfAgreement.agreementLevel === "conflicting") {
      const breakdown = params.mtfAgreement.timeframes
        .map((t) => `${t.timeframe} ${t.bias}`)
        .join(", ");
      reasons.push(`Multi-timeframe conflict (${breakdown}).`);
    }

    const bestLongRR = Math.max(params.longRR1, params.longRR2);
    const bestShortRR = Math.max(params.shortRR1, params.shortRR2);
    if (params.compositeScore >= threshold && bestLongRR < params.minRiskReward) {
      reasons.push(
        `Best reachable long R:R (${bestLongRR.toFixed(2)}:1) is below your ${params.minRiskReward}:1 minimum.`
      );
    } else if (
      params.compositeScore <= -threshold &&
      bestShortRR < params.minRiskReward
    ) {
      reasons.push(
        `Best reachable short R:R (${bestShortRR.toFixed(2)}:1) is below your ${params.minRiskReward}:1 minimum.`
      );
    }

    if (params.warRisk === "high") {
      reasons.push(
        `Elevated geopolitical / war risk raises the required conviction bar to ±${threshold}.`
      );
    }

    if (params.highVolWarning) {
      reasons.push("Elevated ATR volatility warning increases stop-out risk.");
    }

    if (params.squeeze) {
      reasons.push("Volatility squeeze active — waiting for breakout confirmation.");
    }

    if (reasons.length === 0 && params.noTradeReason) {
      reasons.push(params.noTradeReason);
    }
  }

  return reasons;
}

/**
 * Dynamic 2-Stage Funnel Market Screener v2 (FR-16 & FR-17):
 * - Stage 1: Pulls live top liquid universe (up to 10–12 assets) & evaluates CLOSED primary candles only.
 * - Stage 2: Runs horizon-weighted MTF + per-symbol order book/funding ONLY on the top 6 finalists.
 * - Output: 3-tier classification (Top Picks, Watchlist/Breakout Pending, Avoid) with Relative Strength & Setup Quality.
 */
interface UniverseEntry {
  symbol: string;
  market: MarketCategory;
  exchange?: string;
}

const VALID_MARKET_SET = new Set<MarketCategory>([
  "spot",
  "futures",
  "margin",
  "stocks",
  "indices",
  "forex",
  "commodities",
  "etfs",
  "bonds",
]);

function parseWatchlistEntry(raw: string): UniverseEntry | null {
  const parts = raw.trim().toUpperCase().split(":");
  const sym = parts[0];
  if (!sym) return null;
  const rawMkt = parts[1]?.toLowerCase() as MarketCategory | undefined;
  const mkt: MarketCategory =
    rawMkt && VALID_MARKET_SET.has(rawMkt)
      ? rawMkt
      : sym.includes("/")
        ? "spot"
        : "stocks";
  const exch = parts[2]?.toLowerCase() || undefined;
  return { symbol: sym, market: mkt, exchange: exch };
}

export async function screenBestCoins(options: {
  market: MarketCategory | "watchlist";
  timeframe: Timeframe;
  minRiskReward?: number;
  exchange?: string;
  userId?: string;
  forceRefresh?: boolean;
  env?: Env;
}): Promise<ScreenerResponseDto> {
  const {
    market: requestedMarket,
    timeframe,
    minRiskReward = 1.5,
    exchange,
    userId,
    forceRefresh = false,
    env,
  } = options;

  const isWatchlistMode = requestedMarket === "watchlist";
  const effectiveMarket: MarketCategory = isWatchlistMode
    ? "spot"
    : requestedMarket;
  const cacheKey = isWatchlistMode
    ? `watchlist|${userId ?? "anon"}|${timeframe}|${minRiskReward.toFixed(2)}`
    : `${effectiveMarket}|${exchange ?? "auto"}|${timeframe}|${minRiskReward.toFixed(2)}`;
  if (!forceRefresh) {
    const hit = screenerCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return { ...hit.data, cached: true };
    }
  }

  // Build universe entries (either user's ★ Favorites watchlist across any market/exchange, or top liquid universe)
  let universeEntries: UniverseEntry[] = [];

  if (isWatchlistMode) {
    if (userId && env?.SUPABASE_URL && env?.SUPABASE_SECRET_KEY) {
      try {
        const supabase = createSupabaseAdminClient(env);
        const { data } = await supabase
          .from("watchlist")
          .select("symbol")
          .eq("user_id", userId)
          .order("added_at", { ascending: false })
          .limit(14);
        universeEntries = (data ?? [])
          .map((r: { symbol: string }) => parseWatchlistEntry(r.symbol))
          .filter((e): e is UniverseEntry => e !== null);
      } catch {
        // fallback below
      }
    }
    if (universeEntries.length === 0) {
      universeEntries = [
        { symbol: "BTC/USDT", market: "spot", exchange },
        { symbol: "ETH/USDT", market: "spot", exchange },
        { symbol: "SOL/USDT", market: "spot", exchange },
        { symbol: "AAPL", market: "stocks" },
        { symbol: "NVDA", market: "stocks" },
        { symbol: "EUR/USD", market: "forex" },
        { symbol: "GC=F", market: "commodities" },
      ];
    }
  } else {
    let symbols = getDefaultUniverseForMarket(effectiveMarket).slice(0, 14);
    if (
      effectiveMarket === "spot" ||
      effectiveMarket === "futures" ||
      effectiveMarket === "margin"
    ) {
      try {
        const liveTickers = await fetchSupportedSymbolsWithTickers(
          effectiveMarket,
          undefined,
          exchange
        );
        if (liveTickers.length >= 6) {
          const sorted = liveTickers
            .filter(
              (t) =>
                Number(t.volume_24h ?? 0) > 0 && !t.symbol.startsWith("USDC/")
            )
            .sort((a, b) => Number(b.volume_24h ?? 0) - Number(a.volume_24h ?? 0))
            .slice(0, 14)
            .map((t) => t.symbol);
          if (sorted.length >= 6) {
            symbols = Array.from(
              new Set(["BTC/USDT", "ETH/USDT", "SOL/USDT", ...sorted])
            ).slice(0, 14);
          }
        }
      } catch {
        // Keep default universe cleanly
      }
    }
    universeEntries = symbols.map((s) => ({
      symbol: s,
      market: effectiveMarket,
      exchange,
    }));
  }

  const benchmarkSymbol = getBenchmarkSymbol(effectiveMarket);
  const globalAnchor = benchmarkSymbol ?? universeEntries[0]?.symbol ?? "BTC/USDT";

  // Fetch global macro news & macro supporting data ONCE (same 25-article limit as AI Analysis!)
  const [macroNewsR, globalSupR, benchCandlesR] = await Promise.allSettled([
    fetchAggregatedNews({ env, limit: UNIFIED_MACRO_NEWS_LIMIT }),
    fetchSupportingMarketData(globalAnchor, env),
    benchmarkSymbol
      ? fetchCandlesFromExchange(
          benchmarkSymbol,
          timeframe,
          UNIFIED_CANDLE_LIMIT,
          effectiveMarket,
          undefined,
          exchange
        )
      : Promise.resolve([]),
  ]);

  const macroNews =
    macroNewsR.status === "fulfilled" ? macroNewsR.value.articles : [];
  const rawAnchorSupporting =
    globalSupR.status === "fulfilled" ? globalSupR.value : null;
  const globalMacroOnlySupporting = toGlobalMacroOnlySupporting(rawAnchorSupporting);

  const benchRawBars =
    benchCandlesR.status === "fulfilled" ? dtoToBars(benchCandlesR.value) : [];
  const benchClosedBars = dropFormingCandle(benchRawBars, timeframe).closedBars;
  const benchmarkReturnPct = calcRecentReturnPct(benchClosedBars, 20);
  const btcLeaderContext =
    benchmarkSymbol === "BTC/USDT"
      ? buildBtcLeaderContext(benchClosedBars, timeframe)
      : null;

  const macroFundamentals = analyzeMacroFundamentals({
    symbol: globalAnchor,
    market: effectiveMarket,
    macroNews,
    supporting: globalMacroOnlySupporting,
  });

  // ── STAGE 1: Fast primary closed-candle scan across the entire universe ──
  const stage1Results = await Promise.all(
    universeEntries.map(async (entry) => {
      const { symbol, market: itemMarket, exchange: itemExchange } = entry;
      try {
        const rawCandles =
          symbol === benchmarkSymbol &&
          itemMarket === effectiveMarket &&
          benchRawBars.length >= 30
            ? benchRawBars
            : dtoToBars(
                await fetchCandlesFromExchange(
                  symbol,
                  timeframe,
                  UNIFIED_CANDLE_LIMIT,
                  itemMarket,
                  undefined,
                  itemExchange ?? exchange
                )
              );
        if (rawCandles.length < 30) return null;

        const { closedBars } = dropFormingCandle(rawCandles, timeframe);
        const bars = closedBars.length >= 30 ? closedBars : rawCandles;
        const signals = analyzeTechnicalSignals(symbol, itemMarket, timeframe, bars);
        const trendEfficiency = computeTrendEfficiency(bars, 20);
        const assetReturnPct = calcRecentReturnPct(bars, 20);
        const relativeStrengthPct =
          assetReturnPct !== null && benchmarkReturnPct !== null && symbol !== benchmarkSymbol
            ? Number((assetReturnPct - benchmarkReturnPct).toFixed(2))
            : symbol === benchmarkSymbol
              ? 0
              : null;

        const absStretch = Math.abs(signals.indicators.rating.ema20StretchAtr ?? 0);
        const stage1RankScore =
          Math.abs(signals.summary.score) - (absStretch > 1.3 ? (absStretch - 1.3) * 18 : 0);

        return {
          symbol,
          itemMarket,
          itemExchange: itemExchange ?? exchange,
          bars,
          signals,
          trendEfficiency,
          relativeStrengthPct,
          absScore: Math.abs(signals.summary.score),
          stage1RankScore,
        };
      } catch {
        return null;
      }
    })
  );

  const validStage1 = stage1Results
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.stage1RankScore - a.stage1RankScore);

  const barsBySymbol = new Map<string, OhlcvBar[]>();
  for (const item of validStage1) {
    barsBySymbol.set(item.symbol, item.bars);
  }

  // Cap Stage 2 finalists to top 4 pullback-ranked assets (4 × 4 MTF = 16 subrequests)
  // so total Screener subrequests stay safely below Cloudflare Workers' 50-subrequest limit on cold isolates.
  const topFinalists = validStage1.slice(0, 4).map((c) => `${c.symbol}:${c.itemMarket}`);
  const finalistSet = new Set(topFinalists);

  // ── STAGE 2: Full evaluation (MTF reusing Stage 1 bars + global macro/supporting context) ──
  const evaluated = await Promise.all(
    validStage1.map(async (item): Promise<ScreenerCandidateDto> => {
      const {
        symbol,
        itemMarket,
        itemExchange,
        bars,
        signals,
        trendEfficiency,
        relativeStrengthPct,
      } = item;
      const isFinalist = finalistSet.has(`${symbol}:${itemMarket}`);

      const mtf = isFinalist
        ? await analyzeMultiTimeframeAlignment(
            symbol,
            itemMarket,
            {
              timeframe,
              bars,
            },
            itemExchange
          ).catch(() => null)
        : null;
      const market = itemMarket;
      const ownBook =
        symbol === globalAnchor ? (rawAnchorSupporting?.orderBook ?? null) : null;
      const ownDeriv =
        symbol === globalAnchor
          ? (rawAnchorSupporting?.derivatives ?? null)
          : null;
      const dedicatedAssetNews = null;

      // Merge per-asset orderBook & derivatives onto global macro context (identical to fetchSupportingMarketData!)
      const supportingForAsset: SupportingMarketDataDto | null =
        symbol === globalAnchor
          ? rawAnchorSupporting
          : globalMacroOnlySupporting
            ? {
                ...globalMacroOnlySupporting,
                symbol,
                orderBook: ownBook,
                derivatives: ownDeriv,
              }
            : ownBook || ownDeriv
              ? {
                  symbol,
                  updatedAt: new Date().toISOString(),
                  orderBook: ownBook,
                  derivatives: ownDeriv,
                  fearGreed: null,
                  macro: {
                    btcDominance: null,
                    ethDominance: null,
                    totalMarketCapUsd: null,
                    marketCapChange24h: null,
                    dxy: null,
                    sp500: null,
                    oil: null,
                    onChainBtc: {
                      source: "Mempool.space",
                      mempoolTxCount: null,
                      fastestFeeSatVb: null,
                      blockHeight: null,
                    },
                  },
                }
              : null;

      const assetNews =
        dedicatedAssetNews ??
        macroNews
          .filter((n) =>
            n.related_symbols.some(
              (rs) => rs.toUpperCase() === symbol.split("/")[0].toUpperCase()
            )
          )
          .slice(0, UNIFIED_ASSET_NEWS_LIMIT);

      const latestCandleTime =
        bars[bars.length - 1]?.time ?? Math.floor(Date.now() / 1000);

      // Preliminary unified decision using shared macro context
      let finalSupporting: SupportingMarketDataDto | null = supportingForAsset;
      let finalAssetNews = assetNews;
      let { macroFundamentals: assetMacro, deterministicVerdict: verdict } =
        evaluateUnifiedAssetDecision({
          symbol,
          market,
          signals,
          mtf,
          assetNews: finalAssetNews,
          macroNews,
          supporting: finalSupporting,
          minRiskReward,
          decisionTimeMs: latestCandleTime * 1000,
          btcContext:
            market === effectiveMarket ? btcLeaderContext : null,
        });

      // STRICT PARITY GATE: Before ANY finalist can be promoted as a qualified LONG/SHORT
      // top pick, re-evaluate it through `evaluateAssetWithFullParity` with its REAL per-asset
      // order book, derivatives (OI/funding), asset-specific news, and exact-market BTC leader
      // context — identical to `generateGroundedPrediction` (AI Analysis).
      if (isFinalist && mtf !== null && verdict.direction !== "no_trade") {
        const parity = await evaluateAssetWithFullParity({
          symbol,
          market,
          timeframe,
          signals,
          mtf,
          minRiskReward,
          decisionTimeMs: latestCandleTime * 1000,
          exchange: itemExchange,
          env,
          sharedMacroNews: macroNews,
          sharedGlobalMacroSupporting: globalMacroOnlySupporting,
          sharedBtcContext: btcLeaderContext,
          sharedBtcMarket:
            benchmarkSymbol === "BTC/USDT" ? effectiveMarket : null,
        });
        finalSupporting = parity.supporting;
        finalAssetNews = parity.assetNews;
        assetMacro = parity.macroFundamentals;
        verdict = parity.deterministicVerdict;
      }

      // Keep horizon-weighted MTF strictly as a secondary ranking / watchlist tie-breaker
      const horizonMtf = computeHorizonWeightedMtf(mtf, timeframe);

      const mtfAgreement = evaluateMtfAgreement(mtf, verdict.direction);
      const briefs = buildMultiAgentBriefs({
        symbol,
        market,
        timeframe,
        signals,
        mtf,
        news: finalAssetNews,
        supporting: finalSupporting,
        macro: assetMacro,
        deterministic: verdict,
        minRiskReward,
      });

      const setup =
        verdict.direction === "short"
          ? signals.tradeFraming.short
          : signals.tradeFraming.long;

      // Strict parity: ONLY finalists with verified MTF data can qualify as top_pick
      const selected =
        isFinalist && mtf !== null && verdict.direction !== "no_trade";
      const effectiveDirection = selected ? verdict.direction : "no_trade";
      const bestRR = Math.max(setup.riskReward1, setup.riskReward2);

      const { tier, triggerCondition } = isFinalist
        ? classifyCandidateTier({
            selected,
            compositeScore: verdict.compositeScore,
            warRisk: assetMacro.warGeopoliticalRisk,
            alignedRatio: horizonMtf.alignedRatio,
            squeeze: signals.indicators.regime.squeeze,
            volumeRatio: signals.indicators.rating.volumeRatio,
            bestRR,
            minRiskReward,
            highPrice: Math.max(...bars.slice(-14).map((b) => b.high)),
            lowPrice: Math.min(...bars.slice(-14).map((b) => b.low)),
            ema20: signals.indicators.ema.ema20,
          })
        : { tier: "avoid" as ScreenerTier, triggerCondition: null };

      const expectedR =
        selected || tier === "watchlist"
          ? estimateCandidateExpectancyR({
              confidence: verdict.confidence,
              riskReward1: setup.riskReward1,
              riskReward2: setup.riskReward2,
              market,
            })
          : null;

      const setupQuality = computeSetupQuality({
        compositeScore: verdict.compositeScore,
        confidence: verdict.confidence,
        alignedRatio: horizonMtf.alignedRatio,
        relativeStrengthPct,
        direction: verdict.direction,
        volumeRatio: signals.indicators.rating.volumeRatio,
        trendEfficiency,
        bestRR,
        expectedR,
        ema20StretchAtr: signals.indicators.rating.ema20StretchAtr,
      });

      const whyNotReasons = collectWhyNotReasons({
        compositeScore: verdict.compositeScore,
        direction: verdict.direction,
        warRisk: assetMacro.warGeopoliticalRisk,
        mtfAgreement,
        longRR1: signals.tradeFraming.long.riskReward1,
        longRR2: signals.tradeFraming.long.riskReward2,
        shortRR1: signals.tradeFraming.short.riskReward1,
        shortRR2: signals.tradeFraming.short.riskReward2,
        minRiskReward,
        highVolWarning: signals.indicators.regime.highVolatilityWarning,
        squeeze: signals.indicators.regime.squeeze,
        volumeRatio: signals.indicators.rating.volumeRatio,
        noTradeReason: verdict.noTradeReason,
      });

      return {
        symbol,
        market,
        timeframe,
        selected,
        tier,
        direction: effectiveDirection,
        price: signals.indicators.lastPrice,
        composite_score: verdict.compositeScore,
        setup_quality: setupQuality,
        confidence: verdict.confidence,
        technical_score: signals.summary.score,
        technical_rating: signals.summary.rating,
        scoring_mode: signals.indicators.rating.scoringMode,
        market_structure: signals.smc.marketStructure,
        wyckoff_phase: signals.smc.wyckoffPhase,
        regime: signals.indicators.regime.regime,
        relative_strength_pct: relativeStrengthPct,
        volume_ratio: signals.indicators.rating.volumeRatio,
        trend_efficiency: trendEfficiency,
        entry_price: signals.indicators.lastPrice,
        entry_zone: selected ? setup.entryZone : null,
        time_horizon_hours: selected ? setup.timeHorizonHours : null,
        stop_loss: selected ? setup.stopLoss : null,
        target1: selected ? setup.target1 : null,
        target2: selected ? setup.target2 : null,
        risk_reward_1: setup.riskReward1,
        risk_reward_2: setup.riskReward2,
        expected_r: expectedR,
        correlation_with_leader: null,
        execution_plan: selected ? setup.executionPlan : null,
        oi_price_regime: finalSupporting?.derivatives?.oiPriceRegime ?? null,
        trigger_condition: triggerCondition,
        mtf_agreement: mtfAgreement,
        risk_warnings: briefs.elevatedRiskWarnings.slice(0, 3),
        why_not_reasons: whyNotReasons,
      };
    })
  );

  const byQuality = (a: ScreenerCandidateDto, b: ScreenerCandidateDto) =>
    b.setup_quality - a.setup_quality ||
    (b.expected_r ?? -9) - (a.expected_r ?? -9) ||
    Math.abs(b.composite_score) - Math.abs(a.composite_score);

  const rawTopPicks = evaluated.filter((c) => c.tier === "top_pick").sort(byQuality);
  const topPicks = applyCorrelationDiversification(rawTopPicks, barsBySymbol);
  const watchlist = evaluated.filter((c) => c.tier === "watchlist").sort(byQuality);
  const notSelected = evaluated.filter((c) => c.tier === "avoid").sort(byQuality);

  const response: ScreenerResponseDto = {
    market: effectiveMarket,
    timeframe,
    min_risk_reward: minRiskReward,
    benchmark_symbol: benchmarkSymbol,
    scanned_at: new Date().toISOString(),
    scanned_count: evaluated.length,
    cached: false,
    macro_summary: {
      score: macroFundamentals.score,
      war_geopolitical_risk: macroFundamentals.warGeopoliticalRisk,
      oil_impact: macroFundamentals.oilImpact,
      finance_policy_bias: macroFundamentals.financePolicyBias,
      stock_market_bias: macroFundamentals.stockMarketBias,
    },
    top_picks: topPicks,
    watchlist,
    not_selected: notSelected,
    disclaimer: DISCLAIMER,
  };

  if (evaluated.length > 0) {
    screenerCache.set(cacheKey, {
      expiresAt: Date.now() + SCREENER_CACHE_TTL_MS,
      data: response,
    });
  }

  return response;
}

/**
 * Explains in plain English why a specific coin/asset was not selected (FR-17).
 * Uses finalized closed candles & DEFAULT_ENGINE_WEIGHTS thresholds.
 */
export async function explainWhyNotCoin(options: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward?: number;
  preferredModel?: string;
  exchange?: string;
  env?: Env;
}): Promise<WhyNotResponseDto> {
  const {
    symbol,
    market,
    timeframe,
    minRiskReward = 1.5,
    preferredModel,
    exchange,
    env,
  } = options;

  let primaryCandles: Awaited<ReturnType<typeof fetchCandlesFromExchange>> = [];
  try {
    primaryCandles = await fetchCandlesFromExchange(
      symbol,
      timeframe,
      UNIFIED_CANDLE_LIMIT,
      market,
      undefined,
      exchange
    );
  } catch {
    primaryCandles = [];
  }

  if (primaryCandles.length < 30) {
    const err = new Error(
      `Insufficient live market data to evaluate ${symbol} (${timeframe}).`
    );
    (err as Error & { code?: string }).code = "INSUFFICIENT_DATA";
    throw err;
  }

  const rawBars = dtoToBars(primaryCandles);
  const { closedBars } = dropFormingCandle(rawBars, timeframe);
  const bars = closedBars.length >= 30 ? closedBars : rawBars;
  const latestCandleTime =
    bars[bars.length - 1]?.time ?? Math.floor(Date.now() / 1000);
  const signals = analyzeTechnicalSignals(symbol, market, timeframe, bars);
  const mtf = await analyzeMultiTimeframeAlignment(
    symbol,
    market,
    { timeframe, bars },
    exchange
  ).catch(() => null);

  // Use the EXACT same full-parity resolver as AI Analysis & Screener Stage 2
  const {
    assetNews: news,
    supporting,
    macroFundamentals: macro,
    deterministicVerdict: deterministic,
  } = await evaluateAssetWithFullParity({
    symbol,
    market,
    timeframe,
    signals,
    mtf,
    minRiskReward,
    decisionTimeMs: latestCandleTime * 1000,
    exchange,
    env,
  });

  const briefs = buildMultiAgentBriefs({
    symbol,
    market,
    timeframe,
    signals,
    mtf,
    news,
    supporting,
    macro,
    deterministic,
    minRiskReward,
  });

  const selected = deterministic.direction !== "no_trade";
  const whyNotReasons = collectWhyNotReasons({
    compositeScore: deterministic.compositeScore,
    direction: deterministic.direction,
    warRisk: macro.warGeopoliticalRisk,
    mtfAgreement: briefs.mtfAgreement,
    longRR1: signals.tradeFraming.long.riskReward1,
    longRR2: signals.tradeFraming.long.riskReward2,
    shortRR1: signals.tradeFraming.short.riskReward1,
    shortRR2: signals.tradeFraming.short.riskReward2,
    minRiskReward,
    highVolWarning: signals.indicators.regime.highVolatilityWarning,
    squeeze: signals.indicators.regime.squeeze,
    volumeRatio: signals.indicators.rating.volumeRatio,
    noTradeReason: deterministic.noTradeReason,
  });

  let plainEnglishSummary = selected
    ? `${symbol} (${timeframe}) passed quantitative screening criteria as a ${deterministic.direction.toUpperCase()} candidate (score ${deterministic.compositeScore > 0 ? "+" : ""}${deterministic.compositeScore}/100, calibrated confidence ${deterministic.confidence}%). You can open it directly on the chart to inspect the execution plan and risk levels.`
    : `${symbol} (${timeframe}) was not selected for an active trade right now. ${whyNotReasons.join(" ")} Waiting for stronger trend conviction, clearer higher-timeframe agreement, or confirmed volume helps protect capital.`;

  let modelUsed = "deterministic-screener-v3";

  if (env?.GEMINI_API_KEY) {
    try {
      const requestedModel =
        preferredModel?.trim() || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
      const { chat, modelUsed: used } = await callGeminiAnalystChat({
        apiKey: env.GEMINI_API_KEY,
        model: requestedModel,
        systemPrompt: `You are CandleMind's market analyst. Explain in 3-4 clear, concise, and professional sentences WHY the requested asset was (or was not) selected by the quantitative screener, citing ONLY the real numbers provided. Return ONLY valid JSON: { "reply": string }`,
        history: [],
        userMessage: JSON.stringify({
          symbol,
          market,
          timeframe,
          selected,
          direction: deterministic.direction,
          compositeScore: deterministic.compositeScore,
          confidence: deterministic.confidence,
          whyNotReasons,
          specialistBriefs: briefs.specialistSteps.map((s) => ({
            agent: s.agent,
            verdict: s.verdict,
            summary: s.summary,
          })),
        }),
      });
      if (chat.reply) {
        plainEnglishSummary = chat.reply;
        modelUsed = used;
      }
    } catch {
      // Keep deterministic plain-English summary so "Why Not?" never fails
    }
  }

  return {
    symbol,
    market,
    timeframe,
    min_risk_reward: minRiskReward,
    selected,
    direction: deterministic.direction,
    price: signals.indicators.lastPrice,
    composite_score: deterministic.compositeScore,
    confidence: deterministic.confidence,
    why_not_reasons: whyNotReasons,
    plain_english_summary: plainEnglishSummary,
    mtf_agreement: briefs.mtfAgreement,
    agent_steps: briefs.specialistSteps,
    model_used: modelUsed,
    disclaimer: DISCLAIMER,
  };
}
