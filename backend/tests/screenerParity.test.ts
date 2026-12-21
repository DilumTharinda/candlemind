import { describe, expect, it } from "vitest";

import {
  evaluateUnifiedAssetDecision,
  UNIFIED_ASSET_NEWS_LIMIT,
  UNIFIED_CANDLE_LIMIT,
  UNIFIED_MACRO_NEWS_LIMIT,
} from "../src/services/ai/predictionEngine";
import type { OhlcvBar } from "../src/services/indicators";
import {
  analyzeTechnicalSignals,
  type MultiTimeframeAlignmentReport,
} from "../src/services/signals";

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
});
