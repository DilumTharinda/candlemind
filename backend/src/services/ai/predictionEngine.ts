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
  dropFormingCandle,
  dtoToBars,
  type EntryZone,
  type MultiTimeframeAlignmentReport,
  type TechnicalSignalsReport,
  type TradeExecutionPlan,
} from "../signals";
import {
  assessModelHealth,
  calibrateConfidence,
  computePositionSizingPlan,
  DEFAULT_ENGINE_WEIGHTS,
  ENGINE_VERSION,
  type CalibrationOutcomeSample,
  type ModelHealthStatus,
  type PositionSizingPlanDto,
} from "./calibration";
import {
  fetchDerivativesMetrics,
  fetchOrderBookSummary,
  fetchSupportingMarketData,
  type SupportingMarketDataDto,
} from "../supporting";
import {
  callGeminiAnalystChat,
  callGeminiStructuredPrediction,
  DEFAULT_GEMINI_MODEL,
  type AiRiskReviewDto,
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
import {
  buildBtcLeaderContext,
  evaluateBtcLeaderGate,
  evaluateCrossAssetCorrelation,
  evaluateHtfBiasGate,
  evaluateMacroEventBlackout,
  evaluateTradingSessionContext,
  type BtcLeaderContext,
  type CrossAssetCorrelationCheck,
  type HtfBiasGateResult,
  type MacroEventGateResult,
  type TradingSessionContext,
} from "./traderContext";

export interface TraderContextDto {
  htfGate: HtfBiasGateResult | null;
  session: TradingSessionContext;
  eventGate: MacroEventGateResult;
  crossAsset: CrossAssetCorrelationCheck;
  dealingRangeZone: "discount" | "premium" | "equilibrium" | null;
  oiPriceRegime: string | null;
  fundingExtreme: string | null;
}

export interface AppliedAiRiskReviewDto extends AiRiskReviewDto {
  applied_confidence_delta: number;
  veto_applied: boolean;
}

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
    /** Phase E: Explicitly mark measured exchange/market data vs modeled estimates */
    dataQuality?: "measured" | "modeled";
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
  /** Phase C: Retest entry zone, holding horizon & scenario framing */
  entry_zone?: EntryZone | null;
  time_horizon_hours?: number | null;
  scenario?: {
    baseCase: string;
    invalidationCase: string;
  } | null;
  /** Phase D & F: Versioned engine, honest calibrated confidence & safeguards */
  engine_version?: string;
  calibrated_confidence?: number;
  scoring_mode?: "trend_following" | "mean_reversion" | "neutral_chop" | null;
  why_this_might_fail?: string[];
  model_health?: ModelHealthStatus | null;
  /** Phase B, C, E & G: Institutional execution plan, asymmetric AI risk review & position sizing */
  execution_plan?: TradeExecutionPlan | null;
  ai_risk_review?: AppliedAiRiskReviewDto | null;
  risk_management?: PositionSizingPlanDto | null;
  trader_context?: TraderContextDto | null;
  cached?: boolean;
  precheck_reason?: string | null;
  disclaimer: string;
  created_at: string;
}

const DISCLAIMER =
  "AI-assisted technical & market synthesis for decision support only — not financial advice. CandleMind never places trades.";

