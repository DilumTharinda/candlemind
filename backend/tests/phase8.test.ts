import { afterEach, describe, expect, it, vi } from "vitest";

import app from "../src/index";
import {
  appendWriterAgentStep,
  buildMultiAgentBriefs,
  evaluateMtfAgreement,
} from "../src/services/vector-engine/multiAgentPipeline";
import { buildInputFingerprint } from "../src/services/flame-guard/precheck";
import {
  analyzeMacroFundamentals,
  computeDeterministicVerdict,
} from "../src/services/vector-engine";
import { signAccessToken } from "../src/services/auth/tokens";
import type { OhlcvBar } from "../src/services/indicators";
import { analyzeTechnicalSignals } from "../src/services/trend-follower";

function makeTrendBars(count = 120, step = 65): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = 42000;
  const startSec = Math.floor(Date.now() / 1000) - count * 3600;
  for (let i = 0; i < count; i++) {
    const wave = Math.sin(i / 5) * 160;
    const open = price;
    const close = price + step + wave * 0.12;
    const high = Math.max(open, close) + 120;
    const low = Math.min(open, close) - 110;
    bars.push({
      time: startSec + i * 3600,
      open,
      high,
      low,
      close,
      volume: 1200 + (i % 6) * 150,
    });
    price = close;
  }
  return bars;
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

