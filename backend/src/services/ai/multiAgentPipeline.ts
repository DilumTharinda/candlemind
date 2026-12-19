import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { NewsArticleDto } from "../news";
import type {
  MultiTimeframeAlignmentReport,
  TechnicalSignalsReport,
} from "../signals";
import type { SupportingMarketDataDto } from "../supporting";
import type {
  DeterministicVerdict,
  MacroFundamentalReport,
} from "./predictionEngine";

export type AgentRoleName =
  | "Technical Analyst"
  | "Fundamental Analyst"
  | "News Analyst"
  | "Risk Manager"
  | "Writer";

export type AgentVerdict =
  | "bullish"
  | "bearish"
  | "neutral"
  | "caution"
  | "approved"
  | "rejected";

export interface AgentStepDto {
  agent: AgentRoleName;
  verdict: AgentVerdict;
  score: number | null;
  summary: string;
  highlights: string[];
}

export interface MtfAgreementSummary {
  aligned: boolean;
  agreementLevel: "strong" | "moderate" | "conflicting";
  alignedCount: number;
  totalTimeframes: number;
  timeframes: Array<{ timeframe: string; bias: string; rating: string }>;
  warning: string | null;
}

export function evaluateMtfAgreement(
  mtf: MultiTimeframeAlignmentReport | null,
  targetDirection: "long" | "short" | "no_trade"
): MtfAgreementSummary | null {
  if (!mtf || mtf.timeframes.length === 0) return null;

  const timeframes = mtf.timeframes.map((tf) => ({
    timeframe: tf.timeframe,
    bias: tf.bias,
    rating: tf.rating,
  }));

  const desiredBias =
    targetDirection === "long"
      ? "bullish"
      : targetDirection === "short"
        ? "bearish"
        : mtf.overallBias === "mixed"
          ? null
          : mtf.overallBias;

  const totalTimeframes = timeframes.length;
  const alignedCount = desiredBias
    ? timeframes.filter((t) => t.bias === desiredBias).length
    : 0;

  let agreementLevel: MtfAgreementSummary["agreementLevel"] = "conflicting";
  let aligned = false;
  let warning: string | null = null;

  if (desiredBias && alignedCount >= Math.max(3, totalTimeframes - 1)) {
    agreementLevel = "strong";
    aligned = true;
  } else if (desiredBias && alignedCount >= 2 && mtf.confluenceScore >= 55) {
    agreementLevel = "moderate";
    aligned = true;
  } else {
    agreementLevel = "conflicting";
    aligned = false;
    const breakdown = timeframes
      .map((t) => `${t.timeframe}: ${t.bias}`)
      .join(", ");
    warning = `Multi-timeframe disagreement (${breakdown}) — signals lack full alignment across timeframes (FR-18).`;
  }

  return {
    aligned,
    agreementLevel,
    alignedCount,
    totalTimeframes,
    timeframes,
    warning,
  };
}

function scoreToVerdict(score: number): AgentVerdict {
  if (score >= 15) return "bullish";
  if (score <= -15) return "bearish";
  return "neutral";
}

export interface MultiAgentBriefResult {
  specialistSteps: AgentStepDto[];
  mtfAgreement: MtfAgreementSummary | null;
  elevatedRiskWarnings: string[];
  writerBriefPrompt: string;
}

/**
 * Deterministic 4-specialist brief builder implementing SRS Appendix E multi-agent pipeline:
 * 1) Technical Analyst (indicators, patterns, SMC, Fib, FR-18 MTF agreement)
 * 2) Fundamental Analyst (macro, war/geopolitics, oil CL=F, Fed/rates, S&P/DXY, derivatives, on-chain)
 * 3) News Analyst (asset & macro headline sentiment + event/volatility risk)
 * 4) Risk Manager (FR-15 Min R:R gate, locked 5-pillar verdict, FR-19 risk warnings)
 * Step 5 (Writer) is appended once Gemini synthesizes the plain-English explanation.
 */
