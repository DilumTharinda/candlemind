import { describe, expect, it } from "vitest";

import { runHistoricalBacktest } from "../src/services/watcher/backtest";
import {
  assessModelHealth,
  calibrateConfidence,
  ENGINE_VERSION,
} from "../src/services/flame-guard/calibration";
import type { OhlcvBar } from "../src/services/indicators";
import { analyzeTechnicalSignals, dropFormingCandle } from "../src/services/trend-follower";

function makeBars(count = 200, drift = 45): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = 40000;
  const startSec = Math.floor(Date.now() / 1000) - count * 3600;
  for (let i = 0; i < count; i++) {
    const open = price;
    const wave = Math.sin(i / 6) * 140;
    const close = price + drift + wave * 0.12;
    const high = Math.max(open, close) + 120;
    const low = Math.min(open, close) - 110;
    bars.push({
      time: startSec + i * 3600,
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 5) * 180,
    });
    price = close;
  }
  return bars;
}

describe("Accuracy Engine v2 (Phases A–F)", () => {
  it("strips the currently-forming live candle (Phase B)", () => {
    const nowSec = 1797700500;
    const bars: OhlcvBar[] = [
      { time: nowSec - 7200, open: 100, high: 101, low: 99, close: 100.5, volume: 10 },
      { time: nowSec - 3600, open: 100.5, high: 102, low: 100, close: 101.5, volume: 12 },
      { time: nowSec - 600, open: 101.5, high: 103, low: 101, close: 102.5, volume: 4 },
    ];
    const res = dropFormingCandle(bars, "1h", nowSec);
    expect(res.closedBars).toHaveLength(2);
    expect(res.formingBar?.time).toBe(nowSec - 600);
  });

  it("computes regime-aware scores, entry zones, time horizons & scenarios (Phases B & C)", () => {
    const bars = makeBars(160, 60);
    const report = analyzeTechnicalSignals("BTC/USDT", "spot", "1h", bars);

    expect(report.indicators.rating.scoringMode).toBeDefined();
    expect(typeof report.indicators.rating.trendScore).toBe("number");
    expect(typeof report.indicators.rating.momentumScore).toBe("number");
    expect(report.indicators.rating.volumeRatio).toBeGreaterThan(0);

    expect(report.tradeFraming.long.entryZone.low).toBeLessThanOrEqual(
      report.tradeFraming.long.entryZone.high
    );
    expect(report.tradeFraming.long.timeHorizonHours).toBeGreaterThan(0);
    expect(report.tradeFraming.long.scenario.baseCase).toContain("TP1");
    expect(report.tradeFraming.short.scenario.invalidationCase).toContain("short");
  });

  it("calibrates confidence conservatively and detects cold streaks (Phase D)", () => {
    expect(ENGINE_VERSION).toBe("v3.0-institutional-smc-calibrated");

    const cal = calibrateConfidence({
      compositeScore: 60,
      direction: "long",
      regime: "trending_up",
      mtfAligned: true,
      hasHighVolatility: false,
      hasVolumeConfirmation: true,
    });
    expect(cal.calibratedConfidence).toBeGreaterThanOrEqual(50);
    expect(cal.calibratedConfidence).toBeLessThanOrEqual(78);

    const health = assessModelHealth([
      { symbol: "BTC/USDT", timeframe: "1h", status: "hit_sl", confidence: 65, realizedR: -1 },
      { symbol: "ETH/USDT", timeframe: "1h", status: "hit_sl", confidence: 62, realizedR: -1 },
      { symbol: "SOL/USDT", timeframe: "1h", status: "hit_sl", confidence: 60, realizedR: -1 },
      { symbol: "BNB/USDT", timeframe: "1h", status: "hit_tp", confidence: 68, realizedR: 1.5 },
    ]);
    expect(health.status).toBe("cold");
    expect(health.warning).toContain("Model Cold Warning");
  });

  it("runs zero-look-ahead historical replay backtest with baseline comparison (Phase A)", () => {
    const bars = makeBars(220, 40);
    const report = runHistoricalBacktest({
      symbol: "BTC/USDT",
      market: "spot",
      timeframe: "1h",
      bars,
      minRiskReward: 1.5,
      stepSize: 5,
    });

    expect(report.barsTested).toBe(220);
    expect(report.signalsEvaluated).toBeGreaterThan(10);
    expect(report.baselineEmaTrend.trades).toBeGreaterThan(0);
    expect(report.disclaimer.toLowerCase()).toContain("past performance");
  });
});
