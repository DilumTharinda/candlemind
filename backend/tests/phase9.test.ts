import { describe, expect, it } from "vitest";

import app from "../src/index";
import {
  evaluateCandlesAgainstPrediction,
  generatePostOutcomeAiReview,
} from "../src/services/ai/outcomeEvaluator";
import { isAlertConditionMet } from "../src/services/alerts";
import { signAccessToken } from "../src/services/auth/tokens";

describe("Phase 9 — Track Record, Post-Outcome Review & Proximity Alerts (FR-41 to FR-44, FR-24)", () => {
  const baseSec = Math.floor(Date.now() / 1000) - 5 * 3600;
  const createdAt = new Date(baseSec * 1000).toISOString();

  it("marks LONG setup as hit_tp when TP1 and TP2 are reached chronologically", () => {
    const res = evaluateCandlesAgainstPrediction({
      direction: "long",
      entry_price: 100,
      stop_loss: 95,
      targets: [
        { target_index: 1, price: 105, risk_reward: 1.0 },
        { target_index: 2, price: 110, risk_reward: 2.0 },
      ],
      created_at: createdAt,
      timeframe: "1h",
      candles: [
        { time: baseSec, open: 100, high: 102, low: 98, close: 101, volume: 100 },
        { time: baseSec + 3600, open: 101, high: 106, low: 100, close: 105, volume: 120 },
        { time: baseSec + 7200, open: 105, high: 111, low: 104, close: 110, volume: 140 },
      ],
      nowMs: (baseSec + 10800) * 1000,
    });

    expect(res.status).toBe("hit_tp");
    expect(res.hitStopLoss).toBe(false);
    expect(res.highestTargetHit).toBe(2);
    expect(res.realizedR).toBe(2);
    expect(res.hitTargets).toHaveLength(2);
  });

  it("marks LONG setup as hit_sl with -1R when SL breaks before TP1", () => {
    const res = evaluateCandlesAgainstPrediction({
      direction: "long",
      entry_price: 100,
      stop_loss: 95,
      targets: [
        { target_index: 1, price: 108, risk_reward: 1.6 },
        { target_index: 2, price: 112, risk_reward: 2.4 },
      ],
      created_at: createdAt,
      timeframe: "1h",
      candles: [
        { time: baseSec, open: 100, high: 103, low: 97, close: 98, volume: 100 },
        { time: baseSec + 3600, open: 98, high: 99, low: 94, close: 94.5, volume: 150 },
      ],
      nowMs: (baseSec + 7200) * 1000,
    });

    expect(res.status).toBe("hit_sl");
    expect(res.hitStopLoss).toBe(true);
    expect(res.realizedR).toBe(-1);
    expect(res.hitTargets).toHaveLength(0);
  });

  it("applies conservative same-bar SL tie-breaker and detects partial R after TP1", () => {
    // Same-bar SL + TP -> SL wins conservatively
    const sameBar = evaluateCandlesAgainstPrediction({
      direction: "short",
      entry_price: 100,
      stop_loss: 105,
      targets: [
        { target_index: 1, price: 95, risk_reward: 1.0 },
        { target_index: 2, price: 90, risk_reward: 2.0 },
      ],
      created_at: createdAt,
      timeframe: "1h",
      candles: [
        { time: baseSec, open: 100, high: 106, low: 89, close: 102, volume: 200 },
      ],
      nowMs: (baseSec + 3600) * 1000,
    });
    expect(sameBar.status).toBe("hit_sl");
    expect(sameBar.realizedR).toBe(-1);

    // TP1 hit in bar 1, SL hit in bar 2 -> partial realized R (0.5 * 2.0 - 0.5 = 0.5)
    const partial = evaluateCandlesAgainstPrediction({
      direction: "short",
      entry_price: 100,
      stop_loss: 105,
      targets: [
        { target_index: 1, price: 90, risk_reward: 2.0 },
        { target_index: 2, price: 85, risk_reward: 3.0 },
      ],
      created_at: createdAt,
      timeframe: "1h",
      candles: [
        { time: baseSec, open: 100, high: 101, low: 89, close: 91, volume: 100 },
        { time: baseSec + 3600, open: 91, high: 106, low: 91, close: 105.5, volume: 180 },
      ],
      nowMs: (baseSec + 7200) * 1000,
    });
    expect(partial.status).toBe("hit_sl");
    expect(partial.highestTargetHit).toBe(1);
    expect(partial.realizedR).toBe(0.5);
  });

  it("keeps prediction active when neither SL nor TP is reached within horizon", () => {
    const res = evaluateCandlesAgainstPrediction({
      direction: "long",
      entry_price: 100,
      stop_loss: 95,
      targets: [{ target_index: 1, price: 110, risk_reward: 2.0 }],
      created_at: createdAt,
      timeframe: "1h",
      candles: [
        { time: baseSec, open: 100, high: 103, low: 98, close: 102, volume: 100 },
      ],
      nowMs: (baseSec + 3600) * 1000,
    });

    expect(res.status).toBe("active");
    expect(res.closedPrice).toBeNull();
  });

  it("generates deterministic FR-24 plain-English post-outcome review when Gemini key is absent", async () => {
    const review = await generatePostOutcomeAiReview({
      symbol: "BTC/USDT",
      market: "spot",
      timeframe: "1h",
      direction: "long",
      entryPrice: 60000,
      stopLoss: 58500,
      closedPrice: 58500,
      headline: "Bullish breakout above support",
      riskWarnings: ["High volatility warning"],
      highestTargetHit: 0,
      candlesSinceCreation: [
        { time: baseSec, open: 60000, high: 60400, low: 58200, close: 58400, volume: 500 },
      ],
    });

    expect(review).toContain("58200");
    expect(review).toContain("60400");
    expect(review).toContain("58500");
  });

  it("matches proximity & threshold alert conditions accurately (FR-44)", () => {
    expect(
      isAlertConditionMet({
        condition: "price_near_sl",
        targetPrice: 100,
        proximityPercent: 1.0,
        currentPrice: 100.8,
      })
    ).toBe(true);
    expect(
      isAlertConditionMet({
        condition: "price_near_sl",
        targetPrice: 100,
        proximityPercent: 1.0,
        currentPrice: 103,
      })
    ).toBe(false);
    expect(
      isAlertConditionMet({
        condition: "price_above",
        targetPrice: 100,
        proximityPercent: 1.0,
        currentPrice: 100.5,
      })
    ).toBe(true);
    expect(
      isAlertConditionMet({
        condition: "price_below",
        targetPrice: 100,
        proximityPercent: 1.0,
        currentPrice: 99.5,
      })
    ).toBe(true);
  });

  it("enforces auth and validation on Track Record & Alerts endpoints", async () => {
    expect((await app.request("/api/v1/predictions/history")).status).toBe(401);
    expect(
      (await app.request("/api/v1/predictions/evaluate", { method: "POST" }))
        .status
    ).toBe(401);
    expect((await app.request("/api/v1/alerts")).status).toBe(401);

    const token = await signAccessToken(
      { sub: "user-9", email: "p9@example.com" },
      "test-secret-phase-9"
    );
    const env = { JWT_SECRET: "test-secret-phase-9" };

    const historyRes = await app.request(
      "/api/v1/predictions/history",
      { headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(historyRes.status).toBe(200);
    const historyJson = (await historyRes.json()) as {
      stats: { total_predictions: number };
      entries: unknown[];
    };
    expect(historyJson.stats.total_predictions).toBe(0);

    const evalRes = await app.request(
      "/api/v1/predictions/evaluate",
      { method: "POST", headers: { Authorization: `Bearer ${token}` } },
      env
    );
    expect(evalRes.status).toBe(200);

    const badAlert = await app.request(
      "/api/v1/alerts",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          symbol: "BTC/USDT",
          condition: "price_near_sl",
          target_price: -10,
        }),
      },
      env
    );
    expect(badAlert.status).toBe(400);

    const createAlertRes = await app.request(
      "/api/v1/alerts",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          symbol: "BTC/USDT",
          market: "spot",
          condition: "price_near_target",
          target_price: 75000,
          proximity_percent: 1.5,
        }),
      },
      env
    );
    expect(createAlertRes.status).toBe(201);
  });
});
