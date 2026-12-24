export interface OhlcvBar {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type SignalVote = "buy" | "neutral" | "sell";
export type RatingLabel =
  | "strong_buy"
  | "buy"
  | "neutral"
  | "sell"
  | "strong_sell";

export type MarketRegimeType =
  | "trending_up"
  | "trending_down"
  | "ranging"
  | "volatility_squeeze";

export interface DivergenceSignal {
  indicator: "rsi" | "macd";
  type:
    | "regular_bullish"
    | "regular_bearish"
    | "hidden_bullish"
    | "hidden_bearish";
  bias: "bullish" | "bearish";
  description: string;
  detectedAt: number;
}

export interface MarketRegimeReport {
  regime: MarketRegimeType;
  adx: number | null;
  atr: number | null;
  atrPercent: number | null;
  bollingerWidthPercent: number | null;
  squeeze: boolean;
  highVolatilityWarning: boolean;
  summary: string;
}

export interface IndicatorSummaryReport {
  lastPrice: number;
  ema: {
    ema9: number | null;
    ema20: number | null;
    ema50: number | null;
    ema200: number | null;
    cross: "golden_cross" | "death_cross" | "none";
  };
  sma: {
    sma20: number | null;
    sma50: number | null;
    sma200: number | null;
  };
  oscillators: {
    rsi14: number | null;
    macd: {
      macd: number | null;
      signal: number | null;
      histogram: number | null;
      crossover: "bullish" | "bearish" | "none";
    };
    stochasticK14: number | null;
    cci20: number | null;
    williamsR14: number | null;
    adx14: number | null;
    obvTrend: "rising" | "falling" | "flat";
  };
  volatility: {
    atr14: number | null;
    atrPercent: number | null;
    bollinger: {
      upper: number | null;
      middle: number | null;
      lower: number | null;
      widthPercent: number | null;
    };
    keltner: {
      upper: number | null;
      lower: number | null;
    };
  };
  ichimoku: {
    tenkan: number | null;
    kijun: number | null;
    bias: "bullish" | "bearish" | "neutral";
  };
  vwap: number | null;
  vpvrPoc: number | null;
  pivots: {
    p: number;
    r1: number;
    r2: number;
    s1: number;
    s2: number;
  } | null;
  divergences: DivergenceSignal[];
  regime: MarketRegimeReport;
  rating: {
    overall: RatingLabel;
    score: number; // -100 to +100
    buyVotes: number;
    neutralVotes: number;
    sellVotes: number;
    movingAverages: RatingLabel;
    oscillators: RatingLabel;
    /** Phase B: De-duplicated orthogonal component scores (-100..+100) */
    trendScore: number;
    momentumScore: number;
    revScore: number;
    /** Signed stretch from EMA20 measured in ATR(14) multiples (+ = stretched above EMA20, - = below) */
    ema20StretchAtr: number | null;
    volumeRatio: number;
    volumeConfirmed: boolean;
    scoringMode: "trend_following" | "mean_reversion" | "neutral_chop";
  };
}

function round(val: number, decimals = 6): number {
  const factor = 10 ** decimals;
  return Math.round(val * factor) / factor;
}

export function calcSmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) sum -= values[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

export function calcEmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period) return out;
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i++) ema += values[i];
  ema /= period;
  out[period - 1] = ema;
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function calcRsiSeries(closes: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  const calc = (g: number, l: number) =>
    l === 0 ? 100 : 100 - 100 / (1 + g / l);
  out[period] = calc(avgGain, avgLoss);

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
    out[i] = calc(avgGain, avgLoss);
  }
  return out;
}

