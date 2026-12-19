import { z } from "zod";

export const SUPPORTED_TIMEFRAMES = [
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "4h",
  "6h",
  "8h",
  "12h",
  "1d",
  "3d",
  "1w",
  "1M",
] as const;

export type Timeframe = (typeof SUPPORTED_TIMEFRAMES)[number];
export const TimeframeSchema = z.enum(SUPPORTED_TIMEFRAMES);

export const MARKET_CATEGORIES = [
  "spot",
  "futures",
  "margin",
  "stocks",
  "indices",
  "forex",
  "commodities",
  "etfs",
  "bonds",
] as const;

export type MarketCategory = (typeof MARKET_CATEGORIES)[number];
export const MarketCategorySchema = z.enum(MARKET_CATEGORIES);

// Supports crypto pairs (BTC/USDT), forex (EUR/USD), stocks/ETFs (AAPL), indices (^GSPC, DX-Y.NYB), commodities (GC=F)
export const SymbolSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9^.=/-]{1,24}$/,
    "Invalid symbol format (e.g. BTC/USDT, AAPL, EUR/USD, ^GSPC, GC=F)."
  );

export const CandlesQuerySchema = z.object({
  symbol: SymbolSchema,
  market: MarketCategorySchema.default("spot"),
  timeframe: TimeframeSchema.default("4h"),
  limit: z.coerce.number().int().min(10).max(1000).default(1000),
  endTime: z.coerce.number().int().positive().optional(),
});

export const SymbolsQuerySchema = z.object({
  market: z.union([MarketCategorySchema, z.literal("all")]).default("all"),
  q: z.string().trim().max(40).optional(),
});

export const SignalsQuerySchema = z.object({
  symbol: SymbolSchema,
  market: MarketCategorySchema.default("spot"),
  timeframe: TimeframeSchema.default("1h"),
});

export const MtfAlignmentQuerySchema = z.object({
  symbol: SymbolSchema,
  market: MarketCategorySchema.default("spot"),
});

// Supports both bare symbols (BTC/USDT) and market-scoped watchlist keys (BTC/USDT:SPOT, BTC/USDT:FUTURES, BTC/USDT:MARGIN)
export const WatchlistSymbolSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9^.=/-]{1,24}(:[A-Z]{2,15})?$/,
    "Invalid watchlist symbol format (e.g. BTC/USDT:SPOT, BTC/USDT:FUTURES, AAPL:STOCKS)."
  );

export const AddWatchlistSchema = z.object({
  symbol: WatchlistSymbolSchema,
});

export interface CandleDto {
  timestamp: string; // ISO 8601 UTC
  time: number; // Unix seconds
  open: string;
  high: string;
  low: string;
  close: string;
  volume: string;
}

export interface SymbolInfoDto {
  symbol: string;
  market: MarketCategory;
  exchange: string;
  base: string;
  quote: string;
  name: string;
  price: string | null;
  change_24h_percent: string | null;
  volume_24h: string | null;
}
