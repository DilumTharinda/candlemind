import { z } from "zod";

import { createSupabaseAdminClient } from "../../db/supabase";
import {
  MARKET_CATEGORIES,
  SUPPORTED_CRYPTO_EXCHANGES,
  SUPPORTED_TIMEFRAMES,
  type MarketCategory,
  type Timeframe,
} from "../../schemas/market";
import type { Env } from "../../types/env";
import {
  DEFAULT_GEMINI_MODEL,
  normalizeGeminiModelId,
  SUPPORTED_AI_MODEL_IDS,
} from "../vector-engine/gemini";

export const NEWS_RETENTION_OPTIONS = [7, 14, 30] as const;
export type NewsRetentionDays = (typeof NEWS_RETENTION_OPTIONS)[number];

export const CANDLES_RETENTION_OPTIONS = [7, 14, 30, 90, 0] as const;

export const NOTIFICATION_EVENT_KEYS = [
  "entry_confirmed",
  "tp1_hit",
  "tp2_hit",
  "sl_hit",
  "invalidated",
  "expired",
  "stagnation_warning",
] as const;

export type NotificationEventKey = (typeof NOTIFICATION_EVENT_KEYS)[number];

export const NotificationChannelPrefSchema = z.object({
  in_app: z.boolean().default(true),
  email: z.boolean().default(true),
});

export type NotificationChannelPrefDto = z.infer<
  typeof NotificationChannelPrefSchema
>;

export const NotificationMatrixSchema = z.object({
  entry_confirmed: NotificationChannelPrefSchema.default({
    in_app: true,
    email: true,
  }),
  tp1_hit: NotificationChannelPrefSchema.default({
    in_app: true,
    email: true,
  }),
  tp2_hit: NotificationChannelPrefSchema.default({
    in_app: true,
    email: true,
  }),
  sl_hit: NotificationChannelPrefSchema.default({
    in_app: true,
    email: true,
  }),
  invalidated: NotificationChannelPrefSchema.default({
    in_app: true,
    email: false,
  }),
  expired: NotificationChannelPrefSchema.default({
    in_app: true,
    email: false,
  }),
  stagnation_warning: NotificationChannelPrefSchema.default({
    in_app: true,
    email: false,
  }),
  real_money_email_only: z.boolean().default(false),
});

export type NotificationMatrixDto = z.infer<typeof NotificationMatrixSchema>;

export const DEFAULT_NOTIFICATION_MATRIX: NotificationMatrixDto = {
  entry_confirmed: { in_app: true, email: true },
  tp1_hit: { in_app: true, email: true },
  tp2_hit: { in_app: true, email: true },
  sl_hit: { in_app: true, email: true },
  invalidated: { in_app: true, email: false },
  expired: { in_app: true, email: false },
  stagnation_warning: { in_app: true, email: false },
  real_money_email_only: false,
};

export const DASHBOARD_SECTION_KEYS = [
  "kpi_cards",
  "predictions_watchlist",
  "top_coins",
  "top_shares",
  "news_section",
  "oil_commodities",
  "forex_indices",
] as const;

export type DashboardSectionKey = (typeof DASHBOARD_SECTION_KEYS)[number];

export const DashboardConfigSchema = z.object({
  show_kpi_cards: z.boolean().default(true),
  show_live_hero_chart: z.boolean().default(true),
  show_top_coins: z.boolean().default(true),
  show_top_shares: z.boolean().default(true),
  show_oil_commodities: z.boolean().default(true),
  show_forex_indices: z.boolean().default(true),
  show_news_carousel: z.boolean().default(true),
  show_recent_predictions: z.boolean().default(true),
  show_watchlist: z.boolean().default(true),
  default_hero_category: z
    .enum(["crypto", "stocks", "oil", "forex_indices"])
    .default("crypto"),
  news_auto_rotate: z.boolean().default(true),
  news_rotate_seconds: z.coerce.number().int().min(3).max(30).default(6),
  section_order: z
    .array(z.enum(DASHBOARD_SECTION_KEYS))
    .default([...DASHBOARD_SECTION_KEYS]),
  chart_settings: z.record(z.unknown()).optional(),
  notification_matrix: NotificationMatrixSchema.optional(),
});

