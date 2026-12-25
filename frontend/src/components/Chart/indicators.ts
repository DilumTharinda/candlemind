export interface OhlcvCandle {
  time: number; // Unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TimeValuePoint {
  time: number;
  value: number;
}

export type OverlayIndicatorId =
  | "ma"
  | "ema"
  | "sma"
  | "supertrend"
  | "psar"
  | "donchian"
  | "bb"
  | "keltner"
  | "vwap"
  | "ichimoku"
  | "pivots"
  | "fibonacci"
  | "smc"
  | "elliott"
  | "vpvr"
  | "volume";

export type OscillatorIndicatorId =
  | "rsi"
  | "macd"
  | "stoch"
  | "stoch_rsi"
  | "cci"
  | "williams"
  | "roc"
  | "mom"
  | "tsi"
  | "atr"
  | "adx"
  | "obv"
  | "mfi"
  | "cmf"
  | "ad_line"
  | "stddev";

export type IndicatorCategoryKey =
  | "trend"
  | "momentum"
  | "volume"
  | "volatility"
  | "support_resistance";

export interface IndicatorCatalogItem {
  id: OverlayIndicatorId | OscillatorIndicatorId;
  kind: "overlay" | "oscillator";
  category: IndicatorCategoryKey;
  label: string;
  short: string;
}

export const INDICATOR_CATEGORIES: Array<{
  key: IndicatorCategoryKey;
  label: string;
}> = [
  { key: "trend", label: "Trend Indicators" },
  { key: "momentum", label: "Momentum Indicators" },
  { key: "volume", label: "Volume Indicators" },
  { key: "volatility", label: "Volatility Indicators" },
  { key: "support_resistance", label: "Support & Resistance" },
];

export const OVERLAY_INDICATORS: Array<{
  id: OverlayIndicatorId;
  label: string;
  short: string;
  category: IndicatorCategoryKey;
}> = [
  { id: "ma", label: "Moving Average (MA · WMA 20)", short: "MA", category: "trend" },
  { id: "ema", label: "Exponential Moving Average (EMA 20 / 50)", short: "EMA", category: "trend" },
  { id: "sma", label: "Simple Moving Average (SMA 200)", short: "SMA", category: "trend" },
  { id: "supertrend", label: "Supertrend (10, 3)", short: "ST", category: "trend" },
  { id: "ichimoku", label: "Ichimoku Cloud", short: "ICHIMOKU", category: "trend" },
  { id: "bb", label: "Bollinger Bands (20, 2)", short: "BB", category: "trend" },
  { id: "psar", label: "Parabolic SAR (0.02, 0.2)", short: "PSAR", category: "trend" },
  { id: "donchian", label: "Donchian Channels (20)", short: "DC", category: "trend" },
  { id: "elliott", label: "Elliott Wave Swings", short: "ELLIOTT", category: "trend" },
  { id: "vwap", label: "VWAP (Volume Weighted Avg Price)", short: "VWAP", category: "volume" },
  { id: "volume", label: "Volume Histogram", short: "VOL", category: "volume" },
  { id: "keltner", label: "Keltner Channels (20, 2)", short: "KC", category: "volatility" },
  { id: "fibonacci", label: "Fibonacci Retracement (Auto)", short: "FIB", category: "support_resistance" },
  { id: "pivots", label: "Pivot Points", short: "PIVOTS", category: "support_resistance" },
  { id: "vpvr", label: "Volume Profile (VPVR)", short: "VPVR", category: "support_resistance" },
  { id: "smc", label: "SMC Structure Levels", short: "SMC", category: "support_resistance" },
];

export const OSCILLATOR_INDICATORS: Array<{
  id: OscillatorIndicatorId;
  label: string;
  short: string;
  category: IndicatorCategoryKey;
}> = [
  { id: "macd", label: "MACD (12, 26, 9)", short: "MACD", category: "trend" },
  { id: "adx", label: "ADX (Average Directional Index 14)", short: "ADX", category: "trend" },
  { id: "rsi", label: "RSI (Relative Strength Index 14)", short: "RSI", category: "momentum" },
  { id: "stoch", label: "Stochastic Oscillator (14, 3)", short: "STOCH", category: "momentum" },
  { id: "stoch_rsi", label: "Stochastic RSI (14, 14, 3, 3)", short: "STOCH RSI", category: "momentum" },
  { id: "cci", label: "CCI (Commodity Channel Index 20)", short: "CCI", category: "momentum" },
  { id: "williams", label: "Williams %R (14)", short: "W%R", category: "momentum" },
  { id: "roc", label: "ROC (Rate of Change 9)", short: "ROC", category: "momentum" },
  { id: "mom", label: "Momentum Indicator (10)", short: "MOM", category: "momentum" },
  { id: "tsi", label: "TSI (True Strength Index 25, 13)", short: "TSI", category: "momentum" },
  { id: "obv", label: "OBV (On-Balance Volume)", short: "OBV", category: "volume" },
  { id: "mfi", label: "MFI (Money Flow Index 14)", short: "MFI", category: "volume" },
  { id: "cmf", label: "CMF (Chaikin Money Flow 20)", short: "CMF", category: "volume" },
  { id: "ad_line", label: "A/D Line (Accumulation/Distribution)", short: "A/D", category: "volume" },
  { id: "atr", label: "ATR (Average True Range 14)", short: "ATR", category: "volatility" },
  { id: "stddev", label: "Standard Deviation (20)", short: "STDDEV", category: "volatility" },
];

