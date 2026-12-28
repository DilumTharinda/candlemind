import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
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
  mfa_methods: text("mfa_methods").array().notNull().default([]),
  mfa_preferred_method: text("mfa_preferred_method").notNull().default("auto"),
  preferred_ai_model: text("preferred_ai_model")
    .notNull()
    .default("gemini-3.5-flash-lite"),
  default_min_rr: numeric("default_min_rr").notNull().default("1.5"),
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
    purpose: text("purpose").notNull(), // "2fa_setup" | "2fa_login" | "2fa_disable" | "password_reset" | "password_set"
    attempts: integer("attempts").notNull().default(0),
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("email_otp_codes_user_id_idx").on(table.user_id)]
);

export const user_passkeys = pgTable(
  "user_passkeys",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    credential_id: text("credential_id").notNull().unique(),
    public_key: text("public_key").notNull(),
    algorithm: integer("algorithm").notNull().default(-7),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: text("transports").array().notNull().default([]),
    device_name: text("device_name").notNull().default("Passkey"),
    backed_up: boolean("backed_up").notNull().default(false),
    last_used_at: timestamp("last_used_at", { withTimezone: true }),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("user_passkeys_user_id_idx").on(table.user_id)]
);

export const mfa_challenges = pgTable(
  "mfa_challenges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    user_id: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
    challenge: text("challenge").notNull().unique(),
    purpose: text("purpose").notNull(), // "passkey_register" | "passkey_login"
    expires_at: timestamp("expires_at", { withTimezone: true }).notNull(),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("mfa_challenges_user_id_idx").on(table.user_id)]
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

export const news_articles = pgTable(
  "news_articles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    source: text("source").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull().unique(),
    published_at: timestamp("published_at", { withTimezone: true }).notNull(),
    sentiment_score: numeric("sentiment_score").notNull().default("0"),
    related_symbols: text("related_symbols").array().notNull().default([]),
    is_listing_event: boolean("is_listing_event").notNull().default(false),
  },
  (table) => [
    index("news_articles_published_at_idx").on(table.published_at),
    index("news_articles_is_listing_idx").on(table.is_listing_event),
  ]
);

export const predictions = pgTable(
  "predictions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    symbol: text("symbol").notNull(),
    market: text("market").notNull().default("spot"),
    timeframe: text("timeframe").notNull(),
    direction: text("direction").notNull(), // "long" | "short" | "no_trade"
    entry_price: numeric("entry_price").notNull(),
    stop_loss: numeric("stop_loss"),
    risk_reward: numeric("risk_reward"),
    confidence: integer("confidence").notNull().default(0),
    status: text("status").notNull().default("active"), // "active" | "skipped_low_rr" | "hit_tp" | "hit_sl" | "expired"
    model_used: text("model_used").notNull(),
    headline: text("headline").notNull(),
    explanation: text("explanation").notNull(),
    invalidation_basis: text("invalidation_basis"),
    no_trade_reason: text("no_trade_reason"),
    risk_warnings: jsonb("risk_warnings").$type<string[]>().notNull().default([]),
    key_factors: jsonb("key_factors")
      .$type<{ bullish: string[]; bearish: string[] }>()
      .notNull()
      .default({ bullish: [], bearish: [] }),
    signals_snapshot: jsonb("signals_snapshot").$type<Record<string, unknown>>(),
    agent_steps: jsonb("agent_steps")
      .$type<
        Array<{
          agent: string;
          verdict: string;
          score: number | null;
          summary: string;
          highlights: string[];
        }>
      >()
      .notNull()
      .default([]),
    input_fingerprint: text("input_fingerprint"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("predictions_user_created_idx").on(table.user_id, table.created_at),
    index("predictions_symbol_tf_idx").on(table.symbol, table.timeframe),
  ]
);

export const prediction_targets = pgTable(
  "prediction_targets",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    prediction_id: uuid("prediction_id")
      .notNull()
      .references(() => predictions.id, { onDelete: "cascade" }),
    target_index: integer("target_index").notNull(),
    label: text("label").notNull(),
    price: numeric("price").notNull(),
    risk_reward: numeric("risk_reward").notNull(),
    hit: boolean("hit").notNull().default(false),
    hit_at: timestamp("hit_at", { withTimezone: true }),
  },
  (table) => [
    index("prediction_targets_prediction_id_idx").on(table.prediction_id),
  ]
);

