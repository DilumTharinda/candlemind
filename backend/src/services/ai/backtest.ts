import type { MarketCategory, Timeframe } from "../../schemas/market";
import { fetchCandlesFromExchange } from "../exchange/marketData";
import type { OhlcvBar } from "../indicators";
import {
  analyzeTechnicalSignals,
  dtoToBars,
  timeframeToSeconds,
} from "../signals";
import { evaluateCandlesAgainstPrediction } from "./outcomeEvaluator";
import { computeDeterministicVerdict } from "./predictionEngine";

export interface BacktestStatsBucket {
  label: string;
  trades: number;
  wins: number;
  losses: number;
  expired: number;
  winRatePercent: number;
  avgRealizedR: number;
  expectancyR: number;
  grossExpectancyR?: number;
}

export interface BacktestCostAssumptions {
  enabled: boolean;
  feeBpsPerSide: number;
  slippageBpsPerSide: number;
  fundingBpsPer8h: number;
  avgCostDragR: number;
}

export interface WalkForwardSplitSummary {
  splitRatio: string;
  inSample: BacktestStatsBucket;
  outOfSample: BacktestStatsBucket;
  baselineOutOfSampleExpectancyR: number;
  beatsBaselineOutOfSample: boolean;
  overfitWarning: boolean;
}

export interface BacktestReportDto {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  barsTested: number;
  signalsEvaluated: number;
  skippedNoTrade: number;
  costAssumptions: BacktestCostAssumptions;
  overall: {
    trades: number;
    wins: number;
    losses: number;
    expired: number;
    winRatePercent: number;
    avgRealizedR: number;
    expectancyR: number;
    grossExpectancyR: number;
    profitFactor: number;
    maxDrawdownR: number;
  };
  walkForward: WalkForwardSplitSummary;
  baselineEmaTrend: {
    trades: number;
    winRatePercent: number;
    avgRealizedR: number;
    expectancyR: number;
  };
  byRegime: BacktestStatsBucket[];
  bySetupType: BacktestStatsBucket[];
  calibrationBands: Array<{
    band: string;
    trades: number;
    avgPredictedConfidence: number;
    actualWinRatePercent: number;
    calibrationGap: number;
  }>;
  disclaimer: string;
}

function defaultCostsForMarket(market: MarketCategory): {
  feeBpsPerSide: number;
  slippageBpsPerSide: number;
  fundingBpsPer8h: number;
} {
  if (market === "futures" || market === "margin") {
    return { feeBpsPerSide: 5, slippageBpsPerSide: 4, fundingBpsPer8h: 1.5 };
  }
  if (market === "spot") {
    return { feeBpsPerSide: 6, slippageBpsPerSide: 4, fundingBpsPer8h: 0 };
  }
  return { feeBpsPerSide: 2, slippageBpsPerSide: 2.5, fundingBpsPer8h: 0 };
}

function computeTradeCostDragR(params: {
  entryPrice: number;
  stopLoss: number;
  holdingHours: number;
  highVolatility: boolean;
  feeBpsPerSide: number;
  slippageBpsPerSide: number;
  fundingBpsPer8h: number;
}): number {
  const riskPct =
    params.entryPrice > 0
      ? Math.abs(params.entryPrice - params.stopLoss) / params.entryPrice
      : 0.01;
  const safeRiskPct = Math.max(0.002, riskPct);
  const slipMult = params.highVolatility ? 1.5 : 1.0;
  const roundTripFeePct = (params.feeBpsPerSide * 2) / 10_000;
  const roundTripSlipPct = (params.slippageBpsPerSide * 2 * slipMult) / 10_000;
  const fundingPeriods = Math.max(0, params.holdingHours / 8);
  const fundingPct = (params.fundingBpsPer8h * fundingPeriods) / 10_000;
  const totalCostPct = roundTripFeePct + roundTripSlipPct + fundingPct;
  return Number(Math.min(0.45, totalCostPct / safeRiskPct).toFixed(3));
}

function classifyBacktestSetupType(
  signals: ReturnType<typeof analyzeTechnicalSignals>,
  direction: "long" | "short"
): string {
  const hasSweep = signals.smc.liquiditySweeps.some(
    (s) =>
      (direction === "long" && s.side === "sell_side") ||
      (direction === "short" && s.side === "buy_side")
  );
  if (hasSweep) return "liquidity_sweep_reversal";
  if (signals.indicators.rating.scoringMode === "mean_reversion") {
    return "mean_reversion_extremes";
  }
  const setup =
    direction === "long" ? signals.tradeFraming.long : signals.tradeFraming.short;
  if (setup.entryZone.mode === "wait_for_retest") {
    return "smc_ob_ote_retest";
  }
  return "trend_continuation";
}