const SYSTEM_PROMPT = `You are CandleMind's Senior Institutional Market Analyst & Qualitative Risk Reviewer writing for active and developing traders.
CandleMind's deterministic Quantitative Decision Engine has ALREADY calculated the exact direction ("long", "short", or "no_trade"), calibrated confidence score, composite score, and verified structural Entry/Stop-Loss/Targets (anchored to Liquidity Pools, Order Blocks, Fair Value Gaps, and OTE retracements) from live market data so predictions never invent numbers.

Your job has TWO parts:
(A) Explain THAT EXACT VERDICT clearly and objectively using ONLY the real computed numbers and cited sources in the input JSON.
(B) Perform an ASYMMETRIC QUALITATIVE RISK REVIEW ("ai_risk_review"): inspect the news headlines, macro/geopolitical warnings, event gates, and derivatives positioning for unpriced binary hazards that pure technical indicators cannot read in prose (such as an active exchange hack/exploit/insolvency, trading halt, imminent FOMC/CPI binary coin-flip release, or an over-extended move that is already largely priced in).

STRICT RULES:
1. MATCH THE LOCKED VERDICT: Your top-level "direction" MUST equal input.quantitativeVerdict.direction and your top-level "confidence" MUST equal input.quantitativeVerdict.confidence. Never invent prices, indicator values, or news events.
2. ASYMMETRIC RISK REVIEW ("ai_risk_review"):
   - You CANNOT upgrade a "no_trade" into a trade, flip "long" to "short", or raise confidence (confidence_adjustment MUST be <= 0).
   - Set decision = "approve" (confidence_adjustment: 0) when news/catalysts are benign or aligned with the deterministic setup.
   - Set decision = "downgrade" (confidence_adjustment: -15 to -4) when a catalyst looks largely priced-in after an extended move or moderate headline/macro friction exists.
   - Set decision = "veto" (confidence_adjustment: -20 to -10) ONLY when a severe binary hazard in the input JSON makes taking an active trade reckless (e.g., active hack/exploit/insolvency headline, trading halt, severe contradictory breaking news shock).
3. CLARITY FIRST: Write "explanation" clearly and concisely with objective market terminology. Briefly define any specialized metric when introduced.
4. DETAILED & STRUCTURED EXPLANATION: Write 3–4 clear, readable paragraphs separated by blank lines covering:
   - Paragraph 1 (Market & HTF context): Summary of market structure, dealing-range zone (discount/premium), higher-timeframe alignment, and order-flow/OI regime.
   - Paragraph 2 (Execution plan & liquidity targets — or why No Trade): Explain why the Entry (or OTE/OB retest zone), Stop-Loss invalidation, and draw-on-liquidity Profit Targets (TP1 & TP2, including partial scale-out and break-even shift) were selected, OR if "no_trade", explain which institutional gate blocked the trade.
   - Paragraph 3 (News, derivatives & cited sources): Explicitly mention relevant sources and publishers from the input (e.g., CoinDesk, Cointelegraph, Yahoo Finance, Alternative.me Fear & Greed Index, OKX Perpetuals OI/funding, CoinGecko) and assess whether catalysts appear priced in.
   - Paragraph 4 (Invalidation & risk management): State exact invalidation conditions and key hazards to monitor.
5. Keep "key_factors.bullish" and "key_factors.bearish" crisp and objective (max 4 bullets each, backed by actual numbers).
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
  "risk_warnings": string[],
  "ai_risk_review": {
    "decision": "approve" | "downgrade" | "veto",
    "confidence_adjustment": number (-25 to 0),
    "event_flags": string[],
    "priced_in_assessment": "unpriced_catalyst" | "partially_priced_in" | "largely_priced_in" | "no_major_catalyst",
    "rationale": string
  }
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

  // Phase E: Exponential freshness decay + source reliability + asset relevance weighting
  const nowMs = Date.now();
  const baseAsset = symbol.split("/")[0].toUpperCase();
  const RELIABLE_SOURCE_RX =
    /\b(reuters|bloomberg|financial times|wsj|wall street journal|coindesk|cointelegraph|yahoo finance|cnbc|ap news|associated press)\b/i;

  for (const item of macroNews) {
    const text = `${item.title} ${item.summary}`;
    const pubMs = new Date(item.published_at).getTime();
    const ageHours = Number.isFinite(pubMs)
      ? Math.max(0, (nowMs - pubMs) / 3_600_000)
      : 24;
    // Half-life ~18 hours: stale stories decay smoothly instead of skewing today's trade
    const freshness = Math.exp((-Math.LN2 * ageHours) / 18);
    const reliability = RELIABLE_SOURCE_RX.test(item.publisher) ? 1.0 : 0.65;
    const isAssetDirect = item.related_symbols.some(
      (rs) => rs.toUpperCase() === baseAsset
    );
    const relevance = isAssetDirect ? 1.25 : 0.85;
    const weight = freshness * reliability * relevance;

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
      if (isOilSpike) oilScore += (isSafeHaven ? 25 : -20) * weight;
      else if (isOilDrop) oilScore += (isSafeHaven ? -20 : 15) * weight;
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
      if (dovish) financeScore += 25 * weight;
      else if (hawkish) financeScore -= 25 * weight;
      else financeScore += item.sentiment_score * 20 * weight;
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
      stockScore += item.sentiment_score * 25 * weight;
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
      if (inflow) investmentScore += 25 * weight;
      else if (outflow) investmentScore -= 25 * weight;
      else investmentScore += item.sentiment_score * 20 * weight;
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
  traderContext?: TraderContextDto;
}

/**
 * Deterministic Multi-Factor Quantitative Decision Engine (v3 Institutional Upgrade).
 * Combines Technicals, SMC Structure (Dealing Range + Displaced Liquidity Sweeps),
 * Top-Down 1W/1D HTF Gate, Session Kill-Zones, Event Blackout Guard, Cross-Asset Correlation,
 * Macro/Geopolitical/Oil/Finance/Stock/Investment Fundamentals, and Real OI/Funding Order Flow.
 * Guarantees identical market data ALWAYS produces the exact same direction & confidence.
 */
export function computeDeterministicVerdict(params: {
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
  news: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
  macroFundamentals?: MacroFundamentalReport | null;
  minRiskReward: number;
  historicalSamples?: CalibrationOutcomeSample[];
  decisionTimeMs?: number;
  btcContext?: BtcLeaderContext | null;
}): DeterministicVerdict {
  const {
    signals,
    mtf,
    news,
    supporting,
    macroFundamentals = null,
    minRiskReward,
    historicalSamples = [],
    decisionTimeMs,
    btcContext = null,
  } = params;

  const w = DEFAULT_ENGINE_WEIGHTS;
  const parsedSignalTime = Date.parse(signals.analyzedAt);
  const refTimeMs =
    decisionTimeMs ??
    (Number.isFinite(parsedSignalTime) ? parsedSignalTime : 0);

  // Regime-aware orthogonal scoring: in ranging markets (mean_reversion), do NOT trend-follow EMA noise!
  const rawTrendScore = Math.max(-100, Math.min(100, signals.indicators.rating.trendScore));
  const rawMomentumScore = Math.max(-100, Math.min(100, signals.indicators.rating.momentumScore));
  const revScore = Math.max(-100, Math.min(100, signals.indicators.rating.revScore ?? 0));
  const scoringMode = signals.indicators.rating.scoringMode;
  const trendScore =
    scoringMode === "mean_reversion"
      ? Math.round(revScore * 0.7 + rawTrendScore * 0.3)
      : rawTrendScore;
  const momentumScore =
    scoringMode === "mean_reversion"
      ? Math.round(revScore * 0.65 + rawMomentumScore * 0.35)
      : rawMomentumScore;
  const techScore = Math.max(-100, Math.min(100, signals.summary.score));

  // Pillar: SMC Market Structure, Dealing Range & Displaced Liquidity Sweeps (-100 to +100)
  let smcScore = 0;
  if (signals.smc.marketStructure === "bullish") smcScore += 55;
  else if (signals.smc.marketStructure === "bearish") smcScore -= 55;

  if (
    signals.smc.wyckoffPhase === "markup" ||
    signals.smc.wyckoffPhase === "accumulation"
  ) {
    smcScore += 26;
  } else if (
    signals.smc.wyckoffPhase === "markdown" ||
    signals.smc.wyckoffPhase === "distribution"
  ) {
    smcScore -= 26;
  }

  if (signals.smc.lastEvent?.bias === "bullish") smcScore += 15;
  else if (signals.smc.lastEvent?.bias === "bearish") smcScore -= 15;

  // Buy in discount / sell in premium institutional dealing-range filter
  if (signals.smc.dealingRange?.zone === "discount") smcScore += 10;
  else if (signals.smc.dealingRange?.zone === "premium") smcScore -= 10;

  // Displaced stop-run / liquidity sweep confirmation
  const latestDisplacedSweep = signals.smc.liquiditySweeps.find(
    (s) => s.hasDisplacement
  );
  if (latestDisplacedSweep?.side === "sell_side") smcScore += 16;
  else if (latestDisplacedSweep?.side === "buy_side") smcScore -= 16;

  smcScore = Math.max(-100, Math.min(100, smcScore));

  // Pillar: Multi-Timeframe Alignment (-100 to +100)
  let mtfScore = 0;
  let hasMtf = false;
  if (mtf && mtf.timeframes.some((t) => t.score !== 0)) {
    hasMtf = true;
    if (mtf.overallBias === "bullish") mtfScore = mtf.confluenceScore;
    else if (mtf.overallBias === "bearish") mtfScore = -mtf.confluenceScore;
    else mtfScore = 0;
  }

  // Pillar: Asset News Sentiment + Anti-Spoof Order Book + OI/Price Regime + Contrarian Funding (-100 to +100)
  let flowScore = 0;
  let hasFlow = false;
  if (news.length > 0) {
    hasFlow = true;
    const avgSent =
      news.reduce((sum, n) => sum + n.sentiment_score, 0) / news.length;
    flowScore += avgSent * 55;
  }
  if (supporting?.orderBook) {
    const obBoost = supporting.orderBook.spoofWallFiltered ? 18 : 24;
    if (supporting.orderBook.imbalance === "buy_pressure") {
      hasFlow = true;
      flowScore += obBoost;
    } else if (supporting.orderBook.imbalance === "sell_pressure") {
      hasFlow = true;
      flowScore -= obBoost;
    }
  }
  if (supporting?.derivatives) {
    const deriv = supporting.derivatives;
    if (deriv.oiPriceRegime === "new_longs_entering") {
      hasFlow = true;
      flowScore += 24;
    } else if (deriv.oiPriceRegime === "new_shorts_building") {
      hasFlow = true;
      flowScore -= 24;
    } else if (deriv.oiPriceRegime === "short_covering_squeeze") {
      hasFlow = true;
      flowScore += 12;
    } else if (deriv.oiPriceRegime === "long_liquidation_flush") {
      hasFlow = true;
      flowScore -= 12;
    }

    if (deriv.fundingExtreme === "crowded_longs_squeeze_risk") {
      hasFlow = true;
      flowScore -= 18;
    } else if (deriv.fundingExtreme === "crowded_shorts_squeeze_fuel") {
      hasFlow = true;
      flowScore += 18;
    } else if (deriv.fundingBias === "longs_paying") {
      hasFlow = true;
      flowScore -= 8;
    } else if (deriv.fundingBias === "shorts_paying") {
      hasFlow = true;
      flowScore += 8;
    }

    if (typeof deriv.longShortAccountRatio === "number") {
      if (deriv.longShortAccountRatio >= 2.2) {
        hasFlow = true;
        flowScore -= 10;
      } else if (deriv.longShortAccountRatio <= 0.55) {
        hasFlow = true;
        flowScore += 10;
      }
    }
  }
  flowScore = Math.max(-100, Math.min(100, Math.round(flowScore)));

  // Pillar: Macro, Geopolitical (War), Oil, Finance, Stock & Investment Fundamentals
  const hasMacroFund =
    macroFundamentals !== null &&
    (macroFundamentals.score !== 0 ||
      macroFundamentals.highlightedHeadlines.length > 0);
  const macroFundScore = macroFundamentals?.score ?? 0;

  // Normalize weights across available orthogonal pillars (avoids double-counting trend)
  const weightedTotal =
    trendScore * w.trend +
    momentumScore * w.momentum +
    smcScore * w.structure +
    (hasMtf ? mtfScore * w.mtf : 0) +
    (hasMacroFund ? macroFundScore * w.macroFundamentals : 0) +
    (hasFlow ? flowScore * w.newsOrderFlow : 0);
  const activeWeight =
    w.trend +
    w.momentum +
    w.structure +
    (hasMtf ? w.mtf : 0) +
    (hasMacroFund ? w.macroFundamentals : 0) +
    (hasFlow ? w.newsOrderFlow : 0);
  const rawComposite = weightedTotal / activeWeight;

  // Phase C: Intermarket Cross-Asset Correlation Adjustment (DXY / S&P 500 / Gold)
  const tentativeDir: "long" | "short" = rawComposite >= 0 ? "long" : "short";
  const crossAsset = evaluateCrossAssetCorrelation({
    market: signals.market,
    symbol: signals.symbol,
    proposedDirection: tentativeDir,
    supporting,
  });
  const compositeScore = Math.max(
    -100,
    Math.min(100, Math.round(rawComposite + crossAsset.scoreAdjustment * 0.35))
  );

  // Phase C: Session Kill-Zone & Economic Event Blackout Context
  const volumeRatio = signals.indicators.rating.volumeRatio;
  const sessionCtx = evaluateTradingSessionContext(
    signals.market,
    signals.timeframe,
    volumeRatio,
    refTimeMs
  );
  const eventGate = evaluateMacroEventBlackout(news, refTimeMs);

  let direction: "long" | "short" | "no_trade" = "no_trade";
  let noTradeReason: string | null = null;
  let htfGate: HtfBiasGateResult | null = null;

  const isMacroShock =
    macroFundamentals?.warGeopoliticalRisk === "high" ||
    Boolean(
      macroFundamentals?.warnings.some((wr) =>
        /fomc|cpi|rate hike|oil price shock/i.test(wr)
      )
    );
  const baseThreshold = isMacroShock
    ? w.shockConvictionThreshold
    : w.convictionThreshold;
  const sessionDelta =
    decisionTimeMs !== undefined ? sessionCtx.convictionThresholdDelta : 0;
  const CONVICTION_THRESHOLD = Math.max(
    22,
    Math.min(46, baseThreshold + eventGate.convictionThresholdDelta + sessionDelta)
  );

  const volumeTooThin = volumeRatio < w.minVolumeRatio;
  const isSqueeze = signals.indicators.regime.squeeze;
  const emaStretch = signals.indicators.rating.ema20StretchAtr ?? null;
  const rsi14 = signals.indicators.oscillators.rsi14;
  const regime = signals.indicators.regime.regime;
  const dr = signals.smc.dealingRange ?? null;

  if (eventGate.hasCriticalAssetHazard) {
    noTradeReason = `Active asset security or exchange halt hazard detected (${eventGate.detectedEvents.join(", ")}) — standing aside until resolved.`;
  } else if (volumeTooThin && Math.abs(compositeScore) < CONVICTION_THRESHOLD + 12) {
    noTradeReason = `Low volume / thin liquidity (${volumeRatio}x average) — waiting for confirmed volume participation before taking a trade.`;
  } else if (isSqueeze && Math.abs(compositeScore) < CONVICTION_THRESHOLD + 10) {
    noTradeReason = `Volatility squeeze active (coiled range) — direction is not yet confirmed. Waiting for a clean breakout close.`;
  } else if (compositeScore >= CONVICTION_THRESHOLD) {
    const longOverextendedTrend =
      regime === "trending_up" &&
      emaStretch !== null &&
      emaStretch > 2.65 &&
      (rsi14 === null || rsi14 > 78);
    const longOverextendedRange =
      regime !== "trending_up" &&
      ((emaStretch !== null && emaStretch > 1.45) ||
        (rsi14 !== null && rsi14 > 70));
    const overextendedLong = longOverextendedTrend || longOverextendedRange;
    const poorLongLocation =
      dr !== null &&
      regime !== "trending_up" &&
      (dr.positionPct >= 72 || (regime === "ranging" && dr.positionPct >= 40 && dr.positionPct <= 60));

    if (overextendedLong) {
      noTradeReason = `Anti-chase guard: price is overextended upward (${emaStretch !== null ? `+${emaStretch}× ATR from EMA20` : "stretched"}${rsi14 !== null ? `, RSI ${rsi14}` : ""}) — wait for a pullback to EMA20/Order Block instead of buying the top.`;
    } else if (poorLongLocation) {
      noTradeReason = `Poor trade location (${dr!.zone} · ${dr!.positionPct}% of dealing range in ${regime.replace(/_/g, " ")} market) — wait for a discount pullback near support.`;
    } else {
      const btcGate = evaluateBtcLeaderGate({
        symbol: signals.symbol,
        market: signals.market,
        proposedDirection: "long",
        btcContext,
      });
      htfGate = evaluateHtfBiasGate({
        proposedDirection: "long",
        timeframe: signals.timeframe,
        signals,
        mtf,
      });
      if (!btcGate.allowed) {
        noTradeReason = btcGate.reason;
      } else if (!htfGate.allowed) {
        noTradeReason = htfGate.reason;
      } else if (
        mtf &&
        mtf.overallBias === "bearish" &&
        mtf.confluenceScore >= 70 &&
        !htfGate.isCounterTrendReversal
      ) {
        noTradeReason = `Short-term technicals lean bullish (score +${compositeScore}), but higher timeframes strongly oppose it (${mtf.confluenceScore}% bearish confluence). Waiting for timeframe alignment.`;
      } else if (
        signals.tradeFraming.long.riskReward1 < minRiskReward &&
        signals.tradeFraming.long.riskReward2 < minRiskReward
      ) {
        noTradeReason = `Setup rejected by Risk/Reward gate: best reachable long R:R (${signals.tradeFraming.long.riskReward2}:1) is below your ${minRiskReward}:1 threshold.`;
      } else {
        direction = "long";
      }
    }
  } else if (compositeScore <= -CONVICTION_THRESHOLD) {
    const shortOverextendedTrend =
      regime === "trending_down" &&
      emaStretch !== null &&
      emaStretch < -2.65 &&
      (rsi14 === null || rsi14 < 22);
    const shortOverextendedRange =
      regime !== "trending_down" &&
      ((emaStretch !== null && emaStretch < -1.45) ||
        (rsi14 !== null && rsi14 < 30));
    const overextendedShort = shortOverextendedTrend || shortOverextendedRange;
    const poorShortLocation =
      dr !== null &&
      regime !== "trending_down" &&
      (dr.positionPct <= 28 || (regime === "ranging" && dr.positionPct >= 40 && dr.positionPct <= 60));

    if (overextendedShort) {
      noTradeReason = `Anti-chase guard: price is overextended downward (${emaStretch !== null ? `${emaStretch}× ATR from EMA20` : "stretched"}${rsi14 !== null ? `, RSI ${rsi14}` : ""}) — avoiding shorting the floor; wait for a rally retest to EMA20/Order Block.`;
    } else if (poorShortLocation) {
      noTradeReason = `Poor trade location (${dr!.zone} · ${dr!.positionPct}% of dealing range in ${regime.replace(/_/g, " ")} market) — wait for a premium rally retest before shorting.`;
    } else {
      const btcGate = evaluateBtcLeaderGate({
        symbol: signals.symbol,
        market: signals.market,
        proposedDirection: "short",
        btcContext,
      });
      htfGate = evaluateHtfBiasGate({
        proposedDirection: "short",
        timeframe: signals.timeframe,
        signals,
        mtf,
      });
      if (!btcGate.allowed) {
        noTradeReason = btcGate.reason;
      } else if (!htfGate.allowed) {
        noTradeReason = htfGate.reason;
      } else if (
        mtf &&
        mtf.overallBias === "bullish" &&
        mtf.confluenceScore >= 70 &&
        !htfGate.isCounterTrendReversal
      ) {
        noTradeReason = `Short-term technicals lean bearish (score ${compositeScore}), but higher timeframes strongly oppose it (${mtf.confluenceScore}% bullish confluence). Waiting for timeframe alignment.`;
      } else if (
        signals.tradeFraming.short.riskReward1 < minRiskReward &&
        signals.tradeFraming.short.riskReward2 < minRiskReward
      ) {
        noTradeReason = `Setup rejected by Risk/Reward gate: best reachable short R:R (${signals.tradeFraming.short.riskReward2}:1) is below your ${minRiskReward}:1 threshold.`;
      } else {
        direction = "short";
      }
    }
  } else {
    noTradeReason = eventGate.warning
      ? `${eventGate.warning} Composite score (${compositeScore > 0 ? "+" : ""}${compositeScore}/100) did not clear elevated ${CONVICTION_THRESHOLD} threshold.`
      : `Mixed signals: composite conviction score (${compositeScore > 0 ? "+" : ""}${compositeScore}/100) is inside the neutral zone (-${CONVICTION_THRESHOLD} to +${CONVICTION_THRESHOLD}). Waiting for a clearer trend or breakout.`;
  }

  // Phase D: Honest Bayesian-calibrated confidence instead of inflated linear score
  const mtfAligned =
    Boolean(mtf) &&
    ((direction === "long" && mtf?.overallBias === "bullish") ||
      (direction === "short" && mtf?.overallBias === "bearish"));

  const { calibratedConfidence } = calibrateConfidence({
    compositeScore,
    direction,
    regime: signals.indicators.regime.regime,
    mtfAligned,
    hasHighVolatility: signals.indicators.regime.highVolatilityWarning,
    hasVolumeConfirmation: signals.indicators.rating.volumeConfirmed,
    confidencePenalty: htfGate?.confidencePenalty ?? 0,
    historicalSamples,
  });

  const traderContext: TraderContextDto = {
    htfGate,
    session: sessionCtx,
    eventGate,
    crossAsset,
    dealingRangeZone: signals.smc.dealingRange?.zone ?? null,
    oiPriceRegime: supporting?.derivatives?.oiPriceRegime ?? null,
    fundingExtreme: supporting?.derivatives?.fundingExtreme ?? null,
  };

  return {
    direction,
    confidence: calibratedConfidence,
    compositeScore,
    noTradeReason,
    pillars: {
      technicals: techScore,
      smcStructure: smcScore,
      mtfConfluence: mtfScore,
      macroFundamentals: macroFundScore,
      sentimentFlow: flowScore,
    },
    traderContext,
  };
}

/**
 * Phase E — Asymmetric AI Risk Reviewer Enforcement.
 * Strictly enforces that Gemini can NEVER upgrade a `no_trade`, NEVER flip `long` <-> `short`,
 * NEVER alter price levels, and NEVER increase confidence (clamped strictly to [-15, 0]).
 * It CAN downgrade confidence on priced-in/fragile catalysts or veto an active trade to `no_trade`
 * when severe binary qualitative hazards (exchange hack, trading halt, imminent shock) are detected.
 */
export function applyAsymmetricAiRiskReview(
  prediction: PredictionDto,
  review?: AiRiskReviewDto | null,
  options?: { lockDeterministicDirection?: boolean }
): PredictionDto {
  if (!review) {
    return {
      ...prediction,
      ai_risk_review: {
        decision: "approve",
        confidence_adjustment: 0,
        event_flags: [],
        priced_in_assessment: "no_major_catalyst",
        rationale: "Quantitative setup approved with no qualitative event veto.",
        applied_confidence_delta: 0,
        veto_applied: false,
      },
    };
  }

  // Asymmetric clamp: positive values are strictly zeroed so AI never inflates confidence
  const clampedDelta = Math.min(
    0,
    Math.max(-15, Math.round(review.confidence_adjustment || 0))
  );
  const isActionableTrade =
    prediction.direction === "long" || prediction.direction === "short";
  const hasCorroboratedHazard = Boolean(
    prediction.trader_context?.eventGate?.hasCriticalAssetHazard
  );

  // When deterministic direction is locked (live Unified Screener <-> AI Mode parity),
  // an uncorroborated LLM "veto" applies a maximum confidence downgrade (-12%) + warning
  // instead of flipping LONG/SHORT to NO TRADE and contradicting the Best-Coin Screener.
  if (
    review.decision === "veto" &&
    isActionableTrade &&
    options?.lockDeterministicDirection &&
    !hasCorroboratedHazard
  ) {
    const downgradeDelta = Math.min(-8, clampedDelta < 0 ? clampedDelta : -12);
    const nextConf = Math.max(35, prediction.confidence + downgradeDelta);
    const cautionNote = `AI Risk Caution (Downgraded ${downgradeDelta}%): ${
      review.rationale?.trim() ||
      (review.event_flags.length > 0
        ? review.event_flags.join(", ")
        : "Elevated qualitative headline or macro risk — reduce position size.")
    }`;
    const updatedWarnings = Array.from(
      new Set([cautionNote, ...prediction.risk_warnings])
    ).slice(0, 6);

    return {
      ...prediction,
      confidence: nextConf,
      calibrated_confidence: nextConf,
      risk_warnings: updatedWarnings,
      why_this_might_fail: updatedWarnings.slice(0, 5),
      ai_risk_review: {
        ...review,
        decision: "downgrade",
        confidence_adjustment: downgradeDelta,
        applied_confidence_delta: nextConf - prediction.confidence,
        veto_applied: false,
      },
    };
  }

  if (review.decision === "veto" && isActionableTrade) {
    const vetoReason = `Vetoed by AI Risk Reviewer: ${
      review.rationale?.trim() ||
      (review.event_flags.length > 0
        ? review.event_flags.join(", ")
        : "Severe qualitative event or catalyst risk detected.")
    }`;
    const cappedConf = Math.min(prediction.confidence, 42);
    const updatedWarnings = Array.from(
      new Set([vetoReason, ...prediction.risk_warnings])
    ).slice(0, 6);

    return {
      ...prediction,
      direction: "no_trade",
      stop_loss: null,
      risk_reward: null,
      targets: [],
      entry_zone: null,
      execution_plan: null,
      risk_management: null,
      confidence: cappedConf,
      calibrated_confidence: cappedConf,
      no_trade_reason: vetoReason,
      risk_warnings: updatedWarnings,
      why_this_might_fail: updatedWarnings.slice(0, 5),
      ai_risk_review: {
        ...review,
        confidence_adjustment: clampedDelta,
        applied_confidence_delta: cappedConf - prediction.confidence,
        veto_applied: true,
      },
    };
  }

  if (review.decision === "downgrade" && isActionableTrade) {
    const effectiveDelta = clampedDelta < 0 ? clampedDelta : -5;
    const nextConf = Math.max(32, prediction.confidence + effectiveDelta);
    const note = review.rationale?.trim()
      ? `AI Risk Review (Downgraded ${effectiveDelta}%): ${review.rationale.trim()}`
      : null;
    const updatedWarnings = note
      ? Array.from(new Set([note, ...prediction.risk_warnings])).slice(0, 6)
      : prediction.risk_warnings;

    return {
      ...prediction,
      confidence: nextConf,
      calibrated_confidence: nextConf,
      risk_warnings: updatedWarnings,
      why_this_might_fail: updatedWarnings.slice(0, 5),
      ai_risk_review: {
        ...review,
        confidence_adjustment: effectiveDelta,
        applied_confidence_delta: nextConf - prediction.confidence,
        veto_applied: false,
      },
    };
  }

  return {
    ...prediction,
    ai_risk_review: {
      ...review,
      confidence_adjustment: 0,
      applied_confidence_delta: 0,
      veto_applied: false,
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
  modelHealth?: ModelHealthStatus | null;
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
  if (deterministicVerdict?.traderContext?.htfGate?.isCounterTrendReversal && deterministicVerdict.traderContext.htfGate.reason) {
    warnings.add(deterministicVerdict.traderContext.htfGate.reason);
  }
  if (deterministicVerdict?.traderContext?.eventGate?.warning) {
    warnings.add(deterministicVerdict.traderContext.eventGate.warning);
  }
  if (deterministicVerdict?.traderContext?.session?.liquidityQuality === "thin_liquidity" && deterministicVerdict.traderContext.session.note) {
    warnings.add(deterministicVerdict.traderContext.session.note);
  }
  if (
    deterministicVerdict?.traderContext?.crossAsset &&
    (deterministicVerdict.traderContext.crossAsset.alignment === "headwind" ||
      deterministicVerdict.traderContext.crossAsset.alignment === "severe_headwind") &&
    deterministicVerdict.traderContext.crossAsset.summary
  ) {
    warnings.add(deterministicVerdict.traderContext.crossAsset.summary);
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
      noTradeReason = `Setup rejected by Risk/Reward gate: best structural R:R (${setup.riskReward2}:1) is below your minimum ${minRiskReward}:1 threshold.`;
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

  const basePrediction: PredictionDto = {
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
        detail: `${signals.barsAnalyzed} closed ${timeframe} candles for ${symbol} (${market.toUpperCase()})`,
        url: null,
        dataQuality: "measured" as const,
      },
      {
        name: "CandleMind Technical & SMC Engine",
        category: "indicators" as const,
        detail: `Score ${signals.summary.score} (${signals.indicators.rating.scoringMode.replace("_", " ")}), ${signals.smc.marketStructure} structure, vol ${signals.indicators.rating.volumeRatio}x avg`,
        url: null,
        dataQuality: "modeled" as const,
      },
      ...(mtf
        ? [
            {
              name: "Multi-Timeframe Alignment (15m / 1h / 4h / 1d / 1w)",
              category: "indicators" as const,
              detail: `Overall ${mtf.overallBias} (${mtf.confluenceScore}% agreement across ${mtf.timeframes.length} timeframes)`,
              url: null,
              dataQuality: "modeled" as const,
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
              detail: `Funding ${supporting.derivatives.fundingRatePercent ?? "—"}% · OI ${supporting.derivatives.openInterestUsd ? `$${Math.round(supporting.derivatives.openInterestUsd / 1_000_000)}M` : "—"}${typeof supporting.derivatives.oiChange24hPercent === "number" ? ` (${supporting.derivatives.oiChange24hPercent >= 0 ? "+" : ""}${supporting.derivatives.oiChange24hPercent}% 24h)` : ""}${supporting.derivatives.oiPriceRegime ? ` · ${supporting.derivatives.oiPriceRegime.replace(/_/g, " ")}` : ""}`,
              url: null,
              dataQuality: "measured" as const,
            },
          ]
        : []),
      ...(supporting?.orderBook
        ? [
            {
              name: `${supporting.orderBook.exchange} Live Order Book`,
              category: "market_data" as const,
              detail: `${supporting.orderBook.smoothedBidRatioPercent ?? supporting.orderBook.bidRatioPercent}% bid depth (${supporting.orderBook.imbalance.replace("_", " ")}${supporting.orderBook.spoofWallFiltered ? ", anti-spoof filtered" : ""})`,
              url: null,
              dataQuality: "measured" as const,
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
    engine_version: ENGINE_VERSION,
    calibrated_confidence: confidence,
    scoring_mode: signals.indicators.rating.scoringMode,
    entry_zone:
      direction === "long"
        ? signals.tradeFraming.long.entryZone
        : direction === "short"
          ? signals.tradeFraming.short.entryZone
          : null,
    time_horizon_hours:
      direction === "long"
        ? signals.tradeFraming.long.timeHorizonHours
        : direction === "short"
          ? signals.tradeFraming.short.timeHorizonHours
          : null,
    scenario:
      direction === "long"
        ? signals.tradeFraming.long.scenario
        : direction === "short"
          ? signals.tradeFraming.short.scenario
          : null,
    execution_plan:
      direction === "long"
        ? signals.tradeFraming.long.executionPlan
        : direction === "short"
          ? signals.tradeFraming.short.executionPlan
          : null,
    risk_management:
      (direction === "long" || direction === "short") && stopLoss !== null
        ? computePositionSizingPlan({
            entryPrice,
            stopLoss,
            market,
            accountEquityUsd: 10000,
            riskPercent: 1.0,
            sizeMultiplier: params.modelHealth?.recommendedSizeMultiplier ?? 1.0,
          })
        : null,
    trader_context: deterministicVerdict?.traderContext ?? null,
    why_this_might_fail: Array.from(warnings).slice(0, 4),
    created_at: params.createdAt ?? new Date().toISOString(),
  };

  return applyAsymmetricAiRiskReview(basePrediction, verdict.ai_risk_review, {
    lockDeterministicDirection: Boolean(deterministicVerdict),
  });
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
      dealingRange: signals.smc.dealingRange ?? null,
      lastEvent: signals.smc.lastEvent,
      orderBlocks: signals.smc.orderBlocks.slice(0, 3),
      fairValueGaps: signals.smc.fairValueGaps.slice(0, 3),
      liquiditySweeps: signals.smc.liquiditySweeps.slice(0, 2),
      liquidityPools: (signals.smc.liquidityPools ?? []).slice(0, 6),
    },
    fibonacci: signals.fibonacci
      ? {
          direction: signals.fibonacci.direction,
          inGoldenPocket: signals.fibonacci.goldenPocket.inGoldenPocket,
          oteZone: signals.fibonacci.oteZone,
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
          smoothedBidRatioPercent:
            supporting.orderBook?.smoothedBidRatioPercent ??
            supporting.orderBook?.bidRatioPercent ??
            null,
          spoofWallFiltered: supporting.orderBook?.spoofWallFiltered ?? false,
          fundingRatePercent: supporting.derivatives?.fundingRatePercent ?? null,
          fundingExtreme: supporting.derivatives?.fundingExtreme ?? null,
          oiChange4hPercent: supporting.derivatives?.oiChange4hPercent ?? null,
          oiChange24hPercent: supporting.derivatives?.oiChange24hPercent ?? null,
          oiPriceRegime: supporting.derivatives?.oiPriceRegime ?? null,
          longShortAccountRatio:
            supporting.derivatives?.longShortAccountRatio ?? null,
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
        targets: prediction.targets,
        entry_zone: prediction.entry_zone ?? null,
        time_horizon_hours: prediction.time_horizon_hours ?? null,
        scenario: prediction.scenario ?? null,
        engine_version: prediction.engine_version ?? ENGINE_VERSION,
        calibrated_confidence:
          prediction.calibrated_confidence ?? prediction.confidence,
        scoring_mode: prediction.scoring_mode ?? null,
        why_this_might_fail: prediction.why_this_might_fail ?? [],
        model_health: prediction.model_health ?? null,
        execution_plan: prediction.execution_plan ?? null,
        ai_risk_review: prediction.ai_risk_review ?? null,
        risk_management: prediction.risk_management ?? null,
        trader_context: prediction.trader_context ?? null,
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

export const UNIFIED_CANDLE_LIMIT = 250;
export const UNIFIED_MACRO_NEWS_LIMIT = 25;
export const UNIFIED_ASSET_NEWS_LIMIT = 8;

/**
 * Single Source of Truth used by BOTH AI Analysis (`generateGroundedPrediction`)
 * and Market Screener (`screenBestCoins` / `explainWhyNotCoin`).
 * Guarantees identical coin + market + timeframe + minRiskReward = identical verdict.
 */
export function evaluateUnifiedAssetDecision(params: {
  symbol: string;
  market: MarketCategory;
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
  assetNews: NewsArticleDto[];
  macroNews: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
  minRiskReward: number;
  historicalSamples?: CalibrationOutcomeSample[];
  decisionTimeMs?: number;
  btcContext?: BtcLeaderContext | null;
}): {
  macroFundamentals: MacroFundamentalReport;
  deterministicVerdict: DeterministicVerdict;
} {
  const macroFundamentals = analyzeMacroFundamentals({
    symbol: params.symbol,
    market: params.market,
    macroNews: params.macroNews,
    supporting: params.supporting,
  });

  const deterministicVerdict = computeDeterministicVerdict({
    signals: params.signals,
    mtf: params.mtf,
    news: params.assetNews,
    supporting: params.supporting,
    macroFundamentals,
    minRiskReward: params.minRiskReward,
    historicalSamples: params.historicalSamples,
    decisionTimeMs: params.decisionTimeMs,
    btcContext: params.btcContext ?? null,
  });

  return { macroFundamentals, deterministicVerdict };
}

/**
 * Shared Full-Parity Data + Decision Resolver.
 * Fetches the EXACT per-asset order book, derivatives (OI/funding), asset-specific news,
 * and BTC leader context that AI Analysis uses, then runs `evaluateUnifiedAssetDecision`.
 * Calling this in BOTH `screenBestCoins` (for qualified finalists) and `generateGroundedPrediction`
 * guarantees the Screener can NEVER display a coin as LONG/SHORT when AI Analysis says NO TRADE.
 */
export async function evaluateAssetWithFullParity(params: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
  minRiskReward: number;
  decisionTimeMs: number;
  exchange?: string;
  env?: Env;
  sharedMacroNews?: NewsArticleDto[];
  sharedGlobalMacroSupporting?: SupportingMarketDataDto | null;
  sharedBtcContext?: BtcLeaderContext | null;
  sharedBtcMarket?: MarketCategory | null;
  historicalSamples?: CalibrationOutcomeSample[];
}): Promise<{
  assetNews: NewsArticleDto[];
  macroNews: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
  btcContext: BtcLeaderContext | null;
  macroFundamentals: MacroFundamentalReport;
  deterministicVerdict: DeterministicVerdict;
}> {
  const {
    symbol,
    market,
    timeframe,
    signals,
    mtf,
    minRiskReward,
    decisionTimeMs,
    exchange,
    env,
    sharedMacroNews,
    sharedGlobalMacroSupporting,
    sharedBtcContext,
    sharedBtcMarket,
    historicalSamples,
  } = params;

  const isCrypto =
    market === "spot" || market === "futures" || market === "margin";
  const isAltCrypto = isCrypto && !symbol.toUpperCase().startsWith("BTC/");
  const canReuseBtcContext =
    isAltCrypto &&
    sharedBtcContext !== undefined &&
    sharedBtcMarket === market;

  const [assetNewsR, macroNewsR, supportingR, btcCandlesR] =
    await Promise.allSettled([
      fetchAggregatedNews({ env, symbol, limit: UNIFIED_ASSET_NEWS_LIMIT }),
      sharedMacroNews !== undefined
        ? Promise.resolve({ articles: sharedMacroNews })
        : fetchAggregatedNews({ env, limit: UNIFIED_MACRO_NEWS_LIMIT }),
      sharedGlobalMacroSupporting !== undefined
        ? (async (): Promise<SupportingMarketDataDto | null> => {
            const [ownBook, ownDeriv] = isCrypto
              ? await Promise.all([
                  fetchOrderBookSummary(symbol).catch(() => null),
                  fetchDerivativesMetrics(symbol).catch(() => null),
                ])
              : [null, null];
            if (!sharedGlobalMacroSupporting && !ownBook && !ownDeriv) {
              return null;
            }
            return {
              symbol,
              updatedAt: new Date().toISOString(),
              orderBook: ownBook,
              derivatives: ownDeriv,
              fearGreed: sharedGlobalMacroSupporting?.fearGreed ?? null,
              macro: sharedGlobalMacroSupporting?.macro ?? {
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
            };
          })()
        : fetchSupportingMarketData(symbol, env),
      !isAltCrypto || canReuseBtcContext
        ? Promise.resolve([])
        : fetchCandlesFromExchange(
            "BTC/USDT",
            timeframe,
            UNIFIED_CANDLE_LIMIT,
            market,
            undefined,
            exchange
          ),
    ]);

  const assetNews =
    assetNewsR.status === "fulfilled" ? assetNewsR.value.articles : [];
  const macroNews =
    macroNewsR.status === "fulfilled" ? macroNewsR.value.articles : [];
  const supporting =
    supportingR.status === "fulfilled" ? supportingR.value : null;
  const btcContext = !isAltCrypto
    ? null
    : canReuseBtcContext
      ? (sharedBtcContext ?? null)
      : btcCandlesR.status === "fulfilled" && btcCandlesR.value.length >= 30
        ? buildBtcLeaderContext(
            dropFormingCandle(dtoToBars(btcCandlesR.value), timeframe)
              .closedBars,
            timeframe
          )
        : null;

  const { macroFundamentals, deterministicVerdict } =
    evaluateUnifiedAssetDecision({
      symbol,
      market,
      signals,
      mtf,
      assetNews,
      macroNews,
      supporting,
      minRiskReward,
      historicalSamples,
      decisionTimeMs,
      btcContext,
    });

  return {
    assetNews,
    macroNews,
    supporting,
    btcContext,
    macroFundamentals,
    deterministicVerdict,
  };
}

export async function generateGroundedPrediction(options: {
  userId: string;
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward?: number;
  preferredModel?: string;
  exchange?: string;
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
    exchange,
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

  // 1a. Fetch primary candles first so any geo-blocked exchange host is muted BEFORE
  // fanning out MTF + BTC + supporting calls (prevents blowing Cloudflare's 50-subrequest limit).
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
  } catch (err) {
    console.warn(`Primary candle fetch failed for ${symbol} (${timeframe}, ${market}):`, err);
    primaryCandles = [];
  }

  if (primaryCandles.length < 30) {
    const err = new Error(
      `Insufficient live market data to analyze ${symbol} (${timeframe}).`
    );
    (err as Error & { code?: string }).code = "INSUFFICIENT_DATA";
    throw err;
  }

  // Phase B: Strip live unclosed candle so indicators, SMC & patterns only evaluate closed bars
  const rawBars = dtoToBars(primaryCandles);
  const { closedBars } = dropFormingCandle(rawBars, timeframe);
  const bars = closedBars.length >= 30 ? closedBars : rawBars;
  const latestCandleTime =
    bars[bars.length - 1]?.time ?? Math.floor(Date.now() / 1000);
  const signals = analyzeTechnicalSignals(symbol, market, timeframe, bars);

  // 1b. Fetch MTF (reusing primary bars!) + historical calibration samples in parallel
  const [mtfR, historicalSamples] = await Promise.all([
    analyzeMultiTimeframeAlignment(symbol, market, { timeframe, bars }, exchange)
      .then((value) => ({ status: "fulfilled" as const, value }))
      .catch(() => ({ status: "rejected" as const, value: null })),
    (async (): Promise<CalibrationOutcomeSample[]> => {
      if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) return [];
      try {
        const supabase = createSupabaseAdminClient(env);
        const { data: recentRows } = await supabase
          .from("predictions")
          .select("symbol, timeframe, status, confidence, signals_snapshot, prediction_outcomes(realized_r)")
          .eq("user_id", userId)
          .in("status", ["hit_tp", "hit_sl"])
          .order("created_at", { ascending: false })
          .limit(24);
        if (!Array.isArray(recentRows)) return [];
        return recentRows.map((r) => {
          const out = Array.isArray(r.prediction_outcomes)
            ? r.prediction_outcomes[0]
            : r.prediction_outcomes;
          const snap = r.signals_snapshot as
            | { technical_summary?: { regime?: string } | null }
            | null
            | undefined;
          return {
            symbol: String(r.symbol),
            timeframe: String(r.timeframe),
            regime: snap?.technical_summary?.regime ?? null,
            status: String(r.status),
            confidence: Number(r.confidence ?? 50),
            realizedR:
              out && out.realized_r !== null && out.realized_r !== undefined
                ? Number(out.realized_r)
                : null,
          };
        });
      } catch {
        // non-fatal when migration 0007 isn't applied
        return [];
      }
    })(),
  ]);

  const mtf = mtfR.status === "fulfilled" ? mtfR.value : null;
  const symbolSamples = historicalSamples.filter(
    (s) => s.symbol === symbol && s.timeframe === timeframe
  );
  const modelHealth = assessModelHealth(historicalSamples);

  // 2 & 3. Full-parity data + deterministic decision (shared verbatim with Screener!)
  const {
    assetNews: news,
    macroNews,
    supporting,
    macroFundamentals,
    deterministicVerdict,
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
    historicalSamples: symbolSamples,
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
    if (
      cached &&
      cached.direction === deterministicVerdict.direction &&
      (!cached.engine_version || cached.engine_version === ENGINE_VERSION)
    ) {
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
  )}\n\nSPECIALIST AGENT BRIEFS (synthesize all 4 perspectives clearly and objectively):\n${briefs.writerBriefPrompt}`;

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
    modelHealth,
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
    model_health: modelHealth,
    why_this_might_fail: modelHealth.warning
      ? [modelHealth.warning, ...(assembled.why_this_might_fail ?? [])].slice(0, 5)
      : assembled.why_this_might_fail,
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
    targets?: PredictionTargetDto[];
    entry_zone?: PredictionDto["entry_zone"];
    time_horizon_hours?: PredictionDto["time_horizon_hours"];
    scenario?: PredictionDto["scenario"];
    engine_version?: string;
    calibrated_confidence?: number;
    scoring_mode?: PredictionDto["scoring_mode"];
    why_this_might_fail?: string[];
    model_health?: PredictionDto["model_health"];
    execution_plan?: PredictionDto["execution_plan"];
    ai_risk_review?: PredictionDto["ai_risk_review"];
    risk_management?: PredictionDto["risk_management"];
    trader_context?: PredictionDto["trader_context"];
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
  const entryPrice = Number(row.entry_price);
  const stopLoss = row.stop_loss !== null ? Number(row.stop_loss) : null;
  const riskReward = row.risk_reward !== null ? Number(row.risk_reward) : null;
  const direction = (row.direction as PredictionDto["direction"]) || "no_trade";

  let targets: PredictionTargetDto[] = (row.prediction_targets ?? [])
    .slice()
    .sort((a, b) => a.target_index - b.target_index)
    .map((t) => ({
      target_index: t.target_index,
      label: t.label,
      price: Number(t.price),
      risk_reward: Number(t.risk_reward),
    }))
    .filter((t) => Number.isFinite(t.price) && t.price > 0);

  // Fallback 1: recover from signals_snapshot.targets if prediction_targets rows were missing
  if (targets.length === 0 && Array.isArray(row.signals_snapshot?.targets)) {
    targets = row.signals_snapshot.targets
      .slice()
      .sort((a, b) => a.target_index - b.target_index)
      .map((t) => ({
        target_index: t.target_index,
        label: t.label,
        price: Number(t.price),
        risk_reward: Number(t.risk_reward),
      }))
      .filter((t) => Number.isFinite(t.price) && t.price > 0);
  }

  // Fallback 2: reconstruct structural R-multiple targets for active long/short trades
  if (
    targets.length === 0 &&
    (direction === "long" || direction === "short") &&
    Number.isFinite(entryPrice) &&
    stopLoss !== null &&
    Number.isFinite(stopLoss)
  ) {
    const risk = Math.abs(entryPrice - stopLoss);
    if (risk > 0) {
      const rr1 = riskReward !== null && riskReward > 0 ? riskReward : 2;
      const rr2 = Math.max(3, Number((rr1 + 1).toFixed(2)));
      const dir = direction === "long" ? 1 : -1;
      const p1 = Math.max(0.000001, Number((entryPrice + dir * risk * rr1).toFixed(6)));
      const p2 = Math.max(0.000001, Number((entryPrice + dir * risk * rr2).toFixed(6)));
      targets = [
        { target_index: 1, label: "TP1 (Conservative)", price: p1, risk_reward: Number(rr1.toFixed(2)) },
        { target_index: 2, label: "TP2 (Extended)", price: p2, risk_reward: rr2 },
      ];
    }
  }

  return {
    id: row.id,
    symbol: row.symbol,
    market: (row.market as MarketCategory) || "spot",
    timeframe: (row.timeframe as Timeframe) || "1h",
    direction,
    entry_price: entryPrice,
    stop_loss: stopLoss,
    risk_reward: riskReward,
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
    entry_zone: row.signals_snapshot?.entry_zone ?? null,
    time_horizon_hours: row.signals_snapshot?.time_horizon_hours ?? null,
    scenario: row.signals_snapshot?.scenario ?? null,
    engine_version: row.signals_snapshot?.engine_version,
    calibrated_confidence:
      row.signals_snapshot?.calibrated_confidence ?? row.confidence,
    scoring_mode: row.signals_snapshot?.scoring_mode ?? null,
    why_this_might_fail: row.signals_snapshot?.why_this_might_fail,
    model_health: row.signals_snapshot?.model_health ?? null,
    execution_plan: row.signals_snapshot?.execution_plan ?? null,
    ai_risk_review: row.signals_snapshot?.ai_risk_review ?? null,
    risk_management:
      row.signals_snapshot?.risk_management ??
      ((direction === "long" || direction === "short") && stopLoss !== null
        ? computePositionSizingPlan({
            entryPrice,
            stopLoss,
            market: ((row.market as MarketCategory) || "spot"),
          })
        : null),
    trader_context: row.signals_snapshot?.trader_context ?? null,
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
3. Answer clearly and professionally (concise bullet points or 3-6 sentences). When ranking best coins to trade today, cite each coin's actual price, 24h change, technical rating/score, and key risk.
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
