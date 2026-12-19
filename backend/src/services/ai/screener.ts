import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import { fetchCandlesFromExchange } from "../exchange/marketData";
import { fetchAggregatedNews } from "../news";
import {
  analyzeMultiTimeframeAlignment,
  analyzeTechnicalSignals,
  dtoToBars,
} from "../signals";
import { fetchSupportingMarketData } from "../supporting";
import { callGeminiAnalystChat, DEFAULT_GEMINI_MODEL } from "./gemini";
import {
  buildMultiAgentBriefs,
  evaluateMtfAgreement,
  type AgentStepDto,
  type MtfAgreementSummary,
} from "./multiAgentPipeline";
import {
  analyzeMacroFundamentals,
  computeDeterministicVerdict,
} from "./predictionEngine";

export interface ScreenerCandidateDto {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  selected: boolean;
  direction: "long" | "short" | "no_trade";
  price: number;
  composite_score: number;
  confidence: number;
  technical_score: number;
  technical_rating: string;
  market_structure: string;
  wyckoff_phase: string;
  regime: string;
  entry_price: number;
  stop_loss: number | null;
  target1: number | null;
  target2: number | null;
  risk_reward_1: number | null;
  risk_reward_2: number | null;
  mtf_agreement: MtfAgreementSummary | null;
  risk_warnings: string[];
  why_not_reasons: string[];
}

