import { useEffect, useState } from "react";

import type { OhlcvCandle } from "../../../components/Chart/indicators";
import {
  type LiquidationHeatmapDto,
  type MarketCategory,
  type NewsArticleDto,
  type SupportingMarketDataDto,
  fetchLiquidationHeatmap,
  fetchMarketCandles,
  fetchNewsFeed,
  fetchSupportingMarketData,
} from "../../../lib/api";

export interface SymbolDetailsData {
  dailyCandles: OhlcvCandle[];
  supporting: SupportingMarketDataDto | null;
  heatmap: LiquidationHeatmapDto | null;
  news: NewsArticleDto[];
  loading: boolean;
}

interface CacheEntry {
  ts: number;
  data: Omit<SymbolDetailsData, "loading">;
}

const CACHE_TTL_MS = 90_000;
const detailsCache = new Map<string, CacheEntry>();

const EMPTY_DATA: Omit<SymbolDetailsData, "loading"> = {
  dailyCandles: [],
  supporting: null,
  heatmap: null,
  news: [],
};

export function useSymbolDetailsData(
  symbol: string,
  market: MarketCategory,
  timeframe: string,
  exchange?: string,
  enabled = true
): SymbolDetailsData {
  const cacheKey = `${symbol.toUpperCase()}|${market}|${exchange ?? "auto"}|${timeframe}`;
  const [state, setState] = useState<SymbolDetailsData>(() => {
    const cached = detailsCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      return { ...cached.data, loading: false };
    }
    return { ...EMPTY_DATA, loading: enabled };
  });

  useEffect(() => {
    if (!enabled) return;
    const cached = detailsCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
      setState({ ...cached.data, loading: false });
      return;
    }

    let cancelled = false;
    setState((prev) => ({ ...prev, loading: true }));

    Promise.allSettled([
      fetchMarketCandles(symbol, "1d", 1000, market, undefined, exchange),
      fetchSupportingMarketData(symbol),
      fetchLiquidationHeatmap(symbol),
      fetchNewsFeed({ symbol: symbol.split("/")[0], limit: 10 }),
    ]).then(([dailyR, supR, heatR, newsR]) => {
      if (cancelled) return;
      const next: Omit<SymbolDetailsData, "loading"> = {
        dailyCandles:
          dailyR.status === "fulfilled"
            ? (dailyR.value.candles ?? []).map((c) => ({
                time: c.time,
                open: Number(c.open),
                high: Number(c.high),
                low: Number(c.low),
                close: Number(c.close),
                volume: Number(c.volume),
              }))
            : [],
        supporting: supR.status === "fulfilled" ? supR.value : null,
        heatmap: heatR.status === "fulfilled" ? heatR.value : null,
        news: newsR.status === "fulfilled" ? newsR.value.articles ?? [] : [],
      };
      detailsCache.set(cacheKey, { ts: Date.now(), data: next });
      setState({ ...next, loading: false });
    });

    return () => {
      cancelled = true;
    };
  }, [cacheKey, symbol, market, timeframe, exchange, enabled]);

  return state;
}
