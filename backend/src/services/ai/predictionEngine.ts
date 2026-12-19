import { createSupabaseAdminClient } from "../../db/supabase";
import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  fetchCandlesFromExchange,
  fetchSupportedSymbolsWithTickers,
} from "../exchange/marketData";
import { fetchAggregatedNews, type NewsArticleDto } from "../news";
import {
  analyzeMultiTimeframeAlignment,
  analyzeTechnicalSignals,
  dtoToBars,
  type MultiTimeframeAlignmentReport,
  type TechnicalSignalsReport,
} from "../signals";
import {
  fetchSupportingMarketData,
  type SupportingMarketDataDto,
} from "../supporting";
import {
  callGeminiAnalystChat,
  callGeminiStructuredPrediction,
  DEFAULT_GEMINI_MODEL,
  type GeminiPredictionVerdict,
} from "./gemini";
import {
  appendWriterAgentStep,
  buildMultiAgentBriefs,
  type AgentStepDto,
  type MtfAgreementSummary,
} from "./multiAgentPipeline";
import {
  buildInputFingerprint,
  findFreshCachedPrediction,
  type CachedPredictionRow,
} from "./precheck";

export interface PredictionTargetDto {
  target_index: number;
  label: string;
  price: number;
  risk_reward: number;
}

export interface PredictionDto {
  id: string;
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  direction: "long" | "short" | "no_trade";
  entry_price: number;
  stop_loss: number | null;
  risk_reward: number | null;
  confidence: number;
  status: "active" | "skipped_low_rr" | "hit_tp" | "hit_sl" | "expired";
  model_used: string;
  headline: string;
  explanation: string;
  invalidation_basis: string | null;
  no_trade_reason: string | null;
  risk_warnings: string[];
  key_factors: {
    bullish: string[];
    bearish: string[];
  };
  targets: PredictionTargetDto[];
  mtf_alignment: {
    overallBias: "bullish" | "bearish" | "mixed";
    confluenceScore: number;
  } | null;
  technical_summary: {
    rating: string;
    score: number;
    marketStructure: string;
    wyckoffPhase: string;
    regime: string;
  } | null;
  sources_used?: Array<{
    name: string;
    category: "market_data" | "indicators" | "news" | "fundamentals";
    detail: string;
    url?: string | null;
  }>;
  chart_tools?: {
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
  agent_steps?: AgentStepDto[];
  mtf_agreement?: MtfAgreementSummary | null;
  cached?: boolean;
  precheck_reason?: string | null;
  disclaimer: string;
  created_at: string;
}

const DISCLAIMER =
  "AI-assisted technical & market synthesis for decision support only — not financial advice. CandleMind never places trades.";

const SYSTEM_PROMPT = `You are CandleMind's Senior Market Analyst writing for everyday traders and beginners.
CandleMind's deterministic Quantitative Decision Engine has ALREADY calculated the exact direction ("long", "short", or "no_trade"), confidence score, composite score, and verified structural Entry/Stop-Loss/Targets from live market data so predictions are repeatable and never flip randomly.

Your job is to explain THAT EXACT LOCKED VERDICT in clear, detailed, plain English using ONLY the real computed numbers and cited sources in the input JSON.

STRICT RULES:
1. MATCH THE LOCKED VERDICT: Your "direction" MUST equal input.quantitativeVerdict.direction and your "confidence" MUST equal input.quantitativeVerdict.confidence. Never override or contradict the deterministic verdict.
2. NEVER invent prices, indicator values, or news events. Cite ONLY the exact numbers and publishers provided in the input JSON.
3. PLAIN ENGLISH FIRST: Write "explanation" so anyone — even a beginner — can easily understand it. Avoid unexplained jargon! Whenever you mention a technical metric (like RSI, ADX, EMA, Order Block, or Fear & Greed), immediately explain what it means in simple everyday words (for example: "buyers have strong momentum", "the price is comfortably above its recent average trend lines", or "the wider market is currently fearful").
4. DETAILED & STRUCTURED EXPLANATION: Write 3–4 clear, readable paragraphs separated by blank lines covering:
   - Paragraph 1 (What's happening now): Plain-English summary of the price trend, buyer vs. seller strength, and whether shorter & longer timeframes agree.
   - Paragraph 2 (The trade plan & levels — or why No Trade): Explain why the Entry, Stop-Loss, and Profit Targets (TP1 & TP2) were chosen and what the Risk/Reward means in plain terms (e.g., risking $1 to aim for $2), OR if direction is "no_trade", clearly explain which pillars conflicted or fell short.
   - Paragraph 3 (News, market mood & sources): Explicitly mention the relevant data sources and news publishers from the input (e.g., CoinDesk, Cointelegraph, Yahoo Finance, Alternative.me Fear & Greed Index, OKX Perpetuals funding, CoinGecko market cap) and how they support or challenge this idea.
   - Paragraph 4 (Main risks / what to watch): Clearly state what would invalidate the setup and what cautious traders should watch out for.
5. Keep "key_factors.bullish" and "key_factors.bearish" easy to read (max 4 clear plain-English bullets each, backed by actual numbers).
6. Return ONLY valid JSON matching this exact schema:
{
  "direction": "long" | "short" | "no_trade",
  "confidence": number (0 to 100),
  "headline": string,
  "explanation": string,
  "no_trade_reason": string | null,
  "key_factors": {
    "bullish": string[],
    "bearish": string[]
  },
  "risk_warnings": string[]
}`;

export interface MacroFundamentalReport {
  score: number; // -100 to +100 (asset-aware: positive = tailwind for this asset, negative = headwind)
  warGeopoliticalRisk: "high" | "moderate" | "low";
  oilImpact: "bullish" | "bearish" | "neutral";
  financePolicyBias: "bullish" | "bearish" | "neutral";
  stockMarketBias: "bullish" | "bearish" | "neutral";
  investmentFlowBias: "bullish" | "bearish" | "neutral";
  warnings: string[];
  highlightedHeadlines: Array<{
    category: "war_geopolitics" | "oil_energy" | "finance_policy" | "stock_market" | "investment_flows";
    title: string;
    publisher: string;
    url: string;
    sentiment: string;
  }>;
}

const WAR_ESCALATION_RX =
  /\b(war|missile|airstrike|invasion|sanctions|military strike|escalation|conflict|middle east|strait of hormuz|tariff war|geopolitical crisis|nuclear|attack on)\b/i;
const WAR_DEESCALATION_RX =
  /\b(ceasefire|peace deal|peace talks|truce|de-escalation|sanctions lifted|trade deal)\b/i;
const OIL_RX =
  /\b(oil|crude|opec|brent|wti|energy crisis|barrel|petroleum|fuel prices)\b/i;
const FINANCE_POLICY_RX =
  /\b(fed|fomc|federal reserve|interest rate|rate cut|rate hike|cpi|inflation|recession|treasury yield|powell|ecb|central bank|gdp|unemployment|bond yield)\b/i;
const STOCK_MARKET_RX =
  /\b(s&p 500|nasdaq|dow jones|wall street|stock market|equities|earnings|tech stocks|rally|sell-off|market crash|bull market|bear market)\b/i;
const INVESTMENT_FLOW_RX =
  /\b(etf inflow|etf outflow|blackrock|fidelity|institutional|venture capital|funding round|fundraise|investment|capital inflow|capital outflow|ipo|acquisition|merger|treasury reserve)\b/i;

/**
 * Deterministic Fundamental News & Macro Analyzer.
 * Evaluates live headlines & macro quotes across:
 * 1) Country War / Geopolitical Risk
 * 2) Oil Price & Energy Shocks
 * 3) Finance & Central Bank Policy (Fed, Rates, Inflation)
 * 4) Stock Market & Equity Trend (S&P 500, DXY, Wall Street)
 * 5) Investment & Institutional Capital Flows (ETFs, Funds, M&A)
 */
export function analyzeMacroFundamentals(params: {
  symbol: string;
  market: MarketCategory;
  macroNews: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
}): MacroFundamentalReport {
  const { symbol, market, macroNews, supporting } = params;
  const isSafeHaven =
    market === "commodities" ||
    symbol.toUpperCase().includes("GC=F") ||
    symbol.toUpperCase().includes("GOLD") ||
    symbol.toUpperCase().includes("CL=F") ||
    symbol.toUpperCase().includes("OIL");

  let warHits = 0;
  let peaceHits = 0;
  let oilScore = 0;
  let financeScore = 0;
  let stockScore = 0;
  let investmentScore = 0;

  const warnings: string[] = [];
  const highlightedHeadlines: MacroFundamentalReport["highlightedHeadlines"] = [];

  for (const item of macroNews) {
    const text = `${item.title} ${item.summary}`;

    if (WAR_ESCALATION_RX.test(text)) {
      warHits += 1;
      if (highlightedHeadlines.length < 6) {
        highlightedHeadlines.push({
          category: "war_geopolitics",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    } else if (WAR_DEESCALATION_RX.test(text)) {
      peaceHits += 1;
    }

    if (OIL_RX.test(text)) {
      // Rising oil / energy shock is inflationary headwind for risk assets, tailwind for oil/commodities
      const isOilSpike = /\b(surge|spike|jump|soar|rally|higher|crisis|cut supply)\b/i.test(text);
      const isOilDrop = /\b(drop|fall|plunge|slump|ease|lower)\b/i.test(text);
      if (isOilSpike) oilScore += isSafeHaven ? 25 : -20;
      else if (isOilDrop) oilScore += isSafeHaven ? -20 : 15;
      if (highlightedHeadlines.length < 6 && !highlightedHeadlines.some((h) => h.url === item.url)) {
        highlightedHeadlines.push({
          category: "oil_energy",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    }

    if (FINANCE_POLICY_RX.test(text)) {
      const dovish = /\b(rate cut|easing|cooling inflation|lower inflation|stimulus|liquidity)\b/i.test(text);
      const hawkish = /\b(rate hike|hot inflation|higher for longer|recession|default|debt crisis|tightening)\b/i.test(text);
      if (dovish) financeScore += 25;
      else if (hawkish) financeScore -= 25;
      else financeScore += item.sentiment_score * 20;
      if (highlightedHeadlines.length < 6 && !highlightedHeadlines.some((h) => h.url === item.url)) {
        highlightedHeadlines.push({
          category: "finance_policy",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    }

    if (STOCK_MARKET_RX.test(text)) {
      stockScore += item.sentiment_score * 25;
      if (highlightedHeadlines.length < 6 && !highlightedHeadlines.some((h) => h.url === item.url)) {
        highlightedHeadlines.push({
          category: "stock_market",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    }

    if (INVESTMENT_FLOW_RX.test(text)) {
      const inflow = /\b(inflow|buys|raises|invests|approved|launches|accumulation|acquires)\b/i.test(text);
      const outflow = /\b(outflow|sells|withdraws|exits|dumps|redemption|halts)\b/i.test(text);
      if (inflow) investmentScore += 25;
      else if (outflow) investmentScore -= 25;
      else investmentScore += item.sentiment_score * 20;
      if (highlightedHeadlines.length < 6 && !highlightedHeadlines.some((h) => h.url === item.url)) {
        highlightedHeadlines.push({
          category: "investment_flows",
          title: item.title,
          publisher: item.publisher,
          url: item.url,
          sentiment: item.sentiment_label,
        });
      }
    }
  }

  // Factor live Oil (CL=F), S&P 500, and DXY quotes directly into macro fundamentals
  const oilQuote = supporting?.macro?.oil;
  if (oilQuote) {
    if (oilQuote.changePercent >= 2.5) {
      oilScore += isSafeHaven ? 30 : -25;
      warnings.push(
        `Oil price shock: WTI Crude Oil jumped +${oilQuote.changePercent}% ($${oilQuote.price}) — rising energy costs often pressure crypto & equities.`
      );
    } else if (oilQuote.changePercent <= -2.5) {
      oilScore += isSafeHaven ? -25 : 15;
    }
  }

  const sp500 = supporting?.macro?.sp500;
  if (sp500) {
    if (sp500.changePercent >= 0.7) stockScore += 25;
    else if (sp500.changePercent <= -0.7) stockScore -= 25;
  }

  const dxy = supporting?.macro?.dxy;
  if (dxy) {
    // Strong surging US Dollar (DXY) is typically a headwind for crypto, gold, and global equities
    if (dxy.changePercent >= 0.5) financeScore -= 20;
    else if (dxy.changePercent <= -0.5) financeScore += 20;
  }

  const warGeopoliticalRisk: MacroFundamentalReport["warGeopoliticalRisk"] =
    warHits >= 2 ? "high" : warHits === 1 ? "moderate" : "low";

  let warScore = 0;
  if (warGeopoliticalRisk === "high") {
    warScore = isSafeHaven ? 45 : -45;
    warnings.push(
      `Geopolitical / War Risk (${warHits} headlines): Active conflict/escalation headlines increase sudden volatility and risk-off selling.`
    );
  } else if (warGeopoliticalRisk === "moderate") {
    warScore = isSafeHaven ? 20 : -20;
  } else if (peaceHits > 0) {
    warScore = isSafeHaven ? -15 : 20;
  }

  const clamp = (v: number) => Math.max(-100, Math.min(100, Math.round(v)));
  const cOil = clamp(oilScore);
  const cFin = clamp(financeScore);
  const cStock = clamp(stockScore);
  const cInv = clamp(investmentScore);

  const combinedMacroScore = clamp(
    warScore * 0.25 + cOil * 0.15 + cFin * 0.25 + cStock * 0.2 + cInv * 0.15
  );

  const toBias = (v: number): "bullish" | "bearish" | "neutral" =>
    v >= 15 ? "bullish" : v <= -15 ? "bearish" : "neutral";

  return {
    score: combinedMacroScore,
    warGeopoliticalRisk,
    oilImpact: toBias(cOil),
    financePolicyBias: toBias(cFin),
    stockMarketBias: toBias(cStock),
    investmentFlowBias: toBias(cInv),
    warnings,
    highlightedHeadlines,
  };
}

export interface DeterministicVerdict {
  direction: "long" | "short" | "no_trade";
  confidence: number;
  compositeScore: number; // -100 to +100
  noTradeReason: string | null;
  pillars: {
    technicals: number;
    smcStructure: number;
    mtfConfluence: number;
    macroFundamentals: number;
    sentimentFlow: number;
  };
}

/**
 * Deterministic Multi-Factor Quantitative Decision Engine.
 * Combines Technicals, SMC Structure, Multi-Timeframe Alignment,
 * Macro/Geopolitical/Oil/Finance/Stock/Investment Fundamentals, and Order Flow.
 * Guarantees identical market data ALWAYS produces the exact same direction & confidence.
 */
export function computeDeterministicVerdict(params: {
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
  news: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
  macroFundamentals?: MacroFundamentalReport | null;
  minRiskReward: number;
}): DeterministicVerdict {
  const {
    signals,
    mtf,
    news,
    supporting,
    macroFundamentals = null,
    minRiskReward,
  } = params;

  // Pillar 1: Technical Indicators & Rating (-100 to +100, 40% weight)
  const techScore = Math.max(-100, Math.min(100, signals.summary.score));

  // Pillar 2: SMC Market Structure & Wyckoff (-100 to +100, 25% weight)
  let smcScore = 0;
  if (signals.smc.marketStructure === "bullish") smcScore += 55;
  else if (signals.smc.marketStructure === "bearish") smcScore -= 55;

  if (
    signals.smc.wyckoffPhase === "markup" ||
    signals.smc.wyckoffPhase === "accumulation"
  ) {
    smcScore += 30;
  } else if (
    signals.smc.wyckoffPhase === "markdown" ||
    signals.smc.wyckoffPhase === "distribution"
  ) {
    smcScore -= 30;
  }

  if (signals.smc.lastEvent?.bias === "bullish") smcScore += 15;
  else if (signals.smc.lastEvent?.bias === "bearish") smcScore -= 15;
  smcScore = Math.max(-100, Math.min(100, smcScore));

  // Pillar 3: Multi-Timeframe Alignment (-100 to +100, 20% weight when available)
  let mtfScore = 0;
  let hasMtf = false;
  if (mtf && mtf.timeframes.some((t) => t.score !== 0)) {
    hasMtf = true;
    if (mtf.overallBias === "bullish") mtfScore = mtf.confluenceScore;
    else if (mtf.overallBias === "bearish") mtfScore = -mtf.confluenceScore;
    else mtfScore = 0;
  }

  // Pillar 4: News Sentiment + Order Flow + Funding (-100 to +100, 15% weight when available)
  let flowScore = 0;
  let hasFlow = false;
  if (news.length > 0) {
    hasFlow = true;
    const avgSent =
      news.reduce((sum, n) => sum + n.sentiment_score, 0) / news.length;
    flowScore += avgSent * 60;
  }
  if (supporting?.orderBook?.imbalance === "buy_pressure") {
    hasFlow = true;
    flowScore += 25;
  } else if (supporting?.orderBook?.imbalance === "sell_pressure") {
    hasFlow = true;
    flowScore -= 25;
  }
  if (supporting?.derivatives?.fundingBias === "longs_paying") {
    hasFlow = true;
    flowScore -= 10;
  } else if (supporting?.derivatives?.fundingBias === "shorts_paying") {
    hasFlow = true;
    flowScore += 10;
  }
  flowScore = Math.max(-100, Math.min(100, Math.round(flowScore)));

  // Pillar 4: Macro, Geopolitical (War), Oil, Finance, Stock & Investment Fundamentals (15% weight)
  const hasMacroFund =
    macroFundamentals !== null &&
    (macroFundamentals.score !== 0 ||
      macroFundamentals.highlightedHeadlines.length > 0);
  const macroFundScore = macroFundamentals?.score ?? 0;

  // Normalize weights across available pillars so missing optional feeds don't dilute strong signals
  const weightedTotal =
    techScore * 0.35 +
    smcScore * 0.22 +
    (hasMtf ? mtfScore * 0.18 : 0) +
    (hasMacroFund ? macroFundScore * 0.15 : 0) +
    (hasFlow ? flowScore * 0.1 : 0);
  const activeWeight =
    0.35 +
    0.22 +
    (hasMtf ? 0.18 : 0) +
    (hasMacroFund ? 0.15 : 0) +
    (hasFlow ? 0.1 : 0);
  const compositeScore = Math.round(weightedTotal / activeWeight);

  // Determine deterministic direction with strict conviction, macro-shock, & conflict rules
  let direction: "long" | "short" | "no_trade" = "no_trade";
  let noTradeReason: string | null = null;

  // Require slightly higher conviction (+28 instead of +22) during high war/geopolitical shock
  const CONVICTION_THRESHOLD =
    macroFundamentals?.warGeopoliticalRisk === "high" ? 28 : 22;

  if (compositeScore >= CONVICTION_THRESHOLD) {
    if (mtf && mtf.overallBias === "bearish" && mtf.confluenceScore >= 75) {
      noTradeReason = `Short-term technicals lean bullish (score +${compositeScore}), but higher timeframes strongly oppose it (${mtf.confluenceScore}% bearish confluence). Waiting for timeframe alignment.`;
    } else if (
      signals.tradeFraming.long.riskReward1 < minRiskReward &&
      signals.tradeFraming.long.riskReward2 < minRiskReward
    ) {
      noTradeReason = `Setup rejected by Risk/Reward gate (FR-15): best long R:R (${signals.tradeFraming.long.riskReward2}:1) is below your ${minRiskReward}:1 threshold.`;
    } else {
      direction = "long";
    }
  } else if (compositeScore <= -CONVICTION_THRESHOLD) {
    if (mtf && mtf.overallBias === "bullish" && mtf.confluenceScore >= 75) {
      noTradeReason = `Short-term technicals lean bearish (score ${compositeScore}), but higher timeframes strongly oppose it (${mtf.confluenceScore}% bullish confluence). Waiting for timeframe alignment.`;
    } else if (
      signals.tradeFraming.short.riskReward1 < minRiskReward &&
      signals.tradeFraming.short.riskReward2 < minRiskReward
    ) {
      noTradeReason = `Setup rejected by Risk/Reward gate (FR-15): best short R:R (${signals.tradeFraming.short.riskReward2}:1) is below your ${minRiskReward}:1 threshold.`;
    } else {
      direction = "short";
    }
  } else {
    noTradeReason = `Mixed signals: composite conviction score (${compositeScore > 0 ? "+" : ""}${compositeScore}/100) is inside the neutral zone (-${CONVICTION_THRESHOLD} to +${CONVICTION_THRESHOLD}). Waiting for a clearer trend or breakout.`;
  }

  // Deterministic confidence score (never LLM-randomized)
  let confidence = Math.round(35 + Math.abs(compositeScore) * 0.55);
  if (mtf && mtf.overallBias !== "mixed") {
    if (
      (direction === "long" && mtf.overallBias === "bullish") ||
      (direction === "short" && mtf.overallBias === "bearish")
    ) {
      confidence += 8;
    } else if (direction !== "no_trade") {
      confidence -= 10;
    }
  }
  if ((signals.indicators.oscillators.adx14 ?? 0) >= 25) {
    confidence += 5;
  }
  if (signals.indicators.regime.highVolatilityWarning) {
    confidence -= 6;
  }
  if (direction === "no_trade") {
    confidence = Math.min(48, Math.max(25, confidence));
  } else {
    confidence = Math.min(92, Math.max(52, confidence));
  }

  return {
    direction,
    confidence,
    compositeScore,
    noTradeReason,
    pillars: {
      technicals: techScore,
      smcStructure: smcScore,
      mtfConfluence: mtfScore,
      macroFundamentals: macroFundScore,
      sentimentFlow: flowScore,
    },
  };
}

export function applyRiskRewardGateAndAssemble(params: {
  id: string;
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward: number;
  modelUsed: string;
  verdict: GeminiPredictionVerdict;
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
  supporting: SupportingMarketDataDto | null;
  news?: NewsArticleDto[];
  macroFundamentals?: MacroFundamentalReport | null;
  deterministicVerdict?: DeterministicVerdict;
  createdAt?: string;
}): PredictionDto {
  const {
    id,
    symbol,
    market,
    timeframe,
    minRiskReward,
    modelUsed,
    verdict,
    signals,
    mtf,
    supporting,
    news = [],
    macroFundamentals = null,
    deterministicVerdict,
  } = params;

  const entryPrice = signals.indicators.lastPrice;
  const warnings = new Set<string>(verdict.risk_warnings);

  // Deterministic FR-18 / FR-19 risk & volatility warnings
  if (signals.indicators.regime.highVolatilityWarning) {
    warnings.add(
      `High volatility warning: ATR is ${signals.indicators.regime.atrPercent ?? "elevated"}% — consider wider stops or reduced sizing.`
    );
  }
  if (signals.indicators.regime.squeeze) {
    warnings.add(
      "Volatility squeeze active (Bollinger Bands inside Keltner Channels) — sharp breakout in either direction possible."
    );
  }
  if (mtf && mtf.overallBias === "mixed") {
    warnings.add(
      `Multi-timeframe conflict: 15m/1h/4h/1d timeframes are mixed (${mtf.confluenceScore}% confluence).`
    );
  }
  if (
    supporting?.fearGreed &&
    (supporting.fearGreed.value <= 20 || supporting.fearGreed.value >= 80)
  ) {
    warnings.add(
      `Sentiment extreme: Fear & Greed Index is ${supporting.fearGreed.value}/100 (${supporting.fearGreed.classification}).`
    );
  }
  for (const w of macroFundamentals?.warnings ?? []) {
    warnings.add(w);
  }

  // Enforce deterministic direction & confidence when computed (prevents LLM flip-flopping!)
  let direction: PredictionDto["direction"] =
    deterministicVerdict?.direction ?? verdict.direction;
  let status: PredictionDto["status"] = "active";
  let stopLoss: number | null = null;
  let riskReward: number | null = null;
  let invalidationBasis: string | null = null;
  let noTradeReason: string | null =
    deterministicVerdict?.noTradeReason ?? verdict.no_trade_reason ?? null;
  let targets: PredictionTargetDto[] = [];
  let confidence = deterministicVerdict
    ? deterministicVerdict.confidence
    : Math.round(Math.max(0, Math.min(100, verdict.confidence)));

  if (direction === "long" || direction === "short") {
    const setup =
      direction === "long"
        ? signals.tradeFraming.long
        : signals.tradeFraming.short;

    // FR-15: Enforce minimum risk/reward threshold before surfacing an actionable trade
    if (setup.riskReward1 < minRiskReward && setup.riskReward2 < minRiskReward) {
      direction = "no_trade";
      status = "skipped_low_rr";
      confidence = Math.min(confidence, 45);
      noTradeReason = `Setup rejected by Risk/Reward gate (FR-15): best structural R:R (${setup.riskReward2}:1) is below your minimum ${minRiskReward}:1 threshold.`;
      warnings.add(noTradeReason);
    } else {
      stopLoss = setup.stopLoss;
      riskReward = setup.riskReward1;
      invalidationBasis = setup.invalidationBasis;
      targets = [
        {
          target_index: 1,
          label: "TP1 (Conservative)",
          price: setup.target1,
          risk_reward: setup.riskReward1,
        },
        {
          target_index: 2,
          label: "TP2 (Extended)",
          price: setup.target2,
          risk_reward: setup.riskReward2,
        },
      ];

      // If primary target is below minRiskReward but TP2 meets it, note that clearly
      if (setup.riskReward1 < minRiskReward) {
        riskReward = setup.riskReward2;
        warnings.add(
          `TP1 (${setup.riskReward1}:1) is below ${minRiskReward}:1; minimum R:R is achieved at TP2 (${setup.riskReward2}:1).`
        );
      }
    }
  } else {
    noTradeReason =
      noTradeReason ||
      "Signals and market structure do not offer a high-probability edge right now.";
  }

  return {
    id,
    symbol,
    market,
    timeframe,
    direction,
    entry_price: entryPrice,
    stop_loss: stopLoss,
    risk_reward: riskReward,
    confidence,
    status,
    model_used: modelUsed,
    headline: verdict.headline,
    explanation: verdict.explanation,
    invalidation_basis: invalidationBasis,
    no_trade_reason: noTradeReason,
    risk_warnings: Array.from(warnings).slice(0, 6),
    key_factors: {
      bullish: verdict.key_factors.bullish.slice(0, 5),
      bearish: verdict.key_factors.bearish.slice(0, 5),
    },
    targets,
    mtf_alignment: mtf
      ? {
          overallBias: mtf.overallBias,
          confluenceScore: mtf.confluenceScore,
        }
      : null,
    technical_summary: {
      rating: signals.summary.rating,
      score: signals.summary.score,
      marketStructure: signals.smc.marketStructure,
      wyckoffPhase: signals.smc.wyckoffPhase,
      regime: signals.indicators.regime.regime,
    },
    sources_used: [
      {
        name: "Live Exchange & Market OHLCV",
        category: "market_data" as const,
        detail: `${signals.barsAnalyzed} live ${timeframe} candles for ${symbol} (${market.toUpperCase()})`,
        url: null,
      },
      {
        name: "CandleMind Technical & SMC Engine",
        category: "indicators" as const,
        detail: `Score ${signals.summary.score} (${signals.summary.rating.replace("_", " ")}), ${signals.smc.marketStructure} structure, ${signals.patterns.length} pattern(s)`,
        url: null,
      },
      ...(mtf
        ? [
            {
              name: "Multi-Timeframe Alignment (15m / 1h / 4h / 1d)",
              category: "indicators" as const,
              detail: `Overall ${mtf.overallBias} (${mtf.confluenceScore}% agreement across 4 timeframes)`,
              url: null,
            },
          ]
        : []),
      ...(supporting?.fearGreed
        ? [
            {
              name: "Alternative.me Fear & Greed Index",
              category: "fundamentals" as const,
              detail: `${supporting.fearGreed.value}/100 (${supporting.fearGreed.classification})`,
              url: "https://alternative.me/crypto/fear-and-greed-index/",
            },
          ]
        : []),
      ...(supporting?.derivatives
        ? [
            {
              name: `${supporting.derivatives.exchange} Derivatives`,
              category: "fundamentals" as const,
              detail: `Funding ${supporting.derivatives.fundingRatePercent ?? "—"}% · Open Interest ${supporting.derivatives.openInterestUsd ? `$${Math.round(supporting.derivatives.openInterestUsd / 1_000_000)}M` : "—"}`,
              url: null,
            },
          ]
        : []),
      ...(supporting?.orderBook
        ? [
            {
              name: `${supporting.orderBook.exchange} Live Order Book`,
              category: "market_data" as const,
              detail: `${supporting.orderBook.bidRatioPercent}% bid depth (${supporting.orderBook.imbalance.replace("_", " ")})`,
              url: null,
            },
          ]
        : []),
      ...(supporting?.macro?.oil
        ? [
            {
              name: "WTI Crude Oil (CL=F) · Yahoo Finance",
              category: "fundamentals" as const,
              detail: `$${supporting.macro.oil.price} (${supporting.macro.oil.changePercent >= 0 ? "+" : ""}${supporting.macro.oil.changePercent}% 24h) · Energy/Inflation Driver`,
              url: null,
            },
          ]
        : []),
      ...(supporting?.macro?.sp500
        ? [
            {
              name: "S&P 500 & US Dollar Index (DXY)",
              category: "fundamentals" as const,
              detail: `S&P 500: ${supporting.macro.sp500.price} (${supporting.macro.sp500.changePercent >= 0 ? "+" : ""}${supporting.macro.sp500.changePercent}%)${supporting.macro.dxy ? ` · DXY: ${supporting.macro.dxy.price}` : ""}`,
              url: null,
            },
          ]
        : []),
      ...(macroFundamentals?.highlightedHeadlines ?? []).slice(0, 3).map((h) => ({
        name: `${h.publisher} (${h.category.replace("_", " ")})`,
        category: "news" as const,
        detail: `${h.title} (${h.sentiment})`,
        url: h.url,
      })),
      ...news.slice(0, 3).map((n) => ({
        name: n.publisher,
        category: "news" as const,
        detail: `${n.title} (${n.sentiment_label})`,
        url: n.url,
      })),
    ],
    chart_tools: {
      orderBlocks: signals.smc.orderBlocks.slice(0, 4).map((ob) => ({
        type: ob.type,
        top: ob.top,
        bottom: ob.bottom,
        mitigated: ob.mitigated,
      })),
      fairValueGaps: signals.smc.fairValueGaps.slice(0, 4).map((fvg) => ({
        type: fvg.type,
        top: fvg.top,
        bottom: fvg.bottom,
        filled: fvg.filled,
      })),
      supportResistance: signals.smc.supportResistanceZones
        .slice(0, 4)
        .map((sr) => ({
          type: sr.type,
          price: sr.price,
          strength: sr.strength,
        })),
    },
    disclaimer: DISCLAIMER,
    created_at: params.createdAt ?? new Date().toISOString(),
  };
}

function buildCompactPromptPayload(
  signals: TechnicalSignalsReport,
  mtf: MultiTimeframeAlignmentReport | null,
  news: NewsArticleDto[],
  supporting: SupportingMarketDataDto | null,
  minRiskReward: number,
  quantitativeVerdict: DeterministicVerdict,
  macroFundamentals: MacroFundamentalReport
): string {
  const payload = {
    quantitativeVerdict,
    macroAndGeopoliticalFundamentals: {
      overallMacroScore: macroFundamentals.score,
      warGeopoliticalRisk: macroFundamentals.warGeopoliticalRisk,
      oilImpact: macroFundamentals.oilImpact,
      oilQuote: supporting?.macro?.oil ?? null,
      financePolicyBias: macroFundamentals.financePolicyBias,
      stockMarketBias: macroFundamentals.stockMarketBias,
      sp500Quote: supporting?.macro?.sp500 ?? null,
      dxyQuote: supporting?.macro?.dxy ?? null,
      investmentFlowBias: macroFundamentals.investmentFlowBias,
      keyMacroHeadlines: macroFundamentals.highlightedHeadlines,
    },
    asset: {
      symbol: signals.symbol,
      market: signals.market,
      timeframe: signals.timeframe,
      lastPrice: signals.indicators.lastPrice,
      minRiskRewardRequired: minRiskReward,
    },
    technicalSummary: signals.summary,
    indicators: {
      rsi14: signals.indicators.oscillators.rsi14,
      macd: signals.indicators.oscillators.macd,
      adx14: signals.indicators.oscillators.adx14,
      ema: signals.indicators.ema,
      atrPercent: signals.indicators.volatility.atrPercent,
      regime: signals.indicators.regime,
      divergences: signals.indicators.divergences,
    },
    patterns: signals.patterns.slice(0, 4).map((p) => ({
      name: p.name,
      bias: p.bias,
      confidence: p.confidence,
    })),
    smc: {
      marketStructure: signals.smc.marketStructure,
      wyckoffPhase: signals.smc.wyckoffPhase,
      lastEvent: signals.smc.lastEvent,
      orderBlocks: signals.smc.orderBlocks.slice(0, 3),
      fairValueGaps: signals.smc.fairValueGaps.slice(0, 3),
      liquiditySweeps: signals.smc.liquiditySweeps.slice(0, 2),
    },
    fibonacci: signals.fibonacci
      ? {
          direction: signals.fibonacci.direction,
          inGoldenPocket: signals.fibonacci.goldenPocket.inGoldenPocket,
        }
      : null,
    structuralCandidates: signals.tradeFraming,
    multiTimeframe: mtf
      ? {
          overallBias: mtf.overallBias,
          confluenceScore: mtf.confluenceScore,
          timeframes: mtf.timeframes.map((t) => ({
            tf: t.timeframe,
            bias: t.bias,
            rating: t.rating,
            structure: t.marketStructure,
          })),
        }
      : null,
    supportingMarket: supporting
      ? {
          fearGreed: supporting.fearGreed
            ? {
                value: supporting.fearGreed.value,
                classification: supporting.fearGreed.classification,
              }
            : null,
          orderBookImbalance: supporting.orderBook?.imbalance ?? null,
          fundingRatePercent: supporting.derivatives?.fundingRatePercent ?? null,
          btcDominance: supporting.macro?.btcDominance ?? null,
        }
      : null,
    recentNews: news.slice(0, 5).map((n) => ({
      title: n.title,
      sentiment: n.sentiment_label,
      publisher: n.publisher,
    })),
  };

  return `Analyze this verified market snapshot and return your structured JSON verdict:\n${JSON.stringify(payload)}`;
}

async function persistPrediction(
  userId: string,
  prediction: PredictionDto,
  env?: Env,
  inputFingerprint?: string | null
): Promise<string> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    return prediction.id;
  }
  try {
    const supabase = createSupabaseAdminClient(env);
    const basePayload = {
      user_id: userId,
      symbol: prediction.symbol,
      market: prediction.market,
      timeframe: prediction.timeframe,
      direction: prediction.direction,
      entry_price: String(prediction.entry_price),
      stop_loss:
        prediction.stop_loss !== null ? String(prediction.stop_loss) : null,
      risk_reward:
        prediction.risk_reward !== null
          ? String(prediction.risk_reward)
          : null,
      confidence: prediction.confidence,
      status: prediction.status,
      model_used: prediction.model_used,
      headline: prediction.headline,
      explanation: prediction.explanation,
      invalidation_basis: prediction.invalidation_basis,
      no_trade_reason: prediction.no_trade_reason,
      risk_warnings: prediction.risk_warnings,
      key_factors: prediction.key_factors,
      signals_snapshot: {
        mtf_alignment: prediction.mtf_alignment,
        mtf_agreement: prediction.mtf_agreement ?? null,
        technical_summary: prediction.technical_summary,
        chart_tools: prediction.chart_tools ?? null,
        sources_used: prediction.sources_used ?? [],
        agent_steps: prediction.agent_steps ?? [],
      },
    };

    let { data, error } = await supabase
      .from("predictions")
      .insert({
        ...basePayload,
        agent_steps: prediction.agent_steps ?? [],
        input_fingerprint: inputFingerprint ?? null,
      })
      .select("id")
      .single();

    // Graceful fallback if migration 0006 columns haven't been pushed to remote DB yet
    if (
      error &&
      (error.message?.includes("agent_steps") ||
        error.message?.includes("input_fingerprint") ||
        error.message?.includes("schema cache"))
    ) {
      const retry = await supabase
        .from("predictions")
        .insert(basePayload)
        .select("id")
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data?.id) {
      console.warn("Failed to persist prediction:", error?.message);
      return prediction.id;
    }

    const savedId = String(data.id);

    if (prediction.targets.length > 0) {
      const targetRows = prediction.targets.map((t) => ({
        prediction_id: savedId,
        target_index: t.target_index,
        label: t.label,
        price: String(t.price),
        risk_reward: String(t.risk_reward),
      }));
      const { error: tErr } = await supabase
        .from("prediction_targets")
        .insert(targetRows);
      if (tErr) {
        console.warn("Failed to persist prediction_targets:", tErr.message);
      }
    }

    return savedId;
  } catch (err) {
    console.warn("Prediction persistence error:", err);
    return prediction.id;
  }
}

export async function generateGroundedPrediction(options: {
  userId: string;
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward?: number;
  preferredModel?: string;
  forceRefresh?: boolean;
  env?: Env;
}): Promise<PredictionDto> {
  const {
    userId,
    symbol,
    market,
    timeframe,
    minRiskReward = 1.5,
    preferredModel,
    forceRefresh = false,
    env,
  } = options;

  if (!env?.GEMINI_API_KEY) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add a free Gemini API key from Google AI Studio to enable AI predictions."
    );
    (err as Error & { code?: string }).code = "AI_NOT_CONFIGURED";
    throw err;
  }

  const activeModel =
    preferredModel?.trim() || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;

  // 1. Gather real Phase 5 + Phase 6 inputs (including broad geopolitical, oil, finance, stock & investment news) in parallel
  const [candlesR, mtfR, assetNewsR, macroNewsR, supportingR] =
    await Promise.allSettled([
      fetchCandlesFromExchange(symbol, timeframe, 250, market),
      analyzeMultiTimeframeAlignment(symbol, market),
      fetchAggregatedNews({ env, symbol, limit: 8 }),
      fetchAggregatedNews({ env, limit: 25 }),
      fetchSupportingMarketData(symbol, env),
    ]);

  if (candlesR.status !== "fulfilled" || candlesR.value.length < 30) {
    const err = new Error(
      `Insufficient live market data to analyze ${symbol} (${timeframe}).`
    );
    (err as Error & { code?: string }).code = "INSUFFICIENT_DATA";
    throw err;
  }

  const bars = dtoToBars(candlesR.value);
  const latestCandleTime =
    candlesR.value[candlesR.value.length - 1]?.time ?? Math.floor(Date.now() / 1000);
  const signals = analyzeTechnicalSignals(symbol, market, timeframe, bars);
  const mtf = mtfR.status === "fulfilled" ? mtfR.value : null;
  const news = assetNewsR.status === "fulfilled" ? assetNewsR.value.articles : [];
  const macroNews =
    macroNewsR.status === "fulfilled" ? macroNewsR.value.articles : [];
  const supporting =
    supportingR.status === "fulfilled" ? supportingR.value : null;

  // 2. Analyze macro & geopolitical fundamentals (war, oil, finance/Fed, stock market, investment flows)
  const macroFundamentals = analyzeMacroFundamentals({
    symbol,
    market,
    macroNews,
    supporting,
  });

  // 3. Compute deterministic 5-pillar quantitative verdict FIRST so identical market data never flips randomly
  const deterministicVerdict = computeDeterministicVerdict({
    signals,
    mtf,
    news,
    supporting,
    macroFundamentals,
    minRiskReward,
  });

  // 4. FR-25 Token/Cost Pre-Check: reuse fresh cached prediction when conditions haven't meaningfully changed
  const inputFingerprint = buildInputFingerprint({
    symbol,
    market,
    timeframe,
    model: activeModel,
    minRiskReward,
    latestCandleTime,
    lastPrice: signals.indicators.lastPrice,
    deterministicDirection: deterministicVerdict.direction,
    deterministicScore: deterministicVerdict.compositeScore,
    topNewsIds: [...news.slice(0, 3), ...macroNews.slice(0, 2)].map(
      (n) => n.id || n.url
    ),
  });

  if (!forceRefresh) {
    const cached = await findFreshCachedPrediction(
      userId,
      inputFingerprint,
      env,
      (row: CachedPredictionRow) =>
        mapStoredPrediction(row as StoredPredictionRow)
    );
    if (cached) {
      return cached;
    }
  }

  // 5. Phase 8 Multi-Agent Pipeline (Technical, Fundamental, News, Risk Manager → Writer)
  const briefs = buildMultiAgentBriefs({
    symbol,
    market,
    timeframe,
    signals,
    mtf,
    news,
    supporting,
    macro: macroFundamentals,
    deterministic: deterministicVerdict,
    minRiskReward,
  });

  const userPrompt = `${buildCompactPromptPayload(
    signals,
    mtf,
    news,
    supporting,
    minRiskReward,
    deterministicVerdict,
    macroFundamentals
  )}\n\nSPECIALIST AGENT BRIEFS (synthesize all 4 perspectives clearly in plain English):\n${briefs.writerBriefPrompt}`;

  const { verdict, modelUsed } = await callGeminiStructuredPrediction({
    apiKey: env.GEMINI_API_KEY,
    model: activeModel,
    systemPrompt: SYSTEM_PROMPT,
    userPrompt,
  });

  // Merge FR-19 elevated risk warnings from specialist Risk Manager
  const mergedWarnings = Array.from(
    new Set([...verdict.risk_warnings, ...briefs.elevatedRiskWarnings])
  ).slice(0, 6);

  // 6. Enforce FR-15 minimum R:R gate & anchor levels to verified structural framing
  const tempId = crypto.randomUUID();
  const assembled = applyRiskRewardGateAndAssemble({
    id: tempId,
    symbol,
    market,
    timeframe,
    minRiskReward,
    modelUsed,
    verdict: {
      ...verdict,
      risk_warnings: mergedWarnings,
    },
    signals,
    mtf,
    supporting,
    news,
    macroFundamentals,
    deterministicVerdict,
  });

  const agentSteps = appendWriterAgentStep(
    briefs.specialistSteps,
    modelUsed,
    assembled.direction,
    assembled.confidence,
    assembled.headline
  );

  const enriched: PredictionDto = {
    ...assembled,
    agent_steps: agentSteps,
    mtf_agreement: briefs.mtfAgreement,
    cached: false,
    precheck_reason: null,
  };

  // 7. Persist to Supabase predictions + prediction_targets
  const savedId = await persistPrediction(userId, enriched, env, inputFingerprint);
  return { ...enriched, id: savedId };
}

interface StoredPredictionRow {
  id: string;
  symbol: string;
  market: string;
  timeframe: string;
  direction: string;
  entry_price: string | number;
  stop_loss: string | number | null;
  risk_reward: string | number | null;
  confidence: number;
  status: string;
  model_used: string;
  headline: string;
  explanation: string;
  invalidation_basis: string | null;
  no_trade_reason: string | null;
  risk_warnings: string[] | null;
  key_factors: { bullish?: string[]; bearish?: string[] } | null;
  signals_snapshot: {
    mtf_alignment?: PredictionDto["mtf_alignment"];
    mtf_agreement?: PredictionDto["mtf_agreement"];
    technical_summary?: PredictionDto["technical_summary"];
    chart_tools?: PredictionDto["chart_tools"];
    sources_used?: PredictionDto["sources_used"];
    agent_steps?: AgentStepDto[];
  } | null;
  agent_steps?: AgentStepDto[] | null;
  created_at: string;
  prediction_targets?: Array<{
    target_index: number;
    label: string;
    price: string | number;
    risk_reward: string | number;
  }>;
}

function mapStoredPrediction(row: StoredPredictionRow): PredictionDto {
  const targets = (row.prediction_targets ?? [])
    .slice()
    .sort((a, b) => a.target_index - b.target_index)
    .map((t) => ({
      target_index: t.target_index,
      label: t.label,
      price: Number(t.price),
      risk_reward: Number(t.risk_reward),
    }));

  return {
    id: row.id,
    symbol: row.symbol,
    market: (row.market as MarketCategory) || "spot",
    timeframe: (row.timeframe as Timeframe) || "1h",
    direction: (row.direction as PredictionDto["direction"]) || "no_trade",
    entry_price: Number(row.entry_price),
    stop_loss: row.stop_loss !== null ? Number(row.stop_loss) : null,
    risk_reward: row.risk_reward !== null ? Number(row.risk_reward) : null,
    confidence: row.confidence,
    status: (row.status as PredictionDto["status"]) || "active",
    model_used: row.model_used,
    headline: row.headline,
    explanation: row.explanation,
    invalidation_basis: row.invalidation_basis,
    no_trade_reason: row.no_trade_reason,
    risk_warnings: Array.isArray(row.risk_warnings) ? row.risk_warnings : [],
    key_factors: {
      bullish: Array.isArray(row.key_factors?.bullish)
        ? row.key_factors.bullish
        : [],
      bearish: Array.isArray(row.key_factors?.bearish)
        ? row.key_factors.bearish
        : [],
    },
    targets,
    mtf_alignment: row.signals_snapshot?.mtf_alignment ?? null,
    mtf_agreement: row.signals_snapshot?.mtf_agreement ?? null,
    technical_summary: row.signals_snapshot?.technical_summary ?? null,
    sources_used: row.signals_snapshot?.sources_used ?? [],
    chart_tools: row.signals_snapshot?.chart_tools ?? null,
    agent_steps:
      Array.isArray(row.agent_steps) && row.agent_steps.length > 0
        ? row.agent_steps
        : Array.isArray(row.signals_snapshot?.agent_steps)
          ? row.signals_snapshot.agent_steps
          : [],
    disclaimer: DISCLAIMER,
    created_at: row.created_at,
  };
}

export async function listUserPredictions(
  userId: string,
  env?: Env,
  limit = 15
): Promise<PredictionDto[]> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return [];
  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return (data as StoredPredictionRow[]).map(mapStoredPrediction);
}

export async function getUserPredictionById(
  userId: string,
  id: string,
  env?: Env
): Promise<PredictionDto | null> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return null;
  const supabase = createSupabaseAdminClient(env);
  const { data, error } = await supabase
    .from("predictions")
    .select("*, prediction_targets(*)")
    .eq("user_id", userId)
    .eq("id", id)
    .maybeSingle();

  if (error || !data) return null;
  return mapStoredPrediction(data as StoredPredictionRow);
}

export async function deleteUserPrediction(
  userId: string,
  id: string,
  env?: Env
): Promise<boolean> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return true;
  const supabase = createSupabaseAdminClient(env);
  const { error } = await supabase
    .from("predictions")
    .delete()
    .eq("user_id", userId)
    .eq("id", id);

  if (error) {
    console.warn("Failed to delete prediction:", error.message);
    return false;
  }
  return true;
}

const CHAT_SYSTEM_PROMPT = `You are CandleMind's Full-Market Technical & Fundamental AI Trading Analyst.
You have full access to:
- The active chart's live technical signals, SMC structure, patterns, and active prediction
- A live multi-coin / multi-market screener (prices, 24h changes, volumes, and computed technical scores across top coins & any coins/stocks/gold mentioned by the user)
- Live fundamentals & macro data (Fear & Greed Index, BTC Dominance, Total Market Cap, DXY, S&P 500, Order Book Imbalance, Funding Rate, Open Interest, BTC On-Chain activity)
- Live multi-source news headlines and sentiment

RULES:
1. Answer questions about ANY coin, stock, gold/commodity, "best coins to trade today", technical indicators, fundamentals, macro, or news — do NOT refuse or restrict yourself only to the active chart!
2. Ground every price, RSI, score, % change, and fundamental figure strictly in the LIVE CONTEXT JSON provided. NEVER invent numbers.
3. Answer clearly in plain English (concise bullet points or 3-6 sentences). When ranking best coins to trade today, cite each coin's actual price, 24h change, technical rating/score, and key risk.
4. Never suggest auto-trading; remind the user it is decision support, not financial advice.
5. ONLY set "suggested_direction" (and optional "suggested_confidence", "revised_headline", "revised_explanation") if the user explicitly asks to revise the ACTIVE chart's prediction; otherwise set them to null.
6. Return ONLY valid JSON:
{
  "reply": string,
  "suggested_direction": "long" | "short" | "no_trade" | null,
  "suggested_confidence": number | null,
  "revised_headline": string | null,
  "revised_explanation": string | null
}`;

const SCREENER_KEYWORDS =
  /\b(best|top|scan|screen|today|coins?|altcoins?|market|movers?|opportunities|compare|all|watch|trade today|strongest|bullish|bearish)\b/i;

const ASSET_ALIASES: Array<{
  pattern: RegExp;
  symbol: string;
  market: MarketCategory;
}> = [
  { pattern: /\b(btc|bitcoin)\b/i, symbol: "BTC/USDT", market: "spot" },
  { pattern: /\b(eth|ethereum)\b/i, symbol: "ETH/USDT", market: "spot" },
  { pattern: /\b(sol|solana)\b/i, symbol: "SOL/USDT", market: "spot" },
  { pattern: /\b(bnb|binance)\b/i, symbol: "BNB/USDT", market: "spot" },
  { pattern: /\b(xrp|ripple)\b/i, symbol: "XRP/USDT", market: "spot" },
  { pattern: /\b(ada|cardano)\b/i, symbol: "ADA/USDT", market: "spot" },
  { pattern: /\b(doge|dogecoin)\b/i, symbol: "DOGE/USDT", market: "spot" },
  { pattern: /\b(avax|avalanche)\b/i, symbol: "AVAX/USDT", market: "spot" },
  { pattern: /\b(link|chainlink)\b/i, symbol: "LINK/USDT", market: "spot" },
  { pattern: /\b(sui)\b/i, symbol: "SUI/USDT", market: "spot" },
  { pattern: /\b(gold|xau|gc=f)\b/i, symbol: "GC=F", market: "commodities" },
  { pattern: /\b(aapl|apple)\b/i, symbol: "AAPL", market: "stocks" },
  { pattern: /\b(nvda|nvidia)\b/i, symbol: "NVDA", market: "stocks" },
  { pattern: /\b(tsla|tesla)\b/i, symbol: "TSLA", market: "stocks" },
  { pattern: /\b(spy|s&p)\b/i, symbol: "SPY", market: "etfs" },
];

export async function chatWithChartAnalyst(options: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  message: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  activePrediction?: PredictionDto | null;
  minRiskReward?: number;
  preferredModel?: string;
  env?: Env;
}): Promise<{
  reply: string;
  model_used: string;
  revised_prediction: PredictionDto | null;
}> {
  const {
    symbol,
    market,
    timeframe,
    message,
    history,
    activePrediction,
    minRiskReward = 1.5,
    preferredModel,
    env,
  } = options;

  if (!env?.GEMINI_API_KEY) {
    const err = new Error(
      "GEMINI_API_KEY is not configured. Add a free Gemini API key in .env to use AI Chat."
    );
    (err as Error & { code?: string }).code = "AI_NOT_CONFIGURED";
    throw err;
  }

  // Detect any specific coins/stocks/gold mentioned in the user's message
  const mentionedAssets = ASSET_ALIASES.filter(
    (a) => a.pattern.test(message) && a.symbol !== symbol
  ).slice(0, 4);

  const wantsMarketScreen =
    SCREENER_KEYWORDS.test(message) || mentionedAssets.length === 0;

  // Determine which extra assets to run live Phase 5 technical screening on
  const extraTargets: Array<{ symbol: string; market: MarketCategory }> = [
    ...mentionedAssets.map((a) => ({ symbol: a.symbol, market: a.market })),
  ];
  if (wantsMarketScreen) {
    for (const defaultSym of [
      "BTC/USDT",
      "ETH/USDT",
      "SOL/USDT",
      "BNB/USDT",
      "XRP/USDT",
      "DOGE/USDT",
    ]) {
      if (
        defaultSym !== symbol &&
        !extraTargets.some((t) => t.symbol === defaultSym) &&
        extraTargets.length < 5
      ) {
        extraTargets.push({ symbol: defaultSym, market: "spot" });
      }
    }
  }

  // Fetch active chart signals, multi-coin tickers, fundamentals/macro, news, and extra asset technicals in parallel
  const [
    activeCandlesR,
    tickersR,
    supportingR,
    newsR,
    extraSignalsList,
  ] = await Promise.all([
    fetchCandlesFromExchange(symbol, timeframe, 200, market).catch(() => []),
    fetchSupportedSymbolsWithTickers("spot").catch(() => []),
    fetchSupportingMarketData(symbol, env).catch(() => null),
    fetchAggregatedNews({ env, limit: 8 }).catch(() => ({
      articles: [] as NewsArticleDto[],
      sourcesUsed: [],
    })),
    Promise.all(
      extraTargets.map(async (target) => {
        try {
          const barsDto = await fetchCandlesFromExchange(
            target.symbol,
            timeframe,
            120,
            target.market
          );
          if (barsDto.length < 30) return null;
          const rep = analyzeTechnicalSignals(
            target.symbol,
            target.market,
            timeframe,
            dtoToBars(barsDto)
          );
          return {
            symbol: target.symbol,
            market: target.market,
            price: rep.indicators.lastPrice,
            rating: rep.summary.rating,
            score: rep.summary.score,
            bias: rep.summary.bias,
            rsi14: rep.indicators.oscillators.rsi14,
            structure: rep.smc.marketStructure,
            wyckoff: rep.smc.wyckoffPhase,
            regime: rep.indicators.regime.regime,
            topPattern: rep.patterns[0]?.name ?? null,
            longRR1: rep.tradeFraming.long.riskReward1,
            shortRR1: rep.tradeFraming.short.riskReward1,
          };
        } catch {
          return null;
        }
      })
    ),
  ]);

  let signals: TechnicalSignalsReport | null = null;
  if (activeCandlesR.length >= 30) {
    signals = analyzeTechnicalSignals(
      symbol,
      market,
      timeframe,
      dtoToBars(activeCandlesR)
    );
  }

  const marketTickers = tickersR.slice(0, 15).map((t) => ({
    symbol: t.symbol,
    price: t.price,
    change24hPct: t.change_24h_percent,
    volume24h: t.volume_24h,
  }));

  const screenedAssets = extraSignalsList.filter(Boolean);

  const contextBlock = JSON.stringify({
    activeChart: {
      symbol,
      market,
      timeframe,
      activePrediction: activePrediction
        ? {
            direction: activePrediction.direction,
            entry_price: activePrediction.entry_price,
            stop_loss: activePrediction.stop_loss,
            targets: activePrediction.targets,
            confidence: activePrediction.confidence,
            headline: activePrediction.headline,
            explanation: activePrediction.explanation,
            risk_warnings: activePrediction.risk_warnings,
            agent_steps: activePrediction.agent_steps ?? [],
          }
        : null,
      liveSignals: signals
        ? {
            lastPrice: signals.indicators.lastPrice,
            rating: signals.summary,
            rsi14: signals.indicators.oscillators.rsi14,
            macd: signals.indicators.oscillators.macd,
            marketStructure: signals.smc.marketStructure,
            wyckoffPhase: signals.smc.wyckoffPhase,
            regime: signals.indicators.regime.regime,
            patterns: signals.patterns.slice(0, 3).map((p) => p.name),
            structuralCandidates: signals.tradeFraming,
          }
        : null,
    },
    multiAssetTechnicalScreener: screenedAssets,
    liveCryptoMarketTickers: marketTickers,
    fundamentalsAndMacro: supportingR
      ? {
          fearGreed: supportingR.fearGreed,
          macro: supportingR.macro,
          orderBook: supportingR.orderBook,
          derivatives: supportingR.derivatives,
        }
      : null,
    latestMarketNews: newsR.articles.slice(0, 6).map((n) => ({
      title: n.title,
      sentiment: n.sentiment_label,
      publisher: n.publisher,
      symbols: n.related_symbols,
    })),
  });

  const { chat, modelUsed } = await callGeminiAnalystChat({
    apiKey: env.GEMINI_API_KEY,
    model: preferredModel?.trim() || env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    systemPrompt: `${CHAT_SYSTEM_PROMPT}\n\nLIVE CONTEXT:\n${contextBlock}`,
    history,
    userMessage: message,
  });

  let revisedPrediction: PredictionDto | null = null;
  if (
    chat.suggested_direction &&
    signals &&
    (activePrediction || chat.revised_explanation)
  ) {
    revisedPrediction = applyRiskRewardGateAndAssemble({
      id: activePrediction?.id ?? crypto.randomUUID(),
      symbol,
      market,
      timeframe,
      minRiskReward,
      modelUsed,
      verdict: {
        direction: chat.suggested_direction,
        confidence:
          chat.suggested_confidence ?? activePrediction?.confidence ?? 60,
        headline:
          chat.revised_headline ??
          activePrediction?.headline ??
          `Revised ${chat.suggested_direction.toUpperCase()} view on ${symbol}`,
        explanation:
          chat.revised_explanation ?? chat.reply,
        no_trade_reason:
          chat.suggested_direction === "no_trade" ? chat.reply : null,
        key_factors: activePrediction?.key_factors ?? {
          bullish: [],
          bearish: [],
        },
        risk_warnings: activePrediction?.risk_warnings ?? [],
      },
      signals,
      mtf: null,
      supporting: null,
    });
  }

  return {
    reply: chat.reply,
    model_used: modelUsed,
    revised_prediction: revisedPrediction,
  };
}

export interface PersistedChatMessageDto {
  id: string;
  prediction_id: string;
  role: "user" | "assistant";
  content: string;
  model_used: string | null;
  revised_prediction_id: string | null;
  created_at: string;
}

export async function listPredictionChatMessages(
  userId: string,
  predictionId: string,
  env?: Env
): Promise<PersistedChatMessageDto[]> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return [];
  try {
    const supabase = createSupabaseAdminClient(env);
    const { data, error } = await supabase
      .from("prediction_chat_messages")
      .select(
        "id, prediction_id, role, content, model_used, revised_prediction_id, created_at"
      )
      .eq("user_id", userId)
      .eq("prediction_id", predictionId)
      .order("created_at", { ascending: true })
      .limit(100);

    if (error || !data) return [];
    return (data as PersistedChatMessageDto[]).map((m) => ({
      id: m.id,
      prediction_id: m.prediction_id,
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
      model_used: m.model_used ?? null,
      revised_prediction_id: m.revised_prediction_id ?? null,
      created_at: m.created_at,
    }));
  } catch {
    return [];
  }
}

export async function clearPredictionChatMessages(
  userId: string,
  predictionId: string,
  env?: Env
): Promise<boolean> {
  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return true;
  try {
    const supabase = createSupabaseAdminClient(env);
    const { error } = await supabase
      .from("prediction_chat_messages")
      .delete()
      .eq("user_id", userId)
      .eq("prediction_id", predictionId);
    if (error) {
      if (error.message?.includes("prediction_chat_messages")) return true;
      console.warn("Failed to clear prediction chat messages:", error.message);
      return false;
    }
    return true;
  } catch {
    return true;
  }
}

export async function chatOnSavedPrediction(options: {
  userId: string;
  predictionId: string;
  message: string;
  minRiskReward?: number;
  preferredModel?: string;
  env?: Env;
}): Promise<{
  reply: string;
  model_used: string;
  revised_prediction: PredictionDto | null;
  messages: PersistedChatMessageDto[];
}> {
  const { userId, predictionId, message, minRiskReward, preferredModel, env } =
    options;

  const prediction = await getUserPredictionById(userId, predictionId, env);
  if (!prediction) {
    const err = new Error("Prediction not found.");
    (err as Error & { code?: string }).code = "NOT_FOUND";
    throw err;
  }

  const existingMessages = await listPredictionChatMessages(
    userId,
    predictionId,
    env
  );

  const history = existingMessages.slice(-16).map((m) => ({
    role: m.role,
    content: m.content,
  }));

  const chatRes = await chatWithChartAnalyst({
    symbol: prediction.symbol,
    market: prediction.market,
    timeframe: prediction.timeframe,
    message,
    history,
    activePrediction: prediction,
    minRiskReward: minRiskReward ?? 1.5,
    preferredModel,
    env,
  });

  // If AI proposed a revised prediction that cleared FR-15, persist it as a new row linked to this message
  let revisedSaved: PredictionDto | null = null;
  if (chatRes.revised_prediction) {
    const revisedWithAgents: PredictionDto = {
      ...chatRes.revised_prediction,
      id: crypto.randomUUID(),
      agent_steps: prediction.agent_steps ?? [],
      mtf_agreement: prediction.mtf_agreement ?? null,
    };
    const savedRevisedId = await persistPrediction(
      userId,
      revisedWithAgents,
      env,
      null
    );
    revisedSaved = { ...revisedWithAgents, id: savedRevisedId };
  }

  // Persist user & assistant messages (graceful fallback if migration 0006 isn't applied yet)
  const nowIso = new Date().toISOString();
  const userMsg: PersistedChatMessageDto = {
    id: crypto.randomUUID(),
    prediction_id: predictionId,
    role: "user",
    content: message,
    model_used: null,
    revised_prediction_id: null,
    created_at: nowIso,
  };
  const assistantMsg: PersistedChatMessageDto = {
    id: crypto.randomUUID(),
    prediction_id: predictionId,
    role: "assistant",
    content: chatRes.reply,
    model_used: chatRes.model_used,
    revised_prediction_id: revisedSaved?.id ?? null,
    created_at: new Date(Date.now() + 1).toISOString(),
  };

  let persisted = false;
  if (env?.SUPABASE_URL && env?.SUPABASE_SECRET_KEY) {
    try {
      const supabase = createSupabaseAdminClient(env);
      const { error } = await supabase
        .from("prediction_chat_messages")
        .insert([
          {
            id: userMsg.id,
            prediction_id: predictionId,
            user_id: userId,
            role: "user",
            content: message,
            model_used: null,
            revised_prediction_id: null,
          },
          {
            id: assistantMsg.id,
            prediction_id: predictionId,
            user_id: userId,
            role: "assistant",
            content: chatRes.reply,
            model_used: chatRes.model_used,
            revised_prediction_id: revisedSaved?.id ?? null,
          },
        ]);
      if (!error) persisted = true;
    } catch {
      // ignore if table not yet migrated
    }
  }

  const messages = persisted
    ? await listPredictionChatMessages(userId, predictionId, env)
    : [...existingMessages, userMsg, assistantMsg];

  return {
    reply: chatRes.reply,
    model_used: chatRes.model_used,
    revised_prediction: revisedSaved,
    messages,
  };
}
