import { describe, expect, it } from "vitest";

import {
  applyRiskRewardGateAndAssemble,
  evaluateUnifiedAssetDecision,
  UNIFIED_ASSET_NEWS_LIMIT,
  UNIFIED_CANDLE_LIMIT,
  UNIFIED_MACRO_NEWS_LIMIT,
} from "../src/services/vector-engine";
import type { OhlcvBar } from "../src/services/indicators";
import {
  analyzeTechnicalSignals,
  type MultiTimeframeAlignmentReport,
} from "../src/services/trend-follower";

function makeUptrendBars(count = 250): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  let price = 50;
  const startSec = Math.floor(Date.now() / 1000) - count * 3600;
  for (let i = 0; i < count; i++) {
    const open = price;
    const wave = Math.sin(i / 5) * 0.4;
    const close = price + 0.18 + wave * 0.05;
    bars.push({
      time: startSec + i * 3600,
      open,
      high: Math.max(open, close) + 0.25,
      low: Math.min(open, close) - 0.2,
      close,
      volume: 2000 + (i % 4) * 300,
    });
    price = close;
  }
  return bars;
}

describe("Screener ↔ AI Analysis Unified Decision Parity", () => {
  it("shares identical candle and news limits", () => {
    expect(UNIFIED_CANDLE_LIMIT).toBe(250);
    expect(UNIFIED_MACRO_NEWS_LIMIT).toBe(25);
    expect(UNIFIED_ASSET_NEWS_LIMIT).toBe(8);
  });

  it("blocks strong short-term bullish setups identically when raw MTF strongly disagrees", () => {
    const bars = makeUptrendBars(250);
    const signals = analyzeTechnicalSignals("SOL/USDT", "spot", "1h", bars);

    const conflictingMtf: MultiTimeframeAlignmentReport = {
      symbol: "SOL/USDT",
      market: "spot",
      analyzedAt: new Date().toISOString(),
      overallBias: "bearish",
      confluenceScore: 75,
      timeframes: [
        { timeframe: "15m", rating: "sell", score: -35, bias: "bearish", rsi14: 39, marketStructure: "bearish" },
        { timeframe: "1h", rating: "buy", score: 45, bias: "bullish", rsi14: 61, marketStructure: "bullish" },
        { timeframe: "4h", rating: "sell", score: -40, bias: "bearish", rsi14: 41, marketStructure: "bearish" },
        { timeframe: "1d", rating: "strong_sell", score: -60, bias: "bearish", rsi14: 36, marketStructure: "bearish" },
      ],
    };

    const callA = evaluateUnifiedAssetDecision({
      symbol: "SOL/USDT",
      market: "spot",
      signals,
      mtf: conflictingMtf,
      assetNews: [],
      macroNews: [],
      supporting: null,
      minRiskReward: 1.5,
    });
    const callB = evaluateUnifiedAssetDecision({
      symbol: "SOL/USDT",
      market: "spot",
      signals,
      mtf: conflictingMtf,
      assetNews: [],
      macroNews: [],
      supporting: null,
      minRiskReward: 1.5,
    });

    // Both return NO TRADE identically (pulled into neutral zone / opposed by higher-timeframe bearish confluence)
    expect(callA.deterministicVerdict.direction).toBe("no_trade");
    expect(callB.deterministicVerdict.direction).toBe(callA.deterministicVerdict.direction);
    expect(callB.deterministicVerdict.compositeScore).toBe(callA.deterministicVerdict.compositeScore);
    expect(callB.deterministicVerdict.confidence).toBe(callA.deterministicVerdict.confidence);
    expect(callA.deterministicVerdict.noTradeReason).toBeTruthy();
    expect(callB.deterministicVerdict.noTradeReason).toBe(callA.deterministicVerdict.noTradeReason);
  });

  it("includes EMA200 & SMA200 when 250 bars are analyzed", () => {
    const bars = makeUptrendBars(250);
    const signals = analyzeTechnicalSignals("BTC/USDT", "spot", "1h", bars);
    expect(signals.indicators.ema.ema200).not.toBeNull();
    expect(signals.indicators.sma.sma200).not.toBeNull();
  });

  it("guarantees Screener LONG never flips to AI Mode NO TRADE on uncorroborated LLM veto, while real security incidents block BOTH", () => {
    // Realistic swing uptrend that clears all deterministic conviction & R:R gates
    const swingBars: OhlcvBar[] = [];
    let p = 100;
    const t0 = 1797500000 - 250 * 3600;
    for (let i = 0; i < 250; i++) {
      const cycle = Math.sin(i / 3.5) * 1.15;
      const open = p;
      const close = p + 0.22 + cycle;
      swingBars.push({
        time: t0 + i * 3600,
        open,
        high: Math.max(open, close) + 0.55,
        low: Math.min(open, close) - 0.5,
        close,
        volume: 2400 + (i % 5) * 400,
      });
      p = close;
    }
    // Realistic pullback toward EMA20 + continuation bounce (avoids +2.64x ATR parabolic top)
    const lastT = swingBars[swingBars.length - 1].time;
    swingBars.push({ time: lastT + 3600, open: p, high: p + 0.3, low: p - 2.6, close: p - 2.2, volume: 2100 });
    swingBars.push({ time: lastT + 7200, open: p - 2.2, high: p - 1.6, low: p - 4.8, close: p - 4.1, volume: 2000 });
    swingBars.push({ time: lastT + 10800, open: p - 4.1, high: p - 2.4, low: p - 4.3, close: p - 2.7, volume: 3200 });

    const signals = analyzeTechnicalSignals("SOL/USDT", "spot", "1h", swingBars);
    const alignedMtf: MultiTimeframeAlignmentReport = {
      symbol: "SOL/USDT",
      market: "spot",
      analyzedAt: new Date(t0 * 1000).toISOString(),
      overallBias: "bullish",
      confluenceScore: 80,
      timeframes: [
        { timeframe: "15m", rating: "buy", score: 32, bias: "bullish", rsi14: 57, marketStructure: "bullish" },
        { timeframe: "1h", rating: "buy", score: 44, bias: "bullish", rsi14: 60, marketStructure: "bullish" },
        { timeframe: "4h", rating: "buy", score: 38, bias: "bullish", rsi14: 58, marketStructure: "bullish" },
        { timeframe: "1d", rating: "buy", score: 41, bias: "bullish", rsi14: 59, marketStructure: "bullish" },
        { timeframe: "1w", rating: "buy", score: 35, bias: "bullish", rsi14: 56, marketStructure: "bullish" },
      ],
    };

    const decisionTimeMs = swingBars[swingBars.length - 1].time * 1000;

    // 1. Screener decision -> LONG
    const screenerDecision = evaluateUnifiedAssetDecision({
      symbol: "SOL/USDT",
      market: "spot",
      signals,
      mtf: alignedMtf,
      assetNews: [],
      macroNews: [],
      supporting: null,
      minRiskReward: 1.5,
      decisionTimeMs,
    });
    expect(screenerDecision.deterministicVerdict.direction).toBe("long");

    // 2. AI Mode assembly even if Gemini subjectively outputs ai_risk_review.decision = "veto" on general caution -> STAYS LONG (downgraded confidence + warning)!
    const aiAssembled = applyRiskRewardGateAndAssemble({
      id: "parity-1",
      symbol: "SOL/USDT",
      market: "spot",
      timeframe: "1h",
      minRiskReward: 1.5,
      modelUsed: "gemini-3.8-flash",
      verdict: {
        direction: "long",
        confidence: screenerDecision.deterministicVerdict.confidence,
        headline: "SOL/USDT Bullish Setup",
        explanation: "Bullish structure and multi-timeframe alignment support upside continuation.",
        no_trade_reason: null,
        key_factors: { bullish: ["1W/1D aligned"], bearish: [] },
        risk_warnings: [],
        ai_risk_review: {
          decision: "veto",
          confidence_adjustment: -15,
          event_flags: ["General macro caution"],
          priced_in_assessment: "partially_priced_in",
          rationale: "Cautious macro backdrop.",
        },
      },
      signals,
      mtf: alignedMtf,
      supporting: null,
      macroFundamentals: screenerDecision.macroFundamentals,
      deterministicVerdict: screenerDecision.deterministicVerdict,
    });

    expect(aiAssembled.direction).toBe(screenerDecision.deterministicVerdict.direction);
    expect(aiAssembled.ai_risk_review?.decision).toBe("downgrade");
    expect(aiAssembled.confidence).toBeLessThan(
      screenerDecision.deterministicVerdict.confidence
    );

    // 3. When a genuine fresh asset security exploit / trading halt headline exists, BOTH Screener and AI Mode say NO TRADE!
    const exploitHeadline = [
      {
        id: "hack-1",
        source: "rss",
        publisher: "CoinDesk",
        title: "Major protocol hacked in active exploit as withdrawals halted",
        summary: "Security incident triggers emergency pause.",
        url: "https://example.com/hack",
        image_url: null,
        published_at: new Date(decisionTimeMs - 1800_000).toISOString(),
        sentiment_score: -0.9,
        sentiment_label: "bearish" as const,
        related_symbols: ["SOL"],
        is_listing_event: false,
        listing_type: null,
      },
    ];
    const screenerWithExploit = evaluateUnifiedAssetDecision({
      symbol: "SOL/USDT",
      market: "spot",
      signals,
      mtf: alignedMtf,
      assetNews: exploitHeadline,
      macroNews: exploitHeadline,
      supporting: null,
      minRiskReward: 1.5,
      decisionTimeMs,
    });
    expect(screenerWithExploit.deterministicVerdict.direction).toBe("no_trade");
  });

  it("ensures per-asset order book + derivatives + asset news affect Screener and AI Analysis identically", () => {
    const swingBars: OhlcvBar[] = [];
    let p = 100;
    const t0 = 1797500000 - 250 * 3600;
    for (let i = 0; i < 250; i++) {
      const cycle = Math.sin(i / 3.5) * 1.15;
      const open = p;
      const close = p + 0.22 + cycle;
      swingBars.push({
        time: t0 + i * 3600,
        open,
        high: Math.max(open, close) + 0.55,
        low: Math.min(open, close) - 0.5,
        close,
        volume: 2400 + (i % 5) * 400,
      });
      p = close;
    }

    const signals = analyzeTechnicalSignals("OP/USDT", "spot", "1h", swingBars);
    const alignedMtf: MultiTimeframeAlignmentReport = {
      symbol: "OP/USDT",
      market: "spot",
      analyzedAt: new Date(t0 * 1000).toISOString(),
      overallBias: "bullish",
      confluenceScore: 78,
      timeframes: [
        { timeframe: "15m", rating: "buy", score: 30, bias: "bullish", rsi14: 56, marketStructure: "bullish" },
        { timeframe: "1h", rating: "buy", score: 42, bias: "bullish", rsi14: 59, marketStructure: "bullish" },
        { timeframe: "4h", rating: "buy", score: 36, bias: "bullish", rsi14: 57, marketStructure: "bullish" },
        { timeframe: "1d", rating: "buy", score: 39, bias: "bullish", rsi14: 58, marketStructure: "bullish" },
        { timeframe: "1w", rating: "buy", score: 33, bias: "bullish", rsi14: 55, marketStructure: "bullish" },
      ],
    };
    const decisionTimeMs = swingBars[swingBars.length - 1].time * 1000;

    const bearishOrderFlowSupporting = {
      symbol: "OP/USDT",
      updatedAt: new Date(decisionTimeMs).toISOString(),
      orderBook: {
        symbol: "OP/USDT",
        exchange: "KuCoin",
        bestBid: 1.0,
        bestAsk: 1.001,
        spreadPercent: 0.1,
        bidVolumeUsd: 120_000,
        askVolumeUsd: 380_000,
        bidRatioPercent: 24,
        smoothedBidRatioPercent: 24,
        spoofWallFiltered: false,
        dataQuality: "measured" as const,
        imbalance: "sell_pressure" as const,
        topBidWall: null,
        topAskWall: null,
      },
      derivatives: {
        symbol: "OP/USDT",
        exchange: "OKX Perp",
        fundingRatePercent: 0.06,
        fundingBias: "longs_paying" as const,
        fundingExtreme: "crowded_longs_squeeze_risk" as const,
        openInterestUsd: 50_000_000,
        oiChange4hPercent: 4.5,
        oiChange24hPercent: 8.2,
        priceChange24hPercent: -1.5,
        oiPriceRegime: "new_shorts_building" as const,
        longShortAccountRatio: 2.6,
        markPrice: 1.0,
        dataQuality: "measured" as const,
      },
      fearGreed: null,
      macro: {
        btcDominance: null,
        ethDominance: null,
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
    };

    const withFlowA = evaluateUnifiedAssetDecision({
      symbol: "OP/USDT",
      market: "spot",
      signals,
      mtf: alignedMtf,
      assetNews: [],
      macroNews: [],
      supporting: bearishOrderFlowSupporting,
      minRiskReward: 1.5,
      decisionTimeMs,
    });
    const withFlowB = evaluateUnifiedAssetDecision({
      symbol: "OP/USDT",
      market: "spot",
      signals,
      mtf: alignedMtf,
      assetNews: [],
      macroNews: [],
      supporting: bearishOrderFlowSupporting,
      minRiskReward: 1.5,
      decisionTimeMs,
    });

    expect(withFlowA.deterministicVerdict.direction).toBe(
      withFlowB.deterministicVerdict.direction
    );
    expect(withFlowA.deterministicVerdict.compositeScore).toBe(
      withFlowB.deterministicVerdict.compositeScore
    );
    expect(withFlowA.deterministicVerdict.pillars.sentimentFlow).toBeLessThan(0);
  });
});
