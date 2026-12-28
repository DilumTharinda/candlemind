import { afterEach, describe, expect, it, vi } from "vitest";

import { runHistoricalBacktest } from "../src/services/watcher/backtest";
import {
  callGeminiStructuredPrediction,
  extractGeminiResponseText,
  parseJsonObjectLenient,
} from "../src/services/vector-engine/gemini";
import {
  fetchSupportedSymbolsWithTickers,
  normalizeCryptoExchangeId,
} from "../src/services/exchange/marketData";
import {
  getUserPreferencesWithStats,
  purgeOldNewsData,
  updateUserPreferencesRecord,
  UserPreferencesUpdateSchema,
} from "../src/services/users/preferences";
import {
  assessModelHealth,
  calibrateConfidence,
  computePositionSizingPlan,
} from "../src/services/flame-guard/calibration";
import { evaluateCandlesAgainstPrediction } from "../src/services/watcher";
import {
  applyAsymmetricAiRiskReview,
  applyRiskRewardGateAndAssemble,
  computeDeterministicVerdict,
} from "../src/services/vector-engine";
import {
  applyCorrelationDiversification,
  computeSetupQuality,
  estimateCandidateExpectancyR,
  type ScreenerCandidateDto,
} from "../src/services/candle-radar";
import {
  computeReturnCorrelation,
  evaluateBtcLeaderGate,
  evaluateCrossAssetCorrelation,
  evaluateHtfBiasGate,
  evaluateMacroEventBlackout,
  evaluateTradingSessionContext,
} from "../src/services/vector-engine/traderContext";
import type { OhlcvBar } from "../src/services/indicators";
import { analyzeTechnicalSignals } from "../src/services/trend-follower";
import {
  classifyFundingExtreme,
  classifyOiPriceRegime,
} from "../src/services/supporting";

function makeTrendBars(count = 220, drift = 42, startPrice = 40000): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = startPrice;
  const startSec = 1797000000 - count * 3600;
  for (let i = 0; i < count; i++) {
    const open = price;
    const wave = Math.sin(i / 5) * 140;
    const close = price + drift + wave * 0.14;
    const high = Math.max(open, close) + 125;
    const low = Math.min(open, close) - 115;
    bars.push({
      time: startSec + i * 3600,
      open,
      high,
      low,
      close,
      volume: 1100 + (i % 6) * 200,
    });
    price = close;
  }
  return bars;
}

