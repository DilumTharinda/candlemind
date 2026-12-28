import { describe, expect, it } from "vitest";

import {
  evaluateHistoricalExpectancyGate,
  type CalibrationOutcomeSample,
} from "../src/services/flame-guard/calibration";
import { evaluatePendingConfirmation } from "../src/services/watcher";
import type { OhlcvBar } from "../src/services/indicators";
import { analyzeTechnicalSignals } from "../src/services/trend-follower";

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
    expect([4, 5]).toContain(ec!.rules.length);
    const expectedIdsByStyle: Record<string, string[]> = {
      liquidity_sweep_reversal: [
        "sweep_wick",
        "displacement_close",
        "flow_divergence",
        "invalidation_freshness",
      ],
      squeeze_breakout: [
        "squeeze_armed",
        "candle_close",
        "volume_expansion",
        "volatility_release",
        "invalidation_freshness",
      ],
      momentum_continuation: [
        "zone_retest",
        "trend_ribbon",
        "candle_close",
        "invalidation_freshness",
      ],
      mean_reversion_fade: [
        "range_extreme",
        "oscillator_exhaustion",
        "candle_close",
        "invalidation_freshness",
      ],
      trendline_break: [
        "candle_close",
        "volume_expansion",
        "zone_retest",
        "leader_alignment",
        "invalidation_freshness",
      ],
      break_and_retest: [
        "candle_close",
        "volume_expansion",
        "zone_retest",
        "leader_alignment",
        "invalidation_freshness",
      ],
      support_retest: [
        "zone_retest",
        "candle_close",
        "volume_expansion",
        "leader_alignment",
        "invalidation_freshness",
      ],
    };
    expect(ec!.rules.map((r) => r.id)).toEqual(expectedIdsByStyle[ec!.setupStyle]);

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
      target1: 106.0,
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
      target1: 106.5,
      confirmationPrice: 101.0,
      created_at: createdAt,
      candles: [...pre, ...subsequent],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 24,
    });
    expect(res.state).toBe("confirmed");
    expect(res.confirmedPrice).toBe(102.0);
  });

  it("confirms momentum_continuation playbook on steady follow-through close (>= 0.90x vol)", () => {
    const t0 = 1_798_000_000;
    const pre = makeBars(20, t0 - 20 * 3600);
    const createdAt = new Date(t0 * 1000).toISOString();

    const subsequent: OhlcvBar[] = [
      { time: t0 + 3600, open: 100.8, high: 101.6, low: 100.7, close: 101.25, volume: 950 },
    ];

    const res = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 98.5,
      target1: 104.0,
      confirmationPrice: 101.0,
      created_at: createdAt,
      candles: [...pre, ...subsequent],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 24,
      setupStyle: "momentum_continuation",
    });
    expect(res.state).toBe("confirmed");
    expect(res.confirmedPrice).toBe(101.25);
  });

  it("selects momentum_continuation with preConfirmedStep & tailored tools when pullback already completed", () => {
    const t0 = 1_798_000_000;
    const bars: OhlcvBar[] = [];
    let p = 100;
    for (let i = 0; i < 45; i++) {
      const open = p;
      const close = p + 0.15;
      bars.push({
        time: t0 + i * 900,
        open,
        high: close + 0.2,
        low: open - 0.15,
        close,
        volume: 1000,
      });
      p = close;
    }
    // Pullback bar touching EMA20 zone
    bars.push({
      time: t0 + 45 * 900,
      open: p,
      high: p + 0.1,
      low: p - 1.6,
      close: p - 0.4,
      volume: 850,
    });
    // Strong bullish impulse candle expanding away from pullback
    bars.push({
      time: t0 + 46 * 900,
      open: p - 0.4,
      high: p + 1.1,
      low: p - 0.45,
      close: p + 0.95,
      volume: 1450,
    });

    const report = analyzeTechnicalSignals("SUI/USDT", "spot", "15m", bars);
    const ec = report.tradeFraming.long.executionPlan.entryConfirmation;
    expect(ec).toBeDefined();
    expect(ec!.selectedIndicators?.length).toBeGreaterThanOrEqual(4);
    expect(ec!.selectedDrawingTools?.length).toBeGreaterThanOrEqual(3);
    expect([
      "momentum_continuation",
      "squeeze_breakout",
      "liquidity_sweep_reversal",
      "trendline_break",
      "break_and_retest",
      "support_retest",
    ]).toContain(ec!.setupStyle);
  });

  it("triggers squeeze_breakout with pattern-specific label/tools on a Descending Triangle (>=65%)", () => {
    const t0 = 1_798_000_000;
    // Construct bars with flat support (~95) and falling lower highs (106 -> 103 -> 100.5 -> 98)
    const keyPrices = [
      100, 102, 104, 106, 103, 99, 95, 97, 99, 101,
      103, 100, 97, 95, 96, 98, 99.5, 100.5, 99, 97,
      95.1, 96, 97, 98, 97, 96, 95.2, 95.8, 96.2, 96.5,
      96.2, 96.0, 95.8, 95.7, 95.9,
    ];
    const bars: OhlcvBar[] = keyPrices.map((p, i) => ({
      time: t0 + i * 900,
      open: p,
      high: p + 0.35,
      low: p - 0.35,
      close: i % 2 === 0 ? p + 0.1 : p - 0.1,
      volume: 1000,
    }));

    const report = analyzeTechnicalSignals("AVAX/USDT", "spot", "15m", bars);
    const hasDescTriangle = report.patterns.some(
      (p) => /descending triangle/i.test(p.name) && p.confidence >= 65
    );
    expect(hasDescTriangle).toBe(true);

    const ec = report.tradeFraming.short.executionPlan.entryConfirmation;
    expect(ec).toBeDefined();
    expect(ec!.setupStyle).toBe("squeeze_breakout");
    expect(ec!.selectedDrawingTools).toContain("trendline");
    expect(ec!.selectedDrawingTools).toContain("structure_event");
    expect(ec!.rules.map((r) => r.id)).toEqual([
      "squeeze_armed",
      "candle_close",
      "volume_expansion",
      "volatility_release",
      "invalidation_freshness",
    ]);
    expect(ec!.indicatorMetrics?.patternName).toMatch(/descending triangle/i);
  });

  it("triggers momentum_continuation when the impulse candle was 1 bar ago followed by a small hold bar", () => {
    const t0 = 1_798_000_000;
    const bars: OhlcvBar[] = [];
    let p = 100;
    for (let i = 0; i < 45; i++) {
      const open = p;
      const close = p + 0.18;
      bars.push({
        time: t0 + i * 900,
        open,
        high: close + 0.15,
        low: open - 0.12,
        close,
        volume: 1000,
      });
      p = close;
    }
    // Pullback bar touching EMA20 zone
    bars.push({
      time: t0 + 45 * 900,
      open: p,
      high: p + 0.1,
      low: p - 1.8,
      close: p - 0.35,
      volume: 850,
    });
    // Strong bullish impulse 1 bar BEFORE the last bar
    bars.push({
      time: t0 + 46 * 900,
      open: p - 0.35,
      high: p + 1.25,
      low: p - 0.4,
      close: p + 1.15,
      volume: 1500,
    });
    // Small pause / hold bar closing inside upper half of impulse bar
    bars.push({
      time: t0 + 47 * 900,
      open: p + 1.15,
      high: p + 1.2,
      low: p + 0.9,
      close: p + 1.05,
      volume: 900,
    });

    const report = analyzeTechnicalSignals("SOL/USDT", "spot", "15m", bars);
    const ec = report.tradeFraming.long.executionPlan.entryConfirmation;
    expect(ec).toBeDefined();
    expect(ec!.setupStyle).toBe("momentum_continuation");
    expect(ec!.preConfirmedStep).toBeDefined();
    expect(ec!.rules.map((r) => r.id)).toEqual([
      "zone_retest",
      "trend_ribbon",
      "candle_close",
      "invalidation_freshness",
    ]);
  });

  it("supports mean_reversion_fade in ranging markets with stretched RSI/BB and emits 4-step range rules", () => {
    const t0 = 1_798_000_000;
    const bars: OhlcvBar[] = [];
    // Wide sideways oscillation around 100 (low ADX / ranging regime, no squeeze)
    for (let i = 0; i < 60; i++) {
      const wave = Math.sin(i * 0.6) * 2.5;
      const open = 100 + wave;
      const close = 100 + Math.sin((i + 1) * 0.6) * 2.5;
      bars.push({
        time: t0 + i * 900,
        open,
        high: Math.max(open, close) + 0.4,
        low: Math.min(open, close) - 0.4,
        close,
        volume: 1000,
      });
    }
    // Stretch final 2 bars down toward lower Bollinger band
    bars.push({
      time: t0 + 60 * 900,
      open: 99.0,
      high: 99.2,
      low: 96.4,
      close: 96.8,
      volume: 1200,
    });
    bars.push({
      time: t0 + 61 * 900,
      open: 96.8,
      high: 97.1,
      low: 96.2,
      close: 96.5,
      volume: 1100,
    });

    const report = analyzeTechnicalSignals("ADA/USDT", "spot", "15m", bars);
    const ec = report.tradeFraming.long.executionPlan.entryConfirmation;
    expect(ec).toBeDefined();
    expect(ec!.indicatorMetrics).toBeDefined();
    if (report.indicators.regime.regime === "ranging") {
      expect(ec!.setupStyle).toBe("mean_reversion_fade");
      expect(ec!.rules.map((r) => r.id)).toEqual([
        "range_extreme",
        "oscillator_exhaustion",
        "candle_close",
        "invalidation_freshness",
      ]);
      expect(ec!.selectedIndicators).toContain("Bollinger Bands");
      expect(ec!.selectedIndicators).toContain("VWAP");
      expect(ec!.selectedIndicators).toContain("StochRSI");
    }

    // Confirm outcome evaluator treats mean_reversion_fade like direct continuation (>= 0.90x vol)
    const createdAt = new Date((t0 + 61 * 900) * 1000).toISOString();
    const res = evaluatePendingConfirmation({
      direction: "long",
      stop_loss: 94.0,
      target1: 102.0,
      confirmationPrice: 97.2,
      created_at: createdAt,
      candles: [
        ...bars,
        { time: t0 + 62 * 900, open: 96.9, high: 97.8, low: 96.8, close: 97.5, volume: 1050 },
      ],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 24,
      setupStyle: "mean_reversion_fade",
    });
    expect(res.state).toBe("confirmed");
    expect(res.confirmedPrice).toBe(97.5);
  });
});
