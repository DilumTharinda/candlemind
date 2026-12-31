import type { MarketCategory, Timeframe } from "../../schemas/market";
import { computeIndicatorSummary, type OhlcvBar } from "../indicators";
import type { NewsArticleDto } from "../news";
import type {
  MultiTimeframeAlignmentReport,
  TechnicalSignalsReport,
} from "../trend-follower";
import type { SupportingMarketDataDto } from "../supporting";

export interface HtfBiasGateResult {
  allowed: boolean;
  htfBias: "bullish" | "bearish" | "neutral";
  isCounterTrendReversal: boolean;
  confidencePenalty: number;
  reason: string | null;
}

export interface TradingSessionContext {
  session:
    | "london_killzone"
    | "ny_overlap_killzone"
    | "ny_afternoon"
    | "asia_session"
    | "rollover_deadzone"
    | "weekend_thin";
  label: string;
  liquidityQuality: "prime_killzone" | "standard" | "thin_liquidity";
  convictionThresholdDelta: number;
  note: string | null;
}

export interface MacroEventGateResult {
  status: "clear" | "caution" | "blackout_guard";
  hasCriticalAssetHazard?: boolean;
  detectedEvents: string[];
  convictionThresholdDelta: number;
  warning: string | null;
}

export interface CrossAssetCorrelationCheck {
  alignment: "tailwind" | "neutral" | "headwind" | "severe_headwind";
  scoreAdjustment: number;
  summary: string | null;
}

export interface BtcLeaderContext {
  symbol: "BTC/USDT";
  timeframe: Timeframe;
  score: number;
  bias: "bullish" | "bearish" | "neutral";
  regime: string;
  ema20StretchAtr: number | null;
  rsi14?: number | null;
  dealingRangePct?: number | null;
}

export interface BtcLeaderGateResult {
  allowed: boolean;
  btcBias: "bullish" | "bearish" | "neutral";
  btcScore: number;
  reason: string | null;
}

/**
 * Summarizes live BTC/USDT closed-candle trend & momentum so altcoin setups
 * do not fight the crypto market leader on intraday timeframes.
 */
export function buildBtcLeaderContext(
  btcClosedBars: OhlcvBar[],
  timeframe: Timeframe
): BtcLeaderContext | null {
  if (btcClosedBars.length < 30) return null;
  const ind = computeIndicatorSummary(btcClosedBars);
  const score = ind.rating.score;
  const bias: "bullish" | "bearish" | "neutral" =
    score >= 15 ? "bullish" : score <= -15 ? "bearish" : "neutral";
  const rangeBars = btcClosedBars.slice(-60);
  const rHigh = Math.max(...rangeBars.map((b) => b.high));
  const rLow = Math.min(...rangeBars.map((b) => b.low));
  const dealingRangePct =
    rHigh > rLow
      ? Math.round(((ind.lastPrice - rLow) / (rHigh - rLow)) * 100)
      : null;
  return {
    symbol: "BTC/USDT",
    timeframe,
    score,
    bias,
    regime: ind.regime.regime,
    ema20StretchAtr: ind.rating.ema20StretchAtr,
    rsi14: ind.oscillators.rsi14,
    dealingRangePct,
  };
}

/**
 * Live BTC Market-Leader Gate for Altcoins.
 * Blocks altcoin shorts when BTC is trending/bouncing bullishly (score >= +20)
 * OR oversold/stretched at support (relief-bounce squeeze risk),
 * and blocks altcoin longs when BTC is breaking down (score <= -20)
 * OR overbought/stretched at resistance.
 */
