import type { MarketCategory, Timeframe } from "../../schemas/market";
import { fetchCandlesFromExchange } from "../exchange/marketData";
import type { OhlcvBar } from "../indicators";
import { analyzeTechnicalSignals, dtoToBars } from "../signals";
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
}

export interface BacktestReportDto {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  barsTested: number;
  signalsEvaluated: number;
  skippedNoTrade: number;
  overall: {
    trades: number;
    wins: number;
    losses: number;
    expired: number;
    winRatePercent: number;
    avgRealizedR: number;
    expectancyR: number;
    profitFactor: number;
    maxDrawdownR: number;
  };
  baselineEmaTrend: {
    trades: number;
    winRatePercent: number;
    avgRealizedR: number;
    expectancyR: number;
  };
  byRegime: BacktestStatsBucket[];
  calibrationBands: Array<{
    band: string;
    trades: number;
    avgPredictedConfidence: number;
    actualWinRatePercent: number;
    calibrationGap: number;
  }>;
  disclaimer: string;
}

function summarizeBucket(
  label: string,
  items: Array<{ status: "hit_tp" | "hit_sl" | "expired"; realizedR: number }>
): BacktestStatsBucket {
  const wins = items.filter((i) => i.status === "hit_tp").length;
  const losses = items.filter((i) => i.status === "hit_sl").length;
  const expired = items.filter((i) => i.status === "expired").length;
  const decided = wins + losses;
  const winRatePercent = decided > 0 ? Math.round((wins / decided) * 100) : 0;
  const avgRealizedR =
    items.length > 0
      ? Number(
          (items.reduce((s, i) => s + i.realizedR, 0) / items.length).toFixed(2)
        )
      : 0;
  const winAvg =
    wins > 0
      ? items
          .filter((i) => i.status === "hit_tp")
          .reduce((s, i) => s + Math.max(0, i.realizedR), 0) / wins
      : 0;
  const lossAvg =
    losses > 0
      ? items
          .filter((i) => i.status === "hit_sl")
          .reduce((s, i) => s + Math.abs(Math.min(0, i.realizedR)), 0) / losses
      : 0;
  const pWin = decided > 0 ? wins / decided : 0;
  const expectancyR = Number((pWin * winAvg - (1 - pWin) * lossAvg).toFixed(2));

  return {
    label,
    trades: items.length,
    wins,
    losses,
    expired,
    winRatePercent,
    avgRealizedR,
    expectancyR,
  };
}

/**
 * Zero-look-ahead chronological replay backtester (Phase A).
 * Replays stored/historical closed candles bar-by-bar, producing:
 * - Win rate, Avg R, Expectancy, Profit Factor, Max Drawdown (R)
 * - Baseline comparison ("always follow EMA20/EMA50 trend")
 * - Breakdown by market regime
 * - Calibration curve (predicted confidence vs actual hit rate)
 */
export function runHistoricalBacktest(params: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  bars: OhlcvBar[];
  minRiskReward?: number;
  stepSize?: number;
}): BacktestReportDto {
  const {
    symbol,
    market,
    timeframe,
    bars,
    minRiskReward = 1.5,
    stepSize = 3,
  } = params;

  const warmup = 80;
  const horizonBars = 24;
  const maxEnd = Math.max(warmup, bars.length - horizonBars);

  const engineTrades: Array<{
    status: "hit_tp" | "hit_sl" | "expired";
    realizedR: number;
    regime: string;
    confidence: number;
  }> = [];
  const baselineTrades: Array<{
    status: "hit_tp" | "hit_sl" | "expired";
    realizedR: number;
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

    const entryTimeIso = new Date(historySlice[historySlice.length - 1].time * 1000).toISOString();
    const evalEndMs = (futureSlice[futureSlice.length - 1].time + 1) * 1000;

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
      });

      if (evalRes.status !== "active") {
        engineTrades.push({
          status: evalRes.status,
          realizedR: evalRes.realizedR ?? 0,
          regime: signals.indicators.regime.regime,
          confidence: verdict.confidence,
        });
      }
    }

    // 2. Simple baseline: always follow EMA20 vs EMA50 trend
    const ema20 = signals.indicators.ema.ema20;
    const ema50 = signals.indicators.ema.ema50;
    if (ema20 !== null && ema50 !== null && ema20 !== ema50) {
      const baseDir: "long" | "short" = ema20 > ema50 ? "long" : "short";
      const atr = signals.indicators.volatility.atr14 ?? signals.indicators.lastPrice * 0.015;
      const entry = signals.indicators.lastPrice;
      const sl = baseDir === "long" ? entry - atr * 1.5 : entry + atr * 1.5;
      const tp = baseDir === "long" ? entry + atr * 3.0 : Math.max(0.000001, entry - atr * 3.0);
      const baseEval = evaluateCandlesAgainstPrediction({
        direction: baseDir,
        entry_price: entry,
        stop_loss: sl,
        targets: [{ target_index: 1, price: tp, risk_reward: 2.0 }],
        created_at: entryTimeIso,
        timeframe,
        candles: futureSlice,
        nowMs: evalEndMs,
      });
      if (baseEval.status !== "active") {
        baselineTrades.push({
          status: baseEval.status,
          realizedR: baseEval.realizedR ?? 0,
        });
      }
    }
  }

  const overallBucket = summarizeBucket("overall", engineTrades);
  const grossWinR = engineTrades
    .filter((t) => t.realizedR > 0)
    .reduce((s, t) => s + t.realizedR, 0);
  const grossLossR = engineTrades
    .filter((t) => t.realizedR < 0)
    .reduce((s, t) => s + Math.abs(t.realizedR), 0);
  const profitFactor =
    grossLossR > 0
      ? Number((grossWinR / grossLossR).toFixed(2))
      : grossWinR > 0
        ? 99
        : 0;

  let equity = 0;
  let peak = 0;
  let maxDrawdownR = 0;
  for (const t of engineTrades) {
    equity += t.realizedR;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDrawdownR) maxDrawdownR = dd;
  }

  // Group by market regime
  const regimes = Array.from(new Set(engineTrades.map((t) => t.regime)));
  const byRegime = regimes.map((reg) =>
    summarizeBucket(
      reg,
      engineTrades.filter((t) => t.regime === reg)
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
      const decided = subset.filter(
        (t) => t.status === "hit_tp" || t.status === "hit_sl"
      );
      const actualWin =
        decided.length > 0
          ? Math.round(
              (decided.filter((t) => t.status === "hit_tp").length /
                decided.length) *
                100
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
    overall: {
      trades: overallBucket.trades,
      wins: overallBucket.wins,
      losses: overallBucket.losses,
      expired: overallBucket.expired,
      winRatePercent: overallBucket.winRatePercent,
      avgRealizedR: overallBucket.avgRealizedR,
      expectancyR: overallBucket.expectancyR,
      profitFactor,
      maxDrawdownR: Number(maxDrawdownR.toFixed(2)),
    },
    baselineEmaTrend: {
      trades: baselineSummary.trades,
      winRatePercent: baselineSummary.winRatePercent,
      avgRealizedR: baselineSummary.avgRealizedR,
      expectancyR: baselineSummary.expectancyR,
    },
    byRegime,
    calibrationBands,
    disclaimer:
      "Historical replay backtest for evaluation only — past performance does not guarantee future results.",
  };
}

export async function runLiveBacktestForSymbol(options: {
  symbol: string;
  market: MarketCategory;
  timeframe: Timeframe;
  minRiskReward?: number;
  limit?: number;
}): Promise<BacktestReportDto> {
  const { symbol, market, timeframe, minRiskReward = 1.5, limit = 300 } = options;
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