function summarizeBucket(
  label: string,
  items: Array<{
    status: "hit_tp" | "hit_sl" | "expired";
    netR: number;
    grossR: number;
  }>
): BacktestStatsBucket {
  const wins = items.filter((i) => i.netR > 0).length;
  const losses = items.filter((i) => i.netR < 0).length;
  const expired = items.filter((i) => i.status === "expired").length;
  const decided = wins + losses;
  const winRatePercent = decided > 0 ? Math.round((wins / decided) * 100) : 0;
  const avgRealizedR =
    items.length > 0
      ? Number((items.reduce((s, i) => s + i.netR, 0) / items.length).toFixed(2))
      : 0;
  const expectancyR = avgRealizedR;
  const grossExpectancyR =
    items.length > 0
      ? Number(
          (items.reduce((s, i) => s + i.grossR, 0) / items.length).toFixed(2)
        )
      : 0;

  return {
    label,
    trades: items.length,
    wins,
    losses,
    expired,
    winRatePercent,
    avgRealizedR,
    expectancyR,
    grossExpectancyR,
  };
}

/**
 * Zero-look-ahead chronological replay backtester (Phase A v3).
 * - Accounts for round-trip fees, volatility-scaled slippage, and perpetual funding drag
 * - Splits history chronologically into 60% In-Sample and 40% Out-of-Sample walk-forward windows
 * - Produces per-regime, per-setup-archetype, and confidence-calibration breakdowns vs EMA20/50 baseline
 */
