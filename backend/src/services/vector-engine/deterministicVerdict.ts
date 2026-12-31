import type { MarketCategory, Timeframe } from "../../schemas/market";
import type { NewsArticleDto } from "../news";
import type {
  MultiTimeframeAlignmentReport,
  TechnicalSignalsReport,
} from "../trend-follower";
import { buildLiquidationHeatmap, type SupportingMarketDataDto } from "../supporting";
import {
  calibrateConfidence,
  DEFAULT_ENGINE_WEIGHTS,
  evaluateHistoricalExpectancyGate,
  type CalibrationOutcomeSample,
} from "../flame-guard/calibration";
import {
  analyzeMacroFundamentals,
  type MacroFundamentalReport,
} from "./macroFundamentals";
import {
  buildBtcLeaderContext,
  evaluateBtcLeaderGate,
  evaluateCrossAssetCorrelation,
  evaluateHtfBiasGate,
  evaluateMacroEventBlackout,
  evaluateTradingSessionContext,
  type BtcLeaderContext,
  type HtfBiasGateResult,
} from "./traderContext";
import type { DeterministicVerdict, TraderContextDto } from "./types";

export { analyzeMacroFundamentals, type MacroFundamentalReport };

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

  // Institutional Supply & Demand Zone confluence (fresh DBR/RBR demand or RBD/DBD supply)
  const atrForSd =
    signals.indicators.volatility.atr14 ?? signals.indicators.lastPrice * 0.015;
  const lastPx = signals.indicators.lastPrice;
  const activeSd = (signals.smc.supplyDemandZones ?? []).filter((z) => !z.broken);
  const nearFreshDemand = activeSd.find(
    (z) =>
      z.type === "demand" &&
      lastPx >= z.bottom &&
      lastPx <= z.top + atrForSd * 0.75
  );
  const nearFreshSupply = activeSd.find(
    (z) =>
      z.type === "supply" &&
      lastPx <= z.top &&
      lastPx >= z.bottom - atrForSd * 0.75
  );
  if (nearFreshDemand) smcScore += nearFreshDemand.fresh ? 12 : 7;
  if (nearFreshSupply) smcScore -= nearFreshSupply.fresh ? 12 : 7;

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
    const ob = supporting.orderBook;
    const totalBookUsd =
      (ob.bidVolumeUsd ?? 0) + (ob.askVolumeUsd ?? 0);
    const depthScale =
      totalBookUsd < 50_000 ? 0.35 : totalBookUsd < 250_000 ? 0.65 : 1.0;
    const tfScale =
      signals.timeframe === "4h" ||
      signals.timeframe === "1d" ||
      signals.timeframe === "1w"
        ? 0.5
        : 1.0;
    const obVenues = ob.venueCount ?? 1;
    const agreementScale =
      ob.venueAgreement === "strong" && obVenues >= 3
        ? 1.15
        : ob.venueAgreement === "strong" && obVenues === 2
          ? 1.0
          : 0.55;
    const baseBoost = ob.spoofWallFiltered ? 18 : 24;
    const obBoost = Math.max(
      4,
      Math.round(baseBoost * depthScale * tfScale * agreementScale)
    );
    if (ob.imbalance === "buy_pressure") {
      hasFlow = true;
      flowScore += obBoost;
    } else if (ob.imbalance === "sell_pressure") {
      hasFlow = true;
      flowScore -= obBoost;
    }
  }
  if (supporting?.derivatives) {
    const deriv = supporting.derivatives;
    const derivVenues = deriv.venueCount ?? 1;
    const derivScale = derivVenues >= 3 ? 1.1 : derivVenues === 2 ? 1.0 : 0.75;
    if (deriv.oiPriceRegime === "new_longs_entering") {
      hasFlow = true;
      flowScore += Math.round(24 * derivScale);
    } else if (deriv.oiPriceRegime === "new_shorts_building") {
      hasFlow = true;
      flowScore -= Math.round(24 * derivScale);
    } else if (deriv.oiPriceRegime === "short_covering_squeeze") {
      hasFlow = true;
      flowScore += Math.round(12 * derivScale);
    } else if (deriv.oiPriceRegime === "long_liquidation_flush") {
      hasFlow = true;
      flowScore -= Math.round(12 * derivScale);
    }

    if (deriv.fundingExtreme === "crowded_longs_squeeze_risk") {
      hasFlow = true;
      flowScore -= Math.round(18 * derivScale);
    } else if (deriv.fundingExtreme === "crowded_shorts_squeeze_fuel") {
      hasFlow = true;
      flowScore += Math.round(18 * derivScale);
    } else if (deriv.fundingBias === "longs_paying") {
      hasFlow = true;
      flowScore -= Math.round(8 * derivScale);
    } else if (deriv.fundingBias === "shorts_paying") {
      hasFlow = true;
      flowScore += Math.round(8 * derivScale);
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
  if (supporting?.cmcLiquidations) {
    const longV = supporting.cmcLiquidations.long24hUsd ?? 0;
    const shortV = supporting.cmcLiquidations.short24hUsd ?? 0;
    const sum = longV + shortV;
    if (sum >= 5_000_000) {
      const shortShare = shortV / sum;
      if (shortShare >= 0.65) {
        hasFlow = true;
        flowScore += 10;
      } else if (shortShare <= 0.35) {
        hasFlow = true;
        flowScore -= 10;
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

  // Liquidation Cluster Trap Filter: penalize entries launching directly into a heavy opposing liquidation wall
  let liquidationScoreAdj = 0;
  let liquidationTrapWarning: string | null = null;
  if (supporting?.derivatives?.openInterestUsd && signals.indicators.lastPrice > 0) {
    const atr = signals.indicators.volatility.atr14 ?? signals.indicators.lastPrice * 0.015;
    const heatmap = buildLiquidationHeatmap(
      signals.symbol,
      signals.indicators.lastPrice,
      supporting.derivatives.openInterestUsd,
      supporting.derivatives.fundingRatePercent
    );
    const nearbyWall = heatmap.clusters.find((cl) => {
      if (cl.intensity < 75) return false;
      const dist = cl.price - signals.indicators.lastPrice;
      if (tentativeDir === "long") {
        return cl.side === "short_liquidations" && dist > 0 && dist <= atr * 0.65;
      }
      return cl.side === "long_liquidations" && dist < 0 && Math.abs(dist) <= atr * 0.65;
    });
    if (nearbyWall) {
      liquidationScoreAdj = tentativeDir === "long" ? -5 : 5;
      liquidationTrapWarning = `Heavy liquidation cluster (${nearbyWall.leverage} · intensity ${nearbyWall.intensity}/100) sits right near $${nearbyWall.price} — wait for clean break or rejection before entering.`;
    }
  }

  const compositeScore = Math.max(
    -100,
    Math.min(
      100,
      Math.round(rawComposite + crossAsset.scoreAdjustment * 0.35 + liquidationScoreAdj)
    )
  );

  // Phase C: Session Kill-Zone, Event Blackout & Self-Calibrating Expectancy Gate
  const volumeRatio = signals.indicators.rating.volumeRatio;
  const sessionCtx = evaluateTradingSessionContext(
    signals.market,
    signals.timeframe,
    volumeRatio,
    refTimeMs
  );
  const eventGate = evaluateMacroEventBlackout(news, refTimeMs);
  const expectancyGate = evaluateHistoricalExpectancyGate(historicalSamples, {
    timeframe: signals.timeframe,
    regime: signals.indicators.regime.regime,
  });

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
    Math.min(
      48,
      baseThreshold +
        eventGate.convictionThresholdDelta +
        sessionDelta +
        expectancyGate.convictionThresholdDelta
    )
  );

  const volumeTooThin = volumeRatio < w.minVolumeRatio;
  const isSqueeze = signals.indicators.regime.squeeze;
  const emaStretch = signals.indicators.rating.ema20StretchAtr ?? null;
  const rsi14 = signals.indicators.oscillators.rsi14;
  const stochRsiK = signals.indicators.extended?.stochRsiK ?? null;
  const bb = signals.indicators.volatility.bollinger;
  const atrForGuard = signals.indicators.volatility.atr14 ?? lastPx * 0.015;
  const regime = signals.indicators.regime.regime;
  const dr = signals.smc.dealingRange ?? null;
  const exhaustionBase = signals.exhaustionBase ?? null;
  const isFreshSqueezeBreakoutLong =
    signals.tradeFraming.long.executionPlan.entryConfirmation?.setupStyle ===
    "squeeze_breakout";
  const isFreshSqueezeBreakoutShort =
    signals.tradeFraming.short.executionPlan.entryConfirmation?.setupStyle ===
    "squeeze_breakout";

  if (eventGate.hasCriticalAssetHazard) {
    noTradeReason = `Active asset security or exchange halt hazard detected (${eventGate.detectedEvents.join(", ")}) — standing aside until resolved.`;
  } else if (volumeTooThin && Math.abs(compositeScore) < CONVICTION_THRESHOLD + 12) {
    noTradeReason = `Low volume / thin liquidity (${volumeRatio}x average) — waiting for confirmed volume participation before taking a trade.`;
  } else if (isSqueeze && Math.abs(compositeScore) < CONVICTION_THRESHOLD + 10) {
    noTradeReason = `Volatility squeeze active (coiled range) — direction is not yet confirmed. Waiting for a clean breakout close.`;
  } else if (compositeScore >= CONVICTION_THRESHOLD) {
    const longExtremeClimax =
      (emaStretch !== null && emaStretch >= 2.65) ||
      (emaStretch !== null && emaStretch >= 2.15 && (rsi14 === null || rsi14 >= 66));
    const longOverextendedTrend =
      regime === "trending_up" &&
      (longExtremeClimax ||
        (!isFreshSqueezeBreakoutLong &&
          ((emaStretch !== null && emaStretch >= 1.65 && (rsi14 === null || rsi14 >= 62)) ||
            (rsi14 !== null && rsi14 >= 74 && emaStretch !== null && emaStretch >= 1.35) ||
            (stochRsiK !== null &&
              stochRsiK >= 88 &&
              emaStretch !== null &&
              emaStretch >= 1.35) ||
            (bb.upper !== null &&
              lastPx >= bb.upper - atrForGuard * 0.15 &&
              rsi14 !== null &&
              rsi14 >= 65 &&
              emaStretch !== null &&
              emaStretch >= 1.3 &&
              dr !== null &&
              dr.positionPct >= 80))));
    const longOverextendedRange =
      regime !== "trending_up" &&
      ((emaStretch !== null && emaStretch > 1.45) ||
        (rsi14 !== null && rsi14 > 70));
    const overextendedLong = longOverextendedTrend || longOverextendedRange;
    const poorLongLocation =
      dr !== null &&
      ((regime !== "trending_up" &&
        (dr.positionPct >= 72 ||
          (regime === "ranging" &&
            dr.positionPct >= 40 &&
            dr.positionPct <= 60))) ||
        (regime === "trending_up" &&
          !isFreshSqueezeBreakoutLong &&
          dr.positionPct >= 86 &&
          emaStretch !== null &&
          emaStretch >= 1.45));

    if (exhaustionBase?.kind === "buyer_exhaustion_ceiling") {
      noTradeReason = exhaustionBase.reason;
    } else if (overextendedLong) {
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
    const shortExtremeClimax =
      (emaStretch !== null && emaStretch <= -2.65) ||
      (emaStretch !== null && emaStretch <= -2.15 && (rsi14 === null || rsi14 <= 34));
    const shortOverextendedTrend =
      regime === "trending_down" &&
      (shortExtremeClimax ||
        (!isFreshSqueezeBreakoutShort &&
          ((emaStretch !== null && emaStretch <= -1.65 && (rsi14 === null || rsi14 <= 38)) ||
            (rsi14 !== null && rsi14 <= 26 && emaStretch !== null && emaStretch <= -1.35) ||
            (stochRsiK !== null &&
              stochRsiK <= 12 &&
              emaStretch !== null &&
              emaStretch <= -1.35) ||
            (bb.lower !== null &&
              lastPx <= bb.lower + atrForGuard * 0.15 &&
              rsi14 !== null &&
              rsi14 <= 35 &&
              emaStretch !== null &&
              emaStretch <= -1.3 &&
              dr !== null &&
              dr.positionPct <= 20))));
    const shortOverextendedRange =
      regime !== "trending_down" &&
      ((emaStretch !== null && emaStretch < -1.45) ||
        (rsi14 !== null && rsi14 < 30));
    const overextendedShort = shortOverextendedTrend || shortOverextendedRange;
    const poorShortLocation =
      dr !== null &&
      ((regime !== "trending_down" &&
        (dr.positionPct <= 28 ||
          (regime === "ranging" &&
            dr.positionPct >= 40 &&
            dr.positionPct <= 60))) ||
        (regime === "trending_down" &&
          !isFreshSqueezeBreakoutShort &&
          dr.positionPct <= 14 &&
          emaStretch !== null &&
          emaStretch <= -1.45));

    if (exhaustionBase?.kind === "seller_absorption_floor") {
      noTradeReason = exhaustionBase.reason;
    } else if (overextendedShort) {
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

  // Order-Book vs. Direction & Contrarian Extreme Sentiment Conflict Guard
  const ob = supporting?.orderBook ?? null;
  const fgValue = supporting?.fearGreed?.value ?? null;
  const totalBookUsd =
    (ob?.bidVolumeUsd ?? 0) + (ob?.askVolumeUsd ?? 0);
  const bidPct = ob?.smoothedBidRatioPercent ?? ob?.bidRatioPercent ?? 50;
  const shortOpposed =
    direction === "short" &&
    ob?.imbalance === "buy_pressure" &&
    (totalBookUsd >= 50_000 || bidPct >= 65);
  const longOpposed =
    direction === "long" &&
    ob?.imbalance === "sell_pressure" &&
    (totalBookUsd >= 50_000 || 100 - bidPct >= 65);
  const hasOrderBookConflict = shortOpposed || longOpposed;
  const shortExtremeFearConflict =
    direction === "short" &&
    fgValue !== null &&
    fgValue <= 20 &&
    ob?.imbalance === "buy_pressure";
  const longExtremeGreedConflict =
    direction === "long" &&
    fgValue !== null &&
    fgValue >= 80 &&
    ob?.imbalance === "sell_pressure";
  const hasSentimentOrderFlowConflict =
    shortExtremeFearConflict || longExtremeGreedConflict;

  let orderFlowPenalty = 0;
  if (hasOrderBookConflict) {
    orderFlowPenalty +=
      totalBookUsd >= 250_000 ? 8 : totalBookUsd >= 50_000 ? 6 : 5;
  }
  if (hasSentimentOrderFlowConflict) {
    orderFlowPenalty += 4;
  }

  const fundingSpread = supporting?.derivatives?.fundingSpreadPercent ?? null;
  const hasFundingDivergence =
    typeof fundingSpread === "number" && fundingSpread >= 0.03;
  if (hasFundingDivergence) {
    orderFlowPenalty += 4;
  }

  let tokenomicsPenalty = 0;
  const isSwingOrHigherTf =
    signals.timeframe === "4h" ||
    signals.timeframe === "1d" ||
    signals.timeframe === "1w" ||
    signals.timeframe === "1M" ||
    signals.timeframe === "3M" ||
    signals.timeframe === "6M" ||
    signals.timeframe === "12M";
  if (
    isSwingOrHigherTf &&
    direction === "long" &&
    supporting?.cmcTokenomics?.dilutionRisk === "high"
  ) {
    tokenomicsPenalty += 3;
  }
  if (
    supporting?.cmcTokenomics?.volToMcapPct !== null &&
    supporting?.cmcTokenomics?.volToMcapPct !== undefined &&
    supporting.cmcTokenomics.volToMcapPct < 0.8
  ) {
    tokenomicsPenalty += 3;
  }

  let orderFlowConflictWarning: string | null = null;
  if (hasSentimentOrderFlowConflict && ob) {
    const sideLabel = direction === "short" ? "bids" : "asks";
    const pctLabel =
      direction === "short" ? Math.round(bidPct) : Math.round(100 - bidPct);
    const sideUsd =
      direction === "short" ? ob.bidVolumeUsd ?? 0 : ob.askVolumeUsd ?? 0;
    const usdK = Math.round(sideUsd / 1000);
    const sentimentLabel =
      direction === "short"
        ? `Extreme Fear (${fgValue}/100)`
        : `Extreme Greed (${fgValue}/100)`;
    orderFlowConflictWarning = `Order-flow & contrarian sentiment conflict: live ${sideLabel} (${pctLabel}% · $${usdK}K on ${ob.exchange}) oppose the ${direction} setup during ${sentimentLabel}. High squeeze/absorption risk — wait for ${direction === "short" ? "bid wall absorption and breakdown close" : "ask wall absorption and breakout close"} before entering.`;
  } else if (hasOrderBookConflict && ob) {
    const sideLabel = direction === "short" ? "bids" : "asks";
    const pctLabel =
      direction === "short" ? Math.round(bidPct) : Math.round(100 - bidPct);
    const sideUsd =
      direction === "short" ? ob.bidVolumeUsd ?? 0 : ob.askVolumeUsd ?? 0;
    const usdK = Math.round(sideUsd / 1000);
    orderFlowConflictWarning = `Order-book conflict: live ${sideLabel} (${pctLabel}% · $${usdK}K on ${ob.exchange}) oppose the ${direction} setup — wait for ${direction === "short" ? "bid wall absorption / breakdown close" : "ask wall absorption / breakout close"} before entering.`;
  }
  if (hasFundingDivergence) {
    const divMsg = `Cross-exchange funding divergence (${fundingSpread}% spread across ${supporting?.derivatives?.venueCount ?? 2} venues) — elevated perp basis and venue squeeze risk.`;
    orderFlowConflictWarning = orderFlowConflictWarning
      ? `${orderFlowConflictWarning} ${divMsg}`
      : divMsg;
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
    confidencePenalty:
      (htfGate?.confidencePenalty ?? 0) + orderFlowPenalty + tokenomicsPenalty,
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
    liquidationTrapWarning,
    expectancyWarning: expectancyGate.warning,
    orderFlowConflictWarning,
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