export const ALL_INDICATORS_CATALOG: IndicatorCatalogItem[] = [
  ...OVERLAY_INDICATORS.map((i) => ({ ...i, kind: "overlay" as const })),
  ...OSCILLATOR_INDICATORS.map((i) => ({ ...i, kind: "oscillator" as const })),
];

export function calcSMA(
  candles: OhlcvCandle[],
  period: number
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) {
      out.push({ time: candles[i].time, value: sum / period });
    }
  }
  return out;
}

export function calcEMA(
  candles: OhlcvCandle[],
  period: number
): TimeValuePoint[] {
  if (candles.length < period) return [];
  const k = 2 / (period + 1);
  let ema =
    candles.slice(0, period).reduce((acc, c) => acc + c.close, 0) / period;
  const out: TimeValuePoint[] = [{ time: candles[period - 1].time, value: ema }];
  for (let i = period; i < candles.length; i++) {
    ema = candles[i].close * k + ema * (1 - k);
    out.push({ time: candles[i].time, value: ema });
  }
  return out;
}

export function calcBollingerBands(
  candles: OhlcvCandle[],
  period = 20,
  mult = 2
): {
  upper: TimeValuePoint[];
  middle: TimeValuePoint[];
  lower: TimeValuePoint[];
} {
  const upper: TimeValuePoint[] = [];
  const middle: TimeValuePoint[] = [];
  const lower: TimeValuePoint[] = [];

  for (let i = period - 1; i < candles.length; i++) {
    const slice = candles.slice(i - period + 1, i + 1);
    const mean = slice.reduce((acc, c) => acc + c.close, 0) / period;
    const variance =
      slice.reduce((acc, c) => acc + (c.close - mean) ** 2, 0) / period;
    const std = Math.sqrt(variance);
    const time = candles[i].time;
    upper.push({ time, value: mean + mult * std });
    middle.push({ time, value: mean });
    lower.push({ time, value: mean - mult * std });
  }

  return { upper, middle, lower };
}

export function calcATR(
  candles: OhlcvCandle[],
  period = 14
): TimeValuePoint[] {
  if (candles.length < period + 1) return [];
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - prevClose),
      Math.abs(candles[i].low - prevClose)
    );
    trs.push(tr);
  }

  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const out: TimeValuePoint[] = [{ time: candles[period].time, value: atr }];
  for (let i = period; i < trs.length; i++) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out.push({ time: candles[i + 1].time, value: atr });
  }
  return out;
}

export function calcKeltnerChannels(
  candles: OhlcvCandle[],
  period = 20,
  mult = 2
): { upper: TimeValuePoint[]; lower: TimeValuePoint[] } {
  const ema = calcEMA(candles, period);
  const atr = calcATR(candles, 14);
  const atrMap = new Map(atr.map((p) => [p.time, p.value]));
  const upper: TimeValuePoint[] = [];
  const lower: TimeValuePoint[] = [];

  for (const point of ema) {
    const a = atrMap.get(point.time);
    if (a !== undefined) {
      upper.push({ time: point.time, value: point.value + mult * a });
      lower.push({ time: point.time, value: point.value - mult * a });
    }
  }
  return { upper, lower };
}

export function calcVWAP(candles: OhlcvCandle[]): TimeValuePoint[] {
  let cumPV = 0;
  let cumV = 0;
  return candles.map((c) => {
    const typical = (c.high + c.low + c.close) / 3;
    cumPV += typical * c.volume;
    cumV += c.volume;
    return { time: c.time, value: cumV > 0 ? cumPV / cumV : typical };
  });
}

export function calcIchimoku(
  candles: OhlcvCandle[],
  tenkanPeriod = 9,
  kijunPeriod = 26
): {
  tenkan: TimeValuePoint[];
  kijun: TimeValuePoint[];
} {
  const midpoint = (slice: OhlcvCandle[]) => {
    let hi = -Infinity;
    let lo = Infinity;
    for (const c of slice) {
      if (c.high > hi) hi = c.high;
      if (c.low < lo) lo = c.low;
    }
    return (hi + lo) / 2;
  };

  const tenkan: TimeValuePoint[] = [];
  const kijun: TimeValuePoint[] = [];

  for (let i = 0; i < candles.length; i++) {
    if (i >= tenkanPeriod - 1) {
      tenkan.push({
        time: candles[i].time,
        value: midpoint(candles.slice(i - tenkanPeriod + 1, i + 1)),
      });
    }
    if (i >= kijunPeriod - 1) {
      kijun.push({
        time: candles[i].time,
        value: midpoint(candles.slice(i - kijunPeriod + 1, i + 1)),
      });
    }
  }
  return { tenkan, kijun };
}