export function evaluateBtcLeaderGate(params: {
  symbol: string;
  market: MarketCategory;
  proposedDirection: "long" | "short";
  btcContext: BtcLeaderContext | null;
}): BtcLeaderGateResult {
  const { symbol, market, proposedDirection, btcContext } = params;
  const isCrypto = market === "spot" || market === "futures" || market === "margin";
  const isBtc = symbol.toUpperCase().startsWith("BTC/");

  if (!isCrypto || isBtc || !btcContext) {
    return {
      allowed: true,
      btcBias: btcContext?.bias ?? "neutral",
      btcScore: btcContext?.score ?? 0,
      reason: null,
    };
  }

  if (proposedDirection === "short" && btcContext.score >= 20) {
    return {
      allowed: false,
      btcBias: "bullish",
      btcScore: btcContext.score,
      reason: `Blocked by BTC Market-Leader Gate: BTC/USDT is bullish (${btcContext.timeframe} score +${btcContext.score}) — shorting ${symbol} against a rising BTC carries high squeeze risk.`,
    };
  }

  if (
    proposedDirection === "short" &&
    ((btcContext.ema20StretchAtr !== null && btcContext.ema20StretchAtr <= -1.45) ||
      (btcContext.rsi14 !== null && btcContext.rsi14 !== undefined && btcContext.rsi14 <= 31))
  ) {
    return {
      allowed: false,
      btcBias: btcContext.bias,
      btcScore: btcContext.score,
      reason: `Blocked by BTC Market-Leader Gate: BTC/USDT is oversold/stretched (${btcContext.ema20StretchAtr !== null ? `${btcContext.ema20StretchAtr}× ATR` : ""}${btcContext.rsi14 != null ? ` · RSI ${btcContext.rsi14}` : ""}) — high market-wide short-squeeze risk; wait for BTC bounce to resistance.`,
    };
  }

  if (proposedDirection === "long" && btcContext.score <= -20) {
    return {
      allowed: false,
      btcBias: "bearish",
      btcScore: btcContext.score,
      reason: `Blocked by BTC Market-Leader Gate: BTC/USDT is bearish (${btcContext.timeframe} score ${btcContext.score}) — longing ${symbol} into a falling BTC carries high breakdown risk.`,
    };
  }

  if (
    proposedDirection === "long" &&
    ((btcContext.ema20StretchAtr !== null && btcContext.ema20StretchAtr >= 1.45) ||
      (btcContext.rsi14 !== null && btcContext.rsi14 !== undefined && btcContext.rsi14 >= 69))
  ) {
    return {
      allowed: false,
      btcBias: btcContext.bias,
      btcScore: btcContext.score,
      reason: `Blocked by BTC Market-Leader Gate: BTC/USDT is overbought/stretched (${btcContext.ema20StretchAtr !== null ? `+${btcContext.ema20StretchAtr}× ATR` : ""}${btcContext.rsi14 != null ? ` · RSI ${btcContext.rsi14}` : ""}) — high pullback risk; wait for BTC dip.`,
    };
  }

  return {
    allowed: true,
    btcBias: btcContext.bias,
    btcScore: btcContext.score,
    reason: null,
  };
}

/**
 * Top-Down Higher-Timeframe (1W / 1D / 4H) Hard Gate (Phase C).
 * Blocks counter-trend intraday setups fighting confirmed Daily/Weekly structure,
 * EXCEPT when the setup is an explicit mean-reversion + liquidity-sweep reversal in extreme discount/premium.
 */
