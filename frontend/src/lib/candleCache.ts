import type { OhlcvCandle } from "../components/Chart/indicators";

const DB_NAME = "candlemind_market_cache";
const STORE_NAME = "candles";
const DB_VERSION = 1;
const MAX_CANDLES_PER_SERIES = 5000;

export interface CachedSeries {
  key: string;
  updatedAt: number;
  candles: OhlcvCandle[];
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function buildCandleCacheKey(
  market: string,
  symbol: string,
  timeframe: string
): string {
  return `${market}:${symbol}:${timeframe}`;
}

export async function getCachedCandles(
  key: string
): Promise<CachedSeries | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve((req.result as CachedSeries) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export function mergeCandles(
  existing: OhlcvCandle[],
  incoming: OhlcvCandle[]
): OhlcvCandle[] {
  const map = new Map<number, OhlcvCandle>();
  for (const c of existing) map.set(c.time, c);
  for (const c of incoming) map.set(c.time, c);
  const merged = Array.from(map.values()).sort((a, b) => a.time - b.time);
  return merged.length > MAX_CANDLES_PER_SERIES
    ? merged.slice(-MAX_CANDLES_PER_SERIES)
    : merged;
}

export async function saveCachedCandles(
  key: string,
  candles: OhlcvCandle[]
): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put({
        key,
        updatedAt: Date.now(),
        candles: candles.slice(-MAX_CANDLES_PER_SERIES),
      } satisfies CachedSeries);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
