import { describe, expect, it } from "vitest";

import {
  evaluateHistoricalExpectancyGate,
  type CalibrationOutcomeSample,
} from "../src/services/ai/calibration";
import { evaluatePendingConfirmation } from "../src/services/ai/outcomeEvaluator";
import type { OhlcvBar } from "../src/services/indicators";
import { analyzeTechnicalSignals } from "../src/services/signals";

function makeBars(count = 60, startSec = 1_798_000_000): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let p = 100;
  for (let i = 0; i < count; i++) {
    const open = p;
    const close = p + Math.sin(i / 4) * 0.4 + 0.15;
    bars.push({
      time: startSec + i * 3600,
      open,
      high: Math.max(open, close) + 0.5,
      low: Math.min(open, close) - 0.5,
      close,
      volume: 1000,
    });
    p = close;
  }
  return bars;
}

describe("Entry Confirmation Engine, Two-State Lifecycle & Expectancy Gate", () => {
  it("populates structured 5-point entryConfirmation rules with 1.35x volume and expiry window", () => {
    const bars = makeBars(80);
    const report = analyzeTechnicalSignals("ETH/USDT", "spot", "1h", bars);
    const ec = report.tradeFraming.long.executionPlan.entryConfirmation;

    expect(ec).toBeDefined();
    expect(ec!.minConfirmVolumeRatio).toBe(1.35);
    expect(ec!.maxPullbackVolumeRatio).toBe(0.85);
    expect(ec!.maxConfirmationBars).toBe(18);
    expect(ec!.rules).toHaveLength(5);
    const expectedIds =
      ec!.setupStyle === "trendline_break" || ec!.setupStyle === "break_and_retest"
        ? [
            "candle_close",
            "zone_retest",
            "volume_expansion",
            "leader_alignment",
            "invalidation_freshness",
          ]
        : [
            "zone_retest",
            "candle_close",
            "volume_expansion",
            "leader_alignment",
            "invalidation_freshness",
          ];
    expect(ec!.rules.map((r) => r.id)).toEqual(expectedIds);

    // Single canonical post-confirmation entry & true R:R alignment
    const longSetup = report.tradeFraming.long;
    expect(longSetup.entry).toBe(ec!.postConfirmationEntryPrice);
    const expectedLongRr1 = Number(
      (
        (longSetup.target1 - longSetup.entry) /
        Math.max(longSetup.entry - longSetup.stopLoss, 1e-6)
      ).toFixed(2)
    );
    expect(longSetup.riskReward1).toBe(expectedLongRr1);

    const shortSetup = report.tradeFraming.short;
    expect(shortSetup.entry).toBe(
      shortSetup.executionPlan.entryConfirmation!.postConfirmationEntryPrice
    );
    const expectedShortRr1 = Number(
      (
        (shortSetup.entry - shortSetup.target1) /
        Math.max(shortSetup.stopLoss - shortSetup.entry, 1e-6)
      ).toFixed(2)
    );
    expect(shortSetup.riskReward1).toBe(expectedShortRr1);
  });

  it("confirms pending_confirmation when closed candle clears level with strong body and >= 1.35x volume", () => {
    const t0 = 1_798_000_000;
    const pre = makeBars(20, t0 - 20 * 3600);
    const createdAt = new Date(t0 * 1000).toISOString();

    const subsequent: OhlcvBar[] = [
      // Bar 1: pullback inside zone, low volume
      { time: t0 + 3600, open: 100, high: 100.3, low: 99.2, close: 99.6, volume: 700 },
      // Bar 2: strong bullish close above 101.0 with 1.5x volume (1500 / 1000)
      { time: t0 + 7200, open: 99.6, high: 101.6, low: 99.5, close: 101.4, volume: 1500 },
    ];

    const res = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 98.0,
      confirmationPrice: 101.0,
      created_at: createdAt,
      candles: [...pre, ...subsequent],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 6,
    });

    expect(res.state).toBe("confirmed");
    expect(res.confirmedPrice).toBe(101.4);
  });

  it("marks pending_confirmation as untriggered when SL breaks before confirmation", () => {
    const t0 = 1_798_000_000;
    const pre = makeBars(20, t0 - 20 * 3600);
    const createdAt = new Date(t0 * 1000).toISOString();

    const subsequent: OhlcvBar[] = [
      { time: t0 + 3600, open: 99.5, high: 99.8, low: 97.5, close: 98.1, volume: 1400 },
    ];

    const res = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 98.0,
      confirmationPrice: 101.0,
      created_at: createdAt,
      candles: [...pre, ...subsequent],
    });

    expect(res.state).toBe("untriggered");
    expect(res.reason).toContain("Stop-Loss");
  });

  it("keeps setup pending during calm 8-bar consolidation and cancels only on TP1 missed-move or full horizon", () => {
    const t0 = 1_798_000_000;
    const pre = makeBars(20, t0 - 20 * 3600);
    const createdAt = new Date(t0 * 1000).toISOString();

    // 8 calm consolidation bars (well inside 24-bar horizon, SL & TP1 untouched) -> STILL VALID (pending)
    const calmBars: OhlcvBar[] = Array.from({ length: 8 }, (_, i) => ({
      time: t0 + (i + 1) * 3600,
      open: 100,
      high: 100.5,
      low: 99.5,
      close: 100.1,
      volume: 800,
    }));

    const stillValid = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 97.0,
      target1: 104.0,
      confirmationPrice: 101.5,
      created_at: createdAt,
      candles: [...pre, ...calmBars],
      maxConfirmationBars: 24,
    });
    expect(stillValid.state).toBe("pending");

    // If TP1 is reached without confirmation -> untriggered (Missed Move)
    const missedMoveRes = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 97.0,
      target1: 104.0,
      confirmationPrice: 101.5,
      created_at: createdAt,
      candles: [
        ...pre,
        { time: t0 + 3600, open: 100.5, high: 104.5, low: 100.2, close: 101.0, volume: 900 },
      ],
      maxConfirmationBars: 24,
    });
    expect(missedMoveRes.state).toBe("untriggered");
    expect(missedMoveRes.reason).toContain("Missed Move");
  });

  it("raises conviction threshold by +6 only when >= 8 historical closed samples show negative expectancy", () => {
    const smallSample: CalibrationOutcomeSample[] = Array.from({ length: 5 }, () => ({
      symbol: "SOL/USDT",
      timeframe: "15m",
      regime: "ranging",
      status: "hit_sl",
      confidence: 58,
      realizedR: -1,
    }));
    expect(
      evaluateHistoricalExpectancyGate(smallSample, {
        timeframe: "15m",
        regime: "ranging",
      }).convictionThresholdDelta
    ).toBe(0);

    const losingBucket: CalibrationOutcomeSample[] = Array.from({ length: 10 }, (_, i) => ({
      symbol: "SOL/USDT",
      timeframe: "15m",
      regime: "ranging",
      status: i < 2 ? "hit_tp" : "hit_sl",
      confidence: 58,
      realizedR: i < 2 ? 1.5 : -1.0,
    }));
    const gate = evaluateHistoricalExpectancyGate(losingBucket, {
      timeframe: "15m",
      regime: "ranging",
    });
    expect(gate.convictionThresholdDelta).toBe(6);
    expect(gate.warning).toContain("Self-calibration guard");
  });

  it("detects institutional Demand (DBR/RBR) and Supply (RBD/DBD) zones under SMC with origin timestamps", () => {
    const t0 = 1_798_000_000;
    const bars: OhlcvBar[] = [];
    let p = 100;
    // 1. Prior drop (15 bars)
    for (let i = 0; i < 15; i++) {
      const open = p;
      const close = p - 0.6;
      bars.push({
        time: t0 + i * 3600,
        open,
        high: open + 0.2,
        low: close - 0.2,
        close,
        volume: 1000,
      });
      p = close;
    }
    // 2. Tight 2-candle base (Demand base)
    const baseTime = t0 + 15 * 3600;
    bars.push({ time: baseTime, open: p, high: p + 0.15, low: p - 0.25, close: p - 0.05, volume: 800 });
    bars.push({ time: t0 + 16 * 3600, open: p - 0.05, high: p + 0.2, low: p - 0.2, close: p + 0.05, volume: 850 });
    // 3. Explosive bullish departure (DBR Demand)
    bars.push({ time: t0 + 17 * 3600, open: p + 0.05, high: p + 2.6, low: p, close: p + 2.4, volume: 2400 });
    bars.push({ time: t0 + 18 * 3600, open: p + 2.4, high: p + 4.8, low: p + 2.2, close: p + 4.5, volume: 2200 });
    p = p + 4.5;
    // 4. Subsequent bars staying above demand zone
    for (let i = 19; i < 40; i++) {
      const open = p;
      const close = p + Math.sin(i / 2) * 0.3 + 0.1;
      bars.push({
        time: t0 + i * 3600,
        open,
        high: Math.max(open, close) + 0.3,
        low: Math.min(open, close) - 0.2,
        close,
        volume: 1100,
      });
      p = close;
    }

    const report = analyzeTechnicalSignals("SUI/USDT", "futures", "1h", bars);
    const demandZones = (report.smc.supplyDemandZones ?? []).filter(
      (z) => z.type === "demand"
    );
    expect(demandZones.length).toBeGreaterThanOrEqual(1);
    expect(demandZones[0].pattern).toBe("DBR");
    expect(demandZones[0].fresh).toBe(true);
    expect(demandZones[0].time).toBe(baseTime);
  });

  it("confirms real-market breakout at 1.25x volume and ~0.60 body position (no false missed move)", () => {
    const t0 = 1_798_000_000;
    const pre = makeBars(20, t0 - 20 * 3600);
    const createdAt = new Date(t0 * 1000).toISOString();

    const subsequent: OhlcvBar[] = [
      { time: t0 + 3600, open: 100.0, high: 102.0, low: 99.5, close: 101.05, volume: 1250 },
    ];

    const res = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 98.0,
      target1: 104.0,
      confirmationPrice: 101.0,
      created_at: createdAt,
      candles: [...pre, ...subsequent],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 24,
    });
    expect(res.state).toBe("confirmed");
    expect(res.confirmedPrice).toBe(101.05);
  });

  it("confirms on 2-bar sustained acceptance with steady ~0.95x volume", () => {
    const t0 = 1_798_000_000;
    const pre = makeBars(20, t0 - 20 * 3600);
    const createdAt = new Date(t0 * 1000).toISOString();

    const subsequent: OhlcvBar[] = [
      { time: t0 + 3600, open: 100.5, high: 101.8, low: 100.4, close: 101.1, volume: 950 },
      { time: t0 + 7200, open: 101.1, high: 101.9, low: 100.9, close: 101.4, volume: 920 },
    ];

    const res = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 98.0,
      target1: 104.0,
      confirmationPrice: 101.0,
      created_at: createdAt,
      candles: [...pre, ...subsequent],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 24,
    });
    expect(res.state).toBe("confirmed");
    expect(res.confirmedPrice).toBe(101.4);
  });

  it("does not lock out later confirmation after an initial weak breakout candle", () => {
    const t0 = 1_798_000_000;
    const pre = makeBars(20, t0 - 20 * 3600);
    const createdAt = new Date(t0 * 1000).toISOString();

    const subsequent: OhlcvBar[] = [
      // Bar 1: clears level with weak upper wick & low volume
      { time: t0 + 3600, open: 100.8, high: 102.5, low: 100.6, close: 101.05, volume: 600 },
      // Bar 2: dips back below confirmationPrice
      { time: t0 + 7200, open: 101.0, high: 101.1, low: 100.2, close: 100.6, volume: 700 },
      // Bar 3: strong expansion close confirms cleanly
      { time: t0 + 10800, open: 100.6, high: 102.2, low: 100.5, close: 102.0, volume: 1500 },
    ];

    const res = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 98.0,
      target1: 104.0,
      confirmationPrice: 101.0,
      created_at: createdAt,
      candles: [...pre, ...subsequent],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 24,
    });
    expect(res.state).toBe("confirmed");
    expect(res.confirmedPrice).toBe(102.0);
  });
});
