import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";

import { AppShell } from "../components/AppShell";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import {
  ApiError,
  DASHBOARD_SECTION_KEYS,
  DEFAULT_AI_MODELS,
  confirmTwoFactor,
  disableTwoFactor,
  enableTwoFactor,
  fetchUserPreferences,
  normalizeDashboardSectionOrder,
  readLocalDashboardConfig,
  saveUserPreferences,
  triggerOldNewsCleanup,
  writeLocalDashboardConfig,
  type DashboardHeroCategory,
  type DashboardSectionKey,
  type Enable2FAResponse,
  type MarketCategory,
  type NewsRetentionDays,
  type StorageStatsDto,
  type UserPreferencesDto,
} from "../lib/api";

type SettingsSectionId =
  | "data"
  | "dashboard"
  | "ai"
  | "risk"
  | "chart"
  | "alerts"
  | "security";

const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: "data",
    label: "Storage Management",
    shortLabel: "Storage",
    description: "Clean unused old news, cache & expired tokens",
  },
  {
    id: "dashboard",
    label: "Dashboard Layout",
    shortLabel: "Dashboard",
    description: "Choose visible widgets, live chart & news slider",
  },
  {
    id: "ai",
    label: "AI & Analysis",
    shortLabel: "AI Engine",
    description: "Gemini model, R:R, market & exchange defaults",
  },
  {
    id: "risk",
    label: "Risk Management",
    shortLabel: "Risk",
    description: "Account equity, risk % & daily loss guard",
  },
  {
    id: "chart",
    label: "Chart & Display",
    shortLabel: "Chart",
    description: "Theme, timezone & AI overlay defaults",
  },
  {
    id: "alerts",
    label: "Alerts & Email",
    shortLabel: "Alerts",
    description: "Price proximity & outcome notifications",
  },
  {
    id: "security",
    label: "Account & Security",
    shortLabel: "Security",
    description: "Profile & two-factor authentication",
  },
];

const NEWS_RETENTION_CHOICES: Array<{
  days: NewsRetentionDays;
  label: string;
  hint: string;
}> = [
  { days: 7, label: "7 Days", hint: "Lean DB · Fastest queries" },
  { days: 14, label: "14 Days", hint: "Balanced · Recommended" },
  { days: 30, label: "30 Days", hint: "Extended macro history" },
];

const CANDLE_RETENTION_CHOICES: Array<{ days: number; label: string }> = [
  { days: 7, label: "7 Days" },
  { days: 14, label: "14 Days" },
  { days: 30, label: "30 Days" },
  { days: 90, label: "90 Days" },
  { days: 0, label: "Never" },
];

const MARKET_DEFAULTS: Array<{ value: MarketCategory; label: string }> = [
  { value: "spot", label: "Crypto Spot" },
  { value: "futures", label: "Crypto Futures" },
  { value: "stocks", label: "Stocks" },
  { value: "etfs", label: "ETFs" },
  { value: "forex", label: "Forex" },
  { value: "commodities", label: "Commodities" },
];

const EXCHANGE_DEFAULTS = [
  { value: "auto", label: "Auto" },
  { value: "binance", label: "Binance" },
  { value: "kucoin", label: "KuCoin" },
  { value: "gateio", label: "Gate.io" },
  { value: "mexc", label: "MEXC" },
  { value: "kraken", label: "Kraken" },
] as const;

const TIMEFRAME_DEFAULTS = ["15m", "1h", "4h", "1d"] as const;
const RR_DEFAULTS = [1.5, 2.0, 2.5, 3.0] as const;
const PROXIMITY_DEFAULTS = [0.5, 1.0, 1.5, 2.0] as const;

const DASHBOARD_SECTION_LABELS: Record<
  DashboardSectionKey,
  { title: string; subtitle: string }
> = {
  kpi_cards: {
    title: "Top KPI Summary Cards",
    subtitle: "AI Predictions, 30D Hit Rate, Security & Linked Exchanges",
  },
  predictions_watchlist: {
    title: "Recent AI Predictions & Watchlist",
    subtitle: "Latest AI trade setups alongside your starred Watchlist",
  },
  top_coins: {
    title: "Top Coins (Live Chart + List)",
    subtitle: "Full-width live crypto line chart & top coin selector",
  },
  top_shares: {
    title: "Top Shares (Live Chart + List)",
    subtitle: "Full-width live equities line chart & top share selector",
  },
  news_section: {
    title: "Latest News Carousel & Recent News",
    subtitle: "Auto-swapping news image banner + recent headlines below",
  },
  oil_commodities: {
    title: "Oil & Commodities (Live Chart + List)",
    subtitle: "Full-width WTI/Brent Oil, Natural Gas, Gold & Silver chart",
  },
  forex_indices: {
    title: "Forex & Indices (Live Chart + List)",
    subtitle: "Full-width S&P 500, NASDAQ, DXY, EUR/USD & GBP/USD chart",
  },
};

function SectionIcon({ id }: { id: SettingsSectionId }) {
  switch (id) {
    case "data":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <ellipse cx="12" cy="5" rx="9" ry="3" />
          <path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5" />
          <path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3" />
        </svg>
      );
    case "dashboard":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <rect width="7" height="9" x="3" y="3" rx="1" />
          <rect width="7" height="5" x="14" y="3" rx="1" />
          <rect width="7" height="9" x="14" y="12" rx="1" />
          <rect width="7" height="5" x="3" y="16" rx="1" />
        </svg>
      );
    case "ai":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
        </svg>
      );
    case "risk":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "chart":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M3 3v18h18" />
          <path d="m19 9-5 5-4-4-3 3" />
        </svg>
      );
    case "alerts":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
      );
    case "security":
      return (
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
      );
  }
}