export interface ScreenerResponseDto {
  market: MarketCategory;
  timeframe: Timeframe;
  min_risk_reward: number;
  scanned_at: string;
  scanned_count: number;
  macro_summary: {
    score: number;
    war_geopolitical_risk: "high" | "moderate" | "low";
    oil_impact: "bullish" | "bearish" | "neutral";
    finance_policy_bias: "bullish" | "bearish" | "neutral";
    stock_market_bias: "bullish" | "bearish" | "neutral";
  };
  top_picks: ScreenerCandidateDto[];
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
  "Deterministic screening & AI explanations for decision support only — not financial advice. CandleMind never places trades.";

function getUniverseForMarket(market: MarketCategory): string[] {
  if (market === "stocks") {
    return ["AAPL", "NVDA", "TSLA", "MSFT", "AMZN", "META"];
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
  // Cap crypto universe to 6 high-liquidity pairs so total Cloudflare Workers subrequests stay well under 50
  return [
    "BTC/USDT",
    "ETH/USDT",
    "SOL/USDT",
    "BNB/USDT",
    "XRP/USDT",
    "DOGE/USDT",
  ];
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
  noTradeReason: string | null;
}): string[] {
  const reasons: string[] = [];
  const threshold = params.warRisk === "high" ? 28 : 22;

  if (params.direction === "no_trade") {
    if (Math.abs(params.compositeScore) < threshold) {
      reasons.push(
        `Low conviction score (${params.compositeScore > 0 ? "+" : ""}${params.compositeScore}/100; needs ±${threshold} to clear the threshold).`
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
        `Best long R:R (${bestLongRR.toFixed(2)}:1) is below your ${params.minRiskReward}:1 minimum (FR-15).`
      );
    } else if (
      params.compositeScore <= -threshold &&
      bestShortRR < params.minRiskReward
    ) {
      reasons.push(
        `Best short R:R (${bestShortRR.toFixed(2)}:1) is below your ${params.minRiskReward}:1 minimum (FR-15).`
      );
    }

    if (params.warRisk === "high") {
      reasons.push(
        "Elevated geopolitical / war risk raises the required conviction bar to ±28."
      );
    }

    if (params.highVolWarning) {
      reasons.push("Elevated ATR volatility warning increases stop-out risk.");
    }

    if (params.squeeze) {
      reasons.push("Volatility squeeze active — direction not yet resolved.");
    }

    if (reasons.length === 0 && params.noTradeReason) {
      reasons.push(params.noTradeReason);
    }
  }

  return reasons;
}

/**
 * Zero-LLM-cost Market Screener (FR-16 & FR-17).
 * Shares a single macro/news fetch across a curated liquid universe and ranks candidates
 * using the deterministic 5-pillar quantitative engine so scanning is fast and free-tier safe.
 */
export async function screenBestCoins(options: {
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward?: number;
  env?: Env;
}): Promise<ScreenerResponseDto> {
  const { market, timeframe, minRiskReward = 1.5, env } = options;
  const universe = getUniverseForMarket(market);

  // Fetch shared macro news & supporting data once to stay well inside Workers subrequest budget
  const anchorSymbol = universe[0] ?? "BTC/USDT";
  const [macroNewsR, supportingR] = await Promise.allSettled([
    fetchAggregatedNews({ env, limit: 20 }),
    fetchSupportingMarketData(anchorSymbol, env),
  ]);

  const macroNews =
    macroNewsR.status === "fulfilled" ? macroNewsR.value.articles : [];
  const sharedSupporting =
    supportingR.status === "fulfilled" ? supportingR.value : null;

  const macroFundamentals = analyzeMacroFundamentals({
    symbol: anchorSymbol,
    market,
    macroNews,
    supporting: sharedSupporting,
  });

  // Evaluate each asset concurrently (only 1-2 exchange subrequests per asset)
  const evaluated = await Promise.all(
    universe.map(async (symbol): Promise<ScreenerCandidateDto | null> => {
      try {
        const [candles, mtf] = await Promise.all([
          fetchCandlesFromExchange(symbol, timeframe, 150, market),
          analyzeMultiTimeframeAlignment(symbol, market).catch(() => null),
        ]);
        if (candles.length < 30) return null;

        const signals = analyzeTechnicalSignals(
          symbol,
          market,
          timeframe,
          dtoToBars(candles)
        );
        const assetNews = macroNews.filter((n) =>
          n.related_symbols.some(
            (rs) => rs.toUpperCase() === symbol.split("/")[0].toUpperCase()
          )
        );
        const assetMacro = analyzeMacroFundamentals({
          symbol,
          market,
          macroNews,
          supporting: sharedSupporting,
        });

        const verdict = computeDeterministicVerdict({
          signals,
          mtf,
          news: assetNews,
          supporting: sharedSupporting,
          macroFundamentals: assetMacro,
          minRiskReward,
        });

        const mtfAgreement = evaluateMtfAgreement(mtf, verdict.direction);
        const briefs = buildMultiAgentBriefs({
          symbol,
          market,
          timeframe,
          signals,
          mtf,
          news: assetNews,
          supporting: sharedSupporting,
          macro: assetMacro,
          deterministic: verdict,
          minRiskReward,
        });

        const setup =
          verdict.direction === "short"
            ? signals.tradeFraming.short
            : signals.tradeFraming.long;

        const selected = verdict.direction !== "no_trade";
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
          noTradeReason: verdict.noTradeReason,
        });

        return {
          symbol,
          market,
          timeframe,
          selected,
          direction: verdict.direction,
          price: signals.indicators.lastPrice,
          composite_score: verdict.compositeScore,
          confidence: verdict.confidence,
          technical_score: signals.summary.score,
          technical_rating: signals.summary.rating,
          market_structure: signals.smc.marketStructure,
          wyckoff_phase: signals.smc.wyckoffPhase,
          regime: signals.indicators.regime.regime,
          entry_price: signals.indicators.lastPrice,
          stop_loss: selected ? setup.stopLoss : null,
          target1: selected ? setup.target1 : null,
          target2: selected ? setup.target2 : null,
          risk_reward_1: selected ? setup.riskReward1 : setup.riskReward1,
          risk_reward_2: selected ? setup.riskReward2 : setup.riskReward2,
          mtf_agreement: mtfAgreement,
          risk_warnings: briefs.elevatedRiskWarnings.slice(0, 3),
          why_not_reasons: whyNotReasons,
        };
      } catch {
        return null;
      }
    })
  );

  const valid = evaluated.filter(
    (item): item is ScreenerCandidateDto => item !== null
  );

  const topPicks = valid
    .filter((c) => c.selected)
    .sort((a, b) => {
      const scoreDiff =
        Math.abs(b.composite_score) - Math.abs(a.composite_score);
      if (scoreDiff !== 0) return scoreDiff;
      return (b.risk_reward_2 ?? 0) - (a.risk_reward_2 ?? 0);
    });

  const notSelected = valid
    .filter((c) => !c.selected)
    .sort((a, b) => Math.abs(b.composite_score) - Math.abs(a.composite_score));

  return {
    market,
    timeframe,
    min_risk_reward: minRiskReward,
    scanned_at: new Date().toISOString(),
    scanned_count: valid.length,
    macro_summary: {
      score: macroFundamentals.score,
      war_geopolitical_risk: macroFundamentals.warGeopoliticalRisk,
      oil_impact: macroFundamentals.oilImpact,
      finance_policy_bias: macroFundamentals.financePolicyBias,
      stock_market_bias: macroFundamentals.stockMarketBias,
    },
    top_picks: topPicks,
    not_selected: notSelected,
    disclaimer: DISCLAIMER,
  };
}