export function calcElliottSwings(
  candles: OhlcvCandle[],
  lookback = 5
): TimeValuePoint[] {
  const swings: TimeValuePoint[] = [];
  for (let i = lookback; i < candles.length - lookback; i++) {
    const slice = candles.slice(i - lookback, i + lookback + 1);
    const maxHigh = Math.max(...slice.map((c) => c.high));
    const minLow = Math.min(...slice.map((c) => c.low));
    if (candles[i].high === maxHigh) {
      swings.push({ time: candles[i].time, value: candles[i].high });
    } else if (candles[i].low === minLow) {
      swings.push({ time: candles[i].time, value: candles[i].low });
    }
  }
  return swings;
}

export function calcAutoLevels(candles: OhlcvCandle[]): {
  pivot: { p: number; r1: number; s1: number } | null;
  fibs: Array<{ label: string; price: number }>;
  smc: { swingHigh: number; swingLow: number } | null;
} {
  if (candles.length < 20) return { pivot: null, fibs: [], smc: null };
  const recent = candles.slice(-80);
  let high = -Infinity;
  let low = Infinity;
  for (const c of recent) {
    if (c.high > high) high = c.high;
    if (c.low < low) low = c.low;
  }
  const last = candles[candles.length - 1];
  const p = (high + low + last.close) / 3;
  const r1 = 2 * p - low;
  const s1 = 2 * p - high;

  const diff = high - low;
  const ratios = [0.236, 0.382, 0.5, 0.618, 0.786];
  const fibs = ratios.map((r) => ({
    label: `Fib ${(r * 100).toFixed(1)}%`,
    price: high - diff * r,
  }));

  return {
    pivot: { p, r1, s1 },
    fibs,
    smc: { swingHigh: high, swingLow: low },
  };
}

export function calcRSI(candles: OhlcvCandle[], period = 14): TimeValuePoint[] {
  if (candles.length <= period) return [];
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  const out: TimeValuePoint[] = [];

  const pushPoint = (idx: number) => {
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    const rsi = avgLoss === 0 ? 100 : 100 - 100 / (1 + rs);
    out.push({ time: candles[idx].time, value: rsi });
  };

  pushPoint(period);
  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    avgGain = (avgGain * (period - 1) + Math.max(diff, 0)) / period;
    avgLoss = (avgLoss * (period - 1) + Math.max(-diff, 0)) / period;
    pushPoint(i);
  }
  return out;
}

export function calcMACD(
  candles: OhlcvCandle[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9
): {
  macd: TimeValuePoint[];
  signal: TimeValuePoint[];
  histogram: Array<{ time: number; value: number; color: string }>;
} {
  const fast = calcEMA(candles, fastPeriod);
  const slow = calcEMA(candles, slowPeriod);
  const fastMap = new Map(fast.map((p) => [p.time, p.value]));
  const macd: TimeValuePoint[] = [];

  for (const s of slow) {
    const f = fastMap.get(s.time);
    if (f !== undefined) macd.push({ time: s.time, value: f - s.value });
  }

  if (macd.length < signalPeriod) return { macd, signal: [], histogram: [] };

  const k = 2 / (signalPeriod + 1);
  let sig =
    macd.slice(0, signalPeriod).reduce((a, b) => a + b.value, 0) / signalPeriod;
  const signal: TimeValuePoint[] = [
    { time: macd[signalPeriod - 1].time, value: sig },
  ];
  const histogram: Array<{ time: number; value: number; color: string }> = [
    {
      time: macd[signalPeriod - 1].time,
      value: macd[signalPeriod - 1].value - sig,
      color:
        macd[signalPeriod - 1].value - sig >= 0 ? "#10b98188" : "#ef444488",
    },
  ];

  for (let i = signalPeriod; i < macd.length; i++) {
    sig = macd[i].value * k + sig * (1 - k);
    const hist = macd[i].value - sig;
    signal.push({ time: macd[i].time, value: sig });
    histogram.push({
      time: macd[i].time,
      value: hist,
      color: hist >= 0 ? "#10b98188" : "#ef444488",
    });
  }

  return { macd, signal, histogram };
}

export function calcStochastic(
  candles: OhlcvCandle[],
  period = 14
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    const slice = candles.slice(i - period + 1, i + 1);
    const hi = Math.max(...slice.map((c) => c.high));
    const lo = Math.min(...slice.map((c) => c.low));
    const val = hi === lo ? 50 : ((candles[i].close - lo) / (hi - lo)) * 100;
    out.push({ time: candles[i].time, value: val });
  }
  return out;
}

export function calcCCI(candles: OhlcvCandle[], period = 20): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    const slice = candles.slice(i - period + 1, i + 1);
    const tps = slice.map((c) => (c.high + c.low + c.close) / 3);
    const mean = tps.reduce((a, b) => a + b, 0) / period;
    const meanDev =
      tps.reduce((a, b) => a + Math.abs(b - mean), 0) / period || 1;
    const cci = (tps[tps.length - 1] - mean) / (0.015 * meanDev);
    out.push({ time: candles[i].time, value: cci });
  }
  return out;
}