describe("Institutional Accuracy Engine v3 (Phases A–G)", () => {
  it("Phase A: models round-trip cost drag, setup archetypes, and 60/40 walk-forward validation", () => {
    // Realistic swing uptrend with impulses & pullbacks (Higher Highs + Higher Lows)
    const swingBars: OhlcvBar[] = [];
    let p = 38000;
    const t0 = 1797000000 - 240 * 3600;
    for (let i = 0; i < 240; i++) {
      const cycle = Math.sin(i / 3.5) * 420;
      const open = p;
      const close = p + 65 + cycle;
      const high = Math.max(open, close) + 190;
      const low = Math.min(open, close) - 170;
      swingBars.push({
        time: t0 + i * 3600,
        open,
        high,
        low,
        close,
        volume: 1400 + (i % 5) * 350,
      });
      p = close;
    }

    const report = runHistoricalBacktest({
      symbol: "BTC/USDT",
      market: "futures",
      timeframe: "1h",
      bars: swingBars,
      minRiskReward: 1.5,
      stepSize: 3,
    });

    expect(report.overall.trades).toBeGreaterThan(0);
    expect(report.costAssumptions.enabled).toBe(true);
    expect(report.costAssumptions.avgCostDragR).toBeGreaterThan(0);
    expect(report.overall.grossExpectancyR).toBeGreaterThanOrEqual(
      report.overall.expectancyR
    );
    expect(report.walkForward.splitRatio).toBe(
      "60% In-Sample / 40% Out-of-Sample"
    );
    expect(
      report.walkForward.inSample.trades + report.walkForward.outOfSample.trades
    ).toBe(report.overall.trades);
    expect(Array.isArray(report.bySetupType)).toBe(true);
  });

  it("Phase B: detects SMC liquidity pools, dealing range, OTE zone, and partial TP1 execution plan", () => {
    const bars = makeTrendBars(180, 48);
    const signals = analyzeTechnicalSignals("ETH/USDT", "spot", "1h", bars);

    expect(signals.smc.dealingRange).not.toBeNull();
    expect(["discount", "premium", "equilibrium"]).toContain(
      signals.smc.dealingRange?.zone
    );
    expect(Array.isArray(signals.smc.liquidityPools)).toBe(true);
    expect((signals.smc.liquidityPools ?? []).length).toBeGreaterThan(0);

    if (signals.fibonacci) {
      expect(signals.fibonacci.oteZone.top).toBeGreaterThanOrEqual(
        signals.fibonacci.oteZone.bottom
      );
    }

    const plan = signals.tradeFraming.long.executionPlan;
    expect(plan.tp1AllocationPercent).toBe(50);
    expect(plan.tp2AllocationPercent).toBe(50);
    expect(plan.moveStopToBreakEvenAtTp1).toBe(true);
    expect(plan.entryTrigger.length).toBeGreaterThan(10);
    expect(plan.entryConfirmation).toBeDefined();
    expect(["support_retest", "break_and_retest", "trendline_break"]).toContain(
      plan.entryConfirmation?.setupStyle
    );
    expect(plan.entryConfirmation?.confirmationPrice).toBeGreaterThan(
      signals.tradeFraming.long.stopLoss
    );
    expect(plan.entryConfirmation?.checklist).toHaveLength(5);

    const shortPlan = signals.tradeFraming.short.executionPlan;
    expect(shortPlan.entryConfirmation).toBeDefined();
    expect(shortPlan.entryConfirmation?.confirmationPrice).toBeLessThan(
      signals.tradeFraming.short.stopLoss
    );
    expect(shortPlan.entryConfirmation?.checklist).toHaveLength(5);
  });

  it("Phase C: enforces 1W/1D HTF gate (with sweep exception), session kill-zones, event blackout & correlation", () => {
    const bars = makeTrendBars(160, 45);
    const signals = analyzeTechnicalSignals("SOL/USDT", "spot", "1h", bars);

    const bearishHtf = {
      symbol: "SOL/USDT",
      market: "spot" as const,
      analyzedAt: new Date().toISOString(),
      overallBias: "bearish" as const,
      confluenceScore: 80,
      timeframes: [
        { timeframe: "1h" as const, rating: "buy" as const, score: 42, bias: "bullish" as const, rsi14: 60, marketStructure: "bullish" as const },
        { timeframe: "4h" as const, rating: "sell" as const, score: -38, bias: "bearish" as const, rsi14: 41, marketStructure: "bearish" as const },
        { timeframe: "1d" as const, rating: "strong_sell" as const, score: -62, bias: "bearish" as const, rsi14: 35, marketStructure: "bearish" as const },
        { timeframe: "1w" as const, rating: "sell" as const, score: -45, bias: "bearish" as const, rsi14: 39, marketStructure: "bearish" as const },
      ],
    };

    // Without a displaced sell-side liquidity sweep, counter-HTF long is blocked
    const signalsNoSweep = {
      ...signals,
      smc: {
        ...signals.smc,
        liquiditySweeps: [],
        dealingRange: { high: 200, low: 100, equilibrium: 150, positionPct: 80, zone: "premium" as const },
      },
    };
    const blocked = evaluateHtfBiasGate({
      proposedDirection: "long",
      timeframe: "1h",
      signals: signalsNoSweep,
      mtf: bearishHtf,
    });
    expect(blocked.allowed).toBe(false);
    expect(blocked.htfBias).toBe("bearish");

    // With a confirmed displaced sell-side liquidity sweep, counter-HTF reversal is allowed with penalty
    const signalsWithSweep = {
      ...signalsNoSweep,
      smc: {
        ...signalsNoSweep.smc,
        liquiditySweeps: [
          {
            index: 158,
            time: bars[158].time,
            side: "sell_side" as const,
            level: bars[150].low,
            closePrice: bars[158].close,
            wickExtreme: bars[158].low,
            hasDisplacement: true,
            description: "Sell-side liquidity sweep with bullish displacement",
          },
        ],
      },
    };
    const allowedSweep = evaluateHtfBiasGate({
      proposedDirection: "long",
      timeframe: "1h",
      signals: signalsWithSweep,
      mtf: bearishHtf,
    });
    expect(allowedSweep.allowed).toBe(true);
    expect(allowedSweep.isCounterTrendReversal).toBe(true);
    expect(allowedSweep.confidencePenalty).toBeGreaterThan(0);

    // Session Kill-Zone (Wednesday 13:30 UTC = NY Overlap Kill-Zone)
    const wedNyOverlapMs = Date.UTC(2026, 11, 23, 13, 30, 0);
    const nySession = evaluateTradingSessionContext("spot", "1h", 1.2, wedNyOverlapMs);
    expect(nySession.session).toBe("ny_overlap_killzone");
    expect(nySession.liquidityQuality).toBe("prime_killzone");

    // Imminent FOMC / CPI Event Blackout
    const blackout = evaluateMacroEventBlackout(
      [
        {
          id: "ev1",
          source: "rss",
          publisher: "Reuters",
          title: "Markets cautious ahead of CPI report due and FOMC today",
          summary: "Traders brace for inflation volatility.",
          url: "https://example.com/cpi",
          image_url: null,
          published_at: new Date(wedNyOverlapMs - 3600_000).toISOString(),
          sentiment_score: -0.1,
          sentiment_label: "neutral",
          related_symbols: ["BTC"],
          is_listing_event: false,
          listing_type: null,
        },
      ],
      wedNyOverlapMs
    );
    expect(blackout.status).toBe("blackout_guard");
    expect(blackout.convictionThresholdDelta).toBeGreaterThanOrEqual(8);

    // Cross-Asset DXY surge + S&P dump creates severe headwind for longs
    const cross = evaluateCrossAssetCorrelation({
      market: "spot",
      symbol: "BTC/USDT",
      proposedDirection: "long",
      supporting: {
        symbol: "BTC/USDT",
        updatedAt: new Date().toISOString(),
        orderBook: null,
        derivatives: null,
        fearGreed: null,
        macro: {
          btcDominance: 54,
          ethDominance: 17,
          totalMarketCapUsd: 2_500_000_000_000,
          marketCapChange24h: -2.5,
          dxy: { price: 106.8, changePercent: 0.75 },
          sp500: { price: 5800, changePercent: -1.35 },
          oil: null,
          onChainBtc: { source: "mempool", mempoolTxCount: null, fastestFeeSatVb: null, blockHeight: null },
        },
      },
    });
    expect(cross.alignment).toBe("severe_headwind");
    expect(cross.scoreAdjustment).toBeLessThan(0);

    // Pearson return correlation
    const sameCorr = computeReturnCorrelation(bars, bars, 30);
    expect(sameCorr).toBe(1);
  });

  it("Phase D: classifies OI + price positioning regimes and contrarian funding extremes", () => {
    expect(classifyOiPriceRegime(4.2, 2.1)).toBe("new_longs_entering");
    expect(classifyOiPriceRegime(3.8, -1.9)).toBe("new_shorts_building");
    expect(classifyOiPriceRegime(-3.1, 1.8)).toBe("short_covering_squeeze");
    expect(classifyOiPriceRegime(-4.5, -2.4)).toBe("long_liquidation_flush");

    expect(classifyFundingExtreme(0.055)).toBe("crowded_longs_squeeze_risk");
    expect(classifyFundingExtreme(-0.04)).toBe("crowded_shorts_squeeze_fuel");
    expect(classifyFundingExtreme(0.008)).toBe("normal");
  });

  it("Phase E: enforces asymmetric AI Risk Reviewer (never raises confidence, can downgrade or veto)", () => {
    const bars = makeTrendBars(140, 55);
    const signals = analyzeTechnicalSignals("BTC/USDT", "spot", "1h", bars);

    const base = applyRiskRewardGateAndAssemble({
      id: "p-asym",
      symbol: "BTC/USDT",
      market: "spot",
      timeframe: "1h",
      minRiskReward: 1.5,
      modelUsed: "gemini-3.5-flash-lite",
      verdict: {
        direction: "long",
        confidence: 66,
        headline: "Bullish trend setup",
        explanation: "Confirmed bullish market structure with aligned momentum.",
        no_trade_reason: null,
        key_factors: { bullish: ["Uptrend"], bearish: [] },
        risk_warnings: [],
      },
      signals,
      mtf: null,
      supporting: null,
    });

    // 1. Even if LLM attempts to boost confidence (+15), code clamps delta strictly to 0
    const attemptedBoost = applyAsymmetricAiRiskReview(base, {
      decision: "approve",
      confidence_adjustment: 15,
      event_flags: [],
      priced_in_assessment: "unpriced_catalyst",
      rationale: "Strong ETF inflows",
    });
    expect(attemptedBoost.confidence).toBe(base.confidence);
    expect(attemptedBoost.ai_risk_review?.applied_confidence_delta).toBe(0);

    // 2. Downgrade reduces confidence without altering structural prices
    const downgraded = applyAsymmetricAiRiskReview(base, {
      decision: "downgrade",
      confidence_adjustment: -8,
      event_flags: ["Extended pre-announcement rally"],
      priced_in_assessment: "largely_priced_in",
      rationale: "Catalyst appears largely priced in after 5-bar expansion.",
    });
    expect(downgraded.direction).toBe("long");
    expect(downgraded.confidence).toBe(base.confidence - 8);
    expect(downgraded.entry_price).toBe(base.entry_price);
    expect(downgraded.stop_loss).toBe(base.stop_loss);

    // 3. Veto flips active trade to no_trade and clears execution levels
    const vetoed = applyAsymmetricAiRiskReview(base, {
      decision: "veto",
      confidence_adjustment: -20,
      event_flags: ["Active exchange exploit headline"],
      priced_in_assessment: "unpriced_catalyst",
      rationale: "Breaking exchange security exploit creates binary downside risk.",
    });
    expect(vetoed.direction).toBe("no_trade");
    expect(vetoed.stop_loss).toBeNull();
    expect(vetoed.targets).toHaveLength(0);
    expect(vetoed.risk_management).toBeNull();
    expect(vetoed.ai_risk_review?.veto_applied).toBe(true);
    expect(vetoed.no_trade_reason).toContain("Vetoed by AI Risk Reviewer");
  });

  it("Phase F & G: ranks uncorrelated setups above beta clones and sizes 1R risk with cold-streak guards", () => {
    const exp = estimateCandidateExpectancyR({
      confidence: 62,
      riskReward1: 2.0,
      riskReward2: 3.0,
      market: "spot",
    });
    expect(exp).toBeGreaterThan(0.5);

    const barsLeader = makeTrendBars(60, 40, 40000);
    const barsClone = makeTrendBars(60, 40, 2000); // identical normalized returns -> corr ~ 1.0
    const barsUncorr: OhlcvBar[] = barsLeader.map((b, idx) => {
      const p = 100 + (idx % 2 === 0 ? idx * 0.9 : idx * 0.25) + Math.cos(idx * 1.7) * 3.5;
      return { ...b, open: p - 0.5, close: p, high: p + 1, low: p - 1 };
    });

    const mkCand = (sym: string, quality: number): ScreenerCandidateDto => ({
      symbol: sym,
      market: "spot",
      timeframe: "1h",
      selected: true,
      tier: "top_pick",
      direction: "long",
      price: 100,
      composite_score: 45,
      setup_quality: quality,
      confidence: 62,
      technical_score: 48,
      technical_rating: "buy",
      scoring_mode: "trend_following",
      market_structure: "bullish",
      wyckoff_phase: "markup",
      regime: "trending_up",
      relative_strength_pct: 1.5,
      volume_ratio: 1.2,
      trend_efficiency: 0.5,
      entry_price: 100,
      entry_zone: null,
      time_horizon_hours: 18,
      stop_loss: 97,
      target1: 106,
      target2: 109,
      risk_reward_1: 2,
      risk_reward_2: 3,
      expected_r: 0.72,
      trigger_condition: null,
      mtf_agreement: null,
      risk_warnings: [],
      why_not_reasons: [],
    });

    const barsMap = new Map<string, OhlcvBar[]>([
      ["BTC/USDT", barsLeader],
      ["ETH/USDT", barsClone],
      ["INJ/USDT", barsUncorr],
    ]);

    // ETH starts slightly ahead of INJ (76 vs 73), but ETH is a 1.00 correlated clone of BTC -> penalized below INJ!
    const ranked = applyCorrelationDiversification(
      [mkCand("BTC/USDT", 82), mkCand("ETH/USDT", 76), mkCand("INJ/USDT", 73)],
      barsMap
    );
    expect(ranked[0].symbol).toBe("BTC/USDT");
    expect(ranked[1].symbol).toBe("INJ/USDT");
    expect(ranked[2].symbol).toBe("ETH/USDT");
    expect(ranked[2].correlation_with_leader?.is_high_correlation_clone).toBe(true);

    // Position sizing & cold-streak drawdown guard
    const coldHealth = assessModelHealth([
      { symbol: "BTC/USDT", timeframe: "1h", status: "hit_sl", confidence: 64, realizedR: -1 },
      { symbol: "ETH/USDT", timeframe: "1h", status: "hit_sl", confidence: 61, realizedR: -1 },
      { symbol: "SOL/USDT", timeframe: "1h", status: "hit_sl", confidence: 60, realizedR: -1 },
      { symbol: "XRP/USDT", timeframe: "1h", status: "hit_sl", confidence: 58, realizedR: -1 },
    ]);
    expect(coldHealth.status).toBe("cold");
    expect(coldHealth.recommendedSizeMultiplier).toBe(0.25);

    const sizing = computePositionSizingPlan({
      entryPrice: 100,
      stopLoss: 98,
      market: "futures",
      accountEquityUsd: 10000,
      riskPercent: 1.0,
      sizeMultiplier: coldHealth.recommendedSizeMultiplier,
    });
    expect(sizing).not.toBeNull();
    expect(sizing?.effectiveRiskPercent).toBe(0.25);
    expect(sizing?.riskAmountUsd).toBe(25);
    expect(sizing?.positionUnits).toBe(12.5);
    expect(sizing?.suggestedMaxLeverage).toBeLessThanOrEqual(5);
  });

  it("Anti-Chase, BTC Leader Gate, TP1 Break-Even Shift, Pullback Ranking & 82% Uncalibrated Cap & Score Differentiation", () => {
    // 1. Anti-chase guard blocks shorting a climax oversold breakdown
    const bars = makeTrendBars(140, -55, 50000);
    // Add sharp climax flush on final bar (>2 ATR below EMA20)
    const last = bars[bars.length - 1];
    bars.push({
      time: last.time + 3600,
      open: last.close,
      high: last.close + 40,
      low: last.close - 1800,
      close: last.close - 1700,
      volume: 4200,
    });
    const climaxSignals = analyzeTechnicalSignals("AVAX/USDT", "spot", "1h", bars);
    const climaxVerdict = computeDeterministicVerdict({
      signals: climaxSignals,
      mtf: null,
      news: [],
      supporting: null,
      minRiskReward: 1.5,
    });
    expect(climaxVerdict.direction).toBe("no_trade");
    expect(climaxVerdict.noTradeReason?.toLowerCase()).toContain("anti-chase");

    // 2. BTC market-leader gate blocks altcoin short when BTC is bullish, allows BTC itself
    const altShortBlocked = evaluateBtcLeaderGate({
      symbol: "ADA/USDT",
      market: "spot",
      proposedDirection: "short",
      btcContext: {
        symbol: "BTC/USDT",
        timeframe: "1h",
        score: 38,
        bias: "bullish",
        regime: "trending_up",
        ema20StretchAtr: 0.4,
      },
    });
    expect(altShortBlocked.allowed).toBe(false);

    const btcSelfAllowed = evaluateBtcLeaderGate({
      symbol: "BTC/USDT",
      market: "spot",
      proposedDirection: "short",
      btcContext: {
        symbol: "BTC/USDT",
        timeframe: "1h",
        score: 38,
        bias: "bullish",
        regime: "trending_up",
        ema20StretchAtr: 0.4,
      },
    });
    expect(btcSelfAllowed.allowed).toBe(true);

    // 3. TP1 break-even shift locks +0.5 * TP1_R as hit_tp when price retraces to entry after TP1
    const t0 = 1797500000;
    const beEval = evaluateCandlesAgainstPrediction({
      direction: "long",
      entry_price: 100,
      stop_loss: 95,
      targets: [
        { target_index: 1, price: 108, risk_reward: 1.6 },
        { target_index: 2, price: 113, risk_reward: 2.6 },
      ],
      created_at: new Date(t0 * 1000).toISOString(),
      timeframe: "1h",
      candles: [
        { time: t0 + 3600, open: 100, high: 109, low: 99, close: 108, volume: 1000 },
        { time: t0 + 7200, open: 108, high: 108, low: 99.5, close: 100, volume: 1200 },
      ],
      nowMs: (t0 + 10800) * 1000,
      moveStopToBreakEvenAtTp1: true,
    });
    expect(beEval.status).toBe("hit_tp");
    expect(beEval.hitStopLoss).toBe(false);
    expect(beEval.realizedR).toBe(0.8);

    // 4. Screener pullback ranking prefers value entry (0.4 ATR) over overextended chase (2.1 ATR)
    const pullbackQ = computeSetupQuality({
      compositeScore: 45,
      confidence: 60,
      alignedRatio: 0.8,
      relativeStrengthPct: 1.5,
      direction: "long",
      volumeRatio: 1.1,
      trendEfficiency: 0.45,
      bestRR: 2.0,
      expectedR: 0.35,
      ema20StretchAtr: 0.4,
    });
    const chaseQ = computeSetupQuality({
      compositeScore: 45,
      confidence: 60,
      alignedRatio: 0.8,
      relativeStrengthPct: 1.5,
      direction: "long",
      volumeRatio: 1.1,
      trendEfficiency: 0.45,
      bestRR: 2.0,
      expectedR: 0.35,
      ema20StretchAtr: 2.1,
    });
    expect(pullbackQ).toBeGreaterThan(chaseQ);

    // 5. Uncalibrated confidence is capped at 82% when fewer than 10 closed outcomes exist,
    //    and differentiates meaningfully across weak, moderate, and strong setups.
    const uncal = calibrateConfidence({
      compositeScore: 95,
      direction: "long",
      regime: "trending_up",
      mtfAligned: true,
      hasHighVolatility: false,
      hasVolumeConfirmation: true,
      historicalSamples: [],
    });
    expect(uncal.calibratedConfidence).toBeLessThanOrEqual(82);
    expect(uncal.calibratedConfidence).toBeGreaterThanOrEqual(75);

    const moderate = calibrateConfidence({
      compositeScore: 55,
      direction: "long",
      regime: "trending_up",
      mtfAligned: true,
      hasHighVolatility: false,
      hasVolumeConfirmation: false,
      historicalSamples: [],
    });
    const weak = calibrateConfidence({
      compositeScore: 30,
      direction: "long",
      regime: "ranging",
      mtfAligned: false,
      hasHighVolatility: false,
      hasVolumeConfirmation: false,
      historicalSamples: [],
    });
    expect(weak.calibratedConfidence).toBeLessThanOrEqual(50);
    expect(weak.calibratedConfidence).toBeLessThan(moderate.calibratedConfidence);
    expect(moderate.calibratedConfidence).toBeLessThan(uncal.calibratedConfidence);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Gemini structured prediction: strips thought-only parts, repairs unescaped newlines/trailing commas, and falls back on malformed JSON", async () => {
    // 1. Thought-only response must yield empty string (never raw thought prose)
    const thoughtOnly = extractGeminiResponseText({
      candidates: [
        {
          content: {
            parts: [{ text: "Let me analyze this chart carefully...", thought: true }],
          },
        },
      ],
    });
    expect(thoughtOnly).toBe("");

    // 2. Lenient parser repairs unescaped literal newlines inside strings and trailing commas
    const dirtyJson = `\`\`\`json
{
  "direction": "long",
  "confidence": 61,
  "headline": "BTC Retest Setup Near Support",
  "explanation": "Line one of analysis.
Line two with unescaped newline.",
  "key_factors": {
    "bullish": ["EMA20 pullback",],
    "bearish": ["Overhead resistance",],
  },
  "risk_warnings": ["Watch BTC volatility",],
}
\`\`\``;
    const parsed = parseJsonObjectLenient(dirtyJson) as {
      direction: string;
      explanation: string;
      key_factors: { bullish: string[] };
    };
    expect(parsed.direction).toBe("long");
    expect(parsed.explanation).toContain("Line two");
    expect(parsed.key_factors.bullish).toEqual(["EMA20 pullback"]);

    // 3. callGeminiStructuredPrediction retries/falls back cleanly if primary model returns malformed JSON
    const validPayload = {
      direction: "long",
      confidence: 62,
      headline: "OP/USDT Retest Setup Holds Key Support",
      explanation:
        "Deterministic trend and pullback confluence support a structured long setup with defined invalidation.",
      key_factors: {
        bullish: ["EMA20 pullback support"],
        bearish: ["Minor upper supply zone"],
      },
      risk_warnings: ["Manage position size strictly."],
    };

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      // Attempt 1 on gemini-helium: truncated/malformed JSON
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { text: "Internal chain of thought...", thought: true },
                    { text: '{"direction":"long","headline":"Truncated' },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      )
      // Attempt 2 on gemini-helium: valid structured JSON
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify(validPayload) }],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );

    const result = await callGeminiStructuredPrediction({
      apiKey: "test-key",
      model: "gemini-helium",
      systemPrompt: "Return JSON.",
      userPrompt: "Analyze OP/USDT.",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.modelUsed).toBe("gemini-helium");
    expect(result.verdict.direction).toBe("long");
    expect(result.verdict.headline).toBe("OP/USDT Retest Setup Holds Key Support");
  });

  it("Outcome evaluator ignores flat zero-volume dead-feed candles instead of falsely marking HIT SL", () => {
    const createdAt = "2026-12-24T04:39:21.000Z";
    const createdSec = Math.floor(new Date(createdAt).getTime() / 1000);
    const evalRes = evaluateCandlesAgainstPrediction({
      direction: "long",
      entry_price: 0.0642,
      stop_loss: 0.062496,
      targets: [{ target_index: 1, price: 0.0664, risk_reward: 1.29 }],
      created_at: createdAt,
      timeframe: "1h",
      nowMs: new Date("2026-12-24T05:15:00.000Z").getTime(),
      candles: [
        {
          time: createdSec - 1200,
          open: 0.0642,
          high: 0.0644,
          low: 0.0639,
          close: 0.064,
          volume: 584526,
        },
        // Stale zero-volume flat mirror tick below SL (like dead Binance.US pair)
        {
          time: createdSec + 1239,
          open: 0.062,
          high: 0.062,
          low: 0.062,
          close: 0.062,
          volume: 0,
        },
      ],
    });

    expect(evalRes.status).toBe("active");
    expect(evalRes.hitStopLoss).toBe(false);
  });

  it("Multi-exchange universal search normalizes exchange IDs and returns multi-venue crypto + TradFi matches", async () => {
    expect(normalizeCryptoExchangeId("Gate.io")).toBe("gateio");
    expect(normalizeCryptoExchangeId("kucoin")).toBe("kucoin");
    expect(normalizeCryptoExchangeId("MEXC")).toBe("mexc");
    expect(normalizeCryptoExchangeId("kraken")).toBe("kraken");
    expect(normalizeCryptoExchangeId("unknown")).toBeNull();

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("allTickers")) {
        return new Response(
          JSON.stringify({
            data: {
              ticker: [
                {
                  symbol: "ATOM-USDT",
                  last: "0.95",
                  changeRate: "0.025",
                  volValue: "25000000",
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url.includes("finance/search")) {
        return new Response(
          JSON.stringify({
            quotes: [
              {
                symbol: "ATOM",
                longname: "Atomera Incorporated",
                exchDisp: "NASDAQ",
                exchange: "NMS",
                quoteType: "EQUITY",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });

    const results = await fetchSupportedSymbolsWithTickers("all", "atom");
    const exchanges = new Set(results.map((r) => r.exchange_id));
    expect(exchanges.has("binance")).toBe(true);
    expect(exchanges.has("kucoin")).toBe(true);
    expect(exchanges.has("gateio")).toBe(true);
    expect(exchanges.has("mexc")).toBe(true);
    expect(exchanges.has("kraken")).toBe(true);
    expect(
      results.some((r) => r.symbol === "ATOM" && r.market === "stocks")
    ).toBe(true);
  });

  it("User preferences service enforces 7/14/30 day news retention, persists updates, and runs retention cleanup", async () => {
    // Reject unsupported news retention values
    expect(
      UserPreferencesUpdateSchema.safeParse({ news_retention_days: 5 }).success
    ).toBe(false);
    expect(
      UserPreferencesUpdateSchema.safeParse({ news_retention_days: 7 }).success
    ).toBe(true);
    expect(
      UserPreferencesUpdateSchema.safeParse({ news_retention_days: 14 }).success
    ).toBe(true);
    expect(
      UserPreferencesUpdateSchema.safeParse({ news_retention_days: 30 }).success
    ).toBe(true);

    const userId = "00000000-0000-4000-8000-000000000099";
    const initial = await getUserPreferencesWithStats(userId);
    expect(initial.preferences.news_retention_days).toBe(14);

    const updated = await updateUserPreferencesRecord(userId, {
      news_retention_days: 7,
      default_exchange: "binance",
      risk_account_balance: 25000,
      risk_per_trade_percent: 1.5,
      dashboard_config: {
        show_oil_commodities: true,
        show_top_shares: false,
        default_hero_category: "oil",
        news_rotate_seconds: 8,
      },
    });
    expect(updated.news_retention_days).toBe(7);
    expect(updated.default_exchange).toBe("binance");
    expect(updated.risk_account_balance).toBe(25000);
    expect(updated.dashboard_config.show_oil_commodities).toBe(true);
    expect(updated.dashboard_config.show_top_shares).toBe(false);
    expect(updated.dashboard_config.default_hero_category).toBe("oil");
    expect(updated.dashboard_config.news_rotate_seconds).toBe(8);

    const cleanup = await purgeOldNewsData({ retentionDays: 7 });
    expect(cleanup.retention_days).toBe(7);
    expect(cleanup.deleted_news_count).toBe(0);
    expect(new Date(cleanup.cutoff_iso).getTime()).toBeLessThan(Date.now());
  });

  it("weights order book flow by depth, flags Extreme Fear + opposing bid wall conflict on SHORT, and lowers conflicted screener quality", () => {
    const bars = makeTrendBars(140, -18, 100);
    const signals = analyzeTechnicalSignals("ARB/USDT", "futures", "15m", bars);
    // Ensure a valid short setup for conflict testing
    signals.summary.score = -48;
    signals.summary.rating = "strong_sell";
    signals.indicators.regime.regime = "trending_down";
    signals.indicators.rating.ema20StretchAtr = -0.5;
    signals.tradeFraming.short.riskReward1 = 1.8;
    signals.tradeFraming.short.riskReward2 = 2.6;
    if (signals.smc.dealingRange) {
      signals.smc.dealingRange.positionPct = 65;
      signals.smc.dealingRange.zone = "premium";
    }

    const baseSupporting = {
      symbol: "ARB/USDT",
      updatedAt: new Date().toISOString(),
      orderBook: null,
      derivatives: null,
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
    };

    const mtfBearish = {
      symbol: "ARB/USDT",
      market: "futures" as const,
      analyzedAt: new Date().toISOString(),
      overallBias: "bearish" as const,
      confluenceScore: 72,
      timeframes: [
        { timeframe: "15m" as const, bias: "bearish" as const, score: -45, rating: "sell" as const, rsi14: 42, marketStructure: "bearish" as const },
        { timeframe: "1h" as const, bias: "bearish" as const, score: -40, rating: "sell" as const, rsi14: 40, marketStructure: "bearish" as const },
        { timeframe: "4h" as const, bias: "bearish" as const, score: -35, rating: "sell" as const, rsi14: 38, marketStructure: "bearish" as const },
      ],
    };

    const thinBidBook = computeDeterministicVerdict({
      signals,
      mtf: mtfBearish,
      news: [],
      supporting: {
        ...baseSupporting,
        orderBook: {
          symbol: "ARB/USDT",
          exchange: "KuCoin",
          bestBid: 0.106,
          bestAsk: 0.1061,
          spreadPercent: 0.09,
          bidVolumeUsd: 28_000,
          askVolumeUsd: 12_000,
          bidRatioPercent: 70,
          smoothedBidRatioPercent: 70,
          spoofWallFiltered: false,
          imbalance: "buy_pressure",
          topBidWall: { price: 0.106, sizeUsd: 9_300 },
          topAskWall: { price: 0.107, sizeUsd: 3_200 },
        },
      },
      minRiskReward: 1.5,
    });

    const deepBidBook = computeDeterministicVerdict({
      signals,
      mtf: mtfBearish,
      news: [],
      supporting: {
        ...baseSupporting,
        orderBook: {
          symbol: "ARB/USDT",
          exchange: "Binance",
          bestBid: 0.106,
          bestAsk: 0.1061,
          spreadPercent: 0.09,
          bidVolumeUsd: 350_000,
          askVolumeUsd: 150_000,
          bidRatioPercent: 70,
          smoothedBidRatioPercent: 70,
          spoofWallFiltered: false,
          imbalance: "buy_pressure",
          topBidWall: { price: 0.106, sizeUsd: 90_000 },
          topAskWall: { price: 0.107, sizeUsd: 30_000 },
        },
      },
      minRiskReward: 1.5,
    });

    // 1. Deep order book moves sentimentFlow more than thin order book
    expect(deepBidBook.pillars.sentimentFlow).toBeGreaterThan(
      thinBidBook.pillars.sentimentFlow
    );

    // 2. SHORT during Extreme Fear + opposing buy_pressure receives penalty & conflict warning
    const cleanShort = computeDeterministicVerdict({
      signals,
      mtf: mtfBearish,
      news: [],
      supporting: baseSupporting,
      minRiskReward: 1.5,
    });

    const conflictedShort = computeDeterministicVerdict({
      signals,
      mtf: mtfBearish,
      news: [],
      supporting: {
        ...baseSupporting,
        fearGreed: {
          value: 15,
          classification: "Extreme Fear",
          updatedAt: new Date().toISOString(),
          history7d: [],
        },
        orderBook: {
          symbol: "ARB/USDT",
          exchange: "KuCoin",
          bestBid: 0.106,
          bestAsk: 0.1061,
          spreadPercent: 0.09,
          bidVolumeUsd: 33_000,
          askVolumeUsd: 14_000,
          bidRatioPercent: 70.2,
          smoothedBidRatioPercent: 70.2,
          spoofWallFiltered: false,
          imbalance: "buy_pressure",
          topBidWall: { price: 0.106, sizeUsd: 9_300 },
          topAskWall: { price: 0.107, sizeUsd: 3_200 },
        },
      },
      minRiskReward: 1.5,
    });

    expect(cleanShort.direction).toBe("short");
    expect(conflictedShort.direction).toBe("short");
    expect(conflictedShort.confidence).toBeLessThan(cleanShort.confidence);
    expect(conflictedShort.traderContext?.orderFlowConflictWarning).toContain(
      "Extreme Fear"
    );

    // 3. Screener ranks clean aligned setup above otherwise identical conflicted setup
    const alignedQ = computeSetupQuality({
      compositeScore: -48,
      confidence: 65,
      alignedRatio: 0.8,
      relativeStrengthPct: -1.5,
      direction: "short",
      volumeRatio: 1.2,
      trendEfficiency: 0.5,
      bestRR: 2.2,
      expectedR: 0.4,
      ema20StretchAtr: -0.5,
      orderFlowConflict: false,
    });
    const conflictedQ = computeSetupQuality({
      compositeScore: -48,
      confidence: 65,
      alignedRatio: 0.8,
      relativeStrengthPct: -1.5,
      direction: "short",
      volumeRatio: 1.2,
      trendEfficiency: 0.5,
      bestRR: 2.2,
      expectedR: 0.4,
      ema20StretchAtr: -0.5,
      orderFlowConflict: true,
    });
    expect(alignedQ).toBeGreaterThan(conflictedQ);
    expect(alignedQ - conflictedQ).toBe(6);
  });
});
