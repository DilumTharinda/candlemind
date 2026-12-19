import { afterEach, describe, expect, it, vi } from "vitest";

import app from "../src/index";
import * as newsService from "../src/services/news";
import {
  detectListingEvent,
  extractRelatedSymbols,
  scoreHeadlineSentiment,
} from "../src/services/news";
import * as supportingService from "../src/services/supporting";
import { buildLiquidationHeatmap } from "../src/services/supporting";

describe("Phase 6 — News, Sentiment, Listings & Supporting Data (FR-26 to FR-36)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("scores bullish, bearish, and neutral headlines deterministically", () => {
    const bull = scoreHeadlineSentiment(
      "Bitcoin ETF inflows surge as BTC rallies to new breakout high"
    );
    expect(bull.label).toBe("bullish");
    expect(bull.score).toBeGreaterThan(0);

    const bear = scoreHeadlineSentiment(
      "Major exchange hack triggers liquidations and market crash"
    );
    expect(bear.label).toBe("bearish");
    expect(bear.score).toBeLessThan(0);

    const neutral = scoreHeadlineSentiment(
      "Weekly developer conference schedule announced for Q3"
    );
    expect(neutral.label).toBe("neutral");
    expect(neutral.score).toBe(0);
  });

  it("detects exchange listing and delisting events (FR-28) and extracts coin symbols", () => {
    const listEvt = detectListingEvent(
      "Binance will list SUI/USDT spot trading pair today"
    );
    expect(listEvt.isListing).toBe(true);
    expect(listEvt.listingType).toBe("listing");

    const delistEvt = detectListingEvent(
      "Exchange announces delisting of legacy margin pairs"
    );
    expect(delistEvt.isListing).toBe(true);
    expect(delistEvt.listingType).toBe("delisting");

    const syms = extractRelatedSymbols("Bitcoin and Solana lead ETH rally");
    expect(syms).toContain("BTC");
    expect(syms).toContain("SOL");
    expect(syms).toContain("ETH");
  });

  it("models leveraged liquidation heat map clusters around current price (FR-35)", () => {
    const map = buildLiquidationHeatmap("BTC/USDT", 50000, 500_000_000, 0.01);
    expect(map.clusters.length).toBe(8);
    const shorts = map.clusters.filter((c) => c.side === "short_liquidations");
    const longs = map.clusters.filter((c) => c.side === "long_liquidations");
    expect(shorts.every((c) => c.price > 50000)).toBe(true);
    expect(longs.every((c) => c.price < 50000)).toBe(true);
    expect(map.disclaimer).toContain("decision support");
  });

  it("serves GET /api/v1/news, /news/listings, /market/heatmap, and /market/community-opinion", async () => {
    vi.spyOn(newsService, "fetchAggregatedNews").mockResolvedValue({
      sourcesUsed: ["cryptocompare"],
      articles: [
        {
          id: "cc-1",
          source: "coindesk",
          publisher: "CoinDesk",
          title: "Exchange will list SOL perpetual contract",
          summary: "Major exchange announces SOL perpetual contract launch.",
          url: "https://example.com/1",
          image_url: null,
          published_at: new Date().toISOString(),
          sentiment_score: 0.5,
          sentiment_label: "bullish",
          related_symbols: ["SOL"],
          is_listing_event: true,
          listing_type: "listing",
        },
      ],
    });

    vi.spyOn(supportingService, "fetchLiquidationHeatmap").mockResolvedValue(
      buildLiquidationHeatmap("BTC/USDT", 45000, 300_000_000, 0.005)
    );

    vi.spyOn(supportingService, "fetchCommunityOpinion").mockResolvedValue({
      symbol: "BTC/USDT",
      bullishPercent: 64,
      bearishPercent: 24,
      neutralPercent: 12,
      overallMood: "bullish",
      summary: "Community leans bullish (64%).",
      components: {
        fearGreedValue: 68,
        newsBullishPercent: 60,
        newsArticleCount: 15,
        fundingBias: "longs_paying",
      },
    });

    const newsRes = await app.request("/api/v1/news?symbol=SOL");
    expect(newsRes.status).toBe(200);
    const newsJson = (await newsRes.json()) as { count: number };
    expect(newsJson.count).toBe(1);

    const listRes = await app.request("/api/v1/news/listings");
    expect(listRes.status).toBe(200);

    const heatRes = await app.request("/api/v1/market/heatmap?symbol=BTC/USDT");
    expect(heatRes.status).toBe(200);
    const heatJson = (await heatRes.json()) as { clusters: unknown[] };
    expect(heatJson.clusters.length).toBe(8);

    const commRes = await app.request(
      "/api/v1/market/community-opinion?symbol=BTC/USDT"
    );
    expect(commRes.status).toBe(200);
    const commJson = (await commRes.json()) as { overallMood: string };
    expect(commJson.overallMood).toBe("bullish");
  });
});