export function calcWilliamsR(
  candles: OhlcvCandle[],
  period = 14
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    const slice = candles.slice(i - period + 1, i + 1);
    const hi = Math.max(...slice.map((c) => c.high));
    const lo = Math.min(...slice.map((c) => c.low));
    const wr = hi === lo ? -50 : ((hi - candles[i].close) / (hi - lo)) * -100;
    out.push({ time: candles[i].time, value: wr });
  }
  return out;
}

export function calcADX(candles: OhlcvCandle[], period = 14): TimeValuePoint[] {
  if (candles.length < period * 2) return [];
  const dxList: Array<{ time: number; dx: number }> = [];
  let trSum = 0;
  let plusSum = 0;
  let minusSum = 0;

  for (let i = 1; i < candles.length; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    const plusDM = upMove > downMove && upMove > 0 ? upMove : 0;
    const minusDM = downMove > upMove && downMove > 0 ? downMove : 0;
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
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
      const diSum = plusDI + minusDI;
      const dx = diSum === 0 ? 0 : (100 * Math.abs(plusDI - minusDI)) / diSum;
      dxList.push({ time: candles[i].time, dx });
    }
  }

  if (dxList.length < period) return [];
  let adx =
    dxList.slice(0, period).reduce((a, b) => a + b.dx, 0) / period;
  const out: TimeValuePoint[] = [{ time: dxList[period - 1].time, value: adx }];
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i].dx) / period;
    out.push({ time: dxList[i].time, value: adx });
  }
  return out;
}

export function calcOBV(candles: OhlcvCandle[]): TimeValuePoint[] {
  let obv = 0;
  return candles.map((c, idx) => {
    if (idx > 0) {
      if (c.close > candles[idx - 1].close) obv += c.volume;
      else if (c.close < candles[idx - 1].close) obv -= c.volume;
    }
    return { time: c.time, value: obv };
  });
}

export interface VolumeProfileBucket {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  buyVolume: number;
  sellVolume: number;
  totalVolume: number;
}

export function calcVolumeProfile(
  candles: OhlcvCandle[],
  bucketCount = 24
): { buckets: VolumeProfileBucket[]; pocPrice: number | null; maxVolume: number } {
  if (candles.length === 0) {
    return { buckets: [], pocPrice: null, maxVolume: 0 };
  }
  let minPrice = Infinity;
  let maxPrice = -Infinity;
  for (const c of candles) {
    if (c.low < minPrice) minPrice = c.low;
    if (c.high > maxPrice) maxPrice = c.high;
  }
  const range = maxPrice - minPrice;
  if (range <= 0) return { buckets: [], pocPrice: null, maxVolume: 0 };

  const step = range / bucketCount;
  const buckets: VolumeProfileBucket[] = Array.from({ length: bucketCount }, (_, i) => ({
    priceLow: minPrice + i * step,
    priceHigh: minPrice + (i + 1) * step,
    priceMid: minPrice + (i + 0.5) * step,
    buyVolume: 0,
    sellVolume: 0,
    totalVolume: 0,
  }));

  for (const c of candles) {
    const mid = (c.high + c.low + c.close) / 3;
    const idx = Math.min(
      bucketCount - 1,
      Math.max(0, Math.floor((mid - minPrice) / step))
    );
    const vol = c.volume || 1;
    if (c.close >= c.open) buckets[idx].buyVolume += vol;
    else buckets[idx].sellVolume += vol;
    buckets[idx].totalVolume += vol;
  }

  let maxVolume = 0;
  let pocPrice: number | null = null;
  for (const b of buckets) {
    if (b.totalVolume > maxVolume) {
      maxVolume = b.totalVolume;
      pocPrice = b.priceMid;
    }
  }
  return { buckets, pocPrice, maxVolume };
}

/* ───────────────────────── Additional Standard Indicators (12) ───────────────────────── */

export function calcWMA(
  candles: OhlcvCandle[],
  period = 20
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  const denom = (period * (period + 1)) / 2;
  for (let i = period - 1; i < candles.length; i++) {
    let weighted = 0;
    for (let j = 0; j < period; j++) {
      weighted += candles[i - period + 1 + j].close * (j + 1);
    }
    out.push({ time: candles[i].time, value: weighted / denom });
  }
  return out;
}

