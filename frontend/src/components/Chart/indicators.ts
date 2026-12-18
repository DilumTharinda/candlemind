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
  | "ema"
  | "sma"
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
  | "cci"
  | "williams"
  | "atr"
  | "adx"
  | "obv";

export const OVERLAY_INDICATORS: Array<{
  id: OverlayIndicatorId;
  label: string;
  short: string;
}> = [
  { id: "ema", label: "EMA (20 / 50)", short: "EMA" },
  { id: "sma", label: "SMA (200)", short: "SMA" },
  { id: "bb", label: "Bollinger Bands (20, 2)", short: "BB" },
  { id: "keltner", label: "Keltner Channels", short: "KC" },
  { id: "vwap", label: "VWAP", short: "VWAP" },
  { id: "ichimoku", label: "Ichimoku Cloud", short: "ICHIMOKU" },
  { id: "pivots", label: "Pivot Points", short: "PIVOTS" },
  { id: "smc", label: "SMC Structure Levels", short: "SMC" },
  { id: "fibonacci", label: "Auto Fibonacci", short: "FIBONACCI" },
  { id: "elliott", label: "Elliott Wave Swings", short: "ELLIOTT" },
  { id: "vpvr", label: "Volume Profile (VPVR)", short: "VPVR" },
  { id: "volume", label: "Volume Histogram", short: "VOL" },
];

export const OSCILLATOR_INDICATORS: Array<{
  id: OscillatorIndicatorId;
  label: string;
  short: string;
}> = [
  { id: "rsi", label: "RSI (14)", short: "RSI" },
  { id: "macd", label: "MACD (12, 26, 9)", short: "MACD" },
  { id: "stoch", label: "Stochastic (14, 3)", short: "STOCH" },
  { id: "cci", label: "CCI (20)", short: "CCI" },
  { id: "williams", label: "Williams %R (14)", short: "W%R" },
  { id: "atr", label: "ATR (14)", short: "ATR" },
  { id: "adx", label: "ADX (14)", short: "ADX" },
  { id: "obv", label: "On-Balance Volume", short: "OBV" },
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
