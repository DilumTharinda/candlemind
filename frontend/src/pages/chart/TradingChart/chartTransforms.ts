import {
  PriceScaleMode,
  TickMarkType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type {
  IndicatorSettings,
  PriceScaleModeKey,
} from "../../../components/Chart/chartConstants";
import type {
  OhlcvCandle,
  OscillatorIndicatorId,
} from "../../../components/Chart/indicators";

export const LOCAL_TIMEZONE: string = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
})();

export const LOCAL_UTC_OFFSET_LABEL: string = (() => {
  const offsetMin = -new Date().getTimezoneOffset();
  if (offsetMin === 0) return "UTC";
  const sign = offsetMin > 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `UTC${sign}${h}` : `UTC${sign}${h}:${String(m).padStart(2, "0")}`;
})();

export function timeToDate(time: Time): Date | null {
  if (typeof time === "number") return new Date(time * 1000);
  if (typeof time === "string") {
    const parsed = new Date(time);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (time && typeof time === "object" && "year" in time) {
    return new Date(Date.UTC(time.year, time.month - 1, time.day));
  }
  return null;
}

export function formatLocalCrosshairTime(time: Time): string {
  const date = timeToDate(time);
  if (!date) return "";
  return new Intl.DateTimeFormat(undefined, {
    timeZone: LOCAL_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatLocalTickMark(
  time: Time,
  tickMarkType: TickMarkType,
  locale: string
): string {
  const date = timeToDate(time);
  if (!date) return "";
  const loc = locale || undefined;
  switch (tickMarkType) {
    case TickMarkType.Year:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        year: "numeric",
      }).format(date);
    case TickMarkType.Month:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        month: "short",
      }).format(date);
    case TickMarkType.DayOfMonth:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        day: "numeric",
      }).format(date);
    case TickMarkType.TimeWithSeconds:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(date);
    case TickMarkType.Time:
    default:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(date);
  }
}

export interface CompareSeriesData {
  symbol: string;
  candles: OhlcvCandle[];
}


export function toHeikinAshi(candles: OhlcvCandle[]): OhlcvCandle[] {
  const result: OhlcvCandle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen =
      i === 0
        ? (c.open + c.close) / 2
        : (result[i - 1].open + result[i - 1].close) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    result.push({
      time: c.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: c.volume,
    });
  }
  return result;
}

export function toRenko(candles: OhlcvCandle[]): OhlcvCandle[] {
  if (candles.length < 5) return candles;
  const avgRange =
    candles.slice(-30).reduce((s, c) => s + (c.high - c.low), 0) /
    Math.min(30, candles.length);
  const brick = Math.max(avgRange * 0.75, 0.0001);
  const out: OhlcvCandle[] = [];
  let refPrice = candles[0].close;
  for (const c of candles) {
    const diff = c.close - refPrice;
    if (Math.abs(diff) >= brick) {
      const dir = diff > 0 ? 1 : -1;
      const nextClose = refPrice + dir * brick * Math.floor(Math.abs(diff) / brick);
      out.push({
        time: c.time,
        open: refPrice,
        high: Math.max(refPrice, nextClose),
        low: Math.min(refPrice, nextClose),
        close: nextClose,
        volume: c.volume,
      });
      refPrice = nextClose;
    }
  }
  return out.length >= 2 ? out : candles;
}

export function toLineBreak(candles: OhlcvCandle[]): OhlcvCandle[] {
  if (candles.length < 5) return candles;
  const out: OhlcvCandle[] = [candles[0]];
  for (let i = 1; i < candles.length; i++) {
    const recent = out.slice(-3);
    const maxC = Math.max(...recent.map((b) => Math.max(b.open, b.close)));
    const minC = Math.min(...recent.map((b) => Math.min(b.open, b.close)));
    const prev = out[out.length - 1];
    const close = candles[i].close;
    if (close > maxC) {
      out.push({
        time: candles[i].time,
        open: Math.max(prev.open, prev.close),
        high: close,
        low: Math.max(prev.open, prev.close),
        close,
        volume: candles[i].volume,
      });
    } else if (close < minC) {
      out.push({
        time: candles[i].time,
        open: Math.min(prev.open, prev.close),
        high: Math.min(prev.open, prev.close),
        low: close,
        close,
        volume: candles[i].volume,
      });
    }
  }
  return out.length >= 2 ? out : candles;
}

