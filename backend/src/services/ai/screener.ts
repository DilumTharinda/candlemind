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
  evaluateUnifiedAssetDecision,
  UNIFIED_ASSET_NEWS_LIMIT,
  UNIFIED_CANDLE_LIMIT,
  UNIFIED_MACRO_NEWS_LIMIT,
} from "./predictionEngine";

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
  "Deterministic v2 screening & AI explanations for decision support only — not financial advice. CandleMind never places trades.";

// 3-minute in-memory scan cache per (market, timeframe, minRiskReward) to avoid flicker & wasted subrequests
const SCREENER_CACHE_TTL_MS = 3 * 60 * 1000;
const screenerCache = new Map<
  string,
  { expiresAt: number; data: ScreenerResponseDto }
>();

function getDefaultUniverseForMarket(market: MarketCategory): string[] {
  if (market === "stocks") {
    return ["AAPL", "NVDA", "TSLA", "MSFT", "AMZN", "META", "GOOGL", "AMD"];
  }
  if (market === "commodities") {
    return ["GC=F", "SI=F", "CL=F"];
  }
  if (market === "etfs") {
    return ["SPY", "QQQ", "DIA", "IWM"];
  }
  if (market === "forex") {
    return ["EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD"];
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
      ? { "15m": 0.45, "1h": 0.35, "4h": 0.15, "1d": 0.05 }
      : scanTimeframe === "4h" || scanTimeframe === "1d"
        ? { "15m": 0.05, "1h": 0.15, "4h": 0.38, "1d": 0.42 }
        : { "15m": 0.1, "1h": 0.4, "4h": 0.35, "1d": 0.15 }; // Default 1h swing weighting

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
 * Composite Setup Quality Rank (0..100):
 * - Conviction & confidence (35%)
 * - Horizon-weighted MTF agreement (20%)
 * - Relative strength vs benchmark (15%)
 * - Volume confirmation & trend cleanliness (15%)
 * - Reachable Risk/Reward ratio (15%)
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
}): number {
  const convScore = Math.min(100, (Math.abs(params.compositeScore) * 0.8 + params.confidence * 0.5));
  const mtfScore = Math.min(100, Math.max(0, params.alignedRatio * 100));

  let rsScore = 50;
  if (params.relativeStrengthPct !== null) {
    const dir = params.direction === "short" ? -1 : 1;
    const orientedRs = params.relativeStrengthPct * dir;
    rsScore = Math.max(0, Math.min(100, 50 + orientedRs * 5));
  }

  const volScore = Math.min(100, params.volumeRatio * 65);
  const effScore = Math.min(100, params.trendEfficiency * 165);
  const qualityCleanliness = volScore * 0.5 + effScore * 0.5;
  const rrScore = Math.min(100, (Math.max(0, params.bestRR) / 3.0) * 100);

  return Math.round(
    convScore * 0.35 +
      mtfScore * 0.2 +
      rsScore * 0.15 +
      qualityCleanliness * 0.15 +
      rrScore * 0.15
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
  const watchThreshold = Math.max(18, DEFAULT_ENGINE_WEIGHTS.convictionThreshold - 6);

  if (absScore >= watchThreshold && params.bestRR >= params.minRiskReward * 0.85) {
    if (params.squeeze) {
      const level = isBull ? params.highPrice : params.lowPrice;
      return {
        tier: "watchlist",
        triggerCondition: `Wait for closed candle ${isBull ? "above" : "below"} $${level} with >1.0x volume to break squeeze.`,
      };
    }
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
export async function screenBestCoins(options: {
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward?: number;
  forceRefresh?: boolean;
  env?: Env;
}): Promise<ScreenerResponseDto> {
  const {
    market,
    timeframe,
    minRiskReward = 1.5,
    forceRefresh = false,
    env,
  } = options;

  const cacheKey = `${market}|${timeframe}|${minRiskReward.toFixed(2)}`;
  if (!forceRefresh) {
    const hit = screenerCache.get(cacheKey);
    if (hit && hit.expiresAt > Date.now()) {
      return { ...hit.data, cached: true };
    }
  }

  // Build dynamic liquid universe (1 ticker fetch for crypto, fallback to defaults)
  let universe = getDefaultUniverseForMarket(market);
  if (market === "spot" || market === "futures" || market === "margin") {
    try {
      const liveTickers = await fetchSupportedSymbolsWithTickers(market);
      if (liveTickers.length >= 6) {
        const sorted = liveTickers
          .filter((t) => Number(t.volume_24h ?? 0) > 0 && !t.symbol.startsWith("USDC/"))
          .sort((a, b) => Number(b.volume_24h ?? 0) - Number(a.volume_24h ?? 0))
          .slice(0, 10)
          .map((t) => t.symbol);
        if (sorted.length >= 6) {
          universe = Array.from(new Set(["BTC/USDT", "ETH/USDT", "SOL/USDT", ...sorted])).slice(0, 10);
        }
      }
    } catch {
      // Keep default universe cleanly
    }
  }

  const benchmarkSymbol = getBenchmarkSymbol(market);
  const globalAnchor = benchmarkSymbol ?? universe[0] ?? "BTC/USDT";

  // Fetch global macro news & macro supporting data ONCE (same 25-article limit as AI Analysis!)
  const [macroNewsR, globalSupR, benchCandlesR] = await Promise.allSettled([
    fetchAggregatedNews({ env, limit: UNIFIED_MACRO_NEWS_LIMIT }),
    fetchSupportingMarketData(globalAnchor, env),
    benchmarkSymbol
      ? fetchCandlesFromExchange(benchmarkSymbol, timeframe, UNIFIED_CANDLE_LIMIT, market)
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

  const macroFundamentals = analyzeMacroFundamentals({
    symbol: globalAnchor,
    market,
    macroNews,
    supporting: globalMacroOnlySupporting,
  });

  // ── STAGE 1: Fast primary closed-candle scan across the entire universe ──
  const stage1Results = await Promise.all(
    universe.map(async (symbol) => {
      try {
        const rawCandles =
          symbol === benchmarkSymbol && benchRawBars.length >= 30
            ? benchRawBars
            : dtoToBars(await fetchCandlesFromExchange(symbol, timeframe, UNIFIED_CANDLE_LIMIT, market));
        if (rawCandles.length < 30) return null;

        const { closedBars } = dropFormingCandle(rawCandles, timeframe);
        const bars = closedBars.length >= 30 ? closedBars : rawCandles;
        const signals = analyzeTechnicalSignals(symbol, market, timeframe, bars);
        const trendEfficiency = computeTrendEfficiency(bars, 20);
        const assetReturnPct = calcRecentReturnPct(bars, 20);
        const relativeStrengthPct =
          assetReturnPct !== null && benchmarkReturnPct !== null && symbol !== benchmarkSymbol
            ? Number((assetReturnPct - benchmarkReturnPct).toFixed(2))
            : symbol === benchmarkSymbol
              ? 0
              : null;

        return {
          symbol,
          bars,
          signals,
          trendEfficiency,
          relativeStrengthPct,
          absScore: Math.abs(signals.summary.score),
        };
      } catch {
        return null;
      }
    })
  );

  const validStage1 = stage1Results
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .sort((a, b) => b.absScore - a.absScore);

  // Pick top 6 finalists for Stage 2 MTF + per-symbol order-flow enrichment
  const finalistSet = new Set(validStage1.slice(0, 6).map((c) => c.symbol));

  // ── STAGE 2: Full evaluation (MTF + own order book/funding ONLY for finalists, never BTC->alt leakage!) ──
  const evaluated = await Promise.all(
    validStage1.map(async (item): Promise<ScreenerCandidateDto> => {
      const { symbol, bars, signals, trendEfficiency, relativeStrengthPct } = item;
      const isFinalist = finalistSet.has(symbol);

      const [mtf, ownSupporting, dedicatedAssetNews] = isFinalist
        ? await Promise.all([
            analyzeMultiTimeframeAlignment(symbol, market).catch(() => null),
            symbol === globalAnchor
              ? Promise.resolve(rawAnchorSupporting)
              : fetchSupportingMarketData(symbol, env).catch(() => globalMacroOnlySupporting),
            fetchAggregatedNews({ env, symbol, limit: UNIFIED_ASSET_NEWS_LIMIT })
              .then((r) => r.articles)
              .catch(() => null),
          ])
        : [null, globalMacroOnlySupporting, null];

      // Ensure altcoins NEVER inherit BTC's orderBook/derivatives if their own fetch failed
      const supportingForAsset =
        symbol === globalAnchor
          ? rawAnchorSupporting
          : ownSupporting && ownSupporting !== globalMacroOnlySupporting
            ? ownSupporting
            : globalMacroOnlySupporting;

      const assetNews =
        dedicatedAssetNews ??
        macroNews.filter((n) =>
          n.related_symbols.some(
            (rs) => rs.toUpperCase() === symbol.split("/")[0].toUpperCase()
          )
        );

      // Use the EXACT same unified decision function + raw unweighted MTF as AI Analysis!
      // (So Top Trade Candidates NEVER disagree with clicking Run AI Analysis.)
      const { macroFundamentals: assetMacro, deterministicVerdict: verdict } =
        evaluateUnifiedAssetDecision({
          symbol,
          market,
          signals,
          mtf,
          assetNews,
          macroNews,
          supporting: supportingForAsset,
          minRiskReward,
        });

      // Keep horizon-weighted MTF strictly as a secondary ranking / watchlist tie-breaker
      const horizonMtf = computeHorizonWeightedMtf(mtf, timeframe);

      const mtfAgreement = evaluateMtfAgreement(mtf, verdict.direction);
      const briefs = buildMultiAgentBriefs({
        symbol,
        market,
        timeframe,
        signals,
        mtf,
        news: assetNews,
        supporting: supportingForAsset,
        macro: assetMacro,
        deterministic: verdict,
        minRiskReward,
      });

      const setup =
        verdict.direction === "short"
          ? signals.tradeFraming.short
          : signals.tradeFraming.long;

      const selected = verdict.direction !== "no_trade";
      const bestRR = Math.max(setup.riskReward1, setup.riskReward2);

      const { tier, triggerCondition } = classifyCandidateTier({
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
      });

      const setupQuality = computeSetupQuality({
        compositeScore: verdict.compositeScore,
        confidence: verdict.confidence,
        alignedRatio: horizonMtf.alignedRatio,
        relativeStrengthPct,
        direction: verdict.direction,
        volumeRatio: signals.indicators.rating.volumeRatio,
        trendEfficiency,
        bestRR,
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
        direction: verdict.direction,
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
        trigger_condition: triggerCondition,
        mtf_agreement: mtfAgreement,
        risk_warnings: briefs.elevatedRiskWarnings.slice(0, 3),
        why_not_reasons: whyNotReasons,
      };
    })
  );

  const byQuality = (a: ScreenerCandidateDto, b: ScreenerCandidateDto) =>
    b.setup_quality - a.setup_quality ||
    Math.abs(b.composite_score) - Math.abs(a.composite_score);

  const topPicks = evaluated.filter((c) => c.tier === "top_pick").sort(byQuality);
  const watchlist = evaluated.filter((c) => c.tier === "watchlist").sort(byQuality);
  const notSelected = evaluated.filter((c) => c.tier === "avoid").sort(byQuality);

  const response: ScreenerResponseDto = {
    market,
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

  screenerCache.set(cacheKey, {
    expiresAt: Date.now() + SCREENER_CACHE_TTL_MS,
    data: response,
  });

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
  env?: Env;
}): Promise<WhyNotResponseDto> {
  const {
    symbol,
    market,
    timeframe,
    minRiskReward = 1.5,
    preferredModel,
    env,
  } = options;

  const [candlesR, mtfR, assetNewsR, macroNewsR, supportingR] =
    await Promise.allSettled([
      fetchCandlesFromExchange(symbol, timeframe, UNIFIED_CANDLE_LIMIT, market),
      analyzeMultiTimeframeAlignment(symbol, market),
      fetchAggregatedNews({ env, symbol, limit: UNIFIED_ASSET_NEWS_LIMIT }),
      fetchAggregatedNews({ env, limit: UNIFIED_MACRO_NEWS_LIMIT }),
      fetchSupportingMarketData(symbol, env),
    ]);

  if (candlesR.status !== "fulfilled" || candlesR.value.length < 30) {
    const err = new Error(
      `Insufficient live market data to evaluate ${symbol} (${timeframe}).`
    );
    (err as Error & { code?: string }).code = "INSUFFICIENT_DATA";
    throw err;
  }

  const rawBars = dtoToBars(candlesR.value);
  const { closedBars } = dropFormingCandle(rawBars, timeframe);
  const bars = closedBars.length >= 30 ? closedBars : rawBars;
  const signals = analyzeTechnicalSignals(symbol, market, timeframe, bars);
  const mtf = mtfR.status === "fulfilled" ? mtfR.value : null;
  const news = assetNewsR.status === "fulfilled" ? assetNewsR.value.articles : [];
  const macroNews =
    macroNewsR.status === "fulfilled" ? macroNewsR.value.articles : [];
  const supporting =
    supportingR.status === "fulfilled" ? supportingR.value : null;

  // Use the EXACT same unified decision function + raw unweighted MTF as AI Analysis
  const { macroFundamentals: macro, deterministicVerdict: deterministic } =
    evaluateUnifiedAssetDecision({
      symbol,
      market,
      signals,
      mtf,
      assetNews: news,
      macroNews,
      supporting,
      minRiskReward,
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
    ? `${symbol} (${timeframe}) PASSED our v2 screening criteria as a ${deterministic.direction.toUpperCase()} candidate (score ${deterministic.compositeScore > 0 ? "+" : ""}${deterministic.compositeScore}/100, calibrated confidence ${deterministic.confidence}%). You can open it directly on the chart to inspect the trade plan and risk levels.`
    : `${symbol} (${timeframe}) was NOT selected for a trade right now. ${whyNotReasons.join(" ")} Waiting for stronger trend conviction, clearer timeframe agreement, or confirmed volume helps protect capital.`;

  let modelUsed = "deterministic-screener-v2";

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
