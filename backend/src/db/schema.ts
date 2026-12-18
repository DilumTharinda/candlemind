import {
  boolean,
  index,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: text("email").notNull().unique(),
  password_hash: text("password_hash"),
  auth_provider: text("auth_provider").notNull().default("email"),
  google_id: text("google_id"),
  is_verified: boolean("is_verified").notNull().default(false),
  two_factor_enabled: boolean("two_factor_enabled").notNull().default(false),
  two_factor_method: text("two_factor_method"),
  two_factor_secret: text("two_factor_secret"),
  created_at: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const refresh_tokens = pgTable(
  "refresh_tokens",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token_hash: text("token_hash").notNull().unique(),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("refresh_tokens_user_id_idx").on(table.user_id)]
);

export const email_otp_codes = pgTable(
  "email_otp_codes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    code_hash: text("code_hash").notNull(),
    purpose: text("purpose").notNull(), // "2fa_setup" | "2fa_login" | "2fa_disable"
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("email_otp_codes_user_id_idx").on(table.user_id)]
);

export const watchlists = pgTable(
  "watchlists",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    added_at: timestamp("added_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("watchlists_user_symbol_idx").on(table.user_id, table.symbol),
    index("watchlists_user_id_idx").on(table.user_id),
  ]
);

export const candles = pgTable(
  "candles",
  {
    symbol: text("symbol").notNull(),
    timeframe: text("timeframe").notNull(),
    timestamp: timestamp("timestamp", { withTimezone: true }).notNull(),
    open: numeric("open").notNull(),
    high: numeric("high").notNull(),
    low: numeric("low").notNull(),
    close: numeric("close").notNull(),
    volume: numeric("volume").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.symbol, table.timeframe, table.timestamp] }),
    index("candles_symbol_tf_ts_idx").on(
      table.symbol,
      table.timeframe,
      table.timestamp
    ),
  ]
);

export type UserRow = typeof users.$inferSelect;
export type RefreshTokenRow = typeof refresh_tokens.$inferSelect;
export type EmailOtpCodeRow = typeof email_otp_codes.$inferSelect;
export type WatchlistRow = typeof watchlists.$inferSelect;
export type CandleRow = typeof candles.$inferSelect;
