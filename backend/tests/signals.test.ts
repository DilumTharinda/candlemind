import { afterEach, describe, expect, it, vi } from "vitest";

import app from "../src/index";
import * as marketData from "../src/services/exchange/marketData";
import { analyzeFibonacci } from "../src/services/fibonacci";
import {
  computeIndicatorSummary,
  type OhlcvBar,
} from "../src/services/indicators";
import { detectAllPatterns } from "../src/services/patterns";
import { analyzeTechnicalSignals } from "../src/services/trend-follower";
import { analyzeSmc } from "../src/services/smc";

function generateUptrendBars(count = 120, startPrice = 100): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = startPrice;
  const baseTime = 1730000000;
  for (let i = 0; i < count; i++) {
    // Oscillating uptrend with clear swings and impulsive legs
    const wave = Math.sin(i * 0.45) * 3.5;
    const open = price;
    const close = Math.max(10, startPrice + i * 0.8 + wave);
    const high = Math.max(open, close) + 1.2;
    const low = Math.min(open, close) - 1.1;
    bars.push({
      time: baseTime + i * 3600,
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 7) * 250,
    });
    price = close;
  }
  return bars;
}

describe("Phase 5 — Deterministic Indicator, Pattern, SMC & Fibonacci Engine", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("computes accurate indicators, trend rating, and regime on an uptrend", () => {
    const bars = generateUptrendBars(220, 100);
    const ind = computeIndicatorSummary(bars);

    expect(ind.ema.ema20).not.toBeNull();
    expect(ind.ema.ema50).not.toBeNull();
    expect(ind.ema.ema200).not.toBeNull();
    expect(ind.ema.ema20!).toBeGreaterThan(ind.ema.ema50!);
    expect(ind.ema.ema50!).toBeGreaterThan(ind.ema.ema200!);
    expect(ind.oscillators.rsi14).toBeGreaterThan(50);
    expect(ind.volatility.atr14).toBeGreaterThan(0);
    expect(ind.rating.score).toBeGreaterThan(0);
    expect(["buy", "strong_buy"]).toContain(ind.rating.overall);
  });

  it("detects Bullish Engulfing candlestick pattern deterministically", () => {
    const bars = generateUptrendBars(30, 100);
    // Replace final two candles with a textbook Bullish Engulfing
    const t = bars[bars.length - 1].time;
    bars[bars.length - 2] = {
      time: t - 3600,
      open: 120,
      high: 121,
      low: 115,
      close: 116,
      volume: 1000,
    };
    bars[bars.length - 1] = {
      time: t,
      open: 115.5,
      high: 123,
      low: 115,
      close: 122.5,
      volume: 2400,
    };

    const patterns = detectAllPatterns(bars);
    const engulfing = patterns.find((p) => p.name === "Bullish Engulfing");
    expect(engulfing).toBeDefined();
    expect(engulfing?.bias).toBe("bullish");
    expect(engulfing?.confidence).toBeGreaterThanOrEqual(80);
  });

  it("detects SMC BOS/Order Blocks, Fair Value Gaps, and Wyckoff phase", () => {
    const bars = generateUptrendBars(90, 100);
    // Inject a clean bullish Fair Value Gap (candle i low > candle i-2 high)
    const idx = bars.length - 4;
    bars[idx - 2].high = 160;
    bars[idx - 1].open = 160;
    bars[idx - 1].close = 172;
    bars[idx - 1].high = 173;
    bars[idx - 1].low = 159.5;
    bars[idx].low = 168;
    bars[idx].open = 171;
    bars[idx].close = 175;
    bars[idx].high = 176;

    const smc = analyzeSmc(bars);
    expect(smc.events.length).toBeGreaterThan(0);
    expect(smc.fairValueGaps.length).toBeGreaterThan(0);
    expect(["accumulation", "markup", "distribution", "markdown"]).toContain(
      smc.wyckoffPhase
    );
  });

  it("computes Fibonacci retracements, Golden Pocket, and extensions", () => {
    const bars = generateUptrendBars(80, 100);
    const fib = analyzeFibonacci(bars);

    expect(fib).not.toBeNull();
    expect(fib!.direction).toBe("uptrend");
    expect(fib!.retracements.length).toBe(7);
    expect(fib!.extensions.length).toBe(4);
    expect(fib!.goldenPocket.top).toBeGreaterThan(fib!.goldenPocket.bottom);
    expect(fib!.extensions[0].price).toBeGreaterThan(fib!.swingHigh.price);
  });

  it("aggregates full TechnicalSignalsReport with valid structural SL/TP R:R framing", () => {
    const bars = generateUptrendBars(150, 200);
    const report = analyzeTechnicalSignals("BTC/USDT", "spot", "1h", bars);

    expect(report.symbol).toBe("BTC/USDT");
    expect(report.disclaimer).toContain("not financial advice");
    expect(report.tradeFraming.long.stopLoss).toBeLessThan(
      report.tradeFraming.long.entry
    );
    expect(report.tradeFraming.long.target1).toBeGreaterThan(
      report.tradeFraming.long.entry
    );
    expect(report.tradeFraming.long.riskReward1).toBeGreaterThan(1);
    expect(report.tradeFraming.short.stopLoss).toBeGreaterThan(
      report.tradeFraming.short.entry
    );
  });

  it("exposes GET /api/v1/market/signals and GET /api/v1/market/mtf-alignment", async () => {
    const bars = generateUptrendBars(100, 100);
    const mockDtos = bars.map((b) => ({
      timestamp: new Date(b.time * 1000).toISOString(),
      time: b.time,
      open: String(b.open),
      high: String(b.high),
      low: String(b.low),
      close: String(b.close),
      volume: String(b.volume),
    }));

    vi.spyOn(marketData, "fetchCandlesFromExchange").mockResolvedValue(mockDtos);

    const sigRes = await app.request(
      "/api/v1/market/signals?symbol=BTC/USDT&timeframe=1h&market=spot"
    );
    expect(sigRes.status).toBe(200);
    const sigJson = (await sigRes.json()) as {
      symbol: string;
      summary: { rating: string };
      smc: { wyckoffPhase: string };
    };
    expect(sigJson.symbol).toBe("BTC/USDT");
    expect(sigJson.summary.rating).toBeTruthy();
    expect(sigJson.smc.wyckoffPhase).toBeTruthy();

    const mtfRes = await app.request(
      "/api/v1/market/mtf-alignment?symbol=BTC/USDT&market=spot"
    );
    expect(mtfRes.status).toBe(200);
    const mtfJson = (await mtfRes.json()) as {
      confluenceScore: number;
      timeframes: Array<{ timeframe: string }>;
    };
    expect(mtfJson.timeframes.length).toBe(5);
    expect(mtfJson.confluenceScore).toBeGreaterThanOrEqual(0);
  });
});
