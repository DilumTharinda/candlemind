import {
  type CreatableDrawingTool,
  type DrawingLineStyle,
  type DrawingStyle,
  type DrawingTool,
} from "../../../components/Chart/chartConstants";
import type { OhlcvCandle } from "../../../components/Chart/indicators";

export interface ChartPoint {
  time: number;
  price: number;
}

export interface ChartDrawing {
  id: string;
  tool: CreatableDrawingTool;
  p1: ChartPoint;
  p2?: ChartPoint;
  /** Optional explicit Stop-Loss price for long_position / short_position boxes (preserves exact AI/custom R:R). */
  stopPrice?: number;
  points?: ChartPoint[]; // For freehand brush strokes / projected paths
  text?: string;
  hidden?: boolean;
  locked?: boolean;
  style?: DrawingStyle;
}

export interface CoordinateConverter {
  toPixel: (point: ChartPoint) => { x: number; y: number } | null;
  toPoint: (x: number, y: number) => ChartPoint | null;
}



export const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const FIB_EXT_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2.0, 2.618];
export const FIB_CHANNEL_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
export const FIB_FAN_RATIOS = [0.236, 0.382, 0.5, 0.618, 0.786, 1];
export const FIB_ARC_RATIOS = [0.382, 0.5, 0.618, 0.786, 1];
export const FIB_TIME_SEQ = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55];
export const GANN_BOX_RATIOS = [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
export const GANN_SLOPES = [0.5, 1, 2];

const FIB_COLORS: Record<number, string> = {
  0: "#787b86",
  0.236: "#f23645",
  0.382: "#ff9800",
  0.5: "#4caf50",
  0.618: "#009688",
  0.786: "#00bcd4",
  1: "#787b86",
  1.272: "#2962ff",
  1.618: "#9c27b0",
  2: "#e91e63",
  2.618: "#f59e0b",
};

export function fibColor(ratio: number, fallback: string): string {
  return FIB_COLORS[ratio] ?? fallback;
}

export function renderHandle(
  x: number,
  y: number,
  color: string,
  key?: string | number,
  fill = "#0b0f17"
) {
  return (
    <circle
      key={key}
      cx={x}
      cy={y}
      r={4.5}
      fill={fill}
      stroke={color}
      strokeWidth={2}
    />
  );
}

export function formatDurationSeconds(seconds: number): string {
  const abs = Math.abs(Math.round(seconds));
  if (abs >= 86400) {
    const d = Math.floor(abs / 86400);
    const h = Math.floor((abs % 86400) / 3600);
    return h > 0 ? `${d}d ${h}h` : `${d}d`;
  }
  if (abs >= 3600) {
    const h = Math.floor(abs / 3600);
    const m = Math.floor((abs % 3600) / 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  const m = Math.max(1, Math.floor(abs / 60));
  return `${m}m`;
}

export function computeOlsRegression(
  candles: OhlcvCandle[],
  t1: number,
  t2: number
): {
  startTime: number;
  endTime: number;
  yStart: number;
  yEnd: number;
  stdDev: number;
  r: number;
  bars: number;
} | null {
  const minT = Math.min(t1, t2);
  const maxT = Math.max(t1, t2);
  const slice = candles.filter((c) => c.time >= minT && c.time <= maxT);
  if (slice.length < 2) return null;
  const n = slice.length;
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;
  let sumYY = 0;
  for (let i = 0; i < n; i++) {
    const y = slice[i].close;
    sumX += i;
    sumY += y;
    sumXX += i * i;
    sumXY += i * y;
    sumYY += y * y;
  }
  const denom = n * sumXX - sumX * sumX;
  if (Math.abs(denom) < 1e-12) return null;
  const slope = (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  let sqErr = 0;
  for (let i = 0; i < n; i++) {
    const pred = intercept + slope * i;
    const err = slice[i].close - pred;
    sqErr += err * err;
  }
  const stdDev = Math.sqrt(sqErr / n);
  const rDenom = Math.sqrt(
    Math.max(0, (n * sumXX - sumX * sumX) * (n * sumYY - sumY * sumY))
  );
  const r = rDenom > 1e-12 ? (n * sumXY - sumX * sumY) / rDenom : 0;
  return {
    startTime: slice[0].time,
    endTime: slice[n - 1].time,
    yStart: intercept,
    yEnd: intercept + slope * (n - 1),
    stdDev,
    r,
    bars: n,
  };
}

export const MULTI_POINT_COUNTS: Partial<Record<DrawingTool, number>> = {
  channel: 3,
  disjoint_channel: 3,
  fib_channel: 3,
  fib_extension: 3,
  pitchfork: 3,
  schiff_pitchfork: 3,
  elliott_correction: 4,
  xabcd: 5,
  elliott_impulse: 6,
  head_shoulders: 7,
};

export function toDashArray(style: DrawingLineStyle): string | undefined {
  if (style === "dashed") return "6 4";
  if (style === "dotted") return "2 3";
  return undefined;
}

export function snapToOhlc(
  point: ChartPoint,
  candles: OhlcvCandle[],
  enabled: boolean
): ChartPoint {
  if (!enabled || candles.length === 0) return point;
  let nearest = candles[0];
  let bestDt = Math.abs(candles[0].time - point.time);
  for (let i = 1; i < candles.length; i++) {
    const dt = Math.abs(candles[i].time - point.time);
    if (dt < bestDt) {
      bestDt = dt;
      nearest = candles[i];
    }
  }
  const candidates = [nearest.open, nearest.high, nearest.low, nearest.close];
  let bestPrice = candidates[0];
  let bestDp = Math.abs(candidates[0] - point.price);
  for (let i = 1; i < candidates.length; i++) {
    const dp = Math.abs(candidates[i] - point.price);
    if (dp < bestDp) {
      bestDp = dp;
      bestPrice = candidates[i];
    }
  }
  return { time: nearest.time, price: bestPrice };
}