export function evaluateHtfBiasGate(params: {
  proposedDirection: "long" | "short";
  timeframe: Timeframe;
  signals: TechnicalSignalsReport;
  mtf: MultiTimeframeAlignmentReport | null;
}): HtfBiasGateResult {
  const { proposedDirection, signals, mtf } = params;
  if (!mtf || mtf.timeframes.length === 0) {
    return {
      allowed: true,
      htfBias: "neutral",
      isCounterTrendReversal: false,
      confidencePenalty: 0,
      reason: null,
    };
  }

  const tf1w = mtf.timeframes.find((t) => t.timeframe === "1w");
  const tf1d = mtf.timeframes.find((t) => t.timeframe === "1d");
  const tf4h = mtf.timeframes.find((t) => t.timeframe === "4h");

  // Determine dominant higher-timeframe bias (1W + 1D anchor; 4H secondary)
  let htfScore = 0;
  let weightSum = 0;
  if (tf1w && (tf1w.score !== 0 || tf1w.marketStructure !== "ranging")) {
    htfScore += tf1w.score * 0.45;
    weightSum += 0.45;
  }
  if (tf1d) {
    htfScore += tf1d.score * 0.4;
    weightSum += 0.4;
  }
  if (tf4h) {
    htfScore += tf4h.score * 0.15;
    weightSum += 0.15;
  }
  const normHtf = weightSum > 0 ? htfScore / weightSum : 0;
  const htfBias: "bullish" | "bearish" | "neutral" =
    normHtf >= 18 ? "bullish" : normHtf <= -18 ? "bearish" : "neutral";

  const fightingBullHtf =
    proposedDirection === "short" &&
    (htfBias === "bullish" ||
      (tf1d?.bias === "bullish" && tf1d.marketStructure === "bullish" && tf1d.score >= 24));
  const fightingBearHtf =
    proposedDirection === "long" &&
    (htfBias === "bearish" ||
      (tf1d?.bias === "bearish" && tf1d.marketStructure === "bearish" && tf1d.score <= -24));

  if (!fightingBullHtf && !fightingBearHtf) {
    return {
      allowed: true,
      htfBias,
      isCounterTrendReversal: false,
      confidencePenalty: 0,
      reason: null,
    };
  }

  // Exception check: real traders only take counter-HTF trades as confirmed liquidity-sweep mean-reversion plays
  const hasAlignedSweep = signals.smc.liquiditySweeps.some(
    (s) =>
      ((proposedDirection === "long" && s.side === "sell_side") ||
        (proposedDirection === "short" && s.side === "buy_side")) &&
      s.hasDisplacement
  );
  const inExtremeZone =
    (proposedDirection === "long" &&
      signals.smc.dealingRange?.zone === "discount") ||
    (proposedDirection === "short" &&
      signals.smc.dealingRange?.zone === "premium");
  const isMeanReversionPlay =
    signals.indicators.rating.scoringMode === "mean_reversion" && inExtremeZone;

  if (hasAlignedSweep || isMeanReversionPlay) {
    return {
      allowed: true,
      htfBias,
      isCounterTrendReversal: true,
      confidencePenalty: 6,
      reason: `Counter-trend mean-reversion setup against ${htfBias.toUpperCase()} Daily/Weekly bias — validated by liquidity sweep, scale out aggressively at TP1.`,
    };
  }

  return {
    allowed: false,
    htfBias,
    isCounterTrendReversal: false,
    confidencePenalty: 0,
    reason: `Blocked by Top-Down HTF Gate: ${proposedDirection.toUpperCase()} setup fights confirmed ${htfBias.toUpperCase()} Daily/Weekly trend without a displaced liquidity sweep.`,
  };
}

/**
 * Institutional Session & Kill-Zone Liquidity Classifier (Phase C).
 * Identifies London Open (07–10 UTC) and NY Open / Overlap (12–16 UTC) prime liquidity
 * vs weekend / rollover thin-liquidity windows where fakeouts spike.
 */
export function evaluateTradingSessionContext(
  market: MarketCategory,
  timeframe: Timeframe,
  volumeRatio: number,
  nowMs: number = Date.now()
): TradingSessionContext {
  // Higher-timeframe swing charts (1d / 1w) span multiple sessions, so intra-day session gates don't penalize them
  if (
    timeframe === "1d" ||
    timeframe === "3d" ||
    timeframe === "1w" ||
    timeframe === "1M" ||
    timeframe === "3M" ||
    timeframe === "6M" ||
    timeframe === "12M"
  ) {
    return {
      session: "ny_overlap_killzone",
      label: "Multi-Session Swing Horizon",
      liquidityQuality: "standard",
      convictionThresholdDelta: 0,
      note: null,
    };
  }

  const d = new Date(nowMs);
  const day = d.getUTCDay(); // 0 = Sun, 6 = Sat
  const hour = d.getUTCHours();
  const isCrypto = market === "spot" || market === "futures" || market === "margin";

  if (isCrypto && (day === 0 || day === 6)) {
    const thin = volumeRatio < 0.95;
    return {
      session: "weekend_thin",
      label: "Weekend Session (UTC)",
      liquidityQuality: thin ? "thin_liquidity" : "standard",
      convictionThresholdDelta: thin ? 5 : 2,
      note: thin
        ? "Weekend order-book liquidity is thin — elevated stop-hunt risk; higher conviction threshold enforced."
        : "Weekend session active, though relative volume participation is healthy.",
    };
  }

  if (hour >= 12 && hour < 16) {
    return {
      session: "ny_overlap_killzone",
      label: "London / New York Overlap Kill-Zone (12–16 UTC)",
      liquidityQuality: "prime_killzone",
      convictionThresholdDelta: volumeRatio >= 1.0 ? -2 : 0,
      note: "Prime institutional London/NY overlap liquidity window active.",
    };
  }

  if (hour >= 7 && hour < 11) {
    return {
      session: "london_killzone",
      label: "London Open Kill-Zone (07–11 UTC)",
      liquidityQuality: "prime_killzone",
      convictionThresholdDelta: volumeRatio >= 1.0 ? -1 : 0,
      note: "London Open session liquidity window active.",
    };
  }

  if (hour >= 21 || hour < 1) {
    const thin = volumeRatio < 0.85;
    return {
      session: "rollover_deadzone",
      label: "Daily Rollover / Dead-Zone (21–01 UTC)",
      liquidityQuality: thin ? "thin_liquidity" : "standard",
      convictionThresholdDelta: thin ? 4 : 0,
      note: thin
        ? "Low-liquidity daily rollover window — breakouts carry higher fakeout risk."
        : null,
    };
  }

  if (hour >= 1 && hour < 7) {
    return {
      session: "asia_session",
      label: "Asia Session (01–07 UTC)",
      liquidityQuality: "standard",
      convictionThresholdDelta: 0,
      note: null,
    };
  }

  return {
    session: "ny_afternoon",
    label: "New York Session (16–21 UTC)",
    liquidityQuality: "standard",
    convictionThresholdDelta: 0,
    note: null,
  };
}