function ToggleRow({
  title,
  description,
  checked,
  onChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-subtle bg-surface-muted/25 px-4 py-3.5">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <p className="mt-0.5 text-xs text-ink-secondary">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
          checked ? "bg-brand" : "bg-surface-muted ring-1 ring-subtle"
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}

export function SettingsPage() {
  const { user, accessToken, setUserProfile } = useAuth();
  const { theme, setTheme } = useTheme();
  const [searchParams] = useSearchParams();

  const initialSectionParam = searchParams.get("section") as SettingsSectionId | null;
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    initialSectionParam &&
      SETTINGS_SECTIONS.some((s) => s.id === initialSectionParam)
      ? initialSectionParam
      : "data"
  );
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [cleaningNews, setCleaningNews] = useState(false);
  const [clearingCache, setClearingCache] = useState(false);

  const [prefs, setPrefs] = useState<UserPreferencesDto>({
    user_id: user?.id ?? "",
    preferred_ai_model: user?.preferred_ai_model || "gemini-3.5-flash-lite",
    default_min_rr: user?.default_min_rr ?? 1.5,
    default_market: "spot",
    default_exchange: "auto",
    default_timeframe: "1h",
    news_retention_days: 14,
    candles_retention_days: 30,
    risk_account_balance: 10000,
    risk_per_trade_percent: 1.0,
    daily_loss_limit_percent: 3.0,
    theme: theme === "light" ? "light" : "dark",
    timezone: "auto",
    chart_auto_zoom_ai: true,
    show_entry_checklist: true,
    email_alerts_enabled: true,
    alert_default_proximity_pct: 1.0,
    notify_on_tp_sl_hit: true,
    dashboard_config: readLocalDashboardConfig(),
    updated_at: new Date().toISOString(),
  });
  const [storage, setStorage] = useState<StorageStatsDto | null>(null);

  // 2FA state
  const [setupState, setSetupState] = useState<Enable2FAResponse | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [disableEmailSent, setDisableEmailSent] = useState(false);
  const [busy, setBusy] = useState(false);

  // Feedback banners
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const availableModels =
    user?.available_models && user.available_models.length > 0
      ? user.available_models
      : DEFAULT_AI_MODELS;

  const loadPreferences = useCallback(async () => {
    if (!accessToken) {
      setPrefsLoading(false);
      return;
    }
    setPrefsLoading(true);
    try {
      const res = await fetchUserPreferences(accessToken);
      const localDash = readLocalDashboardConfig();
      const serverDash = res.preferences.dashboard_config;
      // If server returned a customized config, sync it locally; otherwise preserve local config
      const effectiveDash = serverDash
        ? { ...localDash, ...serverDash }
        : localDash;
      setPrefs({ ...res.preferences, dashboard_config: effectiveDash });
      setStorage(res.storage);
    } catch {
      // keep local defaults
    } finally {
      setPrefsLoading(false);
    }
  }, [accessToken]);

  useEffect(() => {
    void loadPreferences();
  }, [loadPreferences]);

  async function handleSavePreferences(
    patch: Partial<Omit<UserPreferencesDto, "user_id" | "updated_at">>,
    successMsg: string
  ) {
    if (!accessToken) return;
    setError(null);
    setStatusMessage(null);
    setSaving(true);
    try {
      if (patch.dashboard_config) {
        writeLocalDashboardConfig({
          ...prefs.dashboard_config,
          ...patch.dashboard_config,
        });
      }
      const res = await saveUserPreferences(accessToken, patch);
      const nextPrefs = patch.dashboard_config
        ? {
            ...res.preferences,
            dashboard_config: {
              ...res.preferences.dashboard_config,
              ...patch.dashboard_config,
            },
          }
        : res.preferences;
      setPrefs(nextPrefs);
      writeLocalDashboardConfig(nextPrefs.dashboard_config);
      setStorage(res.storage);
      if (user) {
        setUserProfile({
          ...user,
          preferred_ai_model: res.preferences.preferred_ai_model,
          default_min_rr: res.preferences.default_min_rr,
        });
      }
      if (patch.theme === "dark" || patch.theme === "light") {
        setTheme(patch.theme);
      }
      setStatusMessage(successMsg);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not save preferences. Please try again."
      );
    } finally {
      setSaving(false);
    }
  }

  async function handlePurgeOldNews() {
    if (!accessToken) return;
    setError(null);
    setStatusMessage(null);
    setCleaningNews(true);
    try {
      const res = await triggerOldNewsCleanup(accessToken);
      setStorage(res.storage);
      const parts: string[] = [];
      parts.push(
        `${res.cleanup.deleted_news_count} old news article${res.cleanup.deleted_news_count === 1 ? "" : "s"}`
      );
      if (res.cleanup.deleted_candles_count > 0) {
        parts.push(`${res.cleanup.deleted_candles_count} cached candle rows`);
      }
      const extraExpired =
        (res.cleanup.deleted_expired_otps_count ?? 0) +
        (res.cleanup.deleted_expired_tokens_count ?? 0) +
        (res.cleanup.deleted_triggered_alerts_count ?? 0);
      if (extraExpired > 0) {
        parts.push(`${extraExpired} expired session/alert records`);
      }
      setStatusMessage(
        `Storage cleanup complete: removed ${parts.join(", ")} (news retention: ${res.cleanup.retention_days} days).`
      );
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not run database cleanup right now."
      );
    } finally {
      setCleaningNews(false);
    }
  }

  async function handleClearBrowserChartCache() {
    setClearingCache(true);
    setError(null);
    try {
      if (typeof indexedDB !== "undefined") {
        indexedDB.deleteDatabase("candlemind_candles_v1");
      }
      setStatusMessage("Browser local chart cache cleared.");
    } catch {
      setError("Unable to clear browser cache.");
    } finally {
      setClearingCache(false);
    }
  }

  async function handleStartSetup(method: "totp" | "email_otp") {
    if (!accessToken) return;
    setError(null);
    setStatusMessage(null);
    setConfirmCode("");
    setBusy(true);
    try {
      const result = await enableTwoFactor(accessToken, method);
      setSetupState(result);
      setStatusMessage(result.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not start 2FA setup. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmSetup(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !setupState) return;
    setError(null);
    setBusy(true);
    try {
      const result = await confirmTwoFactor(
        accessToken,
        setupState.method,
        confirmCode
      );
      setUserProfile(result.user);
      setSetupState(null);
      setConfirmCode("");
      setStatusMessage(result.message);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Verification failed. Please check the 6-digit code."
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDisable2FA(e: FormEvent) {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    setStatusMessage(null);
    setBusy(true);
    try {
      const sendEmailFirst =
        user?.two_factor_method === "email_otp" && !disableEmailSent;
      const result = await disableTwoFactor(
        accessToken,
        sendEmailFirst
          ? { send_email_code: true }
          : { code: disableCode.trim() }
      );
      if (result.code_sent) {
        setDisableEmailSent(true);
        setStatusMessage(result.message);
      } else if (result.user) {
        setUserProfile(result.user);
        setDisableCode("");
        setDisableEmailSent(false);
        setStatusMessage(result.message);
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not disable 2FA. Please verify your code."
      );
    } finally {
      setBusy(false);
    }
  }

  const riskPerTradeUsd =
    (prefs.risk_account_balance * prefs.risk_per_trade_percent) / 100;
  const dailyLossCapUsd =
    (prefs.risk_account_balance * prefs.daily_loss_limit_percent) / 100;

  return (
    <AppShell title="Settings" fullWidth>
      <div className="w-full space-y-4 sm:space-y-5">
        {/* Top Hero Header */}
        <section className="rounded-2xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 dark:shadow-none">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">
                Workspace &amp; Account Settings
              </h1>
              <p className="mt-1 text-xs text-ink-secondary">
                All preferences sync automatically to your cloud profile across
                desktop and mobile devices.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-subtle bg-surface-muted/60 px-3 py-1 font-mono text-ink-secondary">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                News Retention: {prefs.news_retention_days}d
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-subtle bg-surface-muted/60 px-3 py-1 font-mono text-ink-secondary">
                Model: {prefs.preferred_ai_model}
              </span>
            </div>
          </div>
        </section>

        {/* Global Feedback Banners */}
        {statusMessage && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            <span>{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="text-emerald-600 hover:underline dark:text-emerald-300"
            >
              Dismiss
            </button>
          </div>
        )}
        {error && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-600 dark:text-rose-300">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="text-rose-600 hover:underline dark:text-rose-300"
            >
              Dismiss
            </button>
          </div>
        )}

        {storage && !storage.preferences_table_ready && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
            <strong>Database migration pending:</strong> Run{" "}
            <code className="rounded bg-surface-muted px-1.5 py-0.5 font-mono">
              backend/drizzle/0008_user_preferences.sql
            </code>{" "}
            in Supabase SQL Editor to enable persistent cloud storage for all
            preferences.
          </div>
        )}

        {/* Mobile Horizontal Section Pills */}
        <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 lg:hidden">
          {SETTINGS_SECTIONS.map((sec) => {
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => setActiveSection(sec.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                  active
                    ? "border-brand bg-brand text-brand-fg shadow-sm"
                    : "border-subtle bg-surface text-ink-secondary hover:text-ink"
                }`}
              >
                <SectionIcon id={sec.id} />
                {sec.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Desktop 2-Column Full-Width Layout: Fixed Left Sidebar Nav + Fluid Right Content */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[270px_minmax(0,1fr)] lg:gap-5">
          {/* Desktop Left Rail */}
          <aside className="hidden lg:block">
            <nav className="sticky top-20 space-y-1.5 rounded-2xl border border-subtle bg-surface p-2.5">
              {SETTINGS_SECTIONS.map((sec) => {
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => setActiveSection(sec.id)}
                    className={`flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                      active
                        ? "bg-brand/15 text-brand-text ring-1 ring-brand/40"
                        : "text-ink-secondary hover:bg-surface-muted/60 hover:text-ink"
                    }`}
                  >
                    <span className="mt-0.5">
                      <SectionIcon id={sec.id} />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-xs font-bold">
                        {sec.label}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] opacity-80">
                        {sec.description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Right Main Settings Card */}
          <div className="min-w-0 space-y-5">
            {prefsLoading ? (
              <div className="space-y-3 rounded-2xl border border-subtle bg-surface p-6">
                <div className="screener-shimmer h-5 w-48 rounded" />
                <div className="screener-shimmer h-20 w-full rounded-xl" />
                <div className="screener-shimmer h-20 w-full rounded-xl" />
              </div>
            ) : (
              <>
                {/* 1. STORAGE MANAGEMENT */}
                {activeSection === "data" && (
                  <section className="space-y-5 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-ink">
                        Storage Management
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Automatically remove unused old news archive, stale
                        candle cache, and expired verification/session records.
                        Active predictions and Track Record data are never
                        affected.
                      </p>
                    </div>

                    {/* Live Storage KPI Strip */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Archived News Articles
                        </p>
                        <p className="mt-1 font-mono text-2xl font-bold text-ink">
                          {storage?.stored_news_count ?? 0}
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          Currently stored
                        </p>
                      </div>
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Older Than {prefs.news_retention_days} Days
                        </p>
                        <p
                          className={`mt-1 font-mono text-2xl font-bold ${
                            (storage?.expired_news_count ?? 0) > 0
                              ? "text-amber-500"
                              : "text-emerald-500"
                          }`}
                        >
                          {storage?.expired_news_count ?? 0}
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          Unused · Ready to clean
                        </p>
                      </div>
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Oldest Archived Article
                        </p>
                        <p className="mt-1 font-mono text-sm font-bold text-ink">
                          {storage?.oldest_news_at
                            ? new Date(
                                storage.oldest_news_at
                              ).toLocaleDateString()
                            : "None"}
                        </p>
                        <p className="mt-1 text-[11px] text-ink-muted">
                          Auto-cleaned in background
                        </p>
                      </div>
                    </div>

                    {/* Protected Data Guarantee */}
                    <div className="flex items-start gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 px-4 py-3 text-xs">
                      <svg
                        className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                        <path d="m9 12 2 2 4-4" />
                      </svg>
                      <div className="text-ink-secondary">
                        <span className="font-semibold text-ink">
                          Protected Data (Never Deleted):
                        </span>{" "}
                        AI predictions, Track Record outcomes, confidence
                        calibration history, AI chat threads, starred
                        watchlists, and active price alerts are always
                        preserved.
                      </div>
                    </div>

                    {/* News Retention Period Selector (7d / 14d / 30d) */}
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Keep News Data For
                      </p>
                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {NEWS_RETENTION_CHOICES.map((opt) => {
                          const selected =
                            prefs.news_retention_days === opt.days;
                          return (
                            <button
                              key={opt.days}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({
                                  ...p,
                                  news_retention_days: opt.days,
                                }))
                              }
                              className={`rounded-xl border p-3.5 text-left transition ${
                                selected
                                  ? "border-brand bg-brand/12 ring-1 ring-brand/40"
                                  : "border-subtle bg-surface-muted/25 hover:border-brand/40"
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-sm font-bold text-ink">
                                  {opt.label}
                                </span>
                                {selected && (
                                  <span className="rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold text-brand-fg">
                                    Active
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 text-[11px] text-ink-secondary">
                                {opt.hint}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Candle Cache Retention */}
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Keep Stored OHLCV Candles For
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {CANDLE_RETENTION_CHOICES.map((opt) => (
                          <button
                            key={opt.days}
                            type="button"
                            onClick={() =>
                              setPrefs((p) => ({
                                ...p,
                                candles_retention_days: opt.days,
                              }))
                            }
                            className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                              prefs.candles_retention_days === opt.days
                                ? "border-brand bg-brand/15 text-brand-text"
                                : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Action Row */}
                    <div className="flex flex-col gap-2.5 border-t border-subtle pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={cleaningNews}
                          onClick={() => void handlePurgeOldNews()}
                          className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-500/20 disabled:opacity-60 dark:text-rose-400"
                        >
                          {cleaningNews
                            ? "Cleaning Unused Data..."
                            : `Clean Unused Data (${prefs.news_retention_days}d+)`}
                        </button>
                        <button
                          type="button"
                          disabled={clearingCache}
                          onClick={() => void handleClearBrowserChartCache()}
                          className="rounded-lg border border-subtle bg-surface-muted/60 px-3.5 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink disabled:opacity-60"
                        >
                          {clearingCache
                            ? "Clearing..."
                            : "Clear Browser Chart Cache"}
                        </button>
                      </div>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handleSavePreferences(
                            {
                              news_retention_days: prefs.news_retention_days,
                              candles_retention_days:
                                prefs.candles_retention_days,
                            },
                            `Retention saved (News: ${prefs.news_retention_days} days · Candles: ${prefs.candles_retention_days === 0 ? "Never" : `${prefs.candles_retention_days} days`}).`
                          )
                        }
                        className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        {saving ? "Saving..." : "Save Storage Settings"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 1B. DASHBOARD LAYOUT */}
                {activeSection === "dashboard" && (
                  <section className="space-y-5 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-ink">
                        Dashboard Layout &amp; Widgets
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Choose which market lists, live charts, and news modules
                        appear on your Dashboard.
                      </p>
                    </div>

                    {/* Default Hero Chart Category */}
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Default Live Hero Chart Category
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {(
                          [
                            { id: "crypto", label: "Top Coins" },
                            { id: "stocks", label: "Top Shares" },
                            { id: "oil", label: "Oil & Energy" },
                            { id: "forex_indices", label: "Forex & Indices" },
                          ] as Array<{
                            id: DashboardHeroCategory;
                            label: string;
                          }>
                        ).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() =>
                              setPrefs((p) => ({
                                ...p,
                                dashboard_config: {
                                  ...p.dashboard_config,
                                  default_hero_category: cat.id,
                                },
                              }))
                            }
                            className={`rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition ${
                              prefs.dashboard_config.default_hero_category ===
                              cat.id
                                ? "border-brand bg-brand/15 text-brand-text"
                                : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                            }`}
                          >
                            {cat.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* News Carousel Rotation Speed */}
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        News Slider Auto-Swap Speed
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {[5, 6, 8, 12].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() =>
                              setPrefs((p) => ({
                                ...p,
                                dashboard_config: {
                                  ...p.dashboard_config,
                                  news_rotate_seconds: sec,
                                },
                              }))
                            }
                            className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                              prefs.dashboard_config.news_rotate_seconds === sec
                                ? "border-brand bg-brand/15 text-brand-text"
                                : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Dashboard Section Display Order */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          Dashboard Section Display Order
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setPrefs((p) => ({
                              ...p,
                              dashboard_config: {
                                ...p.dashboard_config,
                                section_order: [...DASHBOARD_SECTION_KEYS],
                              },
                            }))
                          }
                          className="text-[11px] font-semibold text-brand-text hover:underline"
                        >
                          Reset Default Order
                        </button>
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {normalizeDashboardSectionOrder(
                          prefs.dashboard_config.section_order
                        ).map((secKey, idx, arr) => {
                          const meta = DASHBOARD_SECTION_LABELS[secKey];
                          const move = (dir: -1 | 1) => {
                            const target = idx + dir;
                            if (target < 0 || target >= arr.length) return;
                            const nextOrder = [...arr];
                            const tmp = nextOrder[idx];
                            nextOrder[idx] = nextOrder[target];
                            nextOrder[target] = tmp;
                            setPrefs((p) => ({
                              ...p,
                              dashboard_config: {
                                ...p.dashboard_config,
                                section_order: nextOrder,
                              },
                            }));
                          };
                          return (
                            <div
                              key={secKey}
                              className="flex items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-muted/25 px-3.5 py-2.5"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-surface-muted font-mono text-[11px] font-bold text-ink-secondary">
                                  {idx + 1}
                                </span>
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-ink">
                                    {meta.title}
                                  </p>
                                  <p className="truncate text-[11px] text-ink-muted">
                                    {meta.subtitle}
                                  </p>
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => move(-1)}
                                  aria-label={`Move ${meta.title} up`}
                                  className="rounded-md border border-subtle bg-surface px-2 py-1 text-xs font-bold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-35"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === arr.length - 1}
                                  onClick={() => move(1)}
                                  aria-label={`Move ${meta.title} down`}
                                  className="rounded-md border border-subtle bg-surface px-2 py-1 text-xs font-bold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-35"
                                >
                                  ↓
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Visibility Switches */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <ToggleRow
                        title="Full-Width Live Category Chart"
                        description="Big interactive line chart for the top asset in each category."
                        checked={prefs.dashboard_config.show_live_hero_chart}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_live_hero_chart: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="Auto-Swapping News Carousel"
                        description="Live rotating news banner with article images."
                        checked={prefs.dashboard_config.show_news_carousel}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_news_carousel: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="Auto-Rotate News Headlines"
                        description="Automatically advance through latest news slides."
                        checked={prefs.dashboard_config.news_auto_rotate}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              news_auto_rotate: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="Top Crypto Coins List"
                        description="Live BTC, ETH, SOL, BNB, XRP & DOGE prices + sparklines."
                        checked={prefs.dashboard_config.show_top_coins}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_top_coins: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="Top Shares List"
                        description="Live NVDA, AAPL, MSFT, TSLA, AMZN & META quotes."
                        checked={prefs.dashboard_config.show_top_shares}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_top_shares: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="Oil & Commodities (Live Chart + List)"
                        description="Live WTI Crude, Brent Crude, Natural Gas, Gold & Silver."
                        checked={prefs.dashboard_config.show_oil_commodities}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_oil_commodities: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="Forex & Indices (Live Chart + List)"
                        description="Live S&P 500, NASDAQ, DXY, EUR/USD & GBP/USD."
                        checked={prefs.dashboard_config.show_forex_indices}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_forex_indices: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="Top KPI Summary Cards"
                        description="AI Predictions, 30D Hit Rate, Account Security & Exchanges."
                        checked={prefs.dashboard_config.show_kpi_cards}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_kpi_cards: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="Recent AI Predictions"
                        description="Your latest grounded AI trade analyses with sparklines."
                        checked={prefs.dashboard_config.show_recent_predictions}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_recent_predictions: v,
                            },
                          }))
                        }
                      />
                      <ToggleRow
                        title="My Watchlist"
                        description="Your starred coins and shares with live 24h prices."
                        checked={prefs.dashboard_config.show_watchlist}
                        onChange={(v) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              show_watchlist: v,
                            },
                          }))
                        }
                      />
                    </div>

                    <div className="flex justify-end border-t border-subtle pt-4">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handleSavePreferences(
                            { dashboard_config: prefs.dashboard_config },
                            "Dashboard layout preferences saved."
                          )
                        }
                        className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        {saving ? "Saving..." : "Save Dashboard Layout"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 2. AI & ANALYSIS ENGINE */}
                {activeSection === "ai" && (
                  <section className="space-y-5 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-ink">
                        AI &amp; Market Analysis Defaults
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Choose your default Gemini model, minimum Risk:Reward
                        threshold, market category, and preferred crypto venue.
                      </p>
                    </div>

                    {/* Gemini Model Picker */}
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Preferred Gemini Model
                      </p>
                      <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        {availableModels.map((model) => {
                          const isSelected =
                            prefs.preferred_ai_model === model.id;
                          return (
                            <button
                              key={model.id}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({
                                  ...p,
                                  preferred_ai_model: model.id,
                                }))
                              }
                              className={`rounded-xl border p-3.5 text-left transition ${
                                isSelected
                                  ? "border-brand bg-brand/10 ring-1 ring-brand/40"
                                  : "border-subtle bg-surface-muted/25 hover:border-brand/40"
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-xs font-bold text-ink">
                                  {model.name}
                                </span>
                                <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted">
                                  {model.tier}
                                </span>
                              </div>
                              <p className="mt-1.5 text-[11px] leading-relaxed text-ink-secondary">
                                {model.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Min R:R & Timeframe */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          Minimum Risk / Reward
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {RR_DEFAULTS.map((rr) => (
                            <button
                              key={rr}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({ ...p, default_min_rr: rr }))
                              }
                              className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                                prefs.default_min_rr === rr
                                  ? "border-brand bg-brand/15 text-brand-text"
                                  : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                              }`}
                            >
                              {rr}:1
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          Default Timeframe
                        </p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          {TIMEFRAME_DEFAULTS.map((tf) => (
                            <button
                              key={tf}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({
                                  ...p,
                                  default_timeframe: tf,
                                }))
                              }
                              className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                                prefs.default_timeframe === tf
                                  ? "border-brand bg-brand/15 text-brand-text"
                                  : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                              }`}
                            >
                              {tf}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Default Market & Crypto Exchange */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          Default Market
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {MARKET_DEFAULTS.map((m) => (
                            <button
                              key={m.value}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({
                                  ...p,
                                  default_market: m.value,
                                }))
                              }
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                                prefs.default_market === m.value
                                  ? "border-brand bg-brand/15 text-brand-text"
                                  : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                              }`}
                            >
                              {m.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          Default Crypto Exchange
                        </p>
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {EXCHANGE_DEFAULTS.map((ex) => (
                            <button
                              key={ex.value}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({
                                  ...p,
                                  default_exchange: ex.value,
                                }))
                              }
                              className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                                prefs.default_exchange === ex.value
                                  ? "border-brand bg-brand/15 text-brand-text"
                                  : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                              }`}
                            >
                              {ex.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex justify-end border-t border-subtle pt-4">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handleSavePreferences(
                            {
                              preferred_ai_model: prefs.preferred_ai_model,
                              default_min_rr: prefs.default_min_rr,
                              default_market: prefs.default_market,
                              default_exchange: prefs.default_exchange,
                              default_timeframe: prefs.default_timeframe,
                            },
                            `AI & analysis defaults saved (${prefs.preferred_ai_model} · ${prefs.default_min_rr}:1 · ${prefs.default_timeframe}).`
                          )
                        }
                        className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        {saving ? "Saving..." : "Save AI & Analysis Settings"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 3. RISK MANAGEMENT */}
                {activeSection === "risk" && (
                  <section className="space-y-5 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-ink">
                        Position Sizing &amp; Risk Controls
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Pre-fill your account equity and per-trade risk budget
                        used by CandleMind&apos;s Position Size Calculator.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                      <label className="block">
                        <span className="text-xs font-semibold text-ink-secondary">
                          Account Equity (USD)
                        </span>
                        <input
                          type="number"
                          min={50}
                          step={100}
                          value={prefs.risk_account_balance}
                          onChange={(e) =>
                            setPrefs((p) => ({
                              ...p,
                              risk_account_balance: Math.max(
                                50,
                                Number(e.target.value) || 0
                              ),
                            }))
                          }
                          className="mt-1.5 w-full rounded-xl border border-subtle bg-surface-muted/40 px-3 py-2 font-mono text-sm text-ink focus:border-brand focus:outline-none"
                        />
                      </label>

                      <label className="block">
                        <span className="text-xs font-semibold text-ink-secondary">
                          Risk Per Trade (%)
                        </span>
                        <input
                          type="number"
                          min={0.1}
                          max={10}
                          step={0.25}
                          value={prefs.risk_per_trade_percent}
                          onChange={(e) =>
                            setPrefs((p) => ({
                              ...p,
                              risk_per_trade_percent: Math.max(
                                0.1,
                                Math.min(10, Number(e.target.value) || 1)
                              ),
                            }))
                          }
                          className="mt-1.5 w-full rounded-xl border border-subtle bg-surface-muted/40 px-3 py-2 font-mono text-sm text-ink focus:border-brand focus:outline-none"
                        />
                      </label>

                      <label className="block">
                        <span className="text-xs font-semibold text-ink-secondary">
                          Daily Loss Cap (%)
                        </span>
                        <input
                          type="number"
                          min={0.5}
                          max={25}
                          step={0.5}
                          value={prefs.daily_loss_limit_percent}
                          onChange={(e) =>
                            setPrefs((p) => ({
                              ...p,
                              daily_loss_limit_percent: Math.max(
                                0.5,
                                Math.min(25, Number(e.target.value) || 3)
                              ),
                            }))
                          }
                          className="mt-1.5 w-full rounded-xl border border-subtle bg-surface-muted/40 px-3 py-2 font-mono text-sm text-ink focus:border-brand focus:outline-none"
                        />
                      </label>
                    </div>

                    {/* Live Risk Preview */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Max Risk Per Trade
                        </p>
                        <p className="mt-1 font-mono text-xl font-bold text-amber-500">
                          $
                          {riskPerTradeUsd.toLocaleString(undefined, {
                            maximumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Daily Stop-Trading Limit
                        </p>
                        <p className="mt-1 font-mono text-xl font-bold text-rose-500">
                          $
                          {dailyLossCapUsd.toLocaleString(undefined, {
                            maximumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                    </div>

                    <div className="flex justify-end border-t border-subtle pt-4">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handleSavePreferences(
                            {
                              risk_account_balance: prefs.risk_account_balance,
                              risk_per_trade_percent:
                                prefs.risk_per_trade_percent,
                              daily_loss_limit_percent:
                                prefs.daily_loss_limit_percent,
                            },
                            "Risk management defaults saved."
                          )
                        }
                        className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        {saving ? "Saving..." : "Save Risk Defaults"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 4. CHART & DISPLAY */}
                {activeSection === "chart" && (
                  <section className="space-y-5 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-ink">
                        Chart &amp; Display Preferences
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Personalize your visual theme, timezone, and AI chart
                        overlay behavior.
                      </p>
                    </div>

                    {/* Theme Selector */}
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Color Theme
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {(["dark", "light"] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              setTheme(t);
                              setPrefs((p) => ({ ...p, theme: t }));
                            }}
                            className={`rounded-xl border px-4 py-2 text-xs font-semibold capitalize transition ${
                              theme === t
                                ? "border-brand bg-brand/15 text-brand-text"
                                : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                            }`}
                          >
                            {t} Mode
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Timezone */}
                    <div>
                      <label className="block">
                        <span className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          Chart Timezone
                        </span>
                        <select
                          value={prefs.timezone}
                          onChange={(e) =>
                            setPrefs((p) => ({
                              ...p,
                              timezone: e.target.value,
                            }))
                          }
                          className="mt-2 w-full rounded-xl border border-subtle bg-surface-muted/40 px-3 py-2 text-xs font-medium text-ink focus:border-brand focus:outline-none sm:max-w-xs"
                        >
                          <option value="auto">
                            Auto-detect (Browser Local Time)
                          </option>
                          <option value="UTC">UTC (Coordinated Universal)</option>
                          <option value="America/New_York">
                            America/New_York (EST/EDT)
                          </option>
                          <option value="Europe/London">
                            Europe/London (GMT/BST)
                          </option>
                          <option value="Asia/Colombo">
                            Asia/Colombo (IST / UTC+5:30)
                          </option>
                          <option value="Asia/Singapore">
                            Asia/Singapore (SGT / UTC+8)
                          </option>
                          <option value="Asia/Tokyo">
                            Asia/Tokyo (JST / UTC+9)
                          </option>
                        </select>
                      </label>
                    </div>

                    <div className="space-y-2.5">
                      <ToggleRow
                        title="Auto-Zoom Chart on AI Prediction"
                        description="Automatically frame the chart around Entry, Stop-Loss, and Take-Profit levels when an AI prediction is selected."
                        checked={prefs.chart_auto_zoom_ai}
                        onChange={(v) =>
                          setPrefs((p) => ({ ...p, chart_auto_zoom_ai: v }))
                        }
                      />
                      <ToggleRow
                        title="Show Entry Confirmation Checklist"
                        description="Display the interactive Retest, Confirmation Close, and Volume checklist directly on the chart overlay."
                        checked={prefs.show_entry_checklist}
                        onChange={(v) =>
                          setPrefs((p) => ({ ...p, show_entry_checklist: v }))
                        }
                      />
                    </div>

                    <div className="flex justify-end border-t border-subtle pt-4">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handleSavePreferences(
                            {
                              theme: prefs.theme,
                              timezone: prefs.timezone,
                              chart_auto_zoom_ai: prefs.chart_auto_zoom_ai,
                              show_entry_checklist: prefs.show_entry_checklist,
                            },
                            "Chart & display preferences saved."
                          )
                        }
                        className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        {saving ? "Saving..." : "Save Display Preferences"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 5. ALERTS & NOTIFICATIONS */}
                {activeSection === "alerts" && (
                  <section className="space-y-5 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-ink">
                        Alerts &amp; Email Notifications
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Configure how CandleMind notifies you when price nears
                        key levels or tracked predictions resolve.
                      </p>
                    </div>

                    <div className="space-y-2.5">
                      <ToggleRow
                        title="Email Alerts"
                        description="Send an email notification when a watched price alert triggers."
                        checked={prefs.email_alerts_enabled}
                        onChange={(v) =>
                          setPrefs((p) => ({ ...p, email_alerts_enabled: v }))
                        }
                      />
                      <ToggleRow
                        title="TP / Stop-Loss Outcome Alerts"
                        description="Notify when an active AI prediction hits TP1, TP2, or Stop-Loss in Track Record."
                        checked={prefs.notify_on_tp_sl_hit}
                        onChange={(v) =>
                          setPrefs((p) => ({ ...p, notify_on_tp_sl_hit: v }))
                        }
                      />
                    </div>

                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Default Alert Proximity Threshold
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {PROXIMITY_DEFAULTS.map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() =>
                              setPrefs((p) => ({
                                ...p,
                                alert_default_proximity_pct: pct,
                              }))
                            }
                            className={`rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                              prefs.alert_default_proximity_pct === pct
                                ? "border-brand bg-brand/15 text-brand-text"
                                : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                            }`}
                          >
                            ±{pct}%
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex justify-end border-t border-subtle pt-4">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handleSavePreferences(
                            {
                              email_alerts_enabled: prefs.email_alerts_enabled,
                              notify_on_tp_sl_hit: prefs.notify_on_tp_sl_hit,
                              alert_default_proximity_pct:
                                prefs.alert_default_proximity_pct,
                            },
                            "Alert & notification settings saved."
                          )
                        }
                        className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover disabled:opacity-60"
                      >
                        {saving ? "Saving..." : "Save Alert Settings"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 6. ACCOUNT & SECURITY (2FA) */}
                {activeSection === "security" && (
                  <section className="space-y-5 rounded-2xl border border-subtle bg-surface p-4 sm:p-6">
                    <div>
                      <h2 className="text-base font-bold text-ink">
                        Account &amp; Two-Factor Security
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Manage your CandleMind account credentials and 2FA
                        protection.
                      </p>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Email Address
                        </p>
                        <p className="mt-1 truncate text-sm font-semibold text-ink">
                          {user?.email ?? "—"}
                        </p>
                      </div>
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Sign-in Provider &amp; 2FA
                        </p>
                        <div className="mt-1 flex items-center gap-2">
                          <span className="text-sm font-semibold capitalize text-ink">
                            {user?.auth_provider ?? "email"}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              user?.two_factor_enabled
                                ? "bg-emerald-500/15 text-emerald-500"
                                : "bg-amber-500/15 text-amber-500"
                            }`}
                          >
                            {user?.two_factor_enabled
                              ? `2FA Active (${user.two_factor_method === "totp" ? "App" : "Email"})`
                              : "2FA Off"}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* 2FA Setup / Disable Flow */}
                    {!user?.two_factor_enabled ? (
                      <div className="space-y-4 rounded-xl border border-subtle bg-surface-muted/20 p-4">
                        <p className="text-xs text-ink-secondary">
                          Protect your account with an Authenticator App (Google
                          Authenticator / Authy) or Email OTP codes.
                        </p>
                        <div className="flex flex-wrap gap-2.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleStartSetup("totp")}
                            className="rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg hover:bg-brand-hover disabled:opacity-60"
                          >
                            Setup Authenticator App
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleStartSetup("email_otp")}
                            className="rounded-lg border border-subtle bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:border-brand/50 disabled:opacity-60"
                          >
                            Setup Email OTP
                          </button>
                        </div>

                        {setupState && (
                          <form
                            onSubmit={handleConfirmSetup}
                            className="space-y-3 border-t border-subtle pt-4"
                          >
                            {setupState.method === "totp" && (
                              <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                                <div className="rounded-xl bg-white p-3">
                                  <QRCodeSVG
                                    value={setupState.otpauth_uri}
                                    size={140}
                                  />
                                </div>
                                <div className="space-y-1 text-xs text-ink-secondary">
                                  <p className="font-semibold text-ink">
                                    Scan with your authenticator app
                                  </p>
                                  {setupState.manual_secret && (
                                    <p className="font-mono text-[11px] break-all">
                                      Manual key: {setupState.manual_secret}
                                    </p>
                                  )}
                                </div>
                              </div>
                            )}
                            <div className="flex flex-col gap-2 sm:flex-row">
                              <input
                                type="text"
                                inputMode="numeric"
                                maxLength={6}
                                value={confirmCode}
                                onChange={(e) => setConfirmCode(e.target.value)}
                                placeholder="Enter 6-digit verification code"
                                className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-brand focus:outline-none sm:w-56"
                              />
                              <button
                                type="submit"
                                disabled={busy || confirmCode.trim().length < 6}
                                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-60"
                              >
                                {busy ? "Verifying..." : "Confirm & Enable 2FA"}
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    ) : (
                      <form
                        onSubmit={handleDisable2FA}
                        className="space-y-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-4"
                      >
                        <p className="text-xs text-ink-secondary">
                          {user.two_factor_method === "email_otp" &&
                          !disableEmailSent
                            ? "Click below to send a verification code to your email before disabling 2FA."
                            : "Enter a current 6-digit code to disable two-factor authentication."}
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          {(user.two_factor_method === "totp" ||
                            disableEmailSent) && (
                            <input
                              type="text"
                              inputMode="numeric"
                              maxLength={6}
                              value={disableCode}
                              onChange={(e) => setDisableCode(e.target.value)}
                              placeholder="6-digit code"
                              className="w-full rounded-lg border border-subtle bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-brand focus:outline-none sm:w-48"
                            />
                          )}
                          <button
                            type="submit"
                            disabled={busy}
                            className="rounded-lg border border-rose-500/40 bg-rose-500/15 px-4 py-2 text-xs font-bold text-rose-500 hover:bg-rose-500/25 disabled:opacity-60"
                          >
                            {busy
                              ? "Processing..."
                              : user.two_factor_method === "email_otp" &&
                                  !disableEmailSent
                                ? "Send Disable Code"
                                : "Disable 2FA"}
                          </button>
                        </div>
                      </form>
                    )}
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