export function calcSupertrend(
  candles: OhlcvCandle[],
  period = 10,
  multiplier = 3
): { up: TimeValuePoint[]; down: TimeValuePoint[] } {
  const atrPts = calcATR(candles, period);
  const atrMap = new Map(atrPts.map((p) => [p.time, p.value]));
  const up: TimeValuePoint[] = [];
  const down: TimeValuePoint[] = [];

  let finalUpper = 0;
  let finalLower = 0;
  let trend: 1 | -1 = 1;
  let initialized = false;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const atr = atrMap.get(c.time);
    if (atr === undefined) continue;
    const hl2 = (c.high + c.low) / 2;
    const basicUpper = hl2 + multiplier * atr;
    const basicLower = hl2 - multiplier * atr;

    if (!initialized) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      trend = c.close >= hl2 ? 1 : -1;
      initialized = true;
    } else {
      const prevClose = candles[i - 1].close;
      finalUpper =
        basicUpper < finalUpper || prevClose > finalUpper
          ? basicUpper
          : finalUpper;
      finalLower =
        basicLower > finalLower || prevClose < finalLower
          ? basicLower
          : finalLower;

      if (trend === 1 && c.close < finalLower) trend = -1;
      else if (trend === -1 && c.close > finalUpper) trend = 1;
    }

    if (trend === 1) up.push({ time: c.time, value: finalLower });
    else down.push({ time: c.time, value: finalUpper });
  }

  return { up, down };
}

export function calcParabolicSAR(
  candles: OhlcvCandle[],
  step = 0.02,
  maxStep = 0.2
): TimeValuePoint[] {
  if (candles.length < 3) return [];
  const out: TimeValuePoint[] = [];
  let isLong = candles[1].close >= candles[0].close;
  let sar = isLong ? candles[0].low : candles[0].high;
  let ep = isLong ? candles[1].high : candles[1].low;
  let af = step;

  for (let i = 2; i < candles.length; i++) {
    const prev = candles[i - 1];
    const prev2 = candles[i - 2];
    const curr = candles[i];

    sar = sar + af * (ep - sar);

    if (isLong) {
      sar = Math.min(sar, prev.low, prev2.low);
      if (curr.low < sar) {
        isLong = false;
        sar = ep;
        ep = curr.low;
        af = step;
      } else if (curr.high > ep) {
        ep = curr.high;
        af = Math.min(maxStep, af + step);
      }
    } else {
      sar = Math.max(sar, prev.high, prev2.high);
      if (curr.high > sar) {
        isLong = true;
        sar = ep;
        ep = curr.high;
        af = step;
      } else if (curr.low < ep) {
        ep = curr.low;
        af = Math.min(maxStep, af + step);
      }
    }

    out.push({ time: curr.time, value: sar });
  }
  return out;
}

export function calcDonchianChannels(
  candles: OhlcvCandle[],
  period = 20
): {
  upper: TimeValuePoint[];
  middle: TimeValuePoint[];
  lower: TimeValuePoint[];
} {
  const upper: TimeValuePoint[] = [];
  const middle: TimeValuePoint[] = [];
  const lower: TimeValuePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (candles[j].high > hi) hi = candles[j].high;
      if (candles[j].low < lo) lo = candles[j].low;
    }
    const t = candles[i].time;
    upper.push({ time: t, value: hi });
    lower.push({ time: t, value: lo });
    middle.push({ time: t, value: (hi + lo) / 2 });
  }
  return { upper, middle, lower };
}

export function calcStochRSI(
  candles: OhlcvCandle[],
  rsiPeriod = 14,
  stochPeriod = 14,
  smoothK = 3,
  smoothD = 3
): { k: TimeValuePoint[]; d: TimeValuePoint[] } {
  const rsi = calcRSI(candles, rsiPeriod);
  const rawK: TimeValuePoint[] = [];
  for (let i = stochPeriod - 1; i < rsi.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - stochPeriod + 1; j <= i; j++) {
      if (rsi[j].value > hi) hi = rsi[j].value;
      if (rsi[j].value < lo) lo = rsi[j].value;
    }
    const v = hi === lo ? 50 : ((rsi[i].value - lo) / (hi - lo)) * 100;
    rawK.push({ time: rsi[i].time, value: v });
  }

  const smoothSeries = (pts: TimeValuePoint[], len: number): TimeValuePoint[] => {
    const res: TimeValuePoint[] = [];
    for (let i = len - 1; i < pts.length; i++) {
      let s = 0;
      for (let j = i - len + 1; j <= i; j++) s += pts[j].value;
      res.push({ time: pts[i].time, value: s / len });
    }
    return res;
  };

  const k = smoothSeries(rawK, smoothK);
  const d = smoothSeries(k, smoothD);
  return { k, d };
}

export function calcROC(
  candles: OhlcvCandle[],
  period = 9
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  for (let i = period; i < candles.length; i++) {
    const prev = candles[i - period].close;
    if (prev !== 0) {
      out.push({
        time: candles[i].time,
        value: ((candles[i].close - prev) / prev) * 100,
      });
    }
  }
  return out;
}

export function calcMomentum(
  candles: OhlcvCandle[],
  period = 10
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  for (let i = period; i < candles.length; i++) {
    out.push({
      time: candles[i].time,
      value: candles[i].close - candles[i - period].close,
    });
  }
  return out;
}

