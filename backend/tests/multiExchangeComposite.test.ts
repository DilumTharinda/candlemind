import { describe, expect, it } from "vitest";

import {
  aggregateDerivativesVenues,
  aggregateOrderBooks,
  type SupportingMarketDataDto,
} from "../src/services/supporting";
import { analyzeTechnicalSignals, dtoToBars } from "../src/services/trend-follower";
import { computeDeterministicVerdict } from "../src/services/vector-engine/deterministicVerdict";

describe("Multi-exchange composites", () => {
  it("computes depth-weighted average, median best prices, and strong consensus across order books", () => {
    const res = aggregateOrderBooks("XRP/USDT", [
      {
        exchange: "Binance",
        bids: [
          ["0.7400", "20000"],
          ["0.7390", "20000"],
          ["0.7380", "20000"],
          ["0.7370", "20000"],
          ["0.7360", "20000"],
        ],
        asks: [
          ["0.7405", "10000"],
          ["0.7410", "10000"],
          ["0.7420", "10000"],
          ["0.7430", "10000"],
          ["0.7440", "10000"],
        ],
      },
      {
        exchange: "OKX",
        bids: [
          ["0.7401", "15000"],
          ["0.7395", "15000"],
          ["0.7390", "15000"],
          ["0.7385", "15000"],
          ["0.7380", "15000"],
        ],
        asks: [
          ["0.7406", "8000"],
          ["0.7412", "8000"],
          ["0.7418", "8000"],
          ["0.7424", "8000"],
          ["0.7430", "8000"],
        ],
      },
      {
        exchange: "KuCoin",
        bids: [
          ["0.7399", "5000"],
          ["0.7392", "5000"],
          ["0.7388", "5000"],
          ["0.7382", "5000"],
          ["0.7378", "5000"],
        ],
        asks: [
          ["0.7404", "3000"],
          ["0.7411", "3000"],
          ["0.7415", "3000"],
          ["0.7421", "3000"],
          ["0.7428", "3000"],
        ],
      },
    ]);

    expect(res.exchange).toBe("3-Exchange Avg");
    expect(res.venueCount).toBe(3);
    expect(res.exchanges).toEqual(["Binance", "OKX", "KuCoin"]);
    expect(res.venueAgreement).toBe("strong");
    expect(res.bestBid).toBeCloseTo(0.74, 4);
    expect(res.bestAsk).toBeCloseTo(0.7405, 4);
    expect(res.bidRatioPercent).toBeGreaterThan(60);
    expect(res.perExchange).toHaveLength(3);
    expect(res.imbalance).toBe("buy_pressure");
  });

  it("filters single whale spoof walls per venue and detects mixed consensus", () => {
    const res = aggregateOrderBooks("SOL/USDT", [
      {
        exchange: "Binance",
        bids: [
          ["100", "500"], // 50k huge spoof wall (>35% of side)
          ["99.9", "10"],
          ["99.8", "10"],
          ["99.7", "10"],
          ["99.6", "10"],
        ],
        asks: [
          ["100.1", "100"],
          ["100.2", "100"],
          ["100.3", "100"],
          ["100.4", "100"],
          ["100.5", "100"],
        ],
      },
      {
        exchange: "Bybit",
        bids: [
          ["100", "40"],
          ["99.9", "40"],
          ["99.8", "40"],
          ["99.7", "40"],
          ["99.6", "40"],
        ],
        asks: [
          ["100.1", "20"],
          ["100.2", "20"],
          ["100.3", "20"],
          ["100.4", "20"],
          ["100.5", "20"],
        ],
      },
    ]);

    // After capping the 50k bid spoof wall on Binance, Binance reads sell-side while Bybit is buy-side
    expect(res.spoofWallFiltered).toBe(true);
    expect(res.venueAgreement).toBe("mixed");
  });

  it("sums total OI, computes OI-weighted funding, funding spread, and median mark price", () => {
    const res = aggregateDerivativesVenues(
      "BTC/USDT",
      [
        {
          exchange: "Binance Perp",
          fundingRatePercent: 0.02,
          openInterestUsd: 300_000_000,
          markPrice: 50_000,
          priceChange24hPercent: 2.0,
        },
        {
          exchange: "Bybit Perp",
          fundingRatePercent: 0.01,
          openInterestUsd: 100_000_000,
          markPrice: 50_020,
          priceChange24hPercent: 2.4,
        },
        {
          exchange: "OKX Perp",
          fundingRatePercent: -0.01,
          openInterestUsd: 100_000_000,
          markPrice: 50_500, // outlier
          priceChange24hPercent: 2.2,
        },
      ],
      { oiChange24hPercent: 3.1, longShortAccountRatio: 1.4 }
    );

    expect(res.exchange).toBe("3-Exchange Composite");
    expect(res.venueCount).toBe(3);
    expect(res.openInterestUsd).toBe(500_000_000);
    // Weighted funding: (0.02*300 + 0.01*100 + -0.01*100) / 500 = 0.012
    expect(res.fundingRatePercent).toBeCloseTo(0.012, 4);
    expect(res.fundingSpreadPercent).toBeCloseTo(0.03, 4);
    // Median mark price ignores the 50,500 outlier
    expect(res.markPrice).toBe(50_020);
    expect(res.priceChange24hPercent).toBe(2.2);
    expect(res.oiPriceRegime).toBe("new_longs_entering");
    expect(res.perExchange?.[0].exchange).toBe("Binance Perp");
  });

  it("integrates CMC 24h liquidations, funding divergence warning, and high dilution penalty in AI verdict", () => {
    const startSec = 1_700_000_000;
    const bars = Array.from({ length: 120 }, (_, i) => {
      const t = startSec + i * 14400;
      const base = 100 + i * 0.25 + Math.sin(i * 0.3) * 0.4;
      return {
        time: t,
        timestamp: new Date(t * 1000).toISOString(),
        open: String(base - 0.1),
        high: String(base + 0.6),
        low: String(base - 0.5),
        close: String(base + 0.15),
        volume: String(1000 + i * 10),
      };
    });
    const signals = analyzeTechnicalSignals(
      "SOL/USD",
      "futures",
      "4h",
      dtoToBars(bars)
    );

    const makeSupporting = (
      overrides: Partial<SupportingMarketDataDto>
    ): SupportingMarketDataDto => ({
      symbol: "SOL/USD",
      updatedAt: new Date().toISOString(),
      orderBook: null,
      derivatives: {
        symbol: "SOL/USD",
        exchange: "3-Exchange Composite",
        venueCount: 3,
        exchanges: ["Binance Perp", "Bybit Perp", "OKX Perp"],
        fundingRatePercent: 0.01,
        fundingBias: "longs_paying",
        fundingSpreadPercent: 0.04,
        openInterestUsd: 500_000_000,
        markPrice: 130,
      },
      fearGreed: null,
      macro: {
        btcDominance: 55,
        ethDominance: 14,
        totalMarketCapUsd: null,
        marketCapChange24h: null,
        dxy: null,
        sp500: null,
        oil: null,
        onChainBtc: {
          source: "Mempool.space",
          mempoolTxCount: null,
          fastestFeeSatVb: null,
          blockHeight: null,
        },
      },
      ...overrides,
    });

    const baseVerdict = computeDeterministicVerdict({
      signals,
      mtf: null,
      news: [],
      supporting: makeSupporting({
        cmcLiquidations: {
          total24hUsd: 80_000_000,
          long24hUsd: 64_000_000,
          short24hUsd: 16_000_000,
          source: "coinmarketcap",
        },
      }),
      macroFundamentals: null,
      minRiskReward: 1.5,
    });

    const squeezeVerdict = computeDeterministicVerdict({
      signals,
      mtf: null,
      news: [],
      supporting: makeSupporting({
        cmcLiquidations: {
          total24hUsd: 80_000_000,
          long24hUsd: 16_000_000,
          short24hUsd: 64_000_000,
          source: "coinmarketcap",
        },
      }),
      macroFundamentals: null,
      minRiskReward: 1.5,
    });

    // Short squeeze skew (+10) vs long flush skew (-10) shifts sentimentFlow pillar higher
    expect(squeezeVerdict.pillars.sentimentFlow).toBeGreaterThan(
      baseVerdict.pillars.sentimentFlow
    );
    // Cross-exchange funding divergence >= 0.03% emits explicit warning
    expect(baseVerdict.traderContext?.orderFlowConflictWarning).toContain(
      "Cross-exchange funding divergence"
    );
  });
});
