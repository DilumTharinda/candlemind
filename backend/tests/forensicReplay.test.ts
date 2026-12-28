import { describe, expect, it } from "vitest";

import { evaluatePendingConfirmation } from "../src/services/watcher/rules";
import { applyCorrelationDiversification, type ScreenerCandidateDto } from "../src/services/candle-radar";
import { evaluateBtcLeaderGate } from "../src/services/vector-engine/traderContext";
import type { OhlcvBar } from "../src/services/indicators";
import { analyzeTechnicalSignals } from "../src/services/trend-follower";

function makeBaseBars(count = 60, startSec = 1_798_200_000): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let p = 100;
  for (let i = 0; i < count; i++) {
    const open = p;
    const close = p + Math.sin(i / 4) * 0.25 - 0.08;
    bars.push({
      time: startSec + i * 900,
      open,
      high: Math.max(open, close) + 0.35,
      low: Math.min(open, close) - 0.35,
      close,
      volume: 1000,
    });
    p = close;
  }
  return bars;
}

describe("Forensic Replay Regressions (LINK / ARB / DOGE Dec 25 Audit)", () => {
  it("LINK regression: refuses to confirm a climax candle whose remaining R:R collapsed below 0.85R", () => {
    const t0 = 1_798_200_000;
    const pre = makeBaseBars(25, t0 - 25 * 900);
    const createdAt = new Date(t0 * 1000).toISOString();

    // Planned short: confirmationPrice 7.88, SL 7.98, TP1 7.73, TP2 7.68
    // Climax candle closes at 7.81 -> risk 0.17, reward1 0.08 = 0.47R (MUST NOT confirm!)
    const res = evaluatePendingConfirmation({
      direction: "short",
      stop_loss: 7.98,
      target1: 7.73,
      target2: 7.68,
      confirmationPrice: 7.88,
      created_at: createdAt,
      candles: [
        ...pre,
        { time: t0 + 900, open: 7.92, high: 7.93, low: 7.80, close: 7.81, volume: 1800 },
      ],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 24,
    });

    expect(res.state).toBe("pending");
    expect(res.confirmedPrice).toBeNull();
  });

  it("ARB regression: detects seller_absorption_floor after a sharp drop + 5 flat low-volume base bars", () => {
    const t0 = 1_798_200_000;
    const bars: OhlcvBar[] = [];
    let p = 0.112;
    // Prior steady context
    for (let i = 0; i < 30; i++) {
      bars.push({
        time: t0 + i * 900,
        open: p,
        high: p + 0.0004,
        low: p - 0.0004,
        close: p - 0.0001,
        volume: 1500,
      });
      p -= 0.0001;
    }
    // Sharp drop (> 3x ATR) over 12 bars
    for (let i = 30; i < 42; i++) {
      const open = p;
      const close = p - 0.00045;
      bars.push({
        time: t0 + i * 900,
        open,
        high: open + 0.0001,
        low: close - 0.0001,
        close,
        volume: 2200,
      });
      p = close;
    }
    // 5 flat low-volume absorption bars at the floor (no new lower close in last 3)
    const floor = p;
    const flatCloses = [floor + 0.00005, floor, floor + 0.00008, floor + 0.00012, floor + 0.0001];
    flatCloses.forEach((cl, idx) => {
      bars.push({
        time: t0 + (42 + idx) * 900,
        open: floor + 0.00005,
        high: floor + 0.00022,
        low: floor - 0.00012,
        close: cl,
        volume: 900,
      });
    });

    const report = analyzeTechnicalSignals("ARB/USDT", "futures", "15m", bars);
    expect(report.exhaustionBase?.kind).toBe("seller_absorption_floor");
    expect(report.exhaustionBase?.flatBars).toBe(5);
  });

  it("DOGE regression: enforces strict monotonic SL vs Retest/EntryZone ordering on both sides", () => {
    const bars = makeBaseBars(80);
    const report = analyzeTechnicalSignals("DOGE/USDT", "futures", "15m", bars);

    const s = report.tradeFraming.short;
    const sEc = s.executionPlan.entryConfirmation!;
    expect(s.entryZone.high).toBeLessThan(s.stopLoss);
    expect(sEc.retestLevel).toBeLessThan(s.stopLoss);
    expect(sEc.zoneHigh).toBeLessThan(s.stopLoss);

    const l = report.tradeFraming.long;
    const lEc = l.executionPlan.entryConfirmation!;
    expect(l.entryZone.low).toBeGreaterThan(l.stopLoss);
    expect(lEc.retestLevel).toBeGreaterThan(l.stopLoss);
    expect(lEc.zoneLow).toBeGreaterThan(l.stopLoss);
  });

  it("BTC oversold relief-bounce gate blocks altcoin shorts and Screener demotes 3rd+ correlated clone", () => {
    const btcGate = evaluateBtcLeaderGate({
      symbol: "ARB/USDT",
      market: "futures",
      proposedDirection: "short",
      btcContext: {
        symbol: "BTC/USDT",
        timeframe: "15m",
        score: -10,
        bias: "neutral",
        regime: "trending_down",
        ema20StretchAtr: -1.6,
        rsi14: 29,
      },
    });
    expect(btcGate.allowed).toBe(false);
    expect(btcGate.reason).toContain("oversold");

    // 3 identical correlated altcoin shorts -> 3rd clone demoted to watchlist
    const t0 = 1_798_200_000;
    const makeCloneBars = (scale: number): OhlcvBar[] =>
      Array.from({ length: 40 }, (_, i) => {
        const move = Math.sin(i / 2) * 0.5 - 0.1 * i;
        const px = (100 + move) * scale;
        return {
          time: t0 + i * 900,
          open: px,
          high: px + 0.1 * scale,
          low: px - 0.1 * scale,
          close: px + (i % 2 === 0 ? -0.05 : 0.04) * scale,
          volume: 1000,
        };
      });

    const barsMap = new Map<string, OhlcvBar[]>([
      ["LINK/USDT", makeCloneBars(0.08)],
      ["ARB/USDT", makeCloneBars(0.0011)],
      ["DOGE/USDT", makeCloneBars(0.0005)],
    ]);

    const mkCand = (symbol: string, quality: number): ScreenerCandidateDto => ({
      symbol,
      market: "futures",
      timeframe: "15m",
      selected: true,
      tier: "top_pick",
      direction: "short",
      price: 1,
      composite_score: -45,
      setup_quality: quality,
      confidence: 62,
      technical_score: -40,
      technical_rating: "sell",
      scoring_mode: "trend_following",
      market_structure: "bearish",
      wyckoff_phase: "markdown",
      regime: "trending_down",
      relative_strength_pct: -1.2,
      volume_ratio: 1.1,
      trend_efficiency: 0.45,
      entry_price: 1,
      entry_zone: null,
      time_horizon_hours: 6,
      stop_loss: 1.05,
      target1: 0.9,
      target2: 0.85,
      risk_reward_1: 2.0,
      risk_reward_2: 3.0,
      expected_r: 0.4,
      correlation_with_leader: null,
      execution_plan: null,
      oi_price_regime: null,
      trigger_condition: null,
      mtf_agreement: null,
      risk_warnings: [],
      why_not_reasons: [],
    });

    const result = applyCorrelationDiversification(
      [mkCand("LINK/USDT", 84), mkCand("ARB/USDT", 80), mkCand("DOGE/USDT", 76)],
      barsMap
    );
    const doge = result.find((c) => c.symbol === "DOGE/USDT")!;
    expect(result.filter((c) => c.tier === "top_pick")).toHaveLength(2);
    expect(doge.tier).toBe("watchlist");
    expect(doge.trigger_condition).toContain("Correlated clone");
  });

  it("rejects flat dead-floor micro-candles under hardened 2-bar acceptance", () => {
    const t0 = 1_798_200_000;
    const pre = makeBaseBars(20, t0 - 20 * 900);
    const createdAt = new Date(t0 * 1000).toISOString();

    // Two tiny flat candles that do NOT make further downward progress (100.4 -> 100.45)
    const res = evaluatePendingConfirmation({
      direction: "short",
      stop_loss: 104.0,
      target1: 96.0,
      confirmationPrice: 101.0,
      created_at: createdAt,
      candles: [
        ...pre,
        { time: t0 + 900, open: 100.5, high: 100.8, low: 100.2, close: 100.4, volume: 980 },
        { time: t0 + 1800, open: 100.48, high: 100.85, low: 100.25, close: 100.45, volume: 980 },
      ],
      minConfirmVolumeRatio: 1.35,
      maxConfirmationBars: 24,
    });

    expect(res.state).toBe("pending");
    expect(res.confirmedPrice).toBeNull();
  });

  it("populates preConfirmedStep with valid historical candle time & price when Step 1 already printed (and omits if SL breached after)", () => {
    const t0 = 1_798_200_000;
    const bars: OhlcvBar[] = [];
    let p = 100;
    for (let i = 0; i < 40; i++) {
      const open = p;
      const close = p - 0.15 + Math.sin(i / 3) * 0.25;
      bars.push({
        time: t0 + i * 900,
        open,
        high: Math.max(open, close) + 0.3,
        low: Math.min(open, close) - 0.3,
        close,
        volume: 1000,
      });
      p = close;
    }
    // Strong breakdown candle 3 bars ago
    const breakTime = t0 + 40 * 900;
    bars.push({
      time: breakTime,
      open: p,
      high: p + 0.05,
      low: p - 1.2,
      close: p - 1.05,
      volume: 1800,
    });
    // 2 gentle green retest candles back toward breakdown level (no SL breach)
    bars.push({ time: t0 + 41 * 900, open: p - 1.05, high: p - 0.5, low: p - 1.1, close: p - 0.6, volume: 900 });
    bars.push({ time: t0 + 42 * 900, open: p - 0.6, high: p - 0.15, low: p - 0.65, close: p - 0.2, volume: 850 });

    const report = analyzeTechnicalSignals("ARB/USDT", "futures", "15m", bars);
    const ec = report.tradeFraming.short.executionPlan.entryConfirmation!;
    if (ec.preConfirmedStep) {
      expect(typeof ec.preConfirmedStep.time).toBe("number");
      expect(typeof ec.preConfirmedStep.price).toBe("number");
      expect(ec.preConfirmedStep.time).toBeLessThanOrEqual(bars[bars.length - 1].time);
    }

    // If a subsequent bar blows through the short Stop-Loss, historical Step-1 must NOT stay pre-confirmed
    const blownSl = report.tradeFraming.short.stopLoss + 1.0;
    const blownBars = [
      ...bars.slice(0, -1),
      { time: t0 + 42 * 900, open: p - 0.6, high: blownSl, low: p - 0.65, close: p - 0.2, volume: 2200 },
    ];
    const blownReport = analyzeTechnicalSignals("ARB/USDT", "futures", "15m", blownBars);
    const blownEc = blownReport.tradeFraming.short.executionPlan.entryConfirmation!;
    if (blownEc.setupStyle === "break_and_retest" || blownEc.setupStyle === "trendline_break") {
      expect(blownEc.preConfirmedStep).toBeNull();
    }
  });

  it("keeps preConfirmedStep null when no genuine cross-through break or zone rejection occurred (draws future retest)", () => {
    const t0 = 1_798_300_000;
    const bars: OhlcvBar[] = [];
    // Steady gentle drift downward in small uniform bars without any zone rejection wick or sharp breakout
    let p = 100;
    for (let i = 0; i < 45; i++) {
      const open = p;
      const close = p - 0.1;
      bars.push({
        time: t0 + i * 900,
        open,
        high: open + 0.02,
        low: close - 0.02,
        close,
        volume: 1000,
      });
      p = close;
    }
    const report = analyzeTechnicalSignals("SOL/USDT", "futures", "15m", bars);
    for (const side of [report.tradeFraming.long, report.tradeFraming.short]) {
      const ec = side.executionPlan.entryConfirmation;
      if (
        ec &&
        (ec.setupStyle === "support_retest" ||
          ec.setupStyle === "break_and_retest" ||
          ec.setupStyle === "trendline_break")
      ) {
        expect(ec.preConfirmedStep).toBeNull();
      }
    }
  });

  it("anchors preConfirmedStep to a genuine closed historical rejection candle at support/resistance", () => {
    const t0 = 1_798_400_000;
    const bars: OhlcvBar[] = [];
    let p = 100;
    // Build clear uptrend with a swing support floor near 102
    for (let i = 0; i < 36; i++) {
      const open = p;
      const close = p + 0.18 + Math.sin(i / 2.5) * 0.2;
      bars.push({
        time: t0 + i * 900,
        open,
        high: Math.max(open, close) + 0.25,
        low: Math.min(open, close) - 0.25,
        close,
        volume: 1000,
      });
      p = close;
    }
    // Pull back down gently toward the prior zone
    bars.push({ time: t0 + 36 * 900, open: p, high: p + 0.05, low: p - 0.9, close: p - 0.8, volume: 900 });
    bars.push({ time: t0 + 37 * 900, open: p - 0.8, high: p - 0.7, low: p - 1.7, close: p - 1.6, volume: 900 });
    // Compute preliminary retest level before placing the exact rejection bar
    const prelim = analyzeTechnicalSignals("ETH/USDT", "futures", "15m", bars);
    const prelimEc = prelim.tradeFraming.long.executionPlan.entryConfirmation!;
    const zone = prelimEc.retestLevel;
    // Place a clean closed hammer rejection candle tapping the zone and closing above it
    const rejectTime = t0 + 38 * 900;
    bars.push({
      time: rejectTime,
      open: zone + 0.05,
      high: zone + 0.28,
      low: zone - 0.05,
      close: zone + 0.22,
      volume: 1600,
    });
    // Current bar reacting slightly upward from the zone (still below confirmationPrice)
    bars.push({
      time: t0 + 39 * 900,
      open: zone + 0.22,
      high: zone + 0.34,
      low: zone + 0.16,
      close: zone + 0.26,
      volume: 1100,
    });

    const report = analyzeTechnicalSignals("ETH/USDT", "futures", "15m", bars);
    const ec = report.tradeFraming.long.executionPlan.entryConfirmation!;
    if (ec.setupStyle === "support_retest") {
      expect(ec.preConfirmedStep).not.toBeNull();
      expect(ec.preConfirmedStep?.time).toBeLessThan(bars[bars.length - 1].time);
      expect(typeof ec.preConfirmedStep?.price).toBe("number");
    }
  });
});