function emaValues(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

export function calcTSI(
  candles: OhlcvCandle[],
  longPeriod = 25,
  shortPeriod = 13,
  signalPeriod = 7
): { tsi: TimeValuePoint[]; signal: TimeValuePoint[] } {
  if (candles.length < longPeriod + shortPeriod + 2) {
    return { tsi: [], signal: [] };
  }
  const pc: number[] = [];
  const absPc: number[] = [];
  const times: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    pc.push(diff);
    absPc.push(Math.abs(diff));
    times.push(candles[i].time);
  }
  const doublePc = emaValues(emaValues(pc, longPeriod), shortPeriod);
  const doubleAbs = emaValues(emaValues(absPc, longPeriod), shortPeriod);

  const tsiVals: number[] = [];
  const tsi: TimeValuePoint[] = [];
  const start = longPeriod + shortPeriod - 2;
  for (let i = start; i < doublePc.length; i++) {
    const v = doubleAbs[i] === 0 ? 0 : (100 * doublePc[i]) / doubleAbs[i];
    tsiVals.push(v);
    tsi.push({ time: times[i], value: v });
  }
  const sigVals = emaValues(tsiVals, signalPeriod);
  const signal = tsi.map((pt, idx) => ({
    time: pt.time,
    value: sigVals[idx] ?? pt.value,
  }));
  return { tsi, signal };
}

export function calcMFI(
  candles: OhlcvCandle[],
  period = 14
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  if (candles.length <= period) return out;
  const tp = candles.map((c) => (c.high + c.low + c.close) / 3);
  const rmf = candles.map((c, i) => tp[i] * Math.max(0, c.volume || 1));

  for (let i = period; i < candles.length; i++) {
    let pos = 0;
    let neg = 0;
    for (let j = i - period + 1; j <= i; j++) {
      if (tp[j] > tp[j - 1]) pos += rmf[j];
      else if (tp[j] < tp[j - 1]) neg += rmf[j];
    }
    const mfi = neg === 0 ? 100 : 100 - 100 / (1 + pos / neg);
    out.push({ time: candles[i].time, value: mfi });
  }
  return out;
}

export function calcCMF(
  candles: OhlcvCandle[],
  period = 20
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    let mfvSum = 0;
    let volSum = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const c = candles[j];
      const range = c.high - c.low;
      const mult = range === 0 ? 0 : (c.close - c.low - (c.high - c.close)) / range;
      const vol = Math.max(0, c.volume || 1);
      mfvSum += mult * vol;
      volSum += vol;
    }
    out.push({
      time: candles[i].time,
      value: volSum === 0 ? 0 : mfvSum / volSum,
    });
  }
  return out;
}

export function calcADLine(candles: OhlcvCandle[]): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  let acc = 0;
  for (const c of candles) {
    const range = c.high - c.low;
    const mult = range === 0 ? 0 : (c.close - c.low - (c.high - c.close)) / range;
    acc += mult * Math.max(0, c.volume || 1);
    out.push({ time: c.time, value: acc });
  }
  return out;
}

export function calcStdDev(
  candles: OhlcvCandle[],
  period = 20
): TimeValuePoint[] {
  const out: TimeValuePoint[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = candles[j].close - mean;
      sq += d * d;
    }
    out.push({ time: candles[i].time, value: Math.sqrt(sq / period) });
  }
  return out;
}

/* ───────────────────────── Advanced Chart Type Transforms ───────────────────────── */

function estimateAtrBox(candles: OhlcvCandle[], factor = 0.7): number {
  if (candles.length < 2) return 1;
  let sum = 0;
  const start = Math.max(1, candles.length - 50);
  let count = 0;
  for (let i = start; i < candles.length; i++) {
    const tr = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
    sum += tr;
    count++;
  }
  const atr = count > 0 ? sum / count : 1;
  return Math.max(candles[candles.length - 1].close * 0.001, atr * factor);
}

export function computeKagi(candles: OhlcvCandle[]): OhlcvCandle[] {
  if (candles.length < 2) return candles;
  const reversal = estimateAtrBox(candles, 1.1);
  const out: OhlcvCandle[] = [];
  let dir: 1 | -1 = candles[1].close >= candles[0].close ? 1 : -1;
  let startPrice = candles[0].close;
  let extreme = candles[1].close;

  for (let i = 1; i < candles.length; i++) {
    const p = candles[i].close;
    if (dir === 1) {
      if (p > extreme) extreme = p;
      else if (extreme - p >= reversal) {
        out.push({
          time: candles[i].time,
          open: startPrice,
          high: Math.max(startPrice, extreme),
          low: Math.min(startPrice, extreme),
          close: extreme,
          volume: candles[i].volume,
        });
        startPrice = extreme;
        extreme = p;
        dir = -1;
      }
    } else {
      if (p < extreme) extreme = p;
      else if (p - extreme >= reversal) {
        out.push({
          time: candles[i].time,
          open: startPrice,
          high: Math.max(startPrice, extreme),
          low: Math.min(startPrice, extreme),
          close: extreme,
          volume: candles[i].volume,
        });
        startPrice = extreme;
        extreme = p;
        dir = 1;
      }
    }
  }
  const last = candles[candles.length - 1];
  out.push({
    time: last.time,
    open: startPrice,
    high: Math.max(startPrice, extreme),
    low: Math.min(startPrice, extreme),
    close: extreme,
    volume: last.volume,
  });
  return out;
}