const IMMINENT_EVENT_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  {
    label: "FOMC / Fed Rate Decision",
    regex: /\b(ahead of fomc|fomc today|fed decision today|awaiting fed|powell speech today|fomc minutes today)\b/i,
  },
  {
    label: "US CPI / Inflation Print",
    regex: /\b(ahead of cpi|cpi today|cpi report due|inflation data due|awaiting cpi|pce data due)\b/i,
  },
  {
    label: "US Nonfarm Payrolls (NFP)",
    regex: /\b(ahead of nfp|nonfarm payrolls today|jobs report due|awaiting jobs report)\b/i,
  },
  {
    label: "Imminent Earnings Release",
    regex: /\b(earnings after the bell|reports earnings today|ahead of earnings|earnings due today)\b/i,
  },
  {
    label: "Active Security / Exchange Incident",
    regex: /\b(exploit|hacked|withdrawals halted|trading halted|insolvency|sec lawsuit filed)\b/i,
  },
];

/**
 * Economic-Calendar & Event Blackout Detector (Phase C).
 * Detects imminent high-impact macro releases or active security incidents in fresh (<10h) headlines
 * so the engine avoids stepping in front of binary coin-flip volatility spikes.
 */
export function evaluateMacroEventBlackout(
  headlines: NewsArticleDto[],
  nowMs: number = Date.now()
): MacroEventGateResult {
  const detected = new Set<string>();
  for (const item of headlines) {
    const pubMs = Date.parse(item.published_at);
    const ageHours = Number.isFinite(pubMs)
      ? Math.max(0, (nowMs - pubMs) / 3_600_000)
      : 4;
    if (ageHours > 10) continue;
    const text = `${item.title} ${item.summary}`;
    for (const pat of IMMINENT_EVENT_PATTERNS) {
      if (pat.regex.test(text)) {
        detected.add(pat.label);
      }
    }
  }

  const list = Array.from(detected);
  if (list.length === 0) {
    return {
      status: "clear",
      hasCriticalAssetHazard: false,
      detectedEvents: [],
      convictionThresholdDelta: 0,
      warning: null,
    };
  }

  const hasSecurityIncident = list.some((e) => /Security/i.test(e));
  const isCritical = list.some((e) =>
    /Security|FOMC|CPI|Nonfarm/i.test(e)
  );
  return {
    status: isCritical ? "blackout_guard" : "caution",
    hasCriticalAssetHazard: hasSecurityIncident,
    detectedEvents: list,
    convictionThresholdDelta: isCritical ? 9 : 5,
    warning: `High-impact event risk detected (${list.join(", ")}) — elevated whipsaw/slippage risk; strict conviction buffer applied.`,
  };
}

/**
 * Intermarket & Cross-Asset Correlation Filter (Phase C).
 * Checks whether DXY, S&P 500, and Oil support or oppose the proposed asset direction.
 */
