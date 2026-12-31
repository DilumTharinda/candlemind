import { describe, expect, it } from "vitest";

import {
  calcRecentReturnPct,
  classifyCandidateTier,
  computeHorizonWeightedMtf,
  computeSetupQuality,
  computeTrendEfficiency,
  getCrossMarketAllUniverse,
  getDefaultUniverseForMarket,
  toGlobalMacroOnlySupporting,
} from "../src/services/candle-radar";
import type { OhlcvBar } from "../src/services/indicators";
import type { MultiTimeframeAlignmentReport } from "../src/services/trend-follower";

function makeBars(closes: number[]): OhlcvBar[] {
  const start = Math.floor(Date.now() / 1000) - closes.length * 3600;
  return closes.map((c, i) => ({
    time: start + i * 3600,
    open: c - 0.2,
    high: c + 0.5,
    low: c - 0.5,
    close: c,
    volume: 1000,
  }));
}

describe("Screener v2 Accuracy Upgrades", () => {
  it("computes horizon-weighted MTF so 15m noise doesn't override clean 1h/4h alignment", () => {
    const mtf: MultiTimeframeAlignmentReport = {
      symbol: "SOL/USDT",
      market: "spot",
      analyzedAt: new Date().toISOString(),
      overallBias: "mixed",
      confluenceScore: 50,
      timeframes: [
        { timeframe: "15m", rating: "sell", score: -25, bias: "bearish", rsi14: 42, marketStructure: "bearish" },
        { timeframe: "1h", rating: "strong_buy", score: 55, bias: "bullish", rsi14: 62, marketStructure: "bullish" },
        { timeframe: "4h", rating: "buy", score: 45, bias: "bullish", rsi14: 59, marketStructure: "bullish" },
        { timeframe: "1d", rating: "sell", score: -20, bias: "bearish", rsi14: 45, marketStructure: "bearish" },
      ],
    };

    const h1 = computeHorizonWeightedMtf(mtf, "1h");
    expect(h1.dominantBias).toBe("bullish");
    expect(h1.alignedRatio).toBeGreaterThanOrEqual(0.7);
  });

  it("strips asset-specific orderBook & derivatives when sharing macro context with altcoins", () => {
    const global = toGlobalMacroOnlySupporting({
      symbol: "BTC/USDT",
      updatedAt: new Date().toISOString(),
      orderBook: {
        symbol: "BTC/USDT",
        exchange: "OKX",
        bestBid: 60000,
        bestAsk: 60001,
        spreadPercent: 0.001,
        bidVolumeUsd: 1000000,
        askVolumeUsd: 800000,
        bidRatioPercent: 55.6,
        imbalance: "buy_pressure",
        topBidWall: null,
        topAskWall: null,
      },
      derivatives: {
        symbol: "BTC/USDT",
        exchange: "OKX",
        fundingRatePercent: 0.01,
        openInterestUsd: 1000000000,
        fundingBias: "longs_paying",
        markPrice: 60005,
      },
      fearGreed: {
        value: 45,
        classification: "Fear",
        updatedAt: new Date().toISOString(),
        history7d: [],
      },
      macro: {
        btcDominance: 54.2,
        ethDominance: 16.5,
        totalMarketCapUsd: 2400000000000,
        marketCapChange24h: 1.2,
        dxy: null,
        sp500: null,
        oil: null,
        onChainBtc: {
          source: "mempool.space",
          mempoolTxCount: null,
          fastestFeeSatVb: null,
          blockHeight: null,
        },
      },
    });

    expect(global?.orderBook).toBeNull();
    expect(global?.derivatives).toBeNull();
    expect(global?.fearGreed?.value).toBe(45);
  });

  it("computes recent return and trend efficiency ratio accurately", () => {
    const cleanTrend = makeBars([100, 102, 104, 106, 108, 110]);
    expect(calcRecentReturnPct(cleanTrend, 5)).toBe(10);
    expect(computeTrendEfficiency(cleanTrend, 5)).toBe(1);

    const choppy = makeBars([100, 105, 100, 105, 100, 101]);
    expect(computeTrendEfficiency(choppy, 5)).toBeLessThan(0.2);
  });

  it("classifies SOL-like squeeze setup into watchlist and DOGE-like 0/100 into avoid", () => {
    const solWatch = classifyCandidateTier({
      selected: false,
      compositeScore: 41,
      warRisk: "moderate",
      alignedRatio: 0.75,
      squeeze: true,
      volumeRatio: 1.1,
      bestRR: 2.0,
      minRiskReward: 1.5,
      highPrice: 61.2,
      lowPrice: 57.5,
      ema20: 59.1,
    });
    expect(solWatch.tier).toBe("watchlist");
    expect(solWatch.triggerCondition).toContain("61.2");

    const dogeAvoid = classifyCandidateTier({
      selected: false,
      compositeScore: 0,
      warRisk: "moderate",
      alignedRatio: 0.25,
      squeeze: true,
      volumeRatio: 0.5,
      bestRR: 1.8,
      minRiskReward: 1.5,
      highPrice: 0.052,
      lowPrice: 0.048,
      ema20: 0.05,
    });
    expect(dogeAvoid.tier).toBe("avoid");
    expect(dogeAvoid.triggerCondition).toBeNull();
  });

  it("ranks stronger setups higher via composite Setup Quality score (0..100)", () => {
    const strong = computeSetupQuality({
      compositeScore: 58,
      confidence: 68,
      alignedRatio: 0.9,
      relativeStrengthPct: 5.2,
      direction: "long",
      volumeRatio: 1.4,
      trendEfficiency: 0.65,
      bestRR: 2.6,
    });
    const weak = computeSetupQuality({
      compositeScore: 12,
      confidence: 42,
      alignedRatio: 0.25,
      relativeStrengthPct: -4.0,
      direction: "long",
      volumeRatio: 0.4,
      trendEfficiency: 0.12,
      bestRR: 1.1,
    });

    expect(strong).toBeGreaterThan(weak);
    expect(strong).toBeLessThanOrEqual(100);
    expect(weak).toBeGreaterThanOrEqual(0);
  });

  it("covers indices, bonds, commodities, and cross-market all universe without falling back to crypto", () => {
    const indices = getDefaultUniverseForMarket("indices");
    expect(indices).toContain("^GSPC");
    expect(indices).not.toContain("BTC/USDT");

    const bonds = getDefaultUniverseForMarket("bonds");
    expect(bonds).toContain("^TNX");
    expect(bonds).not.toContain("BTC/USDT");

    const commodities = getDefaultUniverseForMarket("commodities");
    expect(commodities).toContain("BZ=F");
    expect(commodities).toContain("NG=F");

    const cross = getCrossMarketAllUniverse("binance");
    const markets = new Set(cross.map((entry) => entry.market));
    expect(markets.has("spot")).toBe(true);
    expect(markets.has("futures")).toBe(true);
    expect(markets.has("stocks")).toBe(true);
    expect(markets.has("etfs")).toBe(true);
    expect(markets.has("forex")).toBe(true);
    expect(markets.has("indices")).toBe(true);
    expect(markets.has("commodities")).toBe(true);
    expect(markets.has("bonds")).toBe(true);
    expect(cross.find((e) => e.market === "spot")?.exchange).toBe("usd_index");
  });
});