export function timeframeToSeconds(tf: string): number {
  const n = parseInt(tf, 10) || 1;
  if (tf.endsWith("m")) return n * 60;
  if (tf.endsWith("h")) return n * 3600;
  if (tf.endsWith("d")) return n * 86400;
  if (tf.endsWith("w")) return n * 7 * 86400;
  if (tf.endsWith("M")) return n * 30 * 86400;
  return 3600;
}

export function formatCountdown(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (v: number) => String(v).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export function formatNum(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) {
    return value.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 1) return value.toFixed(2);
  if (abs >= 0.01) return value.toFixed(4);
  return value.toFixed(6);
}

export function computePriceFormat(referencePrice: number): {
  type: "price";
  precision: number;
  minMove: number;
} {
  const abs = Math.abs(referencePrice);
  if (!Number.isFinite(abs) || abs === 0) {
    return { type: "price", precision: 2, minMove: 0.01 };
  }
  if (abs >= 100) return { type: "price", precision: 2, minMove: 0.01 };
  if (abs >= 1) return { type: "price", precision: 3, minMove: 0.001 };
  if (abs >= 0.01) return { type: "price", precision: 4, minMove: 0.0001 };
  if (abs >= 0.0001) return { type: "price", precision: 6, minMove: 0.000001 };
  return { type: "price", precision: 8, minMove: 0.00000001 };
}

export function padSeriesWithLeadingWhitespace<T extends { time: number }>(
  candles: OhlcvCandle[],
  points: T[],
  mapPoint: (p: T) => { time: UTCTimestamp; value: number; color?: string }
): Array<{ time: UTCTimestamp; value?: number; color?: string }> {
  if (points.length === 0) return [];
  const firstPointTime = points[0].time;
  const out: Array<{ time: UTCTimestamp; value?: number; color?: string }> = [];
  for (const c of candles) {
    if (c.time < firstPointTime) {
      out.push({ time: c.time as UTCTimestamp });
    } else {
      break;
    }
  }
  for (const p of points) {
    out.push(mapPoint(p));
  }
  return out;
}

export function formatVol(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  return value.toFixed(2);
}

export function toLwPriceScaleMode(mode: PriceScaleModeKey): PriceScaleMode {
  if (mode === "log") return PriceScaleMode.Logarithmic;
  if (mode === "percent") return PriceScaleMode.Percentage;
  return PriceScaleMode.Normal;
}

export function oscTitle(
  id: OscillatorIndicatorId,
  s: IndicatorSettings
): string {
  switch (id) {
    case "rsi":
      return `RSI (${s.rsiPeriod})`;
    case "macd":
      return `MACD (${s.macdFast}, ${s.macdSlow}, ${s.macdSignal})`;
    case "stoch":
      return `Stochastic (${s.stochPeriod})`;
    case "stoch_rsi":
      return "Stochastic RSI (14, 14, 3, 3)";
    case "cci":
      return `CCI (${s.cciPeriod})`;
    case "williams":
      return `Williams %R (${s.williamsPeriod})`;
    case "roc":
      return "ROC (9)";
    case "mom":
      return "Momentum (10)";
    case "tsi":
      return "TSI (25, 13, 7)";
    case "atr":
      return `ATR (${s.atrPeriod})`;
    case "adx":
      return `ADX (${s.adxPeriod})`;
    case "obv":
      return "OBV";
    case "mfi":
      return "MFI (14)";
    case "cmf":
      return "CMF (20)";
    case "ad_line":
      return "A/D Line";
    case "stddev":
      return "Standard Deviation (20)";
  }
}

/* ───────────────────────── Draggable Pane Divider ───────────────────────── */