export type DashboardConfigDto = z.infer<typeof DashboardConfigSchema>;

export const DEFAULT_DASHBOARD_CONFIG: DashboardConfigDto = {
  show_kpi_cards: true,
  show_live_hero_chart: true,
  show_top_coins: true,
  show_top_shares: true,
  show_oil_commodities: true,
  show_forex_indices: true,
  show_news_carousel: true,
  show_recent_predictions: true,
  show_watchlist: true,
  default_hero_category: "crypto",
  news_auto_rotate: true,
  news_rotate_seconds: 6,
  section_order: [...DASHBOARD_SECTION_KEYS],
};

export const UserPreferencesUpdateSchema = z.object({
  preferred_ai_model: z.enum(SUPPORTED_AI_MODEL_IDS).optional(),
  default_min_rr: z.coerce.number().min(1.0).max(5.0).optional(),
  default_market: z.enum(MARKET_CATEGORIES).optional(),
  default_exchange: z.enum(SUPPORTED_CRYPTO_EXCHANGES).optional(),
  default_timeframe: z.enum(SUPPORTED_TIMEFRAMES).optional(),
  news_retention_days: z.coerce
    .number()
    .int()
    .refine(
      (v): v is NewsRetentionDays =>
        (NEWS_RETENTION_OPTIONS as readonly number[]).includes(v),
      "News retention must be 7, 14, or 30 days."
    )
    .optional(),
  candles_retention_days: z.coerce
    .number()
    .int()
    .refine(
      (v) => (CANDLES_RETENTION_OPTIONS as readonly number[]).includes(v),
      "Candles retention must be 7, 14, 30, 90, or 0 (never)."
    )
    .optional(),
  risk_account_balance: z.coerce.number().min(50).max(100_000_000).optional(),
  risk_per_trade_percent: z.coerce.number().min(0.1).max(10).optional(),
  daily_loss_limit_percent: z.coerce.number().min(0.5).max(25).optional(),
  theme: z.enum(["dark", "light", "system"]).optional(),
  timezone: z.string().trim().min(2).max(64).optional(),
  chart_auto_zoom_ai: z.boolean().optional(),
  show_entry_checklist: z.boolean().optional(),
  email_alerts_enabled: z.boolean().optional(),
  alert_default_proximity_pct: z.coerce.number().min(0.1).max(15).optional(),
  notify_on_tp_sl_hit: z.boolean().optional(),
  dashboard_config: DashboardConfigSchema.partial().optional(),
});

export type UserPreferencesUpdateInput = z.infer<
  typeof UserPreferencesUpdateSchema
>;

export interface UserPreferencesDto {
  user_id: string;
  preferred_ai_model: string;
  default_min_rr: number;
  default_market: MarketCategory;
  default_exchange: string;
  default_timeframe: Timeframe;
  news_retention_days: NewsRetentionDays;
  candles_retention_days: number;
  risk_account_balance: number;
  risk_per_trade_percent: number;
  daily_loss_limit_percent: number;
  theme: "dark" | "light" | "system";
  timezone: string;
  chart_auto_zoom_ai: boolean;
  show_entry_checklist: boolean;
  email_alerts_enabled: boolean;
  alert_default_proximity_pct: number;
  notify_on_tp_sl_hit: boolean;
  dashboard_config: DashboardConfigDto;
  updated_at: string;
}

export interface StorageStatsDto {
  stored_news_count: number;
  expired_news_count: number;
  oldest_news_at: string | null;
  preferences_table_ready: boolean;
}

export interface CleanupNewsResultDto {
  deleted_news_count: number;
  deleted_candles_count: number;
  deleted_expired_otps_count: number;
  deleted_expired_tokens_count: number;
  deleted_triggered_alerts_count: number;
  retention_days: number;
  cutoff_iso: string;
}

// Bounded in-memory fallback for unit tests / local dev without Supabase
const MAX_MEMORY_PREFS = 500;
const memoryPreferences = new Map<string, UserPreferencesDto>();

