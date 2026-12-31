import { createSupabaseAdminClient } from "../../db/supabase";
import { TtlCache } from "../../lib/ttlCache";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  fetchCandlesFromExchange,
  fetchSupportedSymbolsWithTickers,
  isCryptoMarket,
  toCryptoUsdSymbol,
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


import {
  DISCLAIMER,
  type ScreenerCandidateDto,
  type ScreenerResponseDto,
  type ScreenerTier,
  type WhyNotResponseDto,
} from "./universes";
export function collectWhyNotReasons(params: {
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
export interface UniverseEntry {
  symbol: string;
  market: MarketCategory;
  exchange?: string;
}

export const VALID_MARKET_SET = new Set<MarketCategory>([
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

  const isCrypto = isCryptoMarket(market);
  const evalSymbol = isCrypto ? toCryptoUsdSymbol(symbol) : symbol;
  const evalExchange = isCrypto ? "usd_index" : exchange;

  let primaryCandles: Awaited<ReturnType<typeof fetchCandlesFromExchange>> = [];
  try {
    primaryCandles = await fetchCandlesFromExchange(
      evalSymbol,
      timeframe,
      UNIFIED_CANDLE_LIMIT,
      market,
      undefined,
      evalExchange
    );
  } catch {
    primaryCandles = [];
  }

  if (primaryCandles.length < 30) {
    const err = new Error(
      `Insufficient live market data to evaluate ${evalSymbol} (${timeframe}).`
    );
    (err as Error & { code?: string }).code = "INSUFFICIENT_DATA";
    throw err;
  }

  const rawBars = dtoToBars(primaryCandles);
  const { closedBars } = dropFormingCandle(rawBars, timeframe);
  const bars = closedBars.length >= 30 ? closedBars : rawBars;
  const latestCandleTime =
    bars[bars.length - 1]?.time ?? Math.floor(Date.now() / 1000);
  const signals = analyzeTechnicalSignals(evalSymbol, market, timeframe, bars);
  const mtf = await analyzeMultiTimeframeAlignment(
    evalSymbol,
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
