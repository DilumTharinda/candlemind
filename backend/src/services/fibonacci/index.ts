import type { OhlcvBar } from "../indicators";

export interface FibLevel {
  ratio: number;
  label: string;
  price: number;
}

export interface FibonacciAnalysisReport {
  direction: "uptrend" | "downtrend";
  swingHigh: { price: number; time: number };
  swingLow: { price: number; time: number };
  retracements: FibLevel[];
  extensions: FibLevel[];
  goldenPocket: {
    top: number;
    bottom: number;
    inGoldenPocket: boolean;
  };
  oteZone: {
    top: number;
    bottom: number;
    inOte: boolean;
  };
}

function round(val: number, decimals = 6): number {
  const f = 10 ** decimals;
  return Math.round(val * f) / f;
}

const RETRACEMENT_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const EXTENSION_RATIOS = [1.272, 1.618, 2.0, 2.618];

export function analyzeFibonacci(bars: OhlcvBar[]): FibonacciAnalysisReport | null {
  const recent = bars.slice(-120);
  if (recent.length < 15) return null;

  let hiIdx = 0;
  let loIdx = 0;
  for (let i = 1; i < recent.length; i++) {
    if (recent[i].high > recent[hiIdx].high) hiIdx = i;
    if (recent[i].low < recent[loIdx].low) loIdx = i;
  }

  const high = recent[hiIdx].high;
  const low = recent[loIdx].low;
  const diff = high - low;
  if (diff <= 0) return null;

  // If swing low occurred before swing high, the primary impulse leg was upward
  const direction: "uptrend" | "downtrend" =
    loIdx < hiIdx ? "uptrend" : "downtrend";
  const lastPrice = recent[recent.length - 1].close;

  const retracements: FibLevel[] = RETRACEMENT_RATIOS.map((r) => {
    const price =
      direction === "uptrend" ? high - diff * r : low + diff * r;
    return {
      ratio: r,
      label: `${(r * 100).toFixed(1)}%`,
      price: round(price),
    };
  });

  const extensions: FibLevel[] = EXTENSION_RATIOS.map((r) => {
    const price =
      direction === "uptrend"
        ? low + diff * r
        : Math.max(0, high - diff * r);
    return {
      ratio: r,
      label: `${(r * 100).toFixed(1)}%`,
      price: round(price),
    };
  });

  const gp618 = direction === "uptrend" ? high - diff * 0.618 : low + diff * 0.618;
  const gp650 = direction === "uptrend" ? high - diff * 0.65 : low + diff * 0.65;
  const gp786 = direction === "uptrend" ? high - diff * 0.786 : low + diff * 0.786;
  const gpTop = round(Math.max(gp618, gp650));
  const gpBottom = round(Math.min(gp618, gp650));
  const inGoldenPocket = lastPrice >= gpBottom && lastPrice <= gpTop;

  const oteTop = round(Math.max(gp618, gp786));
  const oteBottom = round(Math.min(gp618, gp786));
  const inOte = lastPrice >= oteBottom && lastPrice <= oteTop;

  return {
    direction,
    swingHigh: { price: round(high), time: recent[hiIdx].time },
    swingLow: { price: round(low), time: recent[loIdx].time },
    retracements,
    extensions,
    goldenPocket: {
      top: gpTop,
      bottom: gpBottom,
      inGoldenPocket,
    },
    oteZone: {
      top: oteTop,
      bottom: oteBottom,
      inOte,
    },
  };
}
