import { request } from "../apiClient";
import type { MarketCategory } from "./market";

export type NewsRetentionDays = 7 | 14 | 30;
export type DashboardHeroCategory =
  | "crypto"
  | "stocks"
  | "oil"
  | "forex_indices";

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

export interface NotificationChannelPrefDto {
  in_app: boolean;
  email: boolean;
}

export interface NotificationMatrixDto {
  entry_confirmed: NotificationChannelPrefDto;
  tp1_hit: NotificationChannelPrefDto;
  tp2_hit: NotificationChannelPrefDto;
  sl_hit: NotificationChannelPrefDto;
  invalidated: NotificationChannelPrefDto;
  expired: NotificationChannelPrefDto;
  stagnation_warning: NotificationChannelPrefDto;
  real_money_email_only: boolean;
}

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

export interface DashboardConfigDto {
  show_kpi_cards: boolean;
  show_live_hero_chart: boolean;
  show_top_coins: boolean;
  show_top_shares: boolean;
  show_oil_commodities: boolean;
  show_forex_indices: boolean;
  show_news_carousel: boolean;
  show_recent_predictions: boolean;
  show_watchlist: boolean;
  default_hero_category: DashboardHeroCategory;
  news_auto_rotate: boolean;
  news_rotate_seconds: number;
  section_order: DashboardSectionKey[];
  chart_settings?: Record<string, unknown>;
  notification_matrix?: NotificationMatrixDto;
}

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

export function normalizeDashboardSectionOrder(
  order?: DashboardSectionKey[]
): DashboardSectionKey[] {
  const valid = (order ?? []).filter((k): k is DashboardSectionKey =>
    (DASHBOARD_SECTION_KEYS as readonly string[]).includes(k)
  );
  const missing = DASHBOARD_SECTION_KEYS.filter((k) => !valid.includes(k));
  return [...valid, ...missing];
}

const LOCAL_DASHBOARD_CONFIG_KEY = "candlemind_dashboard_config_v1";

export function readLocalDashboardConfig(): DashboardConfigDto {
  try {
    const raw = localStorage.getItem(LOCAL_DASHBOARD_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_DASHBOARD_CONFIG };
    const parsed = JSON.parse(raw) as Partial<DashboardConfigDto>;
    return {
      ...DEFAULT_DASHBOARD_CONFIG,
      ...parsed,
      section_order: normalizeDashboardSectionOrder(parsed.section_order),
    };
  } catch {
    return { ...DEFAULT_DASHBOARD_CONFIG };
  }
}

export function writeLocalDashboardConfig(cfg: DashboardConfigDto): void {
  try {
    localStorage.setItem(LOCAL_DASHBOARD_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
}

export interface UserPreferencesDto {
  user_id: string;
  preferred_ai_model: string;
  default_min_rr: number;
  default_market: MarketCategory;
  default_exchange: string;
  default_timeframe: string;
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
  deleted_expired_otps_count?: number;
  deleted_expired_tokens_count?: number;
  deleted_triggered_alerts_count?: number;
  retention_days: number;
  cutoff_iso: string;
}

export function fetchUserPreferences(
  accessToken: string
): Promise<{ preferences: UserPreferencesDto; storage: StorageStatsDto }> {
  return request<{ preferences: UserPreferencesDto; storage: StorageStatsDto }>(
    "/api/v1/users/preferences",
    {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

export function saveUserPreferences(
  accessToken: string,
  payload: Partial<
    Omit<UserPreferencesDto, "user_id" | "updated_at" | "dashboard_config">
  > & { dashboard_config?: Partial<DashboardConfigDto> }
): Promise<{ preferences: UserPreferencesDto; storage: StorageStatsDto }> {
  return request<{ preferences: UserPreferencesDto; storage: StorageStatsDto }>(
    "/api/v1/users/preferences",
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(payload),
    }
  );
}

export function triggerOldNewsCleanup(
  accessToken: string
): Promise<{ cleanup: CleanupNewsResultDto; storage: StorageStatsDto }> {
  return request<{ cleanup: CleanupNewsResultDto; storage: StorageStatsDto }>(
    "/api/v1/users/preferences/cleanup-news",
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
}

