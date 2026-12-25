import type {
  OscillatorIndicatorId,
  OverlayIndicatorId,
} from "../../components/Chart/indicators";
import type { MarketCategory } from "../../lib/api";

export const VALID_MARKETS = new Set<MarketCategory>([
  "spot",
  "futures",
  "margin",
  "stocks",
  "indices",
  "forex",
  "commodities",
  "etfs",
  "bonds",
]);

export const DEFAULT_FAV_TIMEFRAMES = ["5m", "15m", "1h", "4h", "1d"];
export const DEFAULT_FAV_OVERLAYS: OverlayIndicatorId[] = ["ema", "bb", "vpvr", "volume"];
export const DEFAULT_FAV_OSCILLATORS: OscillatorIndicatorId[] = ["rsi", "macd"];

export function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeStored(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

export function drawingsStorageKey(symbol: string, market: MarketCategory) {
  return `candlemind_drawings_${market}_${symbol}`;
}

export function isCryptoMarket(market: MarketCategory): boolean {
  return market === "spot" || market === "futures" || market === "margin";
}

