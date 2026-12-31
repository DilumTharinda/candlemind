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
  "3M",
  "6M",
  "12M",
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

export const SUPPORTED_CRYPTO_EXCHANGES = [
  "auto",
  "usd_index",
  "binance",
  "okx",
  "bybit",
  "coinbase",
  "kucoin",
  "gateio",
  "mexc",
  "kraken",
] as const;

export type CryptoExchangeId = (typeof SUPPORTED_CRYPTO_EXCHANGES)[number];

export const ExchangeParamSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(24)
  .optional();

// Supports crypto pairs (BTC/USDT), forex (EUR/USD), stocks/ETFs (AAPL, ATOM.AX), indices (^GSPC, DX-Y.NYB), commodities (GC=F)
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
  limit: z.coerce.number().int().min(10).max(5000).default(1000),
  endTime: z.coerce.number().int().positive().optional(),
  exchange: ExchangeParamSchema,
});

export const SymbolsQuerySchema = z.object({
  market: z.union([MarketCategorySchema, z.literal("all")]).default("all"),
  q: z.string().trim().max(40).optional(),
  exchange: ExchangeParamSchema,
});

export const SignalsQuerySchema = z.object({
  symbol: SymbolSchema,
  market: MarketCategorySchema.default("spot"),
  timeframe: TimeframeSchema.default("1h"),
  exchange: ExchangeParamSchema,
});

export const MtfAlignmentQuerySchema = z.object({
  symbol: SymbolSchema,
  market: MarketCategorySchema.default("spot"),
  exchange: ExchangeParamSchema,
});

// Supports bare symbols (BTC/USDT), market-scoped (BTC/USDT:SPOT), and exchange-scoped (BTC/USDT:SPOT:GATEIO)
export const WatchlistSymbolSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    /^[A-Z0-9^.=/-]{1,24}(:[A-Z]{2,15})?(:[A-Z0-9_-]{2,20})?$/,
    "Invalid watchlist symbol format (e.g. BTC/USDT:SPOT, BTC/USDT:SPOT:KUCOIN, AAPL:STOCKS)."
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
  /** Canonical exchange routing key (e.g. "kucoin", "gateio", "mexc", "kraken", "nasdaq") */
  exchange_id?: string;
  base: string;
  quote: string;
  name: string;
  price: string | null;
  change_24h_percent: string | null;
  volume_24h: string | null;
}