function setMemoryPreference(userId: string, prefs: UserPreferencesDto): void {
  if (memoryPreferences.has(userId)) {
    memoryPreferences.delete(userId);
  } else if (memoryPreferences.size >= MAX_MEMORY_PREFS) {
    const oldest = memoryPreferences.keys().next().value;
    if (oldest !== undefined) memoryPreferences.delete(oldest);
  }
  memoryPreferences.set(userId, prefs);
}

export function buildDefaultPreferences(
  userId: string,
  overrides?: Partial<UserPreferencesDto>
): UserPreferencesDto {
  return {
    user_id: userId,
    preferred_ai_model: DEFAULT_GEMINI_MODEL,
    default_min_rr: 1.5,
    default_market: "spot",
    default_exchange: "auto",
    default_timeframe: "1h",
    news_retention_days: 14,
    candles_retention_days: 30,
    risk_account_balance: 10000,
    risk_per_trade_percent: 1.0,
    daily_loss_limit_percent: 3.0,
    theme: "dark",
    timezone: "auto",
    chart_auto_zoom_ai: true,
    show_entry_checklist: true,
    email_alerts_enabled: true,
    alert_default_proximity_pct: 1.0,
    notify_on_tp_sl_hit: true,
    dashboard_config: { ...DEFAULT_DASHBOARD_CONFIG },
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function parseDashboardConfig(raw: unknown): DashboardConfigDto {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_DASHBOARD_CONFIG };
  const parsed = DashboardConfigSchema.safeParse(raw);
  return parsed.success ? parsed.data : { ...DEFAULT_DASHBOARD_CONFIG };
}

function coerceNewsRetention(val: unknown): NewsRetentionDays {
  const n = Number(val);
  if (n === 7 || n === 14 || n === 30) return n;
  return 14;
}

function mapRowToDto(
  userId: string,
  row: Record<string, unknown>
): UserPreferencesDto {
  return buildDefaultPreferences(userId, {
    preferred_ai_model: normalizeGeminiModelId(
      typeof row.preferred_ai_model === "string"
        ? row.preferred_ai_model
        : DEFAULT_GEMINI_MODEL
    ),
    default_min_rr: Number(row.default_min_rr ?? 1.5) || 1.5,
    default_market: (row.default_market as MarketCategory) || "spot",
    default_exchange: String(row.default_exchange || "auto"),
    default_timeframe: (row.default_timeframe as Timeframe) || "1h",
    news_retention_days: coerceNewsRetention(row.news_retention_days),
    candles_retention_days: Number(row.candles_retention_days ?? 30),
    risk_account_balance: Number(row.risk_account_balance ?? 10000) || 10000,
    risk_per_trade_percent: Number(row.risk_per_trade_percent ?? 1.0) || 1.0,
    daily_loss_limit_percent:
      Number(row.daily_loss_limit_percent ?? 3.0) || 3.0,
    theme:
      row.theme === "light" || row.theme === "system" ? row.theme : "dark",
    timezone: String(row.timezone || "auto"),
    chart_auto_zoom_ai:
      typeof row.chart_auto_zoom_ai === "boolean"
        ? row.chart_auto_zoom_ai
        : true,
    show_entry_checklist:
      typeof row.show_entry_checklist === "boolean"
        ? row.show_entry_checklist
        : true,
    email_alerts_enabled:
      typeof row.email_alerts_enabled === "boolean"
        ? row.email_alerts_enabled
        : true,
    alert_default_proximity_pct:
      Number(row.alert_default_proximity_pct ?? 1.0) || 1.0,
    notify_on_tp_sl_hit:
      typeof row.notify_on_tp_sl_hit === "boolean"
        ? row.notify_on_tp_sl_hit
        : true,
    dashboard_config: parseDashboardConfig(row.dashboard_config),
    updated_at: String(row.updated_at || new Date().toISOString()),
  });
}

export async function getUserPreferencesWithStats(
  userId: string,
  env?: Env
): Promise<{ preferences: UserPreferencesDto; storage: StorageStatsDto }> {
  const defaultStorage: StorageStatsDto = {
    stored_news_count: 0,
    expired_news_count: 0,
    oldest_news_at: null,
    preferences_table_ready: true,
  };

  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    const existing =
      memoryPreferences.get(userId) ?? buildDefaultPreferences(userId);
    setMemoryPreference(userId, existing);
    return { preferences: existing, storage: defaultStorage };
  }

  const supabase = createSupabaseAdminClient(env);
  let prefs = buildDefaultPreferences(userId);
  let tableReady = true;

  const { data, error } = await supabase
    .from("user_preferences")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    // Graceful fallback if migration 0008 hasn't been applied in Supabase yet
    if (error.message?.includes("user_preferences")) {
      tableReady = false;
      const mem = memoryPreferences.get(userId);
      if (mem) prefs = mem;
    } else {
      console.warn("user_preferences read warning:", error.message);
    }
  } else if (data) {
    const rawRow = data as Record<string, unknown>;
    prefs = mapRowToDto(userId, rawRow);
    // If dashboard_config column is null/not yet populated in DB, preserve in-memory session updates
    if (
      (rawRow.dashboard_config === null || rawRow.dashboard_config === undefined) &&
      memoryPreferences.has(userId)
    ) {
      prefs = {
        ...prefs,
        dashboard_config: memoryPreferences.get(userId)!.dashboard_config,
      };
    }
  } else {
    // Auto-seed default row on first access
    const { data: inserted } = await supabase
      .from("user_preferences")
      .upsert(
        {
          user_id: userId,
          preferred_ai_model: prefs.preferred_ai_model,
          default_min_rr: String(prefs.default_min_rr),
          default_market: prefs.default_market,
          default_exchange: prefs.default_exchange,
          default_timeframe: prefs.default_timeframe,
          news_retention_days: prefs.news_retention_days,
          candles_retention_days: prefs.candles_retention_days,
          risk_account_balance: String(prefs.risk_account_balance),
          risk_per_trade_percent: String(prefs.risk_per_trade_percent),
          daily_loss_limit_percent: String(prefs.daily_loss_limit_percent),
          theme: prefs.theme,
          timezone: prefs.timezone,
          chart_auto_zoom_ai: prefs.chart_auto_zoom_ai,
          show_entry_checklist: prefs.show_entry_checklist,
          email_alerts_enabled: prefs.email_alerts_enabled,
          alert_default_proximity_pct: String(
            prefs.alert_default_proximity_pct
          ),
          notify_on_tp_sl_hit: prefs.notify_on_tp_sl_hit,
        },
        { onConflict: "user_id" }
      )
      .select("*")
      .maybeSingle();
    if (inserted) {
      prefs = mapRowToDto(userId, inserted as Record<string, unknown>);
    }
  }

  // Gather live DB news_articles storage stats
  const cutoffIso = new Date(
    Date.now() - prefs.news_retention_days * 86_400_000
  ).toISOString();

  const [totalRes, expiredRes, oldestRes] = await Promise.allSettled([
    supabase
      .from("news_articles")
      .select("id", { count: "exact", head: true }),
    supabase
      .from("news_articles")
      .select("id", { count: "exact", head: true })
      .lt("published_at", cutoffIso),
    supabase
      .from("news_articles")
      .select("published_at")
      .order("published_at", { ascending: true })
      .limit(1)
      .maybeSingle(),
  ]);

  const storedCount =
    totalRes.status === "fulfilled" ? (totalRes.value.count ?? 0) : 0;
  const expiredCount =
    expiredRes.status === "fulfilled" ? (expiredRes.value.count ?? 0) : 0;
  const oldestAt =
    oldestRes.status === "fulfilled"
      ? ((oldestRes.value.data as { published_at?: string } | null)
          ?.published_at ?? null)
      : null;

  return {
    preferences: prefs,
    storage: {
      stored_news_count: storedCount,
      expired_news_count: expiredCount,
      oldest_news_at: oldestAt,
      preferences_table_ready: tableReady,
    },
  };
}