/**
 * Explains in plain English why a specific coin/asset was not selected (FR-17).
 * Uses Gemini when configured for a crisp tailored summary, with a reliable deterministic fallback.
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
      fetchCandlesFromExchange(symbol, timeframe, 200, market),
      analyzeMultiTimeframeAlignment(symbol, market),
      fetchAggregatedNews({ env, symbol, limit: 6 }),
      fetchAggregatedNews({ env, limit: 18 }),
      fetchSupportingMarketData(symbol, env),
    ]);

  if (candlesR.status !== "fulfilled" || candlesR.value.length < 30) {
    const err = new Error(
      `Insufficient live market data to evaluate ${symbol} (${timeframe}).`
    );
    (err as Error & { code?: string }).code = "INSUFFICIENT_DATA";
    throw err;
  }

  const signals = analyzeTechnicalSignals(
    symbol,
    market,
    timeframe,
    dtoToBars(candlesR.value)
  );
  const mtf = mtfR.status === "fulfilled" ? mtfR.value : null;
  const news = assetNewsR.status === "fulfilled" ? assetNewsR.value.articles : [];
  const macroNews =
    macroNewsR.status === "fulfilled" ? macroNewsR.value.articles : [];
  const supporting =
    supportingR.status === "fulfilled" ? supportingR.value : null;

  const macro = analyzeMacroFundamentals({
    symbol,
    market,
    macroNews,
    supporting,
  });

  const deterministic = computeDeterministicVerdict({
    signals,
    mtf,
    news,
    supporting,
    macroFundamentals: macro,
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
    noTradeReason: deterministic.noTradeReason,
  });

  let plainEnglishSummary = selected
    ? `${symbol} (${timeframe}) actually PASSED our screening criteria as a ${deterministic.direction.toUpperCase()} candidate (score ${deterministic.compositeScore > 0 ? "+" : ""}${deterministic.compositeScore}/100, confidence ${deterministic.confidence}%). You can open it directly on the chart to inspect the full 5-agent trade plan and risk levels.`
    : `${symbol} (${timeframe}) was NOT selected for a trade right now. ${whyNotReasons.join(" ")} Waiting for stronger trend conviction, clearer multi-timeframe agreement, or a better Risk/Reward setup helps protect capital.`;

  let modelUsed = "deterministic-screener";

  if (env?.GEMINI_API_KEY) {
    try {
      const requestedModel =
        preferredModel?.trim() || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
      const { chat, modelUsed: used } = await callGeminiAnalystChat({
        apiKey: env.GEMINI_API_KEY,
        model: requestedModel,
        systemPrompt: `You are CandleMind's trading educator. Explain in 3-4 clear, beginner-friendly plain-English sentences WHY the requested asset was (or was not) selected by the quantitative screener, citing ONLY the real numbers provided. Return ONLY valid JSON: { "reply": string }`,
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
