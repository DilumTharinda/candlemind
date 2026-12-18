import { Hono } from "hono";

import {
  CandlesQuerySchema,
  MARKET_CATEGORIES,
  SUPPORTED_TIMEFRAMES,
  SymbolsQuerySchema,
} from "../schemas/market";
import {
  fetchCandlesFromExchange,
  fetchSupportedSymbolsWithTickers,
} from "../services/exchange/marketData";
import type { Env } from "../types/env";

export const marketRoute = new Hono<{ Bindings: Env }>();

marketRoute.get("/symbols", async (c) => {
  const parsed = SymbolsQuerySchema.safeParse({
    market: c.req.query("market") ?? "all",
    q: c.req.query("q"),
  });

  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Invalid market category or search query.",
        },
      },
      400
    );
  }

  const symbols = await fetchSupportedSymbolsWithTickers(
    parsed.data.market,
    parsed.data.q
  );

  return c.json(
    {
      symbols,
      categories: MARKET_CATEGORIES,
      timeframes: SUPPORTED_TIMEFRAMES,
    },
    200
  );
});

marketRoute.get("/candles", async (c) => {
  const parsed = CandlesQuerySchema.safeParse({
    symbol: c.req.query("symbol"),
    market: c.req.query("market") ?? "spot",
    timeframe: c.req.query("timeframe") ?? "4h",
    limit: c.req.query("limit") ?? "1000",
    endTime: c.req.query("endTime") || undefined,
  });

  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ??
            "Invalid symbol, market, or timeframe parameter.",
        },
      },
      400
    );
  }

  const { symbol, market, timeframe, limit, endTime } = parsed.data;

  try {
    const candles = await fetchCandlesFromExchange(
      symbol,
      timeframe,
      limit,
      market,
      endTime
    );

    return c.json(
      {
        symbol,
        market,
        timeframe,
        count: candles.length,
        candles,
      },
      200
    );
  } catch (err) {
    console.error("Error fetching candles:", err);
    return c.json(
      {
        error: {
          code: "MARKET_DATA_UNAVAILABLE",
          message:
            "Unable to load market candles right now. Please try another symbol or try again shortly.",
        },
      },
      502
    );
  }
});
