import type { CandleDto, MarketCategory, Timeframe } from "../../schemas/market";
import { fetchCandlesFromExchange } from "../exchange/marketData";
import { analyzeFibonacci, type FibonacciAnalysisReport } from "../fibonacci";
import {
  computeIndicatorSummary,
  type IndicatorSummaryReport,
  type OhlcvBar,
  type RatingLabel,
} from "../indicators";
import { detectAllPatterns, type DetectedPattern } from "../patterns";
import { analyzeSmc, type SmcAnalysisReport } from "../smc";


import { analyzeTechnicalSignals } from "./scoring";
import {
  dropFormingCandle,
  dtoToBars,
  type MultiTimeframeAlignmentReport,
  type MtfTimeframeBias,
} from "./types";
const MTF_LIST: Timeframe[] = ["15m", "1h", "4h", "1d", "1w"];

export async function analyzeMultiTimeframeAlignment(
  symbol: string,
  market: MarketCategory,
  prefetched?: { timeframe: Timeframe; bars: OhlcvBar[] } | null,
  exchange?: string
): Promise<MultiTimeframeAlignmentReport> {
  const settled = await Promise.allSettled(
    MTF_LIST.map(async (tf) => {
      let bars: OhlcvBar[];
      if (prefetched && prefetched.timeframe === tf && prefetched.bars.length >= 20) {
        bars = prefetched.bars;
      } else {
        const limit = tf === "1w" ? 120 : 220;
        const candles = await fetchCandlesFromExchange(
          symbol,
          tf,
          limit,
          market,
          undefined,
          exchange
        );
        const rawBars = dtoToBars(candles);
        const { closedBars } = dropFormingCandle(rawBars, tf);
        bars = closedBars.length >= 20 ? closedBars : rawBars;
      }
      if (bars.length < 20) {
        return {
          timeframe: tf,
          rating: "neutral" as RatingLabel,
          score: 0,
          bias: "neutral" as const,
          rsi14: null,
          marketStructure: "ranging" as const,
        };
      }
      const ind = computeIndicatorSummary(bars);
      const smc = analyzeSmc(bars);
      const bias: "bullish" | "bearish" | "neutral" =
        ind.rating.score >= 15
          ? "bullish"
          : ind.rating.score <= -15
            ? "bearish"
            : "neutral";
      return {
        timeframe: tf,
        rating: ind.rating.overall,
        score: ind.rating.score,
        bias,
        rsi14: ind.oscillators.rsi14,
        marketStructure: smc.marketStructure,
      };
    })
  );

  // Keep core 4 timeframes (15m/1h/4h/1d) if 1w has insufficient history (e.g. brand-new listings), otherwise include 1w
  const resolved = settled.map((res, idx) =>
    res.status === "fulfilled"
      ? res.value
      : {
          timeframe: MTF_LIST[idx],
          rating: "neutral" as RatingLabel,
          score: 0,
          bias: "neutral" as const,
          rsi14: null,
          marketStructure: "ranging" as const,
        }
  );
  const timeframes: MtfTimeframeBias[] = resolved.filter(
    (t) => t.timeframe !== "1w" || t.score !== 0 || t.marketStructure !== "ranging"
  );

  const bullCount = timeframes.filter((t) => t.bias === "bullish").length;
  const bearCount = timeframes.filter((t) => t.bias === "bearish").length;
  const dominant = Math.max(bullCount, bearCount);
  const confluenceScore = Math.round((dominant / timeframes.length) * 100);
  const overallBias: "bullish" | "bearish" | "mixed" =
    bullCount > bearCount && bullCount >= 2
      ? "bullish"
      : bearCount > bullCount && bearCount >= 2
        ? "bearish"
        : "mixed";

  return {
    symbol,
    market,
    analyzedAt: new Date().toISOString(),
    overallBias,
    confluenceScore,
    timeframes,
  };
}