export function runHistoricalBacktest(params: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  bars: OhlcvBar[];
  minRiskReward?: number;
  stepSize?: number;
  includeCosts?: boolean;
}): BacktestReportDto {
  const {
    symbol,
    market,
    timeframe,
    bars,
    minRiskReward = 1.5,
    stepSize = 3,
    includeCosts = true,
  } = params;

  const costDefaults = defaultCostsForMarket(market);
  const tfHours = timeframeToSeconds(timeframe) / 3600;
  const warmup = 80;
  const horizonBars = 24;
  const maxEnd = Math.max(warmup, bars.length - horizonBars);
  const oosSplitBarIndex =
    warmup + Math.floor(Math.max(1, maxEnd - warmup) * 0.6);

  const engineTrades: Array<{
    barIndex: number;
    status: "hit_tp" | "hit_sl" | "expired";
    grossR: number;
    netR: number;
    costDragR: number;
    regime: string;
    setupType: string;
    confidence: number;
  }> = [];
  const baselineTrades: Array<{
    barIndex: number;
    status: "hit_tp" | "hit_sl" | "expired";
    grossR: number;
    netR: number;
  }> = [];

  let signalsEvaluated = 0;
  let skippedNoTrade = 0;

  for (let i = warmup; i < maxEnd; i += stepSize) {
    // STRICT NO LOOK-AHEAD: only bars [0..i] visible at decision time
    const historySlice = bars.slice(Math.max(0, i - 180), i + 1);
    const futureSlice = bars.slice(i + 1, i + 1 + horizonBars);
    if (historySlice.length < 40 || futureSlice.length < 5) continue;

    signalsEvaluated += 1;
    const signals = analyzeTechnicalSignals(symbol, market, timeframe, historySlice);
    const verdict = computeDeterministicVerdict({
      signals,
      mtf: null,
      news: [],
      supporting: null,
      macroFundamentals: null,
      minRiskReward,
    });

    const entryTimeIso = new Date(
      historySlice[historySlice.length - 1].time * 1000
    ).toISOString();
    const evalEndMs = (futureSlice[futureSlice.length - 1].time + 1) * 1000;
    const highVol = signals.indicators.regime.highVolatilityWarning;

    // 1. Engine trade
    if (verdict.direction === "no_trade") {
      skippedNoTrade += 1;
    } else {
      const setup =
        verdict.direction === "long"
          ? signals.tradeFraming.long
          : signals.tradeFraming.short;
      const evalRes = evaluateCandlesAgainstPrediction({
        direction: verdict.direction,
        entry_price: setup.entry,
        stop_loss: setup.stopLoss,
        targets: [
          { target_index: 1, price: setup.target1, risk_reward: setup.riskReward1 },
          { target_index: 2, price: setup.target2, risk_reward: setup.riskReward2 },
        ],
        created_at: entryTimeIso,
        timeframe,
        candles: futureSlice,
        nowMs: evalEndMs,
        moveStopToBreakEvenAtTp1: true,
      });

      if (evalRes.status !== "active") {
        const grossR = evalRes.realizedR ?? 0;
        const estHoldingHours = Math.max(tfHours, tfHours * (horizonBars * 0.5));
        const costDragR = includeCosts
          ? computeTradeCostDragR({
              entryPrice: setup.entry,
              stopLoss: setup.stopLoss,
              holdingHours: estHoldingHours,
              highVolatility: highVol,
              ...costDefaults,
            })
          : 0;
        const netR = Number((grossR - costDragR).toFixed(3));
        engineTrades.push({
          barIndex: i,
          status: evalRes.status,
          grossR,
          netR,
          costDragR,
          regime: signals.indicators.regime.regime,
          setupType: classifyBacktestSetupType(signals, verdict.direction),
          confidence: verdict.confidence,
        });
      }
    }

    // 2. Simple baseline: always follow EMA20 vs EMA50 trend (with identical cost model)
    const ema20 = signals.indicators.ema.ema20;
    const ema50 = signals.indicators.ema.ema50;
    if (ema20 !== null && ema50 !== null && ema20 !== ema50) {
      const baseDir: "long" | "short" = ema20 > ema50 ? "long" : "short";
      const atr =
        signals.indicators.volatility.atr14 ?? signals.indicators.lastPrice * 0.015;
      const entry = signals.indicators.lastPrice;
      const sl = baseDir === "long" ? entry - atr * 1.5 : entry + atr * 1.5;
      const tp =
        baseDir === "long"
          ? entry + atr * 3.0
          : Math.max(0.000001, entry - atr * 3.0);
      const baseEval = evaluateCandlesAgainstPrediction({
        direction: baseDir,
        entry_price: entry,
        stop_loss: sl,
        targets: [{ target_index: 1, price: tp, risk_reward: 2.0 }],
        created_at: entryTimeIso,
        timeframe,
        candles: futureSlice,
        nowMs: evalEndMs,
        moveStopToBreakEvenAtTp1: true,
      });
      if (baseEval.status !== "active") {
        const grossR = baseEval.realizedR ?? 0;
        const baseCostR = includeCosts
          ? computeTradeCostDragR({
              entryPrice: entry,
              stopLoss: sl,
              holdingHours: Math.max(tfHours, tfHours * (horizonBars * 0.5)),
              highVolatility: highVol,
              ...costDefaults,
            })
          : 0;
        baselineTrades.push({
          barIndex: i,
          status: baseEval.status,
          grossR,
          netR: Number((grossR - baseCostR).toFixed(3)),
        });
      }
    }
  }

  const overallBucket = summarizeBucket("overall", engineTrades);
  const netWinR = engineTrades
    .filter((t) => t.netR > 0)
    .reduce((s, t) => s + t.netR, 0);
  const netLossR = engineTrades
    .filter((t) => t.netR < 0)
    .reduce((s, t) => s + Math.abs(t.netR), 0);
  const profitFactor =
    netLossR > 0
      ? Number((netWinR / netLossR).toFixed(2))
      : netWinR > 0
        ? 99
        : 0;

  let equity = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  for (const t of engineTrades) {
    equity += t.netR;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdownR) maxDrawdownR = dd;
  }

  const avgCostDragR =
    engineTrades.length > 0
      ? Number(
          (
            engineTrades.reduce((s, t) => s + t.costDragR, 0) /
            engineTrades.length
          ).toFixed(3)
        )
      : 0;

  // Walk-forward 60% In-Sample / 40% Out-of-Sample validation split
  const inSampleTrades = engineTrades.filter(
    (t) => t.barIndex < oosSplitBarIndex
  );
  const outOfSampleTrades = engineTrades.filter(
    (t) => t.barIndex >= oosSplitBarIndex
  );
  const baselineOosTrades = baselineTrades.filter(
    (t) => t.barIndex >= oosSplitBarIndex
  );
  const inSampleSummary = summarizeBucket("in_sample_60pct", inSampleTrades);
  const outOfSampleSummary = summarizeBucket(
    "out_of_sample_40pct",
    outOfSampleTrades
  );
  const baselineOosSummary = summarizeBucket("baseline_oos", baselineOosTrades);

  const overfitWarning =
    inSampleSummary.trades >= 4 &&
    outOfSampleSummary.trades >= 3 &&
    inSampleSummary.expectancyR - outOfSampleSummary.expectancyR > 0.45;

  // Group by market regime & by setup archetype
  const regimes = Array.from(new Set(engineTrades.map((t) => t.regime)));
  const byRegime = regimes.map((reg) =>
    summarizeBucket(
      reg,
      engineTrades.filter((t) => t.regime === reg)
    )
  );

  const setupTypes = Array.from(new Set(engineTrades.map((t) => t.setupType)));
  const bySetupType = setupTypes.map((st) =>
    summarizeBucket(
      st,
      engineTrades.filter((t) => t.setupType === st)
    )
  );

  // Confidence calibration bands
  const bandDefs = [
    { label: "30–49%", min: 0, max: 49 },
    { label: "50–59%", min: 50, max: 59 },
    { label: "60–69%", min: 60, max: 69 },
    { label: "70%+", min: 70, max: 100 },
  ];
  const calibrationBands = bandDefs
    .map((b) => {
      const subset = engineTrades.filter(
        (t) => t.confidence >= b.min && t.confidence <= b.max
      );
      if (subset.length === 0) return null;
      const avgConf = Math.round(
        subset.reduce((s, t) => s + t.confidence, 0) / subset.length
      );
      const decided = subset.filter((t) => t.netR !== 0);
      const actualWin =
        decided.length > 0
          ? Math.round(
              (decided.filter((t) => t.netR > 0).length / decided.length) * 100
            )
          : 0;
      return {
        band: b.label,
        trades: subset.length,
        avgPredictedConfidence: avgConf,
        actualWinRatePercent: actualWin,
        calibrationGap: actualWin - avgConf,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const baselineSummary = summarizeBucket("baseline", baselineTrades);

  return {
    symbol,
    market,
    timeframe,
    barsTested: bars.length,
    signalsEvaluated,
    skippedNoTrade,
    costAssumptions: {
      enabled: includeCosts,
      feeBpsPerSide: includeCosts ? costDefaults.feeBpsPerSide : 0,
      slippageBpsPerSide: includeCosts ? costDefaults.slippageBpsPerSide : 0,
      fundingBpsPer8h: includeCosts ? costDefaults.fundingBpsPer8h : 0,
      avgCostDragR,
    },
    overall: {
      trades: overallBucket.trades,
      wins: overallBucket.wins,
      losses: overallBucket.losses,
      expired: overallBucket.expired,
      winRatePercent: overallBucket.winRatePercent,
      avgRealizedR: overallBucket.avgRealizedR,
      expectancyR: overallBucket.expectancyR,
      grossExpectancyR: overallBucket.grossExpectancyR ?? overallBucket.expectancyR,
      profitFactor,
      maxDrawdownR: Number(maxDrawdownR.toFixed(2)),
    },
    walkForward: {
      splitRatio: "60% In-Sample / 40% Out-of-Sample",
      inSample: inSampleSummary,
      outOfSample: outOfSampleSummary,
      baselineOutOfSampleExpectancyR: baselineOosSummary.expectancyR,
      beatsBaselineOutOfSample:
        outOfSampleSummary.expectancyR >= baselineOosSummary.expectancyR,
      overfitWarning,
    },
    baselineEmaTrend: {
      trades: baselineSummary.trades,
      winRatePercent: baselineSummary.winRatePercent,
      avgRealizedR: baselineSummary.avgRealizedR,
      expectancyR: baselineSummary.expectancyR,
    },
    byRegime,
    bySetupType,
    calibrationBands,
    disclaimer:
      "Net-of-cost walk-forward historical replay for evaluation only — past performance does not guarantee future results.",
  };
}

export async function runLiveBacktestForSymbol(options: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward?: number;
  limit?: number;
}): Promise<BacktestReportDto> {
  const { symbol, market, timeframe, minRiskReward = 1.5, limit = 320 } = options;
  const raw = await fetchCandlesFromExchange(symbol, timeframe, limit, market);
  if (raw.length < 100) {
    const err = new Error(
      `Insufficient historical candles (${raw.length}) to backtest ${symbol} (${timeframe}).`
    );
    (err as Error & { code?: string }).code = "INSUFFICIENT_DATA";
    throw err;
  }
  return runHistoricalBacktest({
    symbol,
    market,
    timeframe,
    bars: dtoToBars(raw),
    minRiskReward,
  });
}
