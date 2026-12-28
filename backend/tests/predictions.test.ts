import { afterEach, describe, expect, it, vi } from "vitest";

import app from "../src/index";
import {
  analyzeMacroFundamentals,
  applyRiskRewardGateAndAssemble,
  computeDeterministicVerdict,
} from "../src/services/vector-engine";
import { signAccessToken } from "../src/services/auth/tokens";
import type { OhlcvBar } from "../src/services/indicators";
import { analyzeTechnicalSignals } from "../src/services/trend-follower";

function makeUptrendBars(count = 120): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = 42000;
  const startSec = Math.floor(Date.now() / 1000) - (count + 4) * 3600;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 3.2) * 260;
    const open = price;
    const close = price + 52 + wave * 0.5;
    const high = Math.max(open, close) + 120;
    const low = Math.min(open, close) - 110;
    bars.push({
      time: startSec + i * 3600,
      open,
      high,
      low,
      close,
      volume: 1000 + (i % 7) * 150,
    });
    price = close;
  }
  // Realistic pullback toward EMA20 followed by a healthy continuation bounce (avoids RSI=100 climax top)
  if (bars.length >= 4) {
    const tLast = bars[bars.length - 1].time;
    const p0 = price;
    bars.push({ time: tLast + 3600, open: p0, high: p0 + 60, low: p0 - 260, close: p0 - 200, volume: 1100 });
    bars.push({ time: tLast + 7200, open: p0 - 200, high: p0 - 140, low: p0 - 380, close: p0 - 320, volume: 1050 });
    bars.push({ time: tLast + 10800, open: p0 - 320, high: p0 + 60, low: p0 - 340, close: p0 + 40, volume: 2150 });
  }
  return bars;
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("Phase 7 — AI Prediction Engine MVP (FR-11 to FR-15, FR-17 to FR-21)", () => {
  it("anchors LONG setup to verified Phase 5 structural levels when R:R passes FR-15", () => {
    const bars = makeUptrendBars();
    const signals = analyzeTechnicalSignals("BTC/USDT", "spot", "1h", bars);

    const result = applyRiskRewardGateAndAssemble({
      id: "pred-1",
      symbol: "BTC/USDT",
      market: "spot",
      timeframe: "1h",
      minRiskReward: 1.5,
      modelUsed: "gemini-2.5-flash",
      verdict: {
        direction: "long",
        confidence: 78,
        headline: "Bullish continuation above structural support",
        explanation:
          "Price maintains bullish market structure with positive momentum and aligned EMAs.",
        no_trade_reason: null,
        key_factors: {
          bullish: ["EMA stack aligned bullishly"],
          bearish: ["Minor resistance overhead"],
        },
        risk_warnings: [],
      },
      signals,
      mtf: {
        symbol: "BTC/USDT",
        market: "spot",
        analyzedAt: new Date().toISOString(),
        overallBias: "bullish",
        confluenceScore: 75,
        timeframes: [],
      },
      supporting: null,
    });

    expect(result.direction).toBe("long");
    expect(["active", "pending_confirmation"]).toContain(result.status);
    expect(result.entry_price).toBe(signals.tradeFraming.long.entry);
    expect(result.stop_loss).toBe(signals.tradeFraming.long.stopLoss);
    expect(result.targets).toHaveLength(2);
    expect(result.targets[0].price).toBe(signals.tradeFraming.long.target1);
    expect(result.disclaimer.toLowerCase()).toContain("not financial advice");
  });

  it("enforces FR-15 minimum R:R gate by downgrading low-R:R setups to no_trade", () => {
    const bars = makeUptrendBars();
    const signals = analyzeTechnicalSignals("BTC/USDT", "spot", "1h", bars);

    const result = applyRiskRewardGateAndAssemble({
      id: "pred-low-rr",
      symbol: "BTC/USDT",
      market: "spot",
      timeframe: "1h",
      minRiskReward: signals.tradeFraming.long.riskReward2 + 1,
      modelUsed: "gemini-2.5-flash",
      verdict: {
        direction: "long",
        confidence: 82,
        headline: "Bullish setup",
        explanation:
          "Bullish structure detected, testing minimum risk-reward threshold enforcement.",
        no_trade_reason: null,
        key_factors: { bullish: ["Uptrend"], bearish: [] },
        risk_warnings: [],
      },
      signals,
      mtf: null,
      supporting: null,
    });

    expect(result.direction).toBe("no_trade");
    expect(result.status).toBe("skipped_low_rr");
    expect(result.stop_loss).toBeNull();
    expect(result.targets).toHaveLength(0);
    expect(result.no_trade_reason).toContain("Risk/Reward gate");
  });

  it("rejects unauthenticated requests to POST /api/v1/predictions/analyze", async () => {
    const res = await app.request(
      "/api/v1/predictions/analyze",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ symbol: "BTC/USDT", timeframe: "1h" }),
      },
      { JWT_SECRET: "test-secret-key-123456" }
    );
    expect(res.status).toBe(401);
  });

  it("returns 503 AI_NOT_CONFIGURED when GEMINI_API_KEY is missing", async () => {
    const token = await signAccessToken(
      { sub: "user-1", email: "trader@candlemind.ai" },
      "test-secret-key-123456"
    );

    const res = await app.request(
      "/api/v1/predictions/analyze",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ symbol: "BTC/USDT", timeframe: "1h" }),
      },
      { JWT_SECRET: "test-secret-key-123456" }
    );

    expect(res.status).toBe(503);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("AI_NOT_CONFIGURED");
  });

  it("runs POST /api/v1/predictions/analyze end-to-end with mocked market & Gemini responses", async () => {
    const bars = makeUptrendBars(100);
    const token = await signAccessToken(
      { sub: "user-1", email: "trader@candlemind.ai" },
      "test-secret-key-123456"
    );

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        direction: "long",
                        confidence: 74,
                        headline: "BTC/USDT bullish trend continuation setup",
                        explanation:
                          "Price is trending higher with supportive structure and positive momentum across indicators.",
                        no_trade_reason: null,
                        key_factors: {
                          bullish: ["Higher highs and higher lows on 1h"],
                          bearish: ["Approaching upper volatility band"],
                        },
                        risk_warnings: ["Manage position size around news releases."],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url.includes("kucoin.com/api/v1/market/candles")) {
        const kucoinRows = bars
          .slice()
          .reverse()
          .map((b) => [
            String(b.time),
            String(b.open),
            String(b.close),
            String(b.high),
            String(b.low),
            String(b.volume),
            "0",
          ]);
        return new Response(
          JSON.stringify({ code: "200000", data: kucoinRows }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const res = await app.request(
      "/api/v1/predictions/analyze",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          symbol: "BTC/USDT",
          market: "spot",
          timeframe: "1h",
          minRiskReward: 1.5,
        }),
      },
      {
        JWT_SECRET: "test-secret-key-123456",
        GEMINI_API_KEY: "test-gemini-key",
      }
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      prediction: {
        direction: string;
        confidence: number;
        targets: unknown[];
        model_used: string;
      };
    };
    expect(body.prediction.direction).toBe("long");
    expect(body.prediction.confidence).toBeGreaterThanOrEqual(52);
    expect(body.prediction.targets).toHaveLength(2);
    expect(body.prediction.model_used).toBe("gemini-3.5-flash-lite");
  });

  it("produces 100% deterministic, identical verdicts across consecutive runs on the same data", () => {
    const bars = makeUptrendBars(120);
    const signals = analyzeTechnicalSignals("DOGE/USDT", "spot", "1h", bars);

    const run1 = computeDeterministicVerdict({
      signals,
      mtf: null,
      news: [],
      supporting: null,
      minRiskReward: 1.5,
    });
    const run2 = computeDeterministicVerdict({
      signals,
      mtf: null,
      news: [],
      supporting: null,
      minRiskReward: 1.5,
    });

    expect(run1).toEqual(run2);
    expect(["long", "short", "no_trade"]).toContain(run1.direction);
  });

  it("scores war & oil shock headlines as bearish headwind for crypto and bullish safe-haven for Gold", () => {
    const shockNews = [
      {
        id: "n1",
        source: "macro_finance_rss",
        publisher: "Reuters",
        title: "Middle East war escalation sparks missile strikes near Strait of Hormuz",
        summary: "Oil surges sharply as geopolitical conflict deepens.",
        url: "https://example.com/1",
        image_url: null,
        published_at: new Date().toISOString(),
        sentiment_score: -0.7,
        sentiment_label: "bearish" as const,
        related_symbols: [],
        is_listing_event: false,
        listing_type: null,
      },
      {
        id: "n2",
        source: "macro_finance_rss",
        publisher: "Bloomberg",
        title: "War sanctions tighten as crude oil jumps on supply crisis",
        summary: "Global stock markets face risk-off selling pressure.",
        url: "https://example.com/2",
        image_url: null,
        published_at: new Date().toISOString(),
        sentiment_score: -0.6,
        sentiment_label: "bearish" as const,
        related_symbols: [],
        is_listing_event: false,
        listing_type: null,
      },
    ];

    const cryptoMacro = analyzeMacroFundamentals({
      symbol: "BTC/USDT",
      market: "spot",
      macroNews: shockNews,
      supporting: null,
    });
    const goldMacro = analyzeMacroFundamentals({
      symbol: "GC=F",
      market: "commodities",
      macroNews: shockNews,
      supporting: null,
    });

    expect(cryptoMacro.warGeopoliticalRisk).toBe("high");
    expect(cryptoMacro.score).toBeLessThan(0);
    expect(cryptoMacro.warnings.length).toBeGreaterThan(0);
    expect(goldMacro.score).toBeGreaterThan(0);
  });

  it("handles POST /api/v1/predictions/chat with grounded reply", async () => {
    const token = await signAccessToken(
      { sub: "user-1", email: "trader@candlemind.ai" },
      "test-secret-key-123456"
    );

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        reply:
                          "If support breaks on a 1h close, the bullish structure is invalidated and waiting for a retest is safer.",
                        suggested_direction: null,
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const res = await app.request(
      "/api/v1/predictions/chat",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          symbol: "BTC/USDT",
          market: "spot",
          timeframe: "1h",
          message: "What invalidates this long setup?",
        }),
      },
      {
        JWT_SECRET: "test-secret-key-123456",
        GEMINI_API_KEY: "test-gemini-key",
      }
    );

    expect(res.status).toBe(200);
    const body = (await res.json()) as { reply: string; model_used: string };
    expect(body.reply).toContain("invalidated");
    expect(body.model_used).toBe("gemini-3.5-flash-lite");
  });
});