export async function updateUserPreferencesRecord(
  userId: string,
  patch: UserPreferencesUpdateInput,
  env?: Env
): Promise<UserPreferencesDto> {
  const nowIso = new Date().toISOString();

  const mergeDashboardConfig = (
    currentCfg: DashboardConfigDto,
    patchCfg?: Partial<DashboardConfigDto>
  ): DashboardConfigDto => {
    if (!patchCfg) return currentCfg;
    const mergedMatrix = patchCfg.notification_matrix
      ? NotificationMatrixSchema.parse({
          ...DEFAULT_NOTIFICATION_MATRIX,
          ...(currentCfg.notification_matrix ?? {}),
          ...patchCfg.notification_matrix,
        })
      : currentCfg.notification_matrix;
    return {
      ...currentCfg,
      ...patchCfg,
      ...(mergedMatrix ? { notification_matrix: mergedMatrix } : {}),
    };
  };

  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    const current =
      memoryPreferences.get(userId) ?? buildDefaultPreferences(userId);
    const merged: UserPreferencesDto = {
      ...current,
      ...patch,
      preferred_ai_model: patch.preferred_ai_model
        ? normalizeGeminiModelId(patch.preferred_ai_model)
        : current.preferred_ai_model,
      dashboard_config: mergeDashboardConfig(
        current.dashboard_config,
        patch.dashboard_config
      ),
      updated_at: nowIso,
    };
    setMemoryPreference(userId, merged);
    return merged;
  }

  const supabase = createSupabaseAdminClient(env);
  const { preferences: current } = await getUserPreferencesWithStats(
    userId,
    env
  );

  const next: UserPreferencesDto = {
    ...current,
    ...patch,
    preferred_ai_model: patch.preferred_ai_model
      ? normalizeGeminiModelId(patch.preferred_ai_model)
      : current.preferred_ai_model,
    dashboard_config: mergeDashboardConfig(
      current.dashboard_config,
      patch.dashboard_config
    ),
    updated_at: nowIso,
  };

  // Keep legacy columns on `users` table synchronized for existing consumers
  if (
    patch.preferred_ai_model !== undefined ||
    patch.default_min_rr !== undefined
  ) {
    const userPatch: Record<string, unknown> = {};
    if (patch.preferred_ai_model !== undefined) {
      userPatch.preferred_ai_model = next.preferred_ai_model;
    }
    if (patch.default_min_rr !== undefined) {
      userPatch.default_min_rr = String(next.default_min_rr);
    }
    await supabase.from("users").update(userPatch).eq("id", userId);
  }

  const { data, error } = await supabase
    .from("user_preferences")
    .upsert(
      {
        user_id: userId,
        preferred_ai_model: next.preferred_ai_model,
        default_min_rr: String(next.default_min_rr),
        default_market: next.default_market,
        default_exchange: next.default_exchange,
        default_timeframe: next.default_timeframe,
        news_retention_days: next.news_retention_days,
        candles_retention_days: next.candles_retention_days,
        risk_account_balance: String(next.risk_account_balance),
        risk_per_trade_percent: String(next.risk_per_trade_percent),
        daily_loss_limit_percent: String(next.daily_loss_limit_percent),
        theme: next.theme,
        timezone: next.timezone,
        chart_auto_zoom_ai: next.chart_auto_zoom_ai,
        show_entry_checklist: next.show_entry_checklist,
        email_alerts_enabled: next.email_alerts_enabled,
        alert_default_proximity_pct: String(next.alert_default_proximity_pct),
        notify_on_tp_sl_hit: next.notify_on_tp_sl_hit,
        dashboard_config: next.dashboard_config,
        updated_at: nowIso,
      },
      { onConflict: "user_id" }
    )
    .select("*")
    .maybeSingle();

  if (error) {
    console.warn("user_preferences upsert warning:", error.message);
    setMemoryPreference(userId, next);
    return next;
  }

  setMemoryPreference(userId, next);
  return data ? mapRowToDto(userId, data as Record<string, unknown>) : next;
}