describe("Phase 8 — Multi-Agent Pipeline, Model Selection, Screener & Persistent Chat", () => {
  it("computes stable FR-25 fingerprints for minor price noise and changes on verdict/candle shift", () => {
    const base = {
      symbol: "BTC/USDT",
      market: "spot" as const,
      timeframe: "1h" as const,
      model: "gemini-3.5-flash-lite",
      minRiskReward: 1.5,
      latestCandleTime: 1797600000,
      lastPrice: 50000,
      deterministicDirection: "long" as const,
      deterministicScore: 42,
      topNewsIds: ["news-2", "news-1"],
    };

    const fp1 = buildInputFingerprint(base);
    // Tiny 0.05% tick & reordered news IDs stay in same cache bucket
    const fpNoise = buildInputFingerprint({
      ...base,
      lastPrice: 50025,
      topNewsIds: ["news-1", "news-2"],
    });
    expect(fpNoise).toBe(fp1);

    // Meaningful 2% price shift invalidates cache
    const fpPriceMove = buildInputFingerprint({
      ...base,
      lastPrice: 51000,
    });
    expect(fpPriceMove).not.toBe(fp1);

    // Switching AI model invalidates cache (FR-22)
    const fpModelChange = buildInputFingerprint({
      ...base,
      model: "gemini-3.5-flash",
    });
    expect(fpModelChange).not.toBe(fp1);
  });

  it("builds 5-agent reasoning breakdown with MTF agreement & FR-19 warnings", () => {
    const bars = makeTrendBars(120, 65);
    const signals = analyzeTechnicalSignals("BTC/USDT", "spot", "1h", bars);
    const mtf = {
      symbol: "BTC/USDT",
      market: "spot" as const,
      analyzedAt: new Date().toISOString(),
      overallBias: "bullish" as const,
      confluenceScore: 75,
      timeframes: [
        {
          timeframe: "15m" as const,
          bias: "bullish" as const,
          rating: "buy" as const,
          score: 35,
          rsi14: 61,
          marketStructure: "bullish" as const,
        },
        {
          timeframe: "1h" as const,
          bias: "bullish" as const,
          rating: "strong_buy" as const,
          score: 55,
          rsi14: 64,
          marketStructure: "bullish" as const,
        },
        {
          timeframe: "4h" as const,
          bias: "bullish" as const,
          rating: "buy" as const,
          score: 30,
          rsi14: 58,
          marketStructure: "bullish" as const,
        },
        {
          timeframe: "1d" as const,
          bias: "bearish" as const,
          rating: "sell" as const,
          score: -20,
          rsi14: 44,
          marketStructure: "bearish" as const,
        },
      ],
    };

    const macro = analyzeMacroFundamentals({
      symbol: "BTC/USDT",
      market: "spot",
      macroNews: [
        {
          id: "m1",
          source: "rss",
          publisher: "Reuters",
          title: "Military strike escalation sparks geopolitical crisis in Middle East",
          summary: "War headlines push crude oil prices higher.",
          url: "https://example.com/1",
          published_at: new Date().toISOString(),
          sentiment_score: -0.7,
          sentiment_label: "bearish",
          related_symbols: ["BTC"],
          image_url: null,
          is_listing_event: false,
          listing_type: null,
        },
        {
          id: "m2",
          source: "rss",
          publisher: "Yahoo Finance",
          title: "Oil surges after new conflict sanctions hit energy supply",
          summary: "Investors monitor war escalation and inflation.",
          url: "https://example.com/2",
          published_at: new Date().toISOString(),
          sentiment_score: -0.6,
          sentiment_label: "bearish",
          related_symbols: ["CL=F"],
          image_url: null,
          is_listing_event: false,
          listing_type: null,
        },
      ],
      supporting: null,
    });

    const det = computeDeterministicVerdict({
      signals,
      mtf,
      news: [],
      supporting: null,
      macroFundamentals: macro,
      minRiskReward: 1.5,
    });

    const briefs = buildMultiAgentBriefs({
      symbol: "BTC/USDT",
      market: "spot",
      timeframe: "1h",
      signals,
      mtf,
      news: [],
      supporting: null,
      macro,
      deterministic: det,
      minRiskReward: 1.5,
    });

    expect(briefs.specialistSteps).toHaveLength(4);
    expect(briefs.specialistSteps.map((s) => s.agent)).toEqual([
      "Technical Analyst",
      "Fundamental Analyst",
      "News Analyst",
      "Risk Manager",
    ]);
    expect(briefs.mtfAgreement).not.toBeNull();
    expect(briefs.mtfAgreement?.totalTimeframes).toBe(4);
    expect(
      briefs.elevatedRiskWarnings.some((w) =>
        w.toLowerCase().includes("geopolitical")
      )
    ).toBe(true);

    const fullSteps = appendWriterAgentStep(
      briefs.specialistSteps,
      "gemini-3.5-flash-lite",
      det.direction,
      det.confidence,
      "BTC/USDT Multi-Agent Outlook"
    );
    expect(fullSteps).toHaveLength(5);
    expect(fullSteps[4].agent).toBe("Writer");
  });

  it("flags conflicting multi-timeframe alignment properly (FR-18)", () => {
    const agreement = evaluateMtfAgreement(
      {
        symbol: "ETH/USDT",
        market: "spot",
        analyzedAt: new Date().toISOString(),
        overallBias: "mixed",
        confluenceScore: 25,
        timeframes: [
          {
            timeframe: "15m",
            bias: "bullish",
            rating: "buy",
            score: 20,
            rsi14: 58,
            marketStructure: "bullish",
          },
          {
            timeframe: "1h",
            bias: "bearish",
            rating: "sell",
            score: -20,
            rsi14: 41,
            marketStructure: "bearish",
          },
          {
            timeframe: "4h",
            bias: "bearish",
            rating: "sell",
            score: -25,
            rsi14: 38,
            marketStructure: "bearish",
          },
          {
            timeframe: "1d",
            bias: "neutral",
            rating: "neutral",
            score: 0,
            rsi14: 50,
            marketStructure: "ranging",
          },
        ],
      },
      "long"
    );

    expect(agreement?.aligned).toBe(false);
    expect(agreement?.agreementLevel).toBe("conflicting");
    expect(agreement?.warning).toContain("Multi-timeframe disagreement");
  });

  it("validates auth and AI model selection on PATCH /api/v1/users/me (FR-22)", async () => {
    const unauth = await app.request("/api/v1/users/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ preferred_ai_model: "gemini-3.5-flash" }),
    });
    expect(unauth.status).toBe(401);

    const token = await signAccessToken(
      { sub: "user-8", email: "p8@example.com" },
      "test-secret-phase-8"
    );

    const invalid = await app.request(
      "/api/v1/users/me",
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ preferred_ai_model: "nonexistent-model" }),
      },
      { JWT_SECRET: "test-secret-phase-8" }
    );
    expect(invalid.status).toBe(400);
  });

  it("enforces auth and validates Phase 8 screener & persistent chat routes", async () => {
    const unauthBest = await app.request("/api/v1/predictions/best-coins");
    expect(unauthBest.status).toBe(401);

    const unauthWhyNot = await app.request("/api/v1/predictions/why-not", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ symbol: "DOGE/USDT" }),
    });
    expect(unauthWhyNot.status).toBe(401);

    const unauthChat = await app.request("/api/v1/predictions/abc/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Why long?" }),
    });
    expect(unauthChat.status).toBe(401);

    const token = await signAccessToken(
      { sub: "user-8", email: "p8@example.com" },
      "test-secret-phase-8"
    );

    const badChat = await app.request(
      "/api/v1/predictions/abc/chat",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ message: "" }),
      },
      { JWT_SECRET: "test-secret-phase-8" }
    );
    expect(badChat.status).toBe(400);

    const clearChat = await app.request(
      "/api/v1/predictions/abc/chat",
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      },
      { JWT_SECRET: "test-secret-phase-8" }
    );
    expect(clearChat.status).toBe(200);
    const clearJson = (await clearChat.json()) as { cleared: boolean };
    expect(clearJson.cleared).toBe(true);
  });

  it("screens markets and explains why-not with mocked market data (FR-16, FR-17)", async () => {
    const startMs = Date.now() - 160 * 3600 * 1000;
    const mockKlines = Array.from({ length: 160 }, (_, i) => {
      const p = 100 + i * 0.4 + Math.sin(i / 4) * 1.2;
      return [
        startMs + i * 3600 * 1000,
        String(p),
        String(p + 1.1),
        String(p - 0.9),
        String(p + 0.35),
        "1250",
        startMs + (i + 1) * 3600 * 1000,
      ];
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("klines") || url.includes("candles")) {
        return new Response(JSON.stringify(mockKlines), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const token = await signAccessToken(
      { sub: "user-8", email: "p8@example.com" },
      "test-secret-phase-8"
    );

    const bestRes = await app.request(
      "/api/v1/predictions/best-coins?market=spot&timeframe=1h&minRiskReward=1.5",
      { headers: { Authorization: `Bearer ${token}` } },
      { JWT_SECRET: "test-secret-phase-8" }
    );
    expect(bestRes.status).toBe(200);
    const bestJson = (await bestRes.json()) as {
      scanned_count: number;
      top_picks: unknown[];
      watchlist?: unknown[];
      not_selected: unknown[];
      disclaimer: string;
    };
    expect(bestJson.scanned_count).toBeGreaterThan(0);
    expect(
      bestJson.top_picks.length +
        (bestJson.watchlist?.length ?? 0) +
        bestJson.not_selected.length
    ).toBe(bestJson.scanned_count);
    expect(bestJson.disclaimer.toLowerCase()).toContain("not financial advice");

    const whyNotRes = await app.request(
      "/api/v1/predictions/why-not",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          symbol: "DOGE/USDT",
          market: "spot",
          timeframe: "1h",
          minRiskReward: 3.0,
        }),
      },
      { JWT_SECRET: "test-secret-phase-8" }
    );
    expect(whyNotRes.status).toBe(200);
    const whyNotJson = (await whyNotRes.json()) as {
      symbol: string;
      plain_english_summary: string;
      agent_steps: unknown[];
    };
    expect(whyNotJson.symbol).toBe("DOGE/USDT");
    expect(whyNotJson.plain_english_summary.length).toBeGreaterThan(20);
    expect(whyNotJson.agent_steps).toHaveLength(4);
  });
});