export function calcMacdSeries(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): {
  macd: Array<number | null>;
  signal: Array<number | null>;
  histogram: Array<number | null>;
} {
  const emaFast = calcEmaSeries(closes, fast);
  const emaSlow = calcEmaSeries(closes, slow);
  const macd: Array<number | null> = closes.map((_, i) =>
    emaFast[i] !== null && emaSlow[i] !== null
      ? emaFast[i]! - emaSlow[i]!
      : null
  );

  const validMacd: number[] = [];
  const validIndices: number[] = [];
  for (let i = 0; i < macd.length; i++) {
    if (macd[i] !== null) {
      validMacd.push(macd[i]!);
      validIndices.push(i);
    }
  }

  const sigCompact = calcEmaSeries(validMacd, signalPeriod);
  const signal: Array<number | null> = new Array(closes.length).fill(null);
  const histogram: Array<number | null> = new Array(closes.length).fill(null);

  for (let j = 0; j < validIndices.length; j++) {
    const idx = validIndices[j];
    const s = sigCompact[j];
    if (s !== null && macd[idx] !== null) {
      signal[idx] = s;
      histogram[idx] = macd[idx]! - s;
    }
  }

  return { macd, signal, histogram };
}

export function calcAtrSeries(bars: OhlcvBar[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length <= period) return out;
  const trs: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i++) {
    const prevClose = bars[i - 1].close;
    trs.push(
      Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - prevClose),
        Math.abs(bars[i].low - prevClose)
      )
    );
  }
  let atr = 0;
  for (let i = 1; i <= period; i++) atr += trs[i];
  atr /= period;
  out[period] = atr;
  for (let i = period + 1; i < bars.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out[i] = atr;
  }
  return out;
}

export function calcAdxLatest(bars: OhlcvBar[], period = 14): number | null {
  if (bars.length < period * 2 + 1) return null;
  let trSum = 0;
  let plusSum = 0;
  let minusSum = 0;
  const dxList: number[] = [];

  for (let i = 1; i < bars.length; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const down = bars[i - 1].low - bars[i].low;
    const plusDM = up > down && up > 0 ? up : 0;
    const minusDM = down > up && down > 0 ? down : 0;
    const tr = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );

    if (i <= period) {
      trSum += tr;
      plusSum += plusDM;
      minusSum += minusDM;
    } else {
      trSum = trSum - trSum / period + tr;
      plusSum = plusSum - plusSum / period + plusDM;
      minusSum = minusSum - minusSum / period + minusDM;
    }

    if (i >= period && trSum > 0) {
      const plusDI = (100 * plusSum) / trSum;
      const minusDI = (100 * minusSum) / trSum;
      const sumDI = plusDI + minusDI;
      dxList.push(sumDI === 0 ? 0 : (100 * Math.abs(plusDI - minusDI)) / sumDI);
    }
  }

  if (dxList.length < period) return null;
  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }
  return round(adx, 2);
}