export const prediction_chat_messages = pgTable(
  "prediction_chat_messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    prediction_id: uuid("prediction_id")
      .notNull()
      .references(() => predictions.id, { onDelete: "cascade" }),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // "user" | "assistant"
    content: text("content").notNull(),
    model_used: text("model_used"),
    revised_prediction_id: uuid("revised_prediction_id"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("prediction_chat_messages_pred_created_idx").on(
      table.prediction_id,
      table.created_at
    ),
  ]
);

export const prediction_outcomes = pgTable(
  "prediction_outcomes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    prediction_id: uuid("prediction_id")
      .notNull()
      .unique()
      .references(() => predictions.id, { onDelete: "cascade" }),
    outcome_status: text("outcome_status").notNull(), // "hit_tp" | "hit_sl" | "expired"
    hit_stop_loss: boolean("hit_stop_loss").notNull().default(false),
    highest_target_hit: integer("highest_target_hit").notNull().default(0),
    closed_price: numeric("closed_price"),
    realized_r: numeric("realized_r"),
    closed_at: timestamp("closed_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    ai_review_text: text("ai_review_text"),
  },
  (table) => [index("prediction_outcomes_status_idx").on(table.outcome_status)]
);

export const alerts = pgTable(
  "alerts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    user_id: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    prediction_id: uuid("prediction_id").references(() => predictions.id, {
      onDelete: "cascade",
    }),
    symbol: text("symbol").notNull(),
    market: text("market").notNull().default("spot"),
    condition: text("condition").notNull(), // "price_near_sl" | "price_near_target" | "price_above" | "price_below"
    target_price: numeric("target_price").notNull(),
    proximity_percent: numeric("proximity_percent").notNull().default("1.0"),
    is_triggered: boolean("is_triggered").notNull().default(false),
    triggered_at: timestamp("triggered_at", { withTimezone: true }),
    message: text("message"),
    created_at: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("alerts_user_created_idx").on(table.user_id, table.created_at),
    index("alerts_triggered_idx").on(table.user_id, table.is_triggered),
  ]
);

export const user_preferences = pgTable("user_preferences", {
  user_id: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  preferred_ai_model: text("preferred_ai_model")
    .notNull()
    .default("gemini-3.5-flash-lite"),
  default_min_rr: numeric("default_min_rr").notNull().default("1.5"),
  default_market: text("default_market").notNull().default("spot"),
  default_exchange: text("default_exchange").notNull().default("auto"),
  default_timeframe: text("default_timeframe").notNull().default("1h"),
  news_retention_days: integer("news_retention_days").notNull().default(14),
  candles_retention_days: integer("candles_retention_days").notNull().default(30),
  risk_account_balance: numeric("risk_account_balance").notNull().default("10000"),
  risk_per_trade_percent: numeric("risk_per_trade_percent").notNull().default("1.0"),
  daily_loss_limit_percent: numeric("daily_loss_limit_percent").notNull().default("3.0"),
  theme: text("theme").notNull().default("dark"),
  timezone: text("timezone").notNull().default("auto"),
  chart_auto_zoom_ai: boolean("chart_auto_zoom_ai").notNull().default(true),
  show_entry_checklist: boolean("show_entry_checklist").notNull().default(true),
  email_alerts_enabled: boolean("email_alerts_enabled").notNull().default(true),
  alert_default_proximity_pct: numeric("alert_default_proximity_pct")
    .notNull()
    .default("1.0"),
  notify_on_tp_sl_hit: boolean("notify_on_tp_sl_hit").notNull().default(true),
  dashboard_config: jsonb("dashboard_config"),
  updated_at: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export type UserRow = typeof users.$inferSelect;
export type RefreshTokenRow = typeof refresh_tokens.$inferSelect;
export type EmailOtpCodeRow = typeof email_otp_codes.$inferSelect;
export type WatchlistRow = typeof watchlists.$inferSelect;
export type CandleRow = typeof candles.$inferSelect;
export type NewsArticleRow = typeof news_articles.$inferSelect;
export type PredictionRow = typeof predictions.$inferSelect;
export type PredictionTargetRow = typeof prediction_targets.$inferSelect;
export type PredictionChatMessageRow =
  typeof prediction_chat_messages.$inferSelect;
export type PredictionOutcomeRow = typeof prediction_outcomes.$inferSelect;
export type AlertRow = typeof alerts.$inferSelect;
export type UserPreferencesRow = typeof user_preferences.$inferSelect;