export function computePointAndFigure(
  candles: OhlcvCandle[],
  reversalBoxes = 3
): Array<OhlcvCandle & { isX: boolean; boxes: number }> {
  if (candles.length < 2) return [];
  const boxSize = estimateAtrBox(candles, 0.45);
  const out: Array<OhlcvCandle & { isX: boolean; boxes: number }> = [];
  let isX = candles[1].close >= candles[0].close;
  let colStart = Math.floor(candles[0].close / boxSize) * boxSize;
  let colEnd = Math.floor(candles[1].close / boxSize) * boxSize;
  if (colEnd === colStart) colEnd = colStart + (isX ? boxSize : -boxSize);

  for (let i = 1; i < candles.length; i++) {
    const hi = candles[i].high;
    const lo = candles[i].low;
    if (isX) {
      const nextHi = Math.floor(hi / boxSize) * boxSize;
      if (nextHi > colEnd) colEnd = nextHi;
      else if (colEnd - lo >= boxSize * reversalBoxes) {
        out.push({
          time: candles[i].time,
          open: colStart,
          high: Math.max(colStart, colEnd),
          low: Math.min(colStart, colEnd),
          close: colEnd,
          volume: candles[i].volume,
          isX: true,
          boxes: Math.max(1, Math.round(Math.abs(colEnd - colStart) / boxSize)),
        });
        colStart = colEnd - boxSize;
        colEnd = Math.floor(lo / boxSize) * boxSize;
        isX = false;
      }
    } else {
      const nextLo = Math.ceil(lo / boxSize) * boxSize;
      if (nextLo < colEnd) colEnd = nextLo;
      else if (hi - colEnd >= boxSize * reversalBoxes) {
        out.push({
          time: candles[i].time,
          open: colStart,
          high: Math.max(colStart, colEnd),
          low: Math.min(colStart, colEnd),
          close: colEnd,
          volume: candles[i].volume,
          isX: false,
          boxes: Math.max(1, Math.round(Math.abs(colEnd - colStart) / boxSize)),
        });
        colStart = colEnd + boxSize;
        colEnd = Math.floor(hi / boxSize) * boxSize;
        isX = true;
      }
    }
  }
  const last = candles[candles.length - 1];
  out.push({
    time: last.time,
    open: colStart,
    high: Math.max(colStart, colEnd),
    low: Math.min(colStart, colEnd),
    close: colEnd,
    volume: last.volume,
    isX,
    boxes: Math.max(1, Math.round(Math.abs(colEnd - colStart) / boxSize)),
  });
  // Ensure strictly increasing timestamps for Lightweight Charts
  for (let i = 1; i < out.length; i++) {
    if (out[i].time <= out[i - 1].time) out[i].time = out[i - 1].time + 60;
  }
  return out;
}

export function computeRangeBars(candles: OhlcvCandle[]): OhlcvCandle[] {
  if (candles.length < 2) return candles;
  const barRange = estimateAtrBox(candles, 0.9);
  const out: OhlcvCandle[] = [];
  let open = candles[0].open;
  let high = candles[0].high;
  let low = candles[0].low;
  let vol = candles[0].volume;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    high = Math.max(high, c.high);
    low = Math.min(low, c.low);
    vol += c.volume;
    if (high - low >= barRange) {
      out.push({ time: c.time, open, high, low, close: c.close, volume: vol });
      open = c.close;
      high = c.close;
      low = c.close;
      vol = 0;
    }
  }
  if (vol > 0 || out.length === 0) {
    const last = candles[candles.length - 1];
    out.push({ time: last.time, open, high, low, close: last.close, volume: vol });
  }
  for (let i = 1; i < out.length; i++) {
    if (out[i].time <= out[i - 1].time) out[i].time = out[i - 1].time + 60;
  }
  return out;
}

export function computeTickBars(candles: OhlcvCandle[]): OhlcvCandle[] {
  if (candles.length < 2) return candles;
  const avgVol =
    candles.reduce((acc, c) => acc + Math.max(1, c.volume || 1), 0) /
    candles.length;
  const targetVol = avgVol * 1.4;
  const out: OhlcvCandle[] = [];
  let open = candles[0].open;
  let high = candles[0].high;
  let low = candles[0].low;
  let vol = 0;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    high = Math.max(high, c.high);
    low = Math.min(low, c.low);
    vol += Math.max(1, c.volume || 1);
    if (vol >= targetVol) {
      out.push({ time: c.time, open, high, low, close: c.close, volume: vol });
      if (i + 1 < candles.length) {
        open = candles[i + 1].open;
        high = candles[i + 1].high;
        low = candles[i + 1].low;
      }
      vol = 0;
    }
  }
  if (vol > 0 || out.length === 0) {
    const last = candles[candles.length - 1];
    out.push({ time: last.time, open, high, low, close: last.close, volume: vol });
  }
  for (let i = 1; i < out.length; i++) {
    if (out[i].time <= out[i - 1].time) out[i].time = out[i - 1].time + 60;
  }
  return out;
}