function detectDivergences(
  bars: OhlcvBar[],
  oscSeries: Array<number | null>,
  indicator: "rsi" | "macd"
): DivergenceSignal[] {
  const results: DivergenceSignal[] = [];
  if (bars.length < 30) return results;

  const lookback = Math.min(bars.length - 3, 60);
  const start = bars.length - lookback;
  const swingLows: number[] = [];
  const swingHighs: number[] = [];

  for (let i = start; i < bars.length - 2; i++) {
    if (oscSeries[i] === null) continue;
    if (
      bars[i].low <= bars[i - 1].low &&
      bars[i].low <= bars[i - 2].low &&
      bars[i].low <= bars[i + 1].low &&
      bars[i].low <= bars[i + 2].low
    ) {
      swingLows.push(i);
    }
    if (
      bars[i].high >= bars[i - 1].high &&
      bars[i].high >= bars[i - 2].high &&
      bars[i].high >= bars[i + 1].high &&
      bars[i].high >= bars[i + 2].high
    ) {
      swingHighs.push(i);
    }
  }

  const label = indicator.toUpperCase();

  if (swingLows.length >= 2) {
    const prev = swingLows[swingLows.length - 2];
    const curr = swingLows[swingLows.length - 1];
    const p1 = bars[prev].low;
    const p2 = bars[curr].low;
    const o1 = oscSeries[prev]!;
    const o2 = oscSeries[curr]!;

    if (p2 < p1 && o2 > o1) {
      results.push({
        indicator,
        type: "regular_bullish",
        bias: "bullish",
        description: `Regular Bullish ${label} Divergence: price made a lower low while ${label} made a higher low.`,
        detectedAt: bars[curr].time,
      });
    } else if (p2 > p1 && o2 < o1) {
      results.push({
        indicator,
        type: "hidden_bullish",
        bias: "bullish",
        description: `Hidden Bullish ${label} Divergence: price held a higher low while ${label} dipped lower (trend continuation).`,
        detectedAt: bars[curr].time,
      });
    }
  }

  if (swingHighs.length >= 2) {
    const prev = swingHighs[swingHighs.length - 2];
    const curr = swingHighs[swingHighs.length - 1];
    const p1 = bars[prev].high;
    const p2 = bars[curr].high;
    const o1 = oscSeries[prev]!;
    const o2 = oscSeries[curr]!;

    if (p2 > p1 && o2 < o1) {
      results.push({
        indicator,
        type: "regular_bearish",
        bias: "bearish",
        description: `Regular Bearish ${label} Divergence: price made a higher high while ${label} made a lower high.`,
        detectedAt: bars[curr].time,
      });
    } else if (p2 < p1 && o2 > o1) {
      results.push({
        indicator,
        type: "hidden_bearish",
        bias: "bearish",
        description: `Hidden Bearish ${label} Divergence: price made a lower high while ${label} pushed higher (downtrend continuation).`,
        detectedAt: bars[curr].time,
      });
    }
  }

  return results;
}

function scoreToRating(score: number): RatingLabel {
  if (score >= 50) return "strong_buy";
  if (score >= 15) return "buy";
  if (score <= -50) return "strong_sell";
  if (score <= -15) return "sell";
  return "neutral";
}

function votesToRating(votes: SignalVote[]): RatingLabel {
  if (votes.length === 0) return "neutral";
  const sum = votes.reduce(
    (acc, v) => acc + (v === "buy" ? 1 : v === "sell" ? -1 : 0),
    0
  );
  return scoreToRating((sum / votes.length) * 100);
}