/**
 * Deletes old `news_articles` (and optionally old `candles`) from Supabase based on
 * the configured retention period (7, 14, or 30 days).
 * Safe to invoke from both the 15-minute Cloudflare Worker cron and the Settings UI button.
 */
export async function purgeOldNewsData(options: {
  retentionDays?: number;
  candlesRetentionDays?: number;
  env?: Env;
}): Promise<CleanupNewsResultDto> {
  const { env } = options;
  let newsDays = options.retentionDays;
  let candlesDays = options.candlesRetentionDays;

  if (!env?.SUPABASE_URL || !env?.SUPABASE_SECRET_KEY) {
    const days = coerceNewsRetention(newsDays ?? 14);
    return {
      deleted_news_count: 0,
      deleted_candles_count: 0,
      deleted_expired_otps_count: 0,
      deleted_expired_tokens_count: 0,
      deleted_triggered_alerts_count: 0,
      retention_days: days,
      cutoff_iso: new Date(Date.now() - days * 86_400_000).toISOString(),
    };
  }

  const supabase = createSupabaseAdminClient(env);

  // When called from cron without an explicit retentionDays, read the active setting from user_preferences
  if (newsDays === undefined) {
    const { data: prefRows } = await supabase
      .from("user_preferences")
      .select("news_retention_days, candles_retention_days")
      .order("updated_at", { ascending: false })
      .limit(20);

    if (Array.isArray(prefRows) && prefRows.length > 0) {
      // Use the strictest (shortest) valid retention configured across active user_preferences rows,
      // or the most recently updated user's preference when single-user.
      const validNews = prefRows
        .map((r) => Number(r.news_retention_days))
        .filter((n) => n === 7 || n === 14 || n === 30);
      newsDays = validNews.length > 0 ? Math.min(...validNews) : 14;

      const validCandles = prefRows
        .map((r) => Number(r.candles_retention_days))
        .filter((n) => Number.isFinite(n) && n > 0);
      candlesDays =
        candlesDays ?? (validCandles.length > 0 ? Math.min(...validCandles) : 30);
    } else {
      newsDays = 14;
      candlesDays = candlesDays ?? 30;
    }
  }

  const effectiveNewsDays = coerceNewsRetention(newsDays);
  const cutoffIso = new Date(
    Date.now() - effectiveNewsDays * 86_400_000
  ).toISOString();

  const { data: deletedNews, error: newsErr } = await supabase
    .from("news_articles")
    .delete()
    .lt("published_at", cutoffIso)
    .select("id");

  if (newsErr) {
    console.warn("News retention cleanup warning:", newsErr.message);
  }

  let deletedCandlesCount = 0;
  if (candlesDays && candlesDays > 0) {
    const candleCutoffIso = new Date(
      Date.now() - candlesDays * 86_400_000
    ).toISOString();
    const { data: deletedCandles, error: candleErr } = await supabase
      .from("candles")
      .delete()
      .lt("timestamp", candleCutoffIso)
      .select("timestamp");
    if (candleErr) {
      console.warn("Candle retention cleanup warning:", candleErr.message);
    } else {
      deletedCandlesCount = deletedCandles?.length ?? 0;
    }
  }

  // Prune expired OTP codes, expired session refresh tokens, and old already-triggered alerts (>30d).
  // Protected tables (predictions, targets, outcomes, chat messages, watchlists, active alerts, users, preferences) are NEVER touched.
  const nowIso = new Date().toISOString();
  const oldAlertsCutoffIso = new Date(Date.now() - 30 * 86_400_000).toISOString();

  const [otpRes, tokenRes, alertRes] = await Promise.allSettled([
    supabase
      .from("email_otp_codes")
      .delete()
      .lt("expires_at", nowIso)
      .select("id"),
    supabase
      .from("refresh_tokens")
      .delete()
      .lt("expires_at", nowIso)
      .select("id"),
    supabase
      .from("alerts")
      .delete()
      .eq("is_triggered", true)
      .lt("triggered_at", oldAlertsCutoffIso)
      .select("id"),
  ]);

  const deletedExpiredOtpsCount =
    otpRes.status === "fulfilled" ? (otpRes.value.data?.length ?? 0) : 0;
  const deletedExpiredTokensCount =
    tokenRes.status === "fulfilled" ? (tokenRes.value.data?.length ?? 0) : 0;
  const deletedTriggeredAlertsCount =
    alertRes.status === "fulfilled" ? (alertRes.value.data?.length ?? 0) : 0;

  return {
    deleted_news_count: deletedNews?.length ?? 0,
    deleted_candles_count: deletedCandlesCount,
    deleted_expired_otps_count: deletedExpiredOtpsCount,
    deleted_expired_tokens_count: deletedExpiredTokensCount,
    deleted_triggered_alerts_count: deletedTriggeredAlertsCount,
    retention_days: effectiveNewsDays,
    cutoff_iso: cutoffIso,
  };
}