export interface TpoBucket {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  count: number;
  isPoc: boolean;
  inValueArea: boolean;
}

export function computeTpoProfile(
  candles: OhlcvCandle[],
  bucketCount = 28
): { buckets: TpoBucket[]; pocPrice: number | null; maxCount: number } {
  if (candles.length === 0) {
    return { buckets: [], pocPrice: null, maxCount: 0 };
  }
  let minP = Infinity;
  let maxP = -Infinity;
  for (const c of candles) {
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
  }
  const range = maxP - minP;
  if (range <= 0) return { buckets: [], pocPrice: null, maxCount: 0 };
  const step = range / bucketCount;
  const counts = new Array<number>(bucketCount).fill(0);

  for (const c of candles) {
    const loIdx = Math.max(0, Math.floor((c.low - minP) / step));
    const hiIdx = Math.min(bucketCount - 1, Math.floor((c.high - minP) / step));
    for (let i = loIdx; i <= hiIdx; i++) counts[i] += 1;
  }

  let pocIdx = 0;
  let totalTpo = 0;
  for (let i = 0; i < bucketCount; i++) {
    totalTpo += counts[i];
    if (counts[i] > counts[pocIdx]) pocIdx = i;
  }
  const targetVa = totalTpo * 0.7;
  let vaAcc = counts[pocIdx];
  let lo = pocIdx;
  let hi = pocIdx;
  while (vaAcc < targetVa && (lo > 0 || hi < bucketCount - 1)) {
    const nextLo = lo > 0 ? counts[lo - 1] : -1;
    const nextHi = hi < bucketCount - 1 ? counts[hi + 1] : -1;
    if (nextHi >= nextLo && hi < bucketCount - 1) {
      hi++;
      vaAcc += counts[hi];
    } else if (lo > 0) {
      lo--;
      vaAcc += counts[lo];
    } else break;
  }

  const buckets: TpoBucket[] = counts.map((count, i) => ({
    priceLow: minP + i * step,
    priceHigh: minP + (i + 1) * step,
    priceMid: minP + (i + 0.5) * step,
    count,
    isPoc: i === pocIdx,
    inValueArea: i >= lo && i <= hi,
  }));

  return {
    buckets,
    pocPrice: buckets[pocIdx].priceMid,
    maxCount: counts[pocIdx],
  };
}

export interface DomLadderLevel {
  price: number;
  size: number;
  total: number;
  side: "bid" | "ask";
}

export function computeDerivedDom(
  candles: OhlcvCandle[],
  levels = 10
): {
  bids: DomLadderLevel[];
  asks: DomLadderLevel[];
  mid: number;
  spread: number;
  maxTotal: number;
} | null {
  if (candles.length < 5) return null;
  const last = candles[candles.length - 1];
  const mid = last.close;
  const step = Math.max(mid * 0.0006, estimateAtrBox(candles, 0.14));
  const avgVol =
    candles.slice(-30).reduce((s, c) => s + Math.max(1, c.volume || 1), 0) /
    Math.min(30, candles.length);

  const asks: DomLadderLevel[] = [];
  const bids: DomLadderLevel[] = [];
  let askCum = 0;
  let bidCum = 0;

  for (let i = 1; i <= levels; i++) {
    const askPrice = mid + step * i;
    const bidPrice = Math.max(0.00001, mid - step * i);
    const waveA = 0.65 + 0.7 * Math.abs(Math.sin(i * 1.7 + mid));
    const waveB = 0.65 + 0.7 * Math.abs(Math.cos(i * 1.3 + mid));
    const askSize = (avgVol * 0.12 * waveA * (1 + i * 0.08));
    const bidSize = (avgVol * 0.12 * waveB * (1 + i * 0.08));
    askCum += askSize;
    bidCum += bidSize;
    asks.push({ price: askPrice, size: askSize, total: askCum, side: "ask" });
    bids.push({ price: bidPrice, size: bidSize, total: bidCum, side: "bid" });
  }

  return {
    asks: asks.reverse(),
    bids,
    mid,
    spread: step,
    maxTotal: Math.max(askCum, bidCum, 1),
  };
}

export interface LiquidityHeatZone {
  priceLow: number;
  priceHigh: number;
  intensity: number; // 0..1
  side: "buy" | "sell";
}

export function computeInChartLiquidityZones(
  candles: OhlcvCandle[],
  buckets = 26
): LiquidityHeatZone[] {
  const recent = candles.slice(-180);
  if (recent.length < 5) return [];
  const vp = calcVolumeProfile(recent, buckets);
  if (vp.maxVolume <= 0) return [];
  const mid = recent[recent.length - 1].close;
  return vp.buckets
    .map((b) => ({
      priceLow: b.priceLow,
      priceHigh: b.priceHigh,
      intensity: b.totalVolume / vp.maxVolume,
      side: b.priceMid >= mid ? ("sell" as const) : ("buy" as const),
    }))
    .filter((z) => z.intensity >= 0.22);
}