export function computeIndicatorSummary(bars: OhlcvBar[]): IndicatorSummaryReport {
  const n = bars.length;
  const last = bars[n - 1];
  const closes = bars.map((b) => b.close);

  const ema9S = calcEmaSeries(closes, 9);
  const ema20S = calcEmaSeries(closes, 20);
  const ema50S = calcEmaSeries(closes, 50);
  const ema200S = calcEmaSeries(closes, 200);
  const sma20S = calcSmaSeries(closes, 20);
  const sma50S = calcSmaSeries(closes, 50);
  const sma200S = calcSmaSeries(closes, 200);

  const ema9 = ema9S[n - 1] !== null ? round(ema9S[n - 1]!) : null;
  const ema20 = ema20S[n - 1] !== null ? round(ema20S[n - 1]!) : null;
  const ema50 = ema50S[n - 1] !== null ? round(ema50S[n - 1]!) : null;
  const ema200 = ema200S[n - 1] !== null ? round(ema200S[n - 1]!) : null;
  const sma20 = sma20S[n - 1] !== null ? round(sma20S[n - 1]!) : null;
  const sma50 = sma50S[n - 1] !== null ? round(sma50S[n - 1]!) : null;
  const sma200 = sma200S[n - 1] !== null ? round(sma200S[n - 1]!) : null;

  let cross: "golden_cross" | "death_cross" | "none" = "none";
  if (n >= 202 && ema50S[n - 1] !== null && ema200S[n - 1] !== null && ema50S[n - 2] !== null && ema200S[n - 2] !== null) {
    if (ema50S[n - 2]! <= ema200S[n - 2]! && ema50S[n - 1]! > ema200S[n - 1]!) {
      cross = "golden_cross";
    } else if (ema50S[n - 2]! >= ema200S[n - 2]! && ema50S[n - 1]! < ema200S[n - 1]!) {
      cross = "death_cross";
    }
  }

  const rsiS = calcRsiSeries(closes, 14);
  const rsi14 = rsiS[n - 1] !== null ? round(rsiS[n - 1]!, 2) : null;

  const macdS = calcMacdSeries(closes, 12, 26, 9);
  const macdVal = macdS.macd[n - 1] !== null ? round(macdS.macd[n - 1]!, 4) : null;
  const macdSig = macdS.signal[n - 1] !== null ? round(macdS.signal[n - 1]!, 4) : null;
  const macdHist = macdS.histogram[n - 1] !== null ? round(macdS.histogram[n - 1]!, 4) : null;
  let macdCross: "bullish" | "bearish" | "none" = "none";
  if (n >= 2 && macdS.histogram[n - 2] !== null && macdS.histogram[n - 1] !== null) {
    if (macdS.histogram[n - 2]! <= 0 && macdS.histogram[n - 1]! > 0) macdCross = "bullish";
    else if (macdS.histogram[n - 2]! >= 0 && macdS.histogram[n - 1]! < 0) macdCross = "bearish";
  }

  // Stochastic %K(14) & Williams %R(14)
  let stochK: number | null = null;
  let williamsR: number | null = null;
  if (n >= 14) {
    const slice14 = bars.slice(-14);
    const hi14 = Math.max(...slice14.map((b) => b.high));
    const lo14 = Math.min(...slice14.map((b) => b.low));
    const span = hi14 - lo14;
    stochK = span === 0 ? 50 : round(((last.close - lo14) / span) * 100, 2);
    williamsR = span === 0 ? -50 : round(((hi14 - last.close) / span) * -100, 2);
  }

  // CCI(20)
  let cci20: number | null = null;
  if (n >= 20) {
    const tps = bars.slice(-20).map((b) => (b.high + b.low + b.close) / 3);
    const mean = tps.reduce((a, b) => a + b, 0) / 20;
    const meanDev = tps.reduce((a, b) => a + Math.abs(b - mean), 0) / 20 || 1;
    cci20 = round((tps[tps.length - 1] - mean) / (0.015 * meanDev), 2);
  }

  const adx14 = calcAdxLatest(bars, 14);

  // OBV trend (compare last 10 bars)
  let obv = 0;
  const obvList: number[] = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      if (bars[i].close > bars[i - 1].close) obv += bars[i].volume;
      else if (bars[i].close < bars[i - 1].close) obv -= bars[i].volume;
    }
    obvList.push(obv);
  }
  const obvTrend: "rising" | "falling" | "flat" =
    n >= 10
      ? obvList[n - 1] > obvList[n - 10]
        ? "rising"
        : obvList[n - 1] < obvList[n - 10]
          ? "falling"
          : "flat"
      : "flat";

  // ATR(14) & Bollinger Bands(20, 2) & Keltner(20, 2)
  const atrS = calcAtrSeries(bars, 14);
  const atr14 = atrS[n - 1] !== null ? round(atrS[n - 1]!) : null;
  const atrPercent =
    atr14 !== null && last.close > 0 ? round((atr14 / last.close) * 100, 2) : null;

  let bbUpper: number | null = null;
  let bbMid: number | null = null;
  let bbLower: number | null = null;
  let bbWidthPct: number | null = null;
  if (n >= 20) {
    const slice20 = closes.slice(-20);
    const mean = slice20.reduce((a, b) => a + b, 0) / 20;
    const variance =
      slice20.reduce((a, b) => a + (b - mean) ** 2, 0) / 20;
    const std = Math.sqrt(variance);
    bbMid = round(mean);
    bbUpper = round(mean + 2 * std);
    bbLower = round(mean - 2 * std);
    bbWidthPct = mean > 0 ? round(((bbUpper - bbLower) / mean) * 100, 2) : null;
  }

  const kcUpper = ema20 !== null && atr14 !== null ? round(ema20 + 2 * atr14) : null;
  const kcLower = ema20 !== null && atr14 !== null ? round(ema20 - 2 * atr14) : null;

  // Ichimoku Tenkan(9) / Kijun(26)
  const midpoint = (slice: OhlcvBar[]) =>
    (Math.max(...slice.map((b) => b.high)) + Math.min(...slice.map((b) => b.low))) / 2;
  const tenkan = n >= 9 ? round(midpoint(bars.slice(-9))) : null;
  const kijun = n >= 26 ? round(midpoint(bars.slice(-26))) : null;
  const ichiBias: "bullish" | "bearish" | "neutral" =
    tenkan !== null && kijun !== null
      ? tenkan > kijun && last.close > kijun
        ? "bullish"
        : tenkan < kijun && last.close < kijun
          ? "bearish"
          : "neutral"
      : "neutral";

  // VWAP & VPVR POC (recent 120 bars)
  const recent = bars.slice(-120);
  let cumPV = 0;
  let cumV = 0;
  for (const b of recent) {
    const tp = (b.high + b.low + b.close) / 3;
    cumPV += tp * b.volume;
    cumV += b.volume;
  }
  const vwap = cumV > 0 ? round(cumPV / cumV) : null;

  let vpvrPoc: number | null = null;
  if (recent.length >= 10) {
    const lo = Math.min(...recent.map((b) => b.low));
    const hi = Math.max(...recent.map((b) => b.high));
    const span = hi - lo;
    if (span > 0) {
      const bins = 24;
      const step = span / bins;
      const vols = new Array<number>(bins).fill(0);
      for (const b of recent) {
        const mid = (b.high + b.low + b.close) / 3;
        const idx = Math.min(bins - 1, Math.max(0, Math.floor((mid - lo) / step)));
        vols[idx] += b.volume || 1;
      }
      let maxIdx = 0;
      for (let i = 1; i < bins; i++) {
        if (vols[i] > vols[maxIdx]) maxIdx = i;
      }
      vpvrPoc = round(lo + (maxIdx + 0.5) * step);
    }
  }

  // Standard Pivot Points
  let pivots: IndicatorSummaryReport["pivots"] = null;
  if (recent.length >= 10) {
    const hi = Math.max(...recent.slice(-24).map((b) => b.high));
    const lo = Math.min(...recent.slice(-24).map((b) => b.low));
    const p = (hi + lo + last.close) / 3;
    pivots = {
      p: round(p),
      r1: round(2 * p - lo),
      r2: round(p + (hi - lo)),
      s1: round(2 * p - hi),
      s2: round(p - (hi - lo)),
    };
  }

  // Divergences (RSI & MACD)
  const divergences: DivergenceSignal[] = [
    ...detectDivergences(bars, rsiS, "rsi"),
    ...detectDivergences(bars, macdS.macd, "macd"),
  ];

  // Market Regime & Volatility Classifier (FR-19 prep)
  const squeeze =
    bbUpper !== null &&
    bbLower !== null &&
    kcUpper !== null &&
    kcLower !== null &&
    bbUpper < kcUpper &&
    bbLower > kcLower;
  const highVolatilityWarning = atrPercent !== null && atrPercent >= 3.5;

  let regime: MarketRegimeType = "ranging";
  if (squeeze) {
    regime = "volatility_squeeze";
  } else if (adx14 !== null && adx14 >= 22) {
    if (ema20 !== null && ema50 !== null) {
      regime = ema20 >= ema50 ? "trending_up" : "trending_down";
    } else {
      regime = last.close >= bars[Math.max(0, n - 20)].close ? "trending_up" : "trending_down";
    }
  }

  const regimeSummaryMap: Record<MarketRegimeType, string> = {
    trending_up: "Confirmed uptrend — trend-following pullbacks favored.",
    trending_down: "Confirmed downtrend — rallies into resistance carry risk.",
    ranging: "Sideways / choppy range — watch range boundaries for breakouts.",
    volatility_squeeze:
      "Bollinger Bands inside Keltner Channels — volatility compression often precedes a sharp breakout.",
  };

  // Phase B: De-duplicated orthogonal scoring & regime-aware voting
  // Trend bucket: EMAs + SMAs + Ichimoku + MACD (avoids double-counting across separate pillars)
  const maVotes: SignalVote[] = [];
  for (const ma of [ema9, ema20, ema50, ema200, sma20, sma50, sma200, vwap]) {
    if (ma === null) continue;
    if (last.close > ma * 1.001) maVotes.push("buy");
    else if (last.close < ma * 0.999) maVotes.push("sell");
    else maVotes.push("neutral");
  }
  const trendRawVotes = [...maVotes];
  if (macdHist !== null) {
    trendRawVotes.push(macdHist > 0 ? "buy" : macdHist < 0 ? "sell" : "neutral");
  }
  if (ichiBias !== "neutral") {
    trendRawVotes.push(ichiBias === "bullish" ? "buy" : "sell");
  }
  const trendScore =
    trendRawVotes.length > 0
      ? Math.round(
          ((trendRawVotes.filter((v) => v === "buy").length -
            trendRawVotes.filter((v) => v === "sell").length) /
            trendRawVotes.length) *
            100
        )
      : 0;

  // Mean-reversion oscillator bucket (RSI, Stoch, CCI, Williams %R)
  const revVotes: SignalVote[] = [];
  if (rsi14 !== null) {
    if (rsi14 < 35) revVotes.push("buy");
    else if (rsi14 > 65) revVotes.push("sell");
    else revVotes.push("neutral");
  }
  if (stochK !== null) {
    if (stochK < 25) revVotes.push("buy");
    else if (stochK > 75) revVotes.push("sell");
    else revVotes.push("neutral");
  }
  if (cci20 !== null) {
    if (cci20 < -100) revVotes.push("buy");
    else if (cci20 > 100) revVotes.push("sell");
    else revVotes.push("neutral");
  }
  if (williamsR !== null) {
    if (williamsR < -80) revVotes.push("buy");
    else if (williamsR > -20) revVotes.push("sell");
    else revVotes.push("neutral");
  }
  const revScore =
    revVotes.length > 0
      ? Math.round(
          ((revVotes.filter((v) => v === "buy").length -
            revVotes.filter((v) => v === "sell").length) /
            revVotes.length) *
            100
        )
      : 0;

  // Momentum direction score (in trends, RSI > 55 & MACD > 0 confirm momentum rather than signaling "sell")
  let momentumScore = 0;
  let momParts = 0;
  if (rsi14 !== null) {
    momentumScore += Math.max(-100, Math.min(100, (rsi14 - 50) * 3.2));
    momParts += 1;
  }
  if (macdHist !== null) {
    const normMacd = (macdHist / Math.max(last.close * 0.002, 1e-6)) * 50;
    momentumScore += Math.max(-100, Math.min(100, normMacd));
    momParts += 1;
  }
  if (obvTrend !== "flat") {
    momentumScore += obvTrend === "rising" ? 50 : -50;
    momParts += 1;
  }
  momentumScore = momParts > 0 ? Math.round(momentumScore / momParts) : 0;

  // Volume confirmation: latest closed bar vs prior 20-bar average volume
  const volWindow = bars.slice(Math.max(0, bars.length - 21), bars.length - 1);
  const avgVol =
    volWindow.length > 0
      ? volWindow.reduce((sum, b) => sum + b.volume, 0) / volWindow.length
      : 0;
  const volumeRatio =
    avgVol > 0 ? round(last.volume / avgVol, 2) : 1;
  const volumeConfirmed = avgVol <= 0 || volumeRatio >= 0.75;

  // Regime-aware combination:
  // - Trending (ADX >= 22): trend + momentum (suppress counter-trend oversold/overbought flips!)
  // - Volatility squeeze: dampen conviction until breakout confirms
  // - Ranging (ADX < 20): fade extremes using mean-reversion oscillators
  let scoringMode: "trend_following" | "mean_reversion" | "neutral_chop" = "neutral_chop";
  let score = 0;
  if (regime === "trending_up" || regime === "trending_down") {
    scoringMode = "trend_following";
    score = Math.round(trendScore * 0.65 + momentumScore * 0.35);
    // Avoid chasing extreme parabolic blow-off (RSI > 82 or < 18)
    if (rsi14 !== null && score > 0 && rsi14 > 80) score = Math.round(score * 0.6);
    if (rsi14 !== null && score < 0 && rsi14 < 20) score = Math.round(score * 0.6);
  } else if (regime === "volatility_squeeze") {
    scoringMode = "neutral_chop";
    score = Math.round((trendScore * 0.4 + momentumScore * 0.25) * 0.65);
  } else {
    scoringMode = "mean_reversion";
    score = Math.round(revScore * 0.65 + trendScore * 0.35);
  }

  // Thin-volume dampening reduces false breakouts
  if (!volumeConfirmed && Math.abs(score) > 10) {
    score = Math.round(score * 0.75);
  }

  const oscVotes: SignalVote[] = [
    ...revVotes,
    ...(macdHist !== null
      ? [macdHist > 0 ? "buy" : macdHist < 0 ? "sell" : "neutral"]
      : []),
    ...(ichiBias !== "neutral"
      ? [ichiBias === "bullish" ? "buy" : "sell"]
      : []),
  ] as SignalVote[];
  const allVotes = [...maVotes, ...oscVotes];
  const buyVotes = allVotes.filter((v) => v === "buy").length;
  const sellVotes = allVotes.filter((v) => v === "sell").length;
  const neutralVotes = allVotes.filter((v) => v === "neutral").length;

  const ema20StretchAtr =
    ema20 !== null && atr14 !== null && atr14 > 0
      ? round((last.close - ema20) / atr14, 2)
      : null;

  return {
    lastPrice: round(last.close),
    ema: { ema9, ema20, ema50, ema200, cross },
    sma: { sma20, sma50, sma200 },
    oscillators: {
      rsi14,
      macd: {
        macd: macdVal,
        signal: macdSig,
        histogram: macdHist,
        crossover: macdCross,
      },
      stochasticK14: stochK,
      cci20,
      williamsR14: williamsR,
      adx14,
      obvTrend,
    },
    volatility: {
      atr14,
      atrPercent,
      bollinger: {
        upper: bbUpper,
        middle: bbMid,
        lower: bbLower,
        widthPercent: bbWidthPct,
      },
      keltner: {
        upper: kcUpper,
        lower: kcLower,
      },
    },
    ichimoku: { tenkan, kijun, bias: ichiBias },
    vwap,
    vpvrPoc,
    pivots,
    divergences,
    regime: {
      regime,
      adx: adx14,
      atr: atr14,
      atrPercent,
      bollingerWidthPercent: bbWidthPct,
      squeeze,
      highVolatilityWarning,
      summary: highVolatilityWarning
        ? `${regimeSummaryMap[regime]} High volatility alert (ATR ${atrPercent}%).`
        : regimeSummaryMap[regime],
    },
    rating: {
      overall: scoreToRating(score),
      score,
      buyVotes,
      neutralVotes,
      sellVotes,
      movingAverages: votesToRating(maVotes),
      oscillators: votesToRating(oscVotes),
      trendScore,
      momentumScore,
      revScore,
      ema20StretchAtr,
      volumeRatio,
      volumeConfirmed,
      scoringMode,
    },
  };
}
