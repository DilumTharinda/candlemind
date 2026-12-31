import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { OhlcvBar } from "../indicators";
import type { NewsArticleDto } from "../news";
import type {
  EntryZone,
  MultiTimeframeAlignmentReport,
  TechnicalSignalsReport,
  TradeExecutionPlan,
} from "../trend-follower";
import type { SupportingMarketDataDto } from "../supporting";
import {
  assessModelHealth,
  calibrateConfidence,
  computePositionSizingPlan,
  ENGINE_VERSION,
  type CalibrationOutcomeSample,
  type ModelHealthStatus,
} from "./calibration";
import {
  DEFAULT_GEMINI_MODEL,
  type AiRiskReviewDto,
  type GeminiPredictionVerdict,
} from "../vector-engine/gemini";
import {
  appendWriterAgentStep,
  buildMultiAgentBriefs,
  type AgentStepDto,
} from "../vector-engine/multiAgentPipeline";
import type { MacroFundamentalReport } from "../vector-engine/macroFundamentals";
import {
  DISCLAIMER,
  type AppliedAiRiskReviewDto,
  type DeterministicVerdict,
  type PredictionDto,
  type PredictionTargetDto,
  type TraderContextDto,
} from "../vector-engine/types";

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
  bars?: OhlcvBar[];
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
    bars = [],
    macroFundamentals = null,
    deterministicVerdict,
  } = params;

  let entryPrice = signals.indicators.lastPrice;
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
  if (deterministicVerdict?.traderContext?.liquidationTrapWarning) {
    warnings.add(deterministicVerdict.traderContext.liquidationTrapWarning);
  }
  if (deterministicVerdict?.traderContext?.expectancyWarning) {
    warnings.add(deterministicVerdict.traderContext.expectancyWarning);
  }
  if (deterministicVerdict?.traderContext?.orderFlowConflictWarning) {
    warnings.add(deterministicVerdict.traderContext.orderFlowConflictWarning);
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
      entryPrice = setup.entry;
      status =
        setup.entryZone.mode === "wait_for_retest"
          ? "pending_confirmation"
          : "active";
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

  // New market-data FlameGuard warnings (CMC tokenomics, funding divergence, 24h liquidations, 52W extremes)
  const isHigherTf =
    timeframe === "4h" ||
    timeframe === "1d" ||
    timeframe === "1w" ||
    timeframe === "1M" ||
    timeframe === "3M" ||
    timeframe === "6M" ||
    timeframe === "12M";
  if (isHigherTf && supporting?.cmcTokenomics?.dilutionRisk === "high") {
    warnings.add(
      `High FDV dilution risk (FDV ${supporting.cmcTokenomics.fdvUsd ? `$${Math.round(supporting.cmcTokenomics.fdvUsd / 1_000_000)}M` : "—"} vs Mkt Cap ${supporting.cmcTokenomics.marketCapUsd ? `$${Math.round(supporting.cmcTokenomics.marketCapUsd / 1_000_000)}M` : "—"}) — monitor unlock overhang on higher timeframes.`
    );
  }
  if (
    supporting?.cmcTokenomics?.volToMcapPct !== null &&
    supporting?.cmcTokenomics?.volToMcapPct !== undefined &&
    supporting.cmcTokenomics.volToMcapPct < 1.0
  ) {
    warnings.add(
      `Thin liquidity turnover (Vol/Mkt Cap ${supporting.cmcTokenomics.volToMcapPct}% 24h) — elevated slippage and wick risk.`
    );
  }
  if (
    typeof supporting?.derivatives?.fundingSpreadPercent === "number" &&
    supporting.derivatives.fundingSpreadPercent >= 0.03
  ) {
    warnings.add(
      `Cross-exchange funding divergence (${supporting.derivatives.fundingSpreadPercent}% spread) — possible venue-specific squeeze or basis dislocation.`
    );
  }
  if (supporting?.cmcLiquidations?.total24hUsd && supporting.cmcLiquidations.total24hUsd >= 50_000_000) {
    const lV = supporting.cmcLiquidations.long24hUsd ?? 0;
    const sV = supporting.cmcLiquidations.short24hUsd ?? 0;
    const lSum = lV + sV;
    if (lSum > 0) {
      const longShare = lV / lSum;
      if (longShare >= 0.65) {
        warnings.add(
          `One-sided 24h long liquidation flush (${Math.round(longShare * 100)}% longs, $${Math.round(supporting.cmcLiquidations.total24hUsd / 1_000_000)}M total) — expect elevated volatility.`
        );
      } else if (longShare <= 0.35) {
        warnings.add(
          `One-sided 24h short squeeze cascade (${Math.round((1 - longShare) * 100)}% shorts, $${Math.round(supporting.cmcLiquidations.total24hUsd / 1_000_000)}M total) — avoid chasing extended moves.`
        );
      }
    }
  }
  if (
    supporting?.equityFundamentals?.week52PositionPct !== null &&
    supporting?.equityFundamentals?.week52PositionPct !== undefined
  ) {
    const pos = supporting.equityFundamentals.week52PositionPct;
    if (direction === "long" && pos >= 95) {
      warnings.add(
        `Trading near 52-week high (${pos}% of range) — breakout chasing risk; watch resistance rejection.`
      );
    } else if (direction === "short" && pos <= 5) {
      warnings.add(
        `Trading near 52-week low (${pos}% of range) — mean-reversion bounce risk.`
      );
    }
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
              detail: `${supporting.derivatives.exchanges?.length ? `${supporting.derivatives.exchanges.join(", ")} · ` : ""}Funding ${supporting.derivatives.fundingRatePercent ?? "—"}%${typeof supporting.derivatives.fundingSpreadPercent === "number" ? ` (spread ${supporting.derivatives.fundingSpreadPercent}%)` : ""} · Total OI ${supporting.derivatives.openInterestUsd ? `$${Math.round(supporting.derivatives.openInterestUsd / 1_000_000)}M` : "—"}${typeof supporting.derivatives.oiChange24hPercent === "number" ? ` (${supporting.derivatives.oiChange24hPercent >= 0 ? "+" : ""}${supporting.derivatives.oiChange24hPercent}% 24h)` : ""}${supporting.derivatives.oiPriceRegime ? ` · ${supporting.derivatives.oiPriceRegime.replace(/_/g, " ")}` : ""}`,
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
              detail: `${supporting.orderBook.exchanges?.length ? `${supporting.orderBook.exchanges.join(", ")} · ` : ""}${supporting.orderBook.smoothedBidRatioPercent ?? supporting.orderBook.bidRatioPercent}% bid depth (${supporting.orderBook.imbalance.replace("_", " ")}${supporting.orderBook.venueAgreement && supporting.orderBook.venueAgreement !== "single" ? `, ${supporting.orderBook.venueAgreement} consensus` : ""}${supporting.orderBook.spoofWallFiltered ? ", anti-spoof filtered" : ""})`,
              url: null,
              dataQuality: "measured" as const,
            },
          ]
        : []),
      ...(supporting?.cmcLiquidations?.total24hUsd &&
      supporting.cmcLiquidations.total24hUsd > 0
        ? [
            {
              name: "CoinMarketCap 24h Liquidations",
              category: "fundamentals" as const,
              detail: `Total $${Math.round(supporting.cmcLiquidations.total24hUsd / 1_000_000)}M (Longs $${Math.round((supporting.cmcLiquidations.long24hUsd ?? 0) / 1_000_000)}M / Shorts $${Math.round((supporting.cmcLiquidations.short24hUsd ?? 0) / 1_000_000)}M)`,
              url: null,
              dataQuality: "measured" as const,
            },
          ]
        : []),
      ...(supporting?.cmcTokenomics?.marketCapUsd &&
      supporting.cmcTokenomics.marketCapUsd > 0
        ? [
            {
              name: "CoinMarketCap Tokenomics",
              category: "fundamentals" as const,
              detail: `${supporting.cmcTokenomics.rank ? `Rank #${supporting.cmcTokenomics.rank} · ` : ""}Mkt Cap $${Math.round(supporting.cmcTokenomics.marketCapUsd / 1_000_000)}M${supporting.cmcTokenomics.volToMcapPct !== null ? ` · Vol/Mkt Cap ${supporting.cmcTokenomics.volToMcapPct}%` : ""}${supporting.cmcTokenomics.dilutionRisk ? ` · ${supporting.cmcTokenomics.dilutionRisk} dilution` : ""}`,
              url: null,
              dataQuality: "measured" as const,
            },
          ]
        : []),
      ...(supporting?.equityFundamentals &&
      (supporting.equityFundamentals.peRatio !== null ||
        supporting.equityFundamentals.week52PositionPct !== null ||
        supporting.equityFundamentals.sector)
        ? [
            {
              name: "Equity Fundamentals",
              category: "fundamentals" as const,
              detail: `${supporting.equityFundamentals.sector ? `${supporting.equityFundamentals.sector} · ` : ""}${supporting.equityFundamentals.peRatio !== null ? `P/E ${supporting.equityFundamentals.peRatio.toFixed(1)} · ` : ""}${supporting.equityFundamentals.eps !== null ? `EPS $${supporting.equityFundamentals.eps.toFixed(2)} · ` : ""}${supporting.equityFundamentals.week52PositionPct !== null ? `52W Range ${supporting.equityFundamentals.week52PositionPct}%` : ""}`.replace(/\s·\s$/, ""),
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
      orderBlocks: [...signals.smc.orderBlocks]
        .sort((a, b) => {
          if (a.mitigated !== b.mitigated) return a.mitigated ? 1 : -1;
          const distA = Math.abs((a.top + a.bottom) / 2 - entryPrice);
          const distB = Math.abs((b.top + b.bottom) / 2 - entryPrice);
          return distA - distB;
        })
        .slice(0, 4)
        .map((ob) => ({
          type: ob.type,
          top: ob.top,
          bottom: ob.bottom,
          time: ob.time,
          mitigated: ob.mitigated,
        })),
      fairValueGaps: [...signals.smc.fairValueGaps]
        .sort((a, b) => {
          if (a.filled !== b.filled) return a.filled ? 1 : -1;
          const distA = Math.abs((a.top + a.bottom) / 2 - entryPrice);
          const distB = Math.abs((b.top + b.bottom) / 2 - entryPrice);
          return distA - distB;
        })
        .slice(0, 4)
        .map((fvg) => ({
          type: fvg.type,
          top: fvg.top,
          bottom: fvg.bottom,
          time: fvg.time,
          filled: fvg.filled,
        })),
      supplyDemandZones: (signals.smc.supplyDemandZones ?? [])
        .filter((z) => !z.broken)
        .slice(0, 4)
        .map((z) => ({
          type: z.type,
          pattern: z.pattern,
          top: z.top,
          bottom: z.bottom,
          time: z.time,
          fresh: z.fresh,
          testCount: z.testCount,
          strength: z.strength,
        })),
      supportResistance: signals.smc.supportResistanceZones
        .slice(0, 4)
        .map((sr) => ({
          type: sr.type,
          price: sr.price,
          strength: sr.strength,
        })),
      fibonacci: signals.fibonacci
        ? {
            direction: signals.fibonacci.direction,
            swingHigh: signals.fibonacci.swingHigh.price,
            swingLow: signals.fibonacci.swingLow.price,
            level50:
              signals.fibonacci.retracements.find((r) => r.ratio === 0.5)
                ?.price ??
              (signals.fibonacci.swingHigh.price +
                signals.fibonacci.swingLow.price) /
                2,
            oteTop: signals.fibonacci.oteZone.top,
            oteBottom: signals.fibonacci.oteZone.bottom,
            inGoldenPocket: signals.fibonacci.goldenPocket.inGoldenPocket,
          }
        : null,
      structureEvent: signals.smc.lastEvent
        ? {
            type: signals.smc.lastEvent.type,
            bias: signals.smc.lastEvent.bias,
            level: signals.smc.lastEvent.level,
            time: signals.smc.lastEvent.time,
          }
        : null,
      liquidityPools: (signals.smc.liquidityPools ?? [])
        .slice(0, 4)
        .map((p) => ({
          label: p.label,
          side: p.side,
          price: p.price,
        })),
      liquiditySweep: (() => {
        const wantedSide = direction === "short" ? "buy_side" : "sell_side";
        const sw =
          signals.smc.liquiditySweeps.find((s) => s.side === wantedSide) ??
          signals.smc.liquiditySweeps[0] ??
          null;
        return sw
          ? {
              side: sw.side,
              level: sw.level,
              wickExtreme: sw.wickExtreme ?? sw.level,
              hasDisplacement: Boolean(sw.hasDisplacement),
            }
          : null;
      })(),
      dealingRange: signals.smc.dealingRange
        ? {
            high: signals.smc.dealingRange.high,
            low: signals.smc.dealingRange.low,
            equilibrium: signals.smc.dealingRange.equilibrium,
            zone: signals.smc.dealingRange.zone,
          }
        : null,
      chartPattern: (() => {
        const aligned =
          signals.patterns.find(
            (p) =>
              p.confidence >= 60 &&
              ((direction === "long" && p.bias === "bullish") ||
                (direction === "short" && p.bias === "bearish"))
          ) ?? null;
        return aligned
          ? {
              name: aligned.name,
              bias: aligned.bias,
              confidence: aligned.confidence,
            }
          : null;
      })(),
      regressionChannel: (() => {
        const slice = bars.slice(-60);
        if (slice.length < 15) return null;
        const n = slice.length;
        let sumX = 0, sumY = 0, sumXX = 0, sumXY = 0, sumYY = 0;
        for (let i = 0; i < n; i++) {
          const y = slice[i].close;
          sumX += i; sumY += y; sumXX += i * i; sumXY += i * y; sumYY += y * y;
        }
        const denom = n * sumXX - sumX * sumX;
        if (Math.abs(denom) < 1e-12) return null;
        const slope = (n * sumXY - sumX * sumY) / denom;
        const intercept = (sumY - slope * sumX) / n;
        let sqErr = 0;
        for (let i = 0; i < n; i++) {
          const err = slice[i].close - (intercept + slope * i);
          sqErr += err * err;
        }
        const stdDev = Math.sqrt(sqErr / n);
        const rDenom = Math.sqrt(Math.max(0, (n * sumXX - sumX * sumX) * (n * sumYY - sumY * sumY)));
        const r = rDenom > 1e-12 ? (n * sumXY - sumX * sumY) / rDenom : 0;
        if (Math.abs(r) < 0.62) return null;
        const midStart = intercept;
        const midEnd = intercept + slope * (n - 1);
        return {
          startTime: slice[0].time,
          endTime: slice[n - 1].time,
          midStart,
          midEnd,
          upperStart: midStart + stdDev * 2,
          upperEnd: midEnd + stdDev * 2,
          lowerStart: midStart - stdDev * 2,
          lowerEnd: midEnd - stdDev * 2,
          r: Math.round(r * 100) / 100,
        };
      })(),
      fibExtensions: (() => {
        const fib = signals.fibonacci;
        if (!fib) return null;
        const span = Math.abs(fib.swingHigh.price - fib.swingLow.price);
        if (span <= 0) return null;
        const ratios = [1.272, 1.618, 2.0];
        return ratios.map((ratio) => ({
          ratio,
          price:
            direction === "short"
              ? Math.max(0.000001, fib.swingHigh.price - span * ratio)
              : fib.swingLow.price + span * ratio,
        }));
      })(),
      pivots: signals.indicators.pivots
        ? {
            p: signals.indicators.pivots.p,
            r1: signals.indicators.pivots.r1,
            s1: signals.indicators.pivots.s1,
          }
        : null,
      vpvrPoc: signals.indicators.vpvrPoc ?? null,
      supertrend:
        signals.indicators.extended?.supertrend.value !== null &&
        signals.indicators.extended?.supertrend.value !== undefined &&
        signals.indicators.extended.supertrend.direction !== "neutral"
          ? {
              value: signals.indicators.extended.supertrend.value,
              direction: signals.indicators.extended.supertrend.direction,
            }
          : null,
      parabolicSar:
        signals.indicators.extended?.parabolicSar.value !== null &&
        signals.indicators.extended?.parabolicSar.value !== undefined &&
        signals.indicators.extended.parabolicSar.direction !== "neutral"
          ? {
              value: signals.indicators.extended.parabolicSar.value,
              direction: signals.indicators.extended.parabolicSar.direction,
            }
          : null,
      swingWave: (() => {
        const slice = bars.slice(-50);
        if (slice.length < 18) return null;
        const pivots: Array<{ time: number; price: number; type: "H" | "L" }> = [];
        for (let i = 2; i < slice.length - 2; i++) {
          const b = slice[i];
          const isH = b.high >= slice[i - 1].high && b.high >= slice[i - 2].high && b.high > slice[i + 1].high && b.high > slice[i + 2].high;
          const isL = b.low <= slice[i - 1].low && b.low <= slice[i - 2].low && b.low < slice[i + 1].low && b.low < slice[i + 2].low;
          if (isH && (!pivots.length || pivots[pivots.length - 1].type !== "H")) {
            pivots.push({ time: b.time, price: b.high, type: "H" });
          } else if (isL && (!pivots.length || pivots[pivots.length - 1].type !== "L")) {
            pivots.push({ time: b.time, price: b.low, type: "L" });
          }
        }
        const tail = pivots.slice(-4);
        if (tail.length < 3) return null;
        const labels = tail.length === 4 ? ["0", "1", "2", "3"] : ["A", "B", "C"];
        return tail.map((pt, idx) => ({ time: pt.time, price: pt.price, label: labels[idx] }));
      })(),
      activeIndicatorsUsed: (() => {
        const list: string[] = [];
        const ext = signals.indicators.extended;
        if (signals.indicators.ema.cross !== "none") list.push(signals.indicators.ema.cross === "golden_cross" ? "Golden Cross" : "Death Cross");
        if (signals.indicators.oscillators.rsi14 !== null) list.push(`RSI ${signals.indicators.oscillators.rsi14}`);
        if (signals.indicators.oscillators.macd.crossover !== "none") list.push(`MACD ${signals.indicators.oscillators.macd.crossover}`);
        if (signals.indicators.ichimoku.bias !== "neutral") list.push(`Ichimoku ${signals.indicators.ichimoku.bias}`);
        if (signals.indicators.vpvrPoc !== null) list.push("VPVR POC");
        if (signals.indicators.vwap !== null) list.push("VWAP");
        if (signals.indicators.pivots) list.push("Pivot Points");
        if (ext) {
          if (ext.supertrend.direction !== "neutral") list.push(`Supertrend ${ext.supertrend.direction}`);
          if (ext.parabolicSar.direction !== "neutral") list.push(`SAR ${ext.parabolicSar.direction}`);
          if (ext.donchian.breakout !== "none") list.push(`Donchian ${ext.donchian.breakout}`);
          if (ext.mfi14 !== null) list.push(`MFI ${Math.round(ext.mfi14)}`);
          if (ext.cmf20 !== null) list.push(`CMF ${ext.cmf20 >= 0 ? "+" : ""}${ext.cmf20.toFixed(2)}`);
          if (ext.stochRsiK !== null) list.push(`StochRSI ${Math.round(ext.stochRsiK)}`);
          if (ext.adLineTrend !== "flat") list.push(`A/D ${ext.adLineTrend}`);
          if (ext.tsi !== null) list.push(`TSI ${Math.round(ext.tsi)}`);
        }
        return list;
      })(),
      playbook:
        direction === "long"
          ? signals.tradeFraming.long.executionPlan.entryConfirmation?.setupStyle
          : direction === "short"
            ? signals.tradeFraming.short.executionPlan.entryConfirmation?.setupStyle
            : undefined,
      selectedIndicators:
        direction === "long"
          ? signals.tradeFraming.long.executionPlan.entryConfirmation?.selectedIndicators
          : direction === "short"
            ? signals.tradeFraming.short.executionPlan.entryConfirmation?.selectedIndicators
            : undefined,
      selectedDrawingTools:
        direction === "long"
          ? signals.tradeFraming.long.executionPlan.entryConfirmation?.selectedDrawingTools
          : direction === "short"
            ? signals.tradeFraming.short.executionPlan.entryConfirmation?.selectedDrawingTools
            : undefined,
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

