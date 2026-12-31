import { Hono } from "hono";

import { createRateLimiter } from "../middleware/rateLimit";

import {
  CandlesQuerySchema,
  MARKET_CATEGORIES,
  MtfAlignmentQuerySchema,
  SUPPORTED_TIMEFRAMES,
  SignalsQuerySchema,
  SymbolsQuerySchema,
} from "../schemas/market";
import {
  fetchCandlesFromExchange,
  fetchDashboardMarketOverview,
  fetchSupportedSymbolsWithTickers,
} from "../services/exchange/marketData";
import {
  analyzeMultiTimeframeAlignment,
  analyzeTechnicalSignals,
  dtoToBars,
} from "../services/trend-follower";
import {
  fetchCommunityOpinion,
  fetchLiquidationHeatmap,
  fetchSupportingMarketData,
} from "../services/supporting";
import { fetchAssetProfile } from "../services/coinmarketcap";
import type { Env } from "../types/env";

export const marketRoute = new Hono<{ Bindings: Env }>();

marketRoute.use(
  "*",
  createRateLimiter({
    keyPrefix: "market-public",
    maxRequests: 180,
    windowMs: 60_000,
  })
);

marketRoute.get("/dashboard-overview", async (c) => {
  try {
    const overview = await fetchDashboardMarketOverview();
    return c.json(overview, 200);
  } catch (err) {
    console.error("Error loading dashboard market overview:", err);
    return c.json(
      {
        error: {
          code: "OVERVIEW_UNAVAILABLE",
          message: "Unable to load live market overview right now.",
        },
      },
      502
    );
  }
});

marketRoute.get("/symbols", async (c) => {
  const parsed = SymbolsQuerySchema.safeParse({
    market: c.req.query("market") ?? "all",
    q: c.req.query("q"),
    exchange: c.req.query("exchange") || undefined,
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
    parsed.data.q,
    parsed.data.exchange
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
    exchange: c.req.query("exchange") || undefined,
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

  const { symbol, market, timeframe, limit, endTime, exchange } = parsed.data;

  try {
    const candles = await fetchCandlesFromExchange(
      symbol,
      timeframe,
      limit,
      market,
      endTime,
      exchange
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

marketRoute.get("/signals", async (c) => {
  const parsed = SignalsQuerySchema.safeParse({
    symbol: c.req.query("symbol"),
    market: c.req.query("market") ?? "spot",
    timeframe: c.req.query("timeframe") ?? "1h",
    exchange: c.req.query("exchange") || undefined,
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

  const { symbol, market, timeframe, exchange } = parsed.data;
  try {
    const candles = await fetchCandlesFromExchange(
      symbol,
      timeframe,
      250,
      market,
      undefined,
      exchange
    );
    const bars = dtoToBars(candles);
    if (bars.length < 20) {
      return c.json(
        {
          error: {
            code: "INSUFFICIENT_DATA",
            message: "Not enough candle history to compute technical signals.",
          },
        },
        422
      );
    }

    const report = analyzeTechnicalSignals(symbol, market, timeframe, bars);
    return c.json(report, 200);
  } catch (err) {
    console.error("Error computing signals:", err);
    return c.json(
      {
        error: {
          code: "SIGNALS_UNAVAILABLE",
          message: "Unable to compute technical signals right now.",
        },
      },
      502
    );
  }
});

marketRoute.get("/mtf-alignment", async (c) => {
  const parsed = MtfAlignmentQuerySchema.safeParse({
    symbol: c.req.query("symbol"),
    market: c.req.query("market") ?? "spot",
    exchange: c.req.query("exchange") || undefined,
  });

  if (!parsed.success) {
    return c.json(
      {
        error: {
          code: "VALIDATION_ERROR",
          message:
            parsed.error.issues[0]?.message ??
            "Invalid symbol or market parameter.",
        },
      },
      400
    );
  }

  try {
    const report = await analyzeMultiTimeframeAlignment(
      parsed.data.symbol,
      parsed.data.market,
      null,
      parsed.data.exchange
    );
    return c.json(report, 200);
  } catch (err) {
    console.error("Error computing MTF alignment:", err);
    return c.json(
      {
        error: {
          code: "MTF_UNAVAILABLE",
          message: "Unable to compute multi-timeframe alignment right now.",
        },
      },
      502
    );
  }
});

marketRoute.get("/supporting", async (c) => {
  const symbol = (c.req.query("symbol") ?? "BTC/USDT").trim().toUpperCase();
  try {
    const data = await fetchSupportingMarketData(symbol, c.env);
    return c.json(data, 200);
  } catch (err) {
    console.error("Error fetching supporting market data:", err);
    return c.json(
      {
        error: {
          code: "SUPPORTING_DATA_UNAVAILABLE",
          message: "Unable to load supporting market metrics right now.",
        },
      },
      502
    );
  }
});

marketRoute.get("/heatmap", async (c) => {
  const symbol = (c.req.query("symbol") ?? "BTC/USDT").trim().toUpperCase();
  try {
    const data = await fetchLiquidationHeatmap(symbol, c.env);
    return c.json(data, 200);
  } catch (err) {
    console.error("Error computing liquidation heatmap:", err);
    return c.json(
      {
        error: {
          code: "HEATMAP_UNAVAILABLE",
          message: "Unable to compute liquidation heat map right now.",
        },
      },
      502
    );
  }
});

marketRoute.get("/asset-profile", async (c) => {
  const symbol = (c.req.query("symbol") ?? "BTC/USD").trim().toUpperCase();
  const rawMarket = (c.req.query("market") ?? "spot").trim().toLowerCase();
  const market = (MARKET_CATEGORIES as readonly string[]).includes(rawMarket)
    ? (rawMarket as (typeof MARKET_CATEGORIES)[number])
    : "spot";
  try {
    const data = await fetchAssetProfile(symbol, market, c.env);
    return c.json(data, 200);
  } catch (err) {
    console.error("Error fetching asset profile:", err);
    return c.json(
      {
        error: {
          code: "ASSET_PROFILE_UNAVAILABLE",
          message: "Unable to load asset profile and markets right now.",
        },
      },
      502
    );
  }
});

marketRoute.get("/community-opinion", async (c) => {
  const symbol = (c.req.query("symbol") ?? "BTC/USDT").trim().toUpperCase();
  try {
    const data = await fetchCommunityOpinion(symbol, c.env);
    return c.json(data, 200);
  } catch (err) {
    console.error("Error computing community opinion:", err);
    return c.json(
      {
        error: {
          code: "COMMUNITY_UNAVAILABLE",
          message: "Unable to compute community opinion right now.",
        },
      },
      502
    );
  }
});