export function evaluateCrossAssetCorrelation(params: {
  market: MarketCategory;
  symbol: string;
  proposedDirection: "long" | "short";
  supporting: SupportingMarketDataDto | null;
}): CrossAssetCorrelationCheck {
  const { market, symbol, proposedDirection, supporting } = params;
  if (!supporting?.macro) {
    return { alignment: "neutral", scoreAdjustment: 0, summary: null };
  }

  const dxyChg = supporting.macro.dxy?.changePercent ?? null;
  const spxChg = supporting.macro.sp500?.changePercent ?? null;
  const isRiskAsset =
    market === "spot" ||
    market === "futures" ||
    market === "margin" ||
    market === "stocks" ||
    market === "etfs";
  const isGold = /^GC=F|XAU|GOLD/i.test(symbol);

  if (isGold && dxyChg !== null) {
    // Gold correlates inversely with surging DXY
    if (proposedDirection === "long" && dxyChg >= 0.65) {
      return {
        alignment: "headwind",
        scoreAdjustment: -8,
        summary: `Strong US Dollar surge (DXY +${dxyChg}%) creates an intermarket headwind for Gold longs.`,
      };
    }
    if (proposedDirection === "long" && dxyChg <= -0.45) {
      return {
        alignment: "tailwind",
        scoreAdjustment: 6,
        summary: `Weakening US Dollar (DXY ${dxyChg}%) provides an intermarket tailwind for Gold.`,
      };
    }
  }

  if (isRiskAsset) {
    const dxySurging = dxyChg !== null && dxyChg >= 0.55;
    const dxyWeakening = dxyChg !== null && dxyChg <= -0.4;
    const spxDumping = spxChg !== null && spxChg <= -0.95;
    const spxRallying = spxChg !== null && spxChg >= 0.75;

    if (proposedDirection === "long") {
      if (dxySurging && spxDumping) {
        return {
          alignment: "severe_headwind",
          scoreAdjustment: -12,
          summary: `Severe cross-asset risk-off headwind: DXY surging (+${dxyChg}%) while S&P 500 drops (${spxChg}%).`,
        };
      }
      if (dxySurging || spxDumping) {
        return {
          alignment: "headwind",
          scoreAdjustment: -6,
          summary: `Cross-asset caution for longs: ${dxySurging ? `DXY +${dxyChg}%` : `S&P 500 ${spxChg}%`}.`,
        };
      }
      if (dxyWeakening && spxRallying) {
        return {
          alignment: "tailwind",
          scoreAdjustment: 6,
          summary: `Cross-asset risk-on tailwind: S&P 500 +${spxChg}% with softening DXY (${dxyChg}%).`,
        };
      }
    } else if (proposedDirection === "short") {
      if (dxyWeakening && spxRallying) {
        return {
          alignment: "severe_headwind",
          scoreAdjustment: 10, // positive (bullish) impulse weakens negative short conviction
          summary: `Cross-asset risk-on squeeze risk against shorts: S&P 500 +${spxChg}% with DXY ${dxyChg}%.`,
        };
      }
      if (dxySurging && spxDumping) {
        return {
          alignment: "tailwind",
          scoreAdjustment: -6, // negative (bearish) impulse reinforces short conviction
          summary: `Macro risk-off alignment supports shorts (DXY +${dxyChg}%, S&P 500 ${spxChg}%).`,
        };
      }
    }
  }

  return { alignment: "neutral", scoreAdjustment: 0, summary: null };
}

/**
 * Computes Pearson return correlation (-1..+1) between two OHLCV series over `lookback` closed bars.
 * Used by Screener v3 (Phase F) to prevent recommending 3 clones of the exact same correlated trade.
 */
export function computeReturnCorrelation(
  barsA: OhlcvBar[],
  barsB: OhlcvBar[],
  lookback = 30
): number | null {
  const len = Math.min(barsA.length, barsB.length, lookback + 1);
  if (len < 10) return null;

  const sliceA = barsA.slice(-len);
  const sliceB = barsB.slice(-len);
  const retA: number[] = [];
  const retB: number[] = [];

  for (let i = 1; i < len; i++) {
    const prevA = sliceA[i - 1].close;
    const prevB = sliceB[i - 1].close;
    if (prevA <= 0 || prevB <= 0) continue;
    retA.push((sliceA[i].close - prevA) / prevA);
    retB.push((sliceB[i].close - prevB) / prevB);
  }

  const n = retA.length;
  if (n < 8) return null;

  const meanA = retA.reduce((s, v) => s + v, 0) / n;
  const meanB = retB.reduce((s, v) => s + v, 0) / n;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const da = retA[i] - meanA;
    const db = retB[i] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  const denom = Math.sqrt(varA * varB);
  if (denom <= 1e-12) return 0;
  return Number(Math.max(-1, Math.min(1, cov / denom)).toFixed(2));
}