export function buildMultiAgentBriefs(params: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
  news: NewsArticleDto[];
  supporting: SupportingMarketDataDto | null;
  macro: MacroFundamentalReport;
  deterministic: DeterministicVerdict;
  minRiskReward: number;
}): MultiAgentBriefResult {
  const {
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
  } = params;

  const mtfAgreement = evaluateMtfAgreement(mtf, deterministic.direction);
  const elevatedRiskWarnings: string[] = [];

  // 1. Technical Analyst
  const techHighlights: string[] = [
    `Technical rating: ${signals.summary.rating.replace("_", " ").toUpperCase()} (${signals.summary.score > 0 ? "+" : ""}${signals.summary.score})`,
    `SMC Structure: ${signals.smc.marketStructure} · Wyckoff: ${signals.smc.wyckoffPhase}`,
    `RSI(14): ${signals.indicators.oscillators.rsi14 ?? "—"} · ADX(14): ${signals.indicators.oscillators.adx14 ?? "—"}`,
  ];
  if (signals.patterns.length > 0) {
    techHighlights.push(
      `Patterns: ${signals.patterns
        .slice(0, 2)
        .map((p) => `${p.name} (${p.bias})`)
        .join(", ")}`
    );
  }
  if (mtfAgreement) {
    techHighlights.push(
      `MTF Agreement: ${mtfAgreement.agreementLevel.toUpperCase()} (${mtfAgreement.alignedCount}/${mtfAgreement.totalTimeframes} aligned)`
    );
  }

  const techVerdict = scoreToVerdict(
    Math.round(
      deterministic.pillars.technicals * 0.55 +
        deterministic.pillars.smcStructure * 0.45
    )
  );

  const technicalStep: AgentStepDto = {
    agent: "Technical Analyst",
    verdict: techVerdict,
    score: deterministic.pillars.technicals,
    summary: `${symbol} (${timeframe}) shows a ${signals.summary.rating.replace("_", " ")} indicator score (${signals.summary.score > 0 ? "+" : ""}${signals.summary.score}) with ${signals.smc.marketStructure} market structure (${signals.smc.wyckoffPhase} phase).`,
    highlights: techHighlights.slice(0, 5),
  };

  // 2. Fundamental Analyst
  const fundHighlights: string[] = [
    `War / Geopolitical Risk: ${macro.warGeopoliticalRisk.toUpperCase()}`,
    `Oil & Energy Impact: ${macro.oilImpact} · Finance/Fed Policy: ${macro.financePolicyBias}`,
    `Stock Market Bias: ${macro.stockMarketBias} · Institutional Flows: ${macro.investmentFlowBias}`,
  ];
  if (supporting?.macro?.oil) {
    fundHighlights.push(
      `WTI Oil (CL=F): $${supporting.macro.oil.price} (${supporting.macro.oil.changePercent >= 0 ? "+" : ""}${supporting.macro.oil.changePercent}%)`
    );
  }
  if (supporting?.fearGreed) {
    fundHighlights.push(
      `Fear & Greed: ${supporting.fearGreed.value}/100 (${supporting.fearGreed.classification})`
    );
  }
  if (supporting?.derivatives?.fundingRatePercent !== undefined && supporting.derivatives.fundingRatePercent !== null) {
    fundHighlights.push(
      `Funding Rate: ${supporting.derivatives.fundingRatePercent}% (${supporting.derivatives.fundingBias.replace("_", " ")})`
    );
  }

  const fundamentalStep: AgentStepDto = {
    agent: "Fundamental Analyst",
    verdict:
      macro.warGeopoliticalRisk === "high"
        ? "caution"
        : scoreToVerdict(deterministic.pillars.macroFundamentals),
    score: deterministic.pillars.macroFundamentals,
    summary: `Macro & fundamental backdrop scores ${macro.score > 0 ? "+" : ""}${macro.score}/100 (geopolitical risk: ${macro.warGeopoliticalRisk}, Fed/finance: ${macro.financePolicyBias}, equities: ${macro.stockMarketBias}).`,
    highlights: fundHighlights.slice(0, 5),
  };

  // 3. News Analyst
  const avgAssetSent =
    news.length > 0
      ? news.reduce((sum, n) => sum + n.sentiment_score, 0) / news.length
      : 0;
  const breakingHighImpact = news.filter(
    (n) => Math.abs(n.sentiment_score) >= 0.45 || n.is_listing_event
  );
  const newsHighlights: string[] = [];
  if (news.length > 0) {
    newsHighlights.push(
      `Scanned ${news.length} ${symbol} headline(s) · avg sentiment ${avgAssetSent >= 0 ? "+" : ""}${avgAssetSent.toFixed(2)}`
    );
    for (const item of news.slice(0, 3)) {
      newsHighlights.push(
        `[${item.sentiment_label}] ${item.publisher}: ${item.title.slice(0, 90)}`
      );
    }
  } else {
    newsHighlights.push(
      "No breaking asset-specific headlines found; relying on macro news & order flow."
    );
  }
  if (macro.highlightedHeadlines.length > 0) {
    newsHighlights.push(
      `${macro.highlightedHeadlines.length} high-relevance macro headline(s) flagged.`
    );
  }
  if (breakingHighImpact.length > 0) {
    elevatedRiskWarnings.push(
      `Major news event risk: ${breakingHighImpact.length} high-impact headline(s) detected (e.g. "${breakingHighImpact[0].title.slice(0, 80)}").`
    );
  }

  const newsStep: AgentStepDto = {
    agent: "News Analyst",
    verdict:
      breakingHighImpact.length >= 2
        ? "caution"
        : scoreToVerdict(deterministic.pillars.sentimentFlow),
    score: deterministic.pillars.sentimentFlow,
    summary:
      news.length > 0
        ? `News & order-flow sentiment reads ${deterministic.pillars.sentimentFlow > 0 ? "+" : ""}${deterministic.pillars.sentimentFlow}/100 across ${news.length} recent headline(s).`
        : "Asset-specific news flow is quiet; order book and funding dictate short-term flow.",
    highlights: newsHighlights.slice(0, 5),
  };

  // 4. Risk Manager (FR-15, FR-18, FR-19)
  if (signals.indicators.regime.highVolatilityWarning) {
    elevatedRiskWarnings.push(
      `High volatility warning (FR-19): ATR is ${signals.indicators.regime.atrPercent ?? "elevated"}% — wider stop-loss buffers and smaller position sizing recommended.`
    );
  }
  if (signals.indicators.regime.squeeze) {
    elevatedRiskWarnings.push(
      "Volatility squeeze active (Bollinger Bands inside Keltner Channels) — sharp breakout in either direction possible."
    );
  }
  if (mtfAgreement?.warning) {
    elevatedRiskWarnings.push(mtfAgreement.warning);
  }
  if (
    supporting?.fearGreed &&
    (supporting.fearGreed.value <= 20 || supporting.fearGreed.value >= 80)
  ) {
    elevatedRiskWarnings.push(
      `Extreme market sentiment: Fear & Greed Index is ${supporting.fearGreed.value}/100 (${supporting.fearGreed.classification}).`
    );
  }
  for (const w of macro.warnings) {
    elevatedRiskWarnings.push(w);
  }

  const setup =
    deterministic.direction === "short"
      ? signals.tradeFraming.short
      : signals.tradeFraming.long;

  const isApproved = deterministic.direction !== "no_trade";
  const riskHighlights: string[] = [
    `Composite 5-pillar score: ${deterministic.compositeScore > 0 ? "+" : ""}${deterministic.compositeScore}/100 (Confidence: ${deterministic.confidence}%)`,
    `Min R:R threshold (FR-15): ${minRiskReward}:1`,
    isApproved
      ? `Approved ${deterministic.direction.toUpperCase()} setup · TP1 ${setup.riskReward1}:1 · TP2 ${setup.riskReward2}:1`
      : `Rejected / No Trade: ${deterministic.noTradeReason ?? "Insufficient conviction or R:R"}`,
  ];
  if (elevatedRiskWarnings.length > 0) {
    riskHighlights.push(
      `${elevatedRiskWarnings.length} elevated-risk flag(s) attached (FR-19).`
    );
  }

  const riskStep: AgentStepDto = {
    agent: "Risk Manager",
    verdict: isApproved ? "approved" : "rejected",
    score: deterministic.compositeScore,
    summary: isApproved
      ? `Approved ${deterministic.direction.toUpperCase()} setup on ${symbol} (${market.toUpperCase()}) meeting the ${minRiskReward}:1 minimum R:R gate.`
      : `Standing aside (NO TRADE) — ${deterministic.noTradeReason ?? "risk/reward or conviction criteria not met."}`,
    highlights: riskHighlights.slice(0, 5),
  };

  const specialistSteps: AgentStepDto[] = [
    technicalStep,
    fundamentalStep,
    newsStep,
    riskStep,
  ];

  const writerBriefPrompt = specialistSteps
    .map(
      (s, i) =>
        `AGENT ${i + 1} — ${s.agent} [${s.verdict.toUpperCase()}${s.score !== null ? `, score ${s.score}` : ""}]:\n${s.summary}\n${s.highlights.map((h) => `- ${h}`).join("\n")}`
    )
    .join("\n\n");

  return {
    specialistSteps,
    mtfAgreement,
    elevatedRiskWarnings: Array.from(new Set(elevatedRiskWarnings)).slice(0, 6),
    writerBriefPrompt,
  };
}

export function appendWriterAgentStep(
  specialistSteps: AgentStepDto[],
  modelUsed: string,
  direction: "long" | "short" | "no_trade",
  confidence: number,
  headline: string
): AgentStepDto[] {
  const writerStep: AgentStepDto = {
    agent: "Writer",
    verdict:
      direction === "long"
        ? "bullish"
        : direction === "short"
          ? "bearish"
          : "neutral",
    score: confidence,
    summary: `Synthesized all 4 specialist briefs into a plain-English report using ${modelUsed}.`,
    highlights: [
      `Final headline: ${headline}`,
      `Verdict locked to ${direction.toUpperCase()} (${confidence}% confidence)`,
      "Included plain-English definitions & NFR-7 disclaimer",
    ],
  };

  return [...specialistSteps, writerStep];
}
