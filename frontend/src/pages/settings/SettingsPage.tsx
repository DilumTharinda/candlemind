import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";

import { AppShell } from "../../components/AppShell";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import {
  ApiError,
  DASHBOARD_SECTION_KEYS,
  DEFAULT_AI_MODELS,
  DEFAULT_NOTIFICATION_MATRIX,
  fetchUserPreferences,
  normalizeDashboardSectionOrder,
  NOTIFICATION_EVENT_KEYS,
  readLocalDashboardConfig,
  saveUserPreferences,
  sendTestNotificationEmail,
  triggerOldNewsCleanup,
  writeLocalDashboardConfig,
  type DashboardHeroCategory,
  type NotificationEventKey,
  type NotificationMatrixDto,
  type StorageStatsDto,
  type UserPreferencesDto,
} from "../../lib/api";
import {
  SEASONAL_EFFECT_CATALOG,
  isSeasonalEffectInDateWindow,
  readSeasonalEffectsConfig,
  triggerSeasonalPreview,
  writeSeasonalEffectsConfig,
  type SeasonalEffectId,
  type SeasonalEffectsConfig,
} from "../../lib/seasonalEffects";
import {
  CANDLE_RETENTION_CHOICES,
  DASHBOARD_SECTION_LABELS,
  EXCHANGE_DEFAULTS,
  MARKET_DEFAULTS,
  NEWS_RETENTION_CHOICES,
  PROXIMITY_DEFAULTS,
  RR_DEFAULTS,
  SETTINGS_SECTIONS,
  SectionIcon,
  TIMEFRAME_DEFAULTS,
  TIMEZONE_OPTIONS,
  ToggleRow,
  type SettingsSectionId,
} from "./components/SettingsShared";

const SecurityTab = lazy(() =>
  import("./tabs/SecurityTab").then((m) => ({ default: m.SecurityTab }))
);

export function SettingsPage() {
  const { user, accessToken, setUserProfile } = useAuth();
  const { theme, setTheme } = useTheme();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialSectionParam = searchParams.get("section") as SettingsSectionId | null;
  const [activeSection, setActiveSection] = useState<SettingsSectionId>(
    initialSectionParam &&
      SETTINGS_SECTIONS.some((s) => s.id === initialSectionParam)
      ? initialSectionParam
      : "security"
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [timezoneMenuOpen, setTimezoneMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const timezoneMenuRef = useRef<HTMLDivElement | null>(null);

  // Sync deep-link ?section=<id> (e.g. clicking Settings gear from Notification Center while already on /settings)
  useEffect(() => {
    const param = searchParams.get("section") as SettingsSectionId | null;
    if (param && SETTINGS_SECTIONS.some((s) => s.id === param)) {
      setActiveSection(param);
    }
  }, [searchParams]);

  const selectSection = useCallback(
    (id: SettingsSectionId) => {
      setActiveSection(id);
      setStatusMessage(null);
      setError(null);
      setMobileMenuOpen(false);
      setTimezoneMenuOpen(false);
      setSearchParams({ section: id }, { replace: true });
    },
    [setSearchParams]
  );

  useEffect(() => {
    function handleOutsideClick(e: MouseEvent) {
      const target = e.target as Node;
      if (
        mobileMenuOpen &&
        mobileMenuRef.current &&
        !mobileMenuRef.current.contains(target)
      ) {
        setMobileMenuOpen(false);
      }
      if (
        timezoneMenuOpen &&
        timezoneMenuRef.current &&
        !timezoneMenuRef.current.contains(target)
      ) {
        setTimezoneMenuOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setMobileMenuOpen(false);
        setTimezoneMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [mobileMenuOpen, timezoneMenuOpen]);

  const activeSectionMeta =
    SETTINGS_SECTIONS.find((s) => s.id === activeSection) ?? SETTINGS_SECTIONS[0];
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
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
  const [seasonalConfig, setSeasonalConfig] = useState<SeasonalEffectsConfig>(
    () => readSeasonalEffectsConfig()
  );
  const [previewingEffect, setPreviewingEffect] =
    useState<SeasonalEffectId | null>(null);

  const updateSeasonal = useCallback(
    (updater: (prev: SeasonalEffectsConfig) => SeasonalEffectsConfig) => {
      setSeasonalConfig((prev) => {
        const next = updater(prev);
        writeSeasonalEffectsConfig(next);
        return next;
      });
    },
    []
  );

  const handlePreviewSeasonal = useCallback((effectId: SeasonalEffectId) => {
    setPreviewingEffect(effectId);
    triggerSeasonalPreview(effectId, 8000);
    window.setTimeout(() => {
      setPreviewingEffect((curr) => (curr === effectId ? null : curr));
    }, 8000);
  }, []);

  // Feedback banners & dirty-state tracking
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedPrefsSnapshot, setSavedPrefsSnapshot] = useState<string | null>(
    null
  );

  const availableModels =
    user?.available_models && user.available_models.length > 0
      ? user.available_models
      : DEFAULT_AI_MODELS;
  const selectedModelName =
    availableModels.find((m) => m.id === prefs.preferred_ai_model)?.name ??
    prefs.preferred_ai_model;
  const activeMfaCount = user?.mfa_methods?.length
    ? user.mfa_methods.length
    : user?.two_factor_enabled
      ? 1
      : 0;
  const hasUnsavedChanges =
    savedPrefsSnapshot !== null &&
    JSON.stringify(prefs) !== savedPrefsSnapshot;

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
      const merged = { ...res.preferences, dashboard_config: effectiveDash };
      setPrefs(merged);
      setSavedPrefsSnapshot(JSON.stringify(merged));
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
      setSavedPrefsSnapshot(JSON.stringify(nextPrefs));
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

  const riskPerTradeUsd =
    (prefs.risk_account_balance * prefs.risk_per_trade_percent) / 100;
  const dailyLossCapUsd =
    (prefs.risk_account_balance * prefs.daily_loss_limit_percent) / 100;

  return (
    <AppShell title="Settings" fullWidth>
      <div className="flex min-h-[calc(100dvh-4.5rem)] w-full flex-col gap-3">
        {/* Global Feedback Banners */}
        {statusMessage && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-700 sm:items-center dark:text-emerald-300">
            <span className="min-w-0 break-words">{statusMessage}</span>
            <button
              type="button"
              onClick={() => setStatusMessage(null)}
              className="shrink-0 text-emerald-600 hover:underline dark:text-emerald-300"
            >
              Dismiss
            </button>
          </div>
        )}
        {error && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-600 sm:items-center dark:text-rose-300">
            <span className="min-w-0 break-words">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="shrink-0 text-rose-600 hover:underline dark:text-rose-300"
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

        {/* Unified Workspace Settings Shell (no overflow-hidden so dropdowns never clip) */}
        <div className="flex flex-1 flex-col rounded-2xl border border-subtle bg-surface/95 shadow-[0_1px_3px_rgba(15,23,42,0.05)] dark:shadow-none">
          {/* Top Header Bar */}
          <header className="rounded-t-2xl border-b border-subtle bg-surface px-4 py-4 sm:px-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">
                  Workspace &amp; Account Settings
                </h1>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  All preferences sync automatically to your cloud profile.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
                    activeMfaCount > 0
                      ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                  }`}
                >
                  MFA:{" "}
                  {activeMfaCount > 0
                    ? `${activeMfaCount} Active`
                    : "Off"}
                </span>
                <span className="inline-flex max-w-full items-center truncate rounded-full border border-subtle bg-surface-muted/60 px-3 py-1 font-medium text-ink-secondary">
                  <span className="truncate">
                    Model:{" "}
                    <span className="font-semibold text-ink">
                      {selectedModelName}
                    </span>
                  </span>
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-semibold ${
                    saving || hasUnsavedChanges
                      ? "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                      : "border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      saving
                        ? "animate-pulse bg-amber-500"
                        : hasUnsavedChanges
                          ? "bg-amber-500"
                          : "bg-emerald-500 dark:bg-emerald-400"
                    }`}
                  />
                  {saving
                    ? "Saving..."
                    : hasUnsavedChanges
                      ? "Unsaved changes"
                      : "Saved"}
                </span>
              </div>
            </div>
          </header>

          {/* Mobile Custom Section Dropdown Selector */}
          <div
            ref={mobileMenuRef}
            className="relative border-b border-subtle bg-rail/30 p-3 lg:hidden"
          >
            <button
              type="button"
              aria-expanded={mobileMenuOpen}
              aria-haspopup="listbox"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className={`flex w-full items-center justify-between gap-3 rounded-xl border bg-surface px-3.5 py-2.5 text-left shadow-sm transition ${
                mobileMenuOpen
                  ? "border-brand ring-1 ring-brand/40"
                  : "border-subtle hover:border-brand/40"
              }`}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand/15 text-brand-text">
                  <SectionIcon id={activeSectionMeta.id} />
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold text-ink">
                    {activeSectionMeta.label}
                  </p>
                  <p className="truncate text-[11px] text-ink-secondary">
                    {activeSectionMeta.description}
                  </p>
                </div>
              </div>
              <svg
                className={`h-4 w-4 shrink-0 text-ink-muted transition-transform ${
                  mobileMenuOpen ? "rotate-180 text-brand-text" : ""
                }`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>

            {mobileMenuOpen && (
              <div
                role="listbox"
                aria-label="Settings sections"
                className="absolute inset-x-3 top-full z-40 mt-1 overflow-hidden rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl"
              >
                {SETTINGS_SECTIONS.map((sec) => {
                  const active = activeSection === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => selectSection(sec.id)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left transition ${
                        active
                          ? "bg-gradient-to-r from-amber-500/15 to-transparent text-brand-text ring-1 ring-amber-500/35"
                          : "text-ink-secondary hover:bg-surface-muted/60 hover:text-ink"
                      }`}
                    >
                      <span className="shrink-0">
                        <SectionIcon id={sec.id} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-bold text-ink">
                          {sec.label}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-ink-secondary">
                          {sec.description}
                        </span>
                      </span>
                      {active && (
                        <span className="h-2 w-2 shrink-0 rounded-full bg-brand" />
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Seamless 2-Column Layout: Left Sidebar Rail + Fluid Right Panel */}
          <div className="grid flex-1 grid-cols-1 lg:grid-cols-[252px_minmax(0,1fr)]">
            {/* Desktop Left Rail */}
            <aside className="hidden rounded-bl-2xl border-r border-subtle bg-rail/40 lg:block">
              <nav className="sticky top-16 space-y-1 p-3">
                {SETTINGS_SECTIONS.map((sec) => {
                  const active = activeSection === sec.id;
                  return (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => selectSection(sec.id)}
                      className={`group flex w-full items-start gap-3 rounded-xl border-l-2 px-3 py-2.5 text-left transition ${
                        active
                          ? "border-amber-400 bg-gradient-to-r from-amber-500/15 via-amber-500/[0.06] to-transparent text-brand-text"
                          : "border-transparent text-ink-secondary hover:bg-surface-muted/50 hover:text-ink"
                      }`}
                    >
                      <span
                        className={`mt-0.5 shrink-0 ${
                          active
                            ? "text-brand-text"
                            : "text-ink-muted group-hover:text-ink-secondary"
                        }`}
                      >
                        <SectionIcon id={sec.id} />
                      </span>
                      <span className="min-w-0">
                        <span
                          className={`block text-xs font-bold ${
                            active ? "text-brand-text" : "text-ink"
                          }`}
                        >
                          {sec.label}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-ink-muted">
                          {sec.description}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </nav>
            </aside>

            {/* Right Main Settings Content */}
            <div className="flex min-w-0 flex-1 flex-col rounded-b-2xl bg-surface p-4 sm:p-6 lg:rounded-bl-none lg:p-7">
              {prefsLoading ? (
                <div className="space-y-3">
                  <div className="screener-shimmer h-5 w-48 rounded" />
                  <div className="screener-shimmer h-20 w-full rounded-xl" />
                  <div className="screener-shimmer h-20 w-full rounded-xl" />
                </div>
              ) : (
                <>
                {/* 7. STORAGE & DATA */}
                {activeSection === "data" && (
                  <section className="flex flex-1 flex-col justify-between gap-6">
                    <div className="space-y-5">
                    <div>
                      <h2 className="text-base font-bold text-ink sm:text-lg">
                        Storage &amp; Data
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Automatically remove unused old news archive, stale
                        candle cache, and expired verification/session records.
                        Active predictions and Watcher data are never
                        affected.
                      </p>
                    </div>

                    {/* Live Storage KPI Strip */}
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3">
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3 sm:p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Archived News Articles
                        </p>
                        <p className="mt-1 font-mono text-xl font-bold text-ink sm:text-2xl">
                          {storage?.stored_news_count ?? 0}
                        </p>
                        <p className="mt-0.5 text-[11px] text-ink-muted">
                          Currently stored
                        </p>
                      </div>
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3 sm:p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Older Than {prefs.news_retention_days} Days
                        </p>
                        <p
                          className={`mt-1 font-mono text-xl font-bold sm:text-2xl ${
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
                      <div className="col-span-2 rounded-xl border border-subtle bg-surface-muted/30 p-3 sm:col-span-1 sm:p-3.5">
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
                        Vector Engine predictions, Watcher outcomes, confidence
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
                              className={`rounded-xl border p-3 text-left transition sm:p-3.5 ${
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
                      <div className="mt-2 grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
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
                            className={`rounded-lg border px-3 py-1.5 text-center text-xs font-semibold transition ${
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
                    </div>

                    {/* Action Row */}
                    <div className="flex flex-col gap-2.5 border-t border-subtle pt-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
                      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                        <button
                          type="button"
                          disabled={cleaningNews}
                          onClick={() => void handlePurgeOldNews()}
                          className="w-full rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-500/20 disabled:opacity-60 sm:w-auto dark:text-rose-400"
                        >
                          {cleaningNews
                            ? "Cleaning Unused Data..."
                            : `Clean Unused Data (${prefs.news_retention_days}d+)`}
                        </button>
                        <button
                          type="button"
                          disabled={clearingCache}
                          onClick={() => void handleClearBrowserChartCache()}
                          className="w-full rounded-lg border border-subtle bg-surface-muted/60 px-3.5 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink disabled:opacity-60 sm:w-auto"
                        >
                          {clearingCache
                            ? "Clearing..."
                            : "Clear Browser Chart Cache"}
                        </button>
                      </div>
                      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                        <button
                          type="button"
                          disabled={saving || !hasUnsavedChanges}
                          onClick={() => void loadPreferences()}
                          className="w-full rounded-lg border border-subtle bg-surface-muted/40 px-4 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink disabled:opacity-50 sm:w-auto"
                        >
                          Cancel
                        </button>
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
                          className="cm-gold-btn w-full rounded-lg px-5 py-2 text-xs font-bold disabled:opacity-60 sm:w-auto"
                        >
                          {saving ? "Saving..." : "Save Storage Settings"}
                        </button>
                      </div>
                    </div>
                  </section>
                )}

                {/* 6. DASHBOARD LAYOUT */}
                {activeSection === "dashboard" && (
                  <section className="flex flex-1 flex-col justify-between gap-6">
                    <div className="space-y-5">
                    <div>
                      <h2 className="text-base font-bold text-ink sm:text-lg">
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
                      <div className="mt-2 grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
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
                            className={`rounded-lg border px-3.5 py-1.5 text-center text-xs font-semibold transition ${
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
                      <div className="mt-2 grid grid-cols-4 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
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
                            className={`rounded-lg border px-3 py-1.5 text-center font-mono text-xs font-semibold transition ${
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
                              className="flex items-center justify-between gap-2.5 rounded-xl border border-subtle bg-surface-muted/25 px-2.5 py-2 sm:gap-3 sm:px-3.5 sm:py-2.5"
                            >
                              <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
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
                                  className="inline-flex min-h-[30px] min-w-[30px] items-center justify-center rounded-md border border-subtle bg-surface px-2 py-1 text-xs font-bold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-35"
                                >
                                  ↑
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === arr.length - 1}
                                  onClick={() => move(1)}
                                  aria-label={`Move ${meta.title} down`}
                                  className="inline-flex min-h-[30px] min-w-[30px] items-center justify-center rounded-md border border-subtle bg-surface px-2 py-1 text-xs font-bold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-35"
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
                    </div>

                    <div className="flex flex-col-reverse gap-2.5 border-t border-subtle pt-5 sm:flex-row sm:items-center sm:justify-end">
                      <button
                        type="button"
                        disabled={saving || !hasUnsavedChanges}
                        onClick={() => void loadPreferences()}
                        className="w-full rounded-lg border border-subtle bg-surface-muted/40 px-4 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink disabled:opacity-50 sm:w-auto"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handleSavePreferences(
                            { dashboard_config: prefs.dashboard_config },
                            "Dashboard layout preferences saved."
                          )
                        }
                        className="cm-gold-btn w-full rounded-lg px-5 py-2 text-xs font-bold disabled:opacity-60 sm:w-auto"
                      >
                        {saving ? "Saving..." : "Save Dashboard Layout"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 2. AI & ANALYSIS ENGINE */}
                {activeSection === "ai" && (
                  <section className="flex flex-1 flex-col justify-between gap-6">
                    <div className="space-y-6">
                    <div>
                      <h2 className="text-base font-bold text-ink sm:text-lg">
                        AI &amp; Market Analysis Defaults
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Choose your default Gemini model, market category,
                        crypto exchange, and analysis timeframe. (Minimum
                        Risk/Reward lives under Risk Management.)
                      </p>
                    </div>

                    {/* Gemini Model Picker */}
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        Preferred Gemini Model
                      </p>
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                              className={`rounded-xl border p-3.5 text-left transition sm:p-4 ${
                                isSelected
                                  ? "border-amber-500/70 bg-gradient-to-r from-amber-500/[0.14] via-amber-500/[0.07] to-surface-muted/30 shadow-[0_0_0_1px_rgba(245,158,11,0.22)]"
                                  : "border-subtle bg-surface-muted/30 hover:border-brand/40 hover:bg-surface-muted/45"
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-2 text-xs font-bold text-ink sm:text-[13px]">
                                  {isSelected && (
                                    <svg
                                      width="15"
                                      height="15"
                                      viewBox="0 0 24 24"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2.4"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      className="shrink-0 text-amber-500 dark:text-amber-400"
                                    >
                                      <circle cx="12" cy="12" r="9" />
                                      <path d="m8.5 12 2.4 2.4 4.6-4.8" />
                                    </svg>
                                  )}
                                  <span>{model.name}</span>
                                </span>
                                <span className="rounded-full border border-subtle bg-surface-muted/70 px-2.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
                                  {model.tier}
                                </span>
                              </div>
                              <p className="mt-2 text-[11px] leading-relaxed text-ink-secondary">
                                {model.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Default Timeframe */}
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        Default Timeframe
                      </p>
                      <div className="mt-2.5 grid grid-cols-5 gap-2 sm:flex sm:flex-wrap">
                        {TIMEFRAME_DEFAULTS.map((tf) => {
                          const active = prefs.default_timeframe === tf;
                          return (
                            <button
                              key={tf}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({
                                  ...p,
                                  default_timeframe: tf,
                                }))
                              }
                              className={`inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                                active
                                  ? "border-amber-500/70 bg-amber-500/[0.14] text-brand-text shadow-[0_0_0_1px_rgba(245,158,11,0.18)]"
                                  : "border-subtle bg-surface-muted/30 text-ink-secondary hover:border-brand/40 hover:text-ink"
                              }`}
                            >
                              {active && (
                                <span className="h-2 w-2 rounded-full bg-amber-400" />
                              )}
                              <span>{tf}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Default Market & Crypto Exchange */}
                    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          Default Market
                        </p>
                        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                          {MARKET_DEFAULTS.map((m) => {
                            const active = prefs.default_market === m.value;
                            return (
                              <button
                                key={m.value}
                                type="button"
                                onClick={() =>
                                  setPrefs((p) => ({
                                    ...p,
                                    default_market: m.value,
                                  }))
                                }
                                className={`rounded-full border px-3 py-1.5 text-center text-xs font-semibold transition ${
                                  active
                                    ? "border-amber-500/70 bg-amber-500/[0.14] text-brand-text shadow-[0_0_0_1px_rgba(245,158,11,0.18)]"
                                    : "border-subtle bg-surface-muted/30 text-ink-secondary hover:border-brand/40 hover:text-ink"
                                }`}
                              >
                                {m.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          Default Crypto Exchange
                        </p>
                        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                          {EXCHANGE_DEFAULTS.map((ex) => {
                            const active = prefs.default_exchange === ex.value;
                            return (
                              <button
                                key={ex.value}
                                type="button"
                                onClick={() =>
                                  setPrefs((p) => ({
                                    ...p,
                                    default_exchange: ex.value,
                                  }))
                                }
                                className={`rounded-full border px-3 py-1.5 text-center text-xs font-semibold transition ${
                                  active
                                    ? "border-amber-500/70 bg-amber-500/[0.14] text-brand-text shadow-[0_0_0_1px_rgba(245,158,11,0.18)]"
                                    : "border-subtle bg-surface-muted/30 text-ink-secondary hover:border-brand/40 hover:text-ink"
                                }`}
                              >
                                {ex.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    </div>

                    <div className="flex flex-col-reverse gap-2.5 border-t border-subtle pt-5 sm:flex-row sm:items-center sm:justify-end">
                      <button
                        type="button"
                        disabled={saving || !hasUnsavedChanges}
                        onClick={() => void loadPreferences()}
                        className="w-full rounded-lg border border-subtle bg-surface-muted/40 px-4 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink disabled:opacity-50 sm:w-auto"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() =>
                          void handleSavePreferences(
                            {
                              preferred_ai_model: prefs.preferred_ai_model,
                              default_market: prefs.default_market,
                              default_exchange: prefs.default_exchange,
                              default_timeframe: prefs.default_timeframe,
                            },
                            `AI & analysis defaults saved (${selectedModelName} · ${prefs.default_timeframe}).`
                          )
                        }
                        className="cm-gold-btn w-full rounded-lg px-5 py-2 text-xs font-bold disabled:opacity-60 sm:w-auto"
                      >
                        {saving ? "Saving..." : "Save AI & Analysis Settings"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 3. RISK MANAGEMENT */}
                {activeSection === "risk" && (
                  <section className="flex flex-1 flex-col justify-between gap-6">
                    <div className="space-y-6">
                    <div>
                      <h2 className="text-base font-bold text-ink sm:text-lg">
                        Position Sizing &amp; Risk Controls
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Pre-fill your account equity, per-trade risk budget,
                        daily loss guard, and minimum Risk/Reward threshold used
                        across CandleMind.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
                      <label className="col-span-2 block sm:col-span-1">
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

                    {/* Minimum Risk / Reward Threshold (moved from AI & Analysis) */}
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        Minimum Risk / Reward Threshold
                      </p>
                      <p className="mt-0.5 text-xs text-ink-secondary">
                        Filter out AI trade ideas and screener setups below this
                        reward-to-risk ratio.
                      </p>
                      <div className="mt-2.5 grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
                        {RR_DEFAULTS.map((rr) => {
                          const active = prefs.default_min_rr === rr;
                          return (
                            <button
                              key={rr}
                              type="button"
                              onClick={() =>
                                setPrefs((p) => ({ ...p, default_min_rr: rr }))
                              }
                              className={`inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-1.5 font-mono text-xs font-semibold transition ${
                                active
                                  ? "border-amber-500/70 bg-amber-500/[0.14] text-brand-text shadow-[0_0_0_1px_rgba(245,158,11,0.18)]"
                                  : "border-subtle bg-surface-muted/30 text-ink-secondary hover:border-brand/40 hover:text-ink"
                              }`}
                            >
                              <span
                                className={`h-2.5 w-2.5 rounded-full border ${
                                  active
                                    ? "border-amber-400 bg-amber-400/30 ring-1 ring-inset ring-amber-400"
                                    : "border-ink-muted/60"
                                }`}
                              />
                              <span>{rr}:1</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Live Risk Preview */}
                    <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3 sm:p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Max Risk Per Trade
                        </p>
                        <p className="mt-1 font-mono text-lg font-bold text-amber-500 sm:text-xl">
                          $
                          {riskPerTradeUsd.toLocaleString(undefined, {
                            maximumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3 sm:p-3.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                          Daily Stop-Trading Limit
                        </p>
                        <p className="mt-1 font-mono text-lg font-bold text-rose-500 sm:text-xl">
                          $
                          {dailyLossCapUsd.toLocaleString(undefined, {
                            maximumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                    </div>
                    </div>

                    <div className="flex flex-col-reverse gap-2.5 border-t border-subtle pt-5 sm:flex-row sm:items-center sm:justify-end">
                      <button
                        type="button"
                        disabled={saving || !hasUnsavedChanges}
                        onClick={() => void loadPreferences()}
                        className="w-full rounded-lg border border-subtle bg-surface-muted/40 px-4 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink disabled:opacity-50 sm:w-auto"
                      >
                        Cancel
                      </button>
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
                              default_min_rr: prefs.default_min_rr,
                            },
                            `Risk management defaults saved (${prefs.default_min_rr}:1 min R:R).`
                          )
                        }
                        className="cm-gold-btn w-full rounded-lg px-5 py-2 text-xs font-bold disabled:opacity-60 sm:w-auto"
                      >
                        {saving ? "Saving..." : "Save Risk Defaults"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 5. CHART & APPEARANCE */}
                {activeSection === "chart" && (
                  <section className="flex flex-1 flex-col justify-between gap-6">
                    <div className="space-y-6">
                    <div>
                      <h2 className="text-base font-bold text-ink sm:text-lg">
                        Chart &amp; Appearance
                      </h2>
                      <p className="mt-1 text-xs text-ink-secondary">
                        Personalize your workspace theme, ambient holiday
                        effects, chart timezone, and AI overlay behavior.
                      </p>
                    </div>

                    {/* Sub-section 1: Workspace Appearance */}
                    <div className="space-y-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        Workspace Appearance
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                        {(["dark", "light"] as const).map((t) => (
                          <button
                            key={t}
                            type="button"
                            onClick={() => {
                              setTheme(t);
                              setPrefs((p) => ({ ...p, theme: t }));
                            }}
                            className={`rounded-xl border px-4 py-2 text-center text-xs font-semibold capitalize transition ${
                              theme === t
                                ? "border-amber-500/70 bg-amber-500/[0.14] text-brand-text shadow-[0_0_0_1px_rgba(245,158,11,0.18)]"
                                : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                            }`}
                          >
                            {t} Mode
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Sub-section 2: Trading Chart Defaults */}
                    <div className="space-y-4 border-t border-subtle pt-5">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                        Trading Chart Defaults
                      </p>

                    {/* Timezone Custom Dropdown */}
                    <div ref={timezoneMenuRef} className="relative sm:max-w-xs">
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Chart Timezone
                      </p>
                      <button
                        type="button"
                        aria-expanded={timezoneMenuOpen}
                        aria-haspopup="listbox"
                        onClick={() => setTimezoneMenuOpen((prev) => !prev)}
                        className={`mt-2 flex w-full items-center justify-between gap-2 rounded-xl border bg-surface-muted/40 px-3 py-2 text-left text-xs font-medium text-ink transition ${
                          timezoneMenuOpen
                            ? "border-brand ring-1 ring-brand/40"
                            : "border-subtle hover:border-brand/40"
                        }`}
                      >
                        <span className="truncate">
                          {TIMEZONE_OPTIONS.find((o) => o.value === prefs.timezone)
                            ?.label ?? prefs.timezone}
                        </span>
                        <svg
                          className={`h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform ${
                            timezoneMenuOpen ? "rotate-180 text-brand-text" : ""
                          }`}
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </button>

                      {timezoneMenuOpen && (
                        <div
                          role="listbox"
                          aria-label="Chart timezone"
                          className="absolute inset-x-0 top-full z-40 mt-1.5 max-h-60 overflow-y-auto rounded-xl border border-subtle bg-surface p-1 shadow-xl"
                        >
                          {TIMEZONE_OPTIONS.map((opt) => {
                            const selected = prefs.timezone === opt.value;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                role="option"
                                aria-selected={selected}
                                onClick={() => {
                                  setPrefs((p) => ({
                                    ...p,
                                    timezone: opt.value,
                                  }));
                                  setTimezoneMenuOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium transition ${
                                  selected
                                    ? "bg-brand/15 text-brand-text"
                                    : "text-ink-secondary hover:bg-surface-muted/60 hover:text-ink"
                                }`}
                              >
                                <span className="truncate">{opt.label}</span>
                                {selected && (
                                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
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
                        title="Show GreenLight Checklist"
                        description="Display the interactive Retest, Confirmation Close, and Volume checklist directly on the chart overlay."
                        checked={prefs.show_entry_checklist}
                        onChange={(v) =>
                          setPrefs((p) => ({ ...p, show_entry_checklist: v }))
                        }
                      />
                    </div>

                    </div>

                    {/* Sub-section 3: Seasonal & Holiday Ambient Animations */}
                    <div className="space-y-4 border-t border-subtle pt-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-ink">
                              Seasonal &amp; Holiday Animations
                            </h3>
                            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                              Applies instantly
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-ink-secondary">
                            Automatically play subtle ambient animations during
                            special dates (such as Christmas snowfall or New
                            Year sparkles).
                          </p>
                        </div>
                        <div className="grid w-full grid-cols-2 rounded-lg border border-subtle bg-surface-muted/60 p-0.5 text-[11px] font-semibold sm:inline-flex sm:w-auto">
                          {(["subtle", "festive"] as const).map((level) => (
                            <button
                              key={level}
                              type="button"
                              onClick={() =>
                                updateSeasonal((prev) => ({
                                  ...prev,
                                  intensity: level,
                                }))
                              }
                              className={`rounded-md px-2.5 py-1 capitalize transition ${
                                seasonalConfig.intensity === level
                                  ? "bg-brand text-brand-fg shadow-sm"
                                  : "text-ink-secondary hover:text-ink"
                              }`}
                            >
                              {level}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                        <ToggleRow
                          title="Enable Seasonal Animations"
                          description="Master switch to turn all scheduled holiday animations on or off."
                          checked={seasonalConfig.enabled}
                          onChange={(v) =>
                            updateSeasonal((prev) => ({ ...prev, enabled: v }))
                          }
                        />
                        <ToggleRow
                          title="Pause on Live Trading Chart"
                          description="Keep candlestick charts distraction-free while showing animations on other pages."
                          checked={seasonalConfig.pauseOnChart}
                          onChange={(v) =>
                            updateSeasonal((prev) => ({
                              ...prev,
                              pauseOnChart: v,
                            }))
                          }
                        />
                      </div>

                      <div className="space-y-2">
                        <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                          Individual Holiday Animations
                        </p>
                        <div className="divide-y divide-subtle/70 overflow-hidden rounded-xl border border-subtle bg-surface-muted/25">
                          {SEASONAL_EFFECT_CATALOG.map((item) => {
                            const isActiveToday = isSeasonalEffectInDateWindow(
                              item.id
                            );
                            const isOn = seasonalConfig.effects[item.id];
                            const isPreviewing = previewingEffect === item.id;

                            const iconSvg =
                              item.id === "christmas_snow" ? (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-sky-400">
                                  <line x1="2" y1="12" x2="22" y2="12" />
                                  <line x1="12" y1="2" x2="12" y2="22" />
                                  <path d="m20 16-4-4 4-4" />
                                  <path d="m4 8 4 4-4 4" />
                                  <path d="m16 4-4 4-4-4" />
                                  <path d="m8 20 4-4 4 4" />
                                </svg>
                              ) : item.id === "new_year_fireworks" ? (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-amber-400">
                                  <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
                                </svg>
                              ) : item.id === "spring_blossom" ? (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-rose-400">
                                  <circle cx="12" cy="12" r="3" />
                                  <path d="M12 2a4 4 0 0 1 0 8 4 4 0 0 1 0-8Z" />
                                  <path d="M12 14a4 4 0 0 1 0 8 4 4 0 0 1 0-8Z" />
                                  <path d="M2 12a4 4 0 0 1 8 0 4 4 0 0 1-8 0Z" />
                                  <path d="M14 12a4 4 0 0 1 8 0 4 4 0 0 1-8 0Z" />
                                </svg>
                              ) : item.id === "vesak_lanterns" ? (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-yellow-400">
                                  <circle cx="12" cy="12" r="4" />
                                  <path d="M12 2v2" />
                                  <path d="M12 20v2" />
                                  <path d="m4.93 4.93 1.41 1.41" />
                                  <path d="m17.66 17.66 1.41 1.41" />
                                  <path d="M2 12h2" />
                                  <path d="M20 12h2" />
                                  <path d="m6.34 17.66-1.41 1.41" />
                                  <path d="m19.07 4.93-1.41 1.41" />
                                </svg>
                              ) : (
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-orange-400">
                                  <path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z" />
                                  <path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12" />
                                </svg>
                              );

                            return (
                              <div
                                key={item.id}
                                className="flex flex-col gap-2.5 px-3 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-3.5"
                              >
                                <div className="flex min-w-0 items-start gap-3">
                                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-subtle bg-surface">
                                    {iconSvg}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <p className="text-xs font-semibold text-ink">
                                        {item.name}
                                      </p>
                                      <span className="rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-[10px] text-ink-muted">
                                        {item.dateLabel}
                                      </span>
                                      {isActiveToday && (
                                        <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-500">
                                          Active Today
                                        </span>
                                      )}
                                    </div>
                                    <p className="mt-0.5 text-[11px] text-ink-secondary">
                                      {item.description}
                                    </p>
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center justify-between gap-2.5 border-t border-subtle/50 pt-2 sm:justify-end sm:border-t-0 sm:pt-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handlePreviewSeasonal(item.id)
                                    }
                                    className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                                      isPreviewing
                                        ? "border-brand/60 bg-brand/15 text-brand-text"
                                        : "border-subtle bg-surface text-ink-secondary hover:border-brand/50 hover:text-ink"
                                    }`}
                                  >
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                      <polygon points="6 3 20 12 6 21 6 3" />
                                    </svg>
                                    {isPreviewing ? "Previewing..." : "Preview"}
                                  </button>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={isOn}
                                    aria-label={`Toggle ${item.name}`}
                                    disabled={!seasonalConfig.enabled}
                                    onClick={() =>
                                      updateSeasonal((prev) => ({
                                        ...prev,
                                        effects: {
                                          ...prev.effects,
                                          [item.id]: !prev.effects[item.id],
                                        },
                                      }))
                                    }
                                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition disabled:opacity-40 ${
                                      isOn && seasonalConfig.enabled
                                        ? "bg-brand"
                                        : "bg-surface-muted border border-subtle"
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition ${
                                        isOn && seasonalConfig.enabled
                                          ? "translate-x-4"
                                          : "translate-x-1"
                                      }`}
                                    />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                    </div>

                    <div className="flex flex-col-reverse gap-2.5 border-t border-subtle pt-5 sm:flex-row sm:items-center sm:justify-end">
                      <button
                        type="button"
                        disabled={saving || !hasUnsavedChanges}
                        onClick={() => void loadPreferences()}
                        className="w-full rounded-lg border border-subtle bg-surface-muted/40 px-4 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink disabled:opacity-50 sm:w-auto"
                      >
                        Cancel
                      </button>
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
                            "Chart & appearance settings saved."
                          )
                        }
                        className="cm-gold-btn w-full rounded-lg px-5 py-2 text-xs font-bold disabled:opacity-60 sm:w-auto"
                      >
                        {saving ? "Saving..." : "Save Chart & Appearance Settings"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 4. ALERTS & NOTIFICATIONS */}
                {activeSection === "alerts" && (
                  <section className="flex flex-1 flex-col justify-between gap-6">
                    <div className="space-y-6">
                      <div>
                        <h2 className="text-base font-bold text-ink sm:text-lg">
                          Alert &amp; Email Preferences
                        </h2>
                        <p className="mt-1 text-xs text-ink-secondary">
                          Choose In-App (web) and Email delivery separately for
                          each event across your workspace.
                        </p>
                      </div>

                      {(() => {
                        const matrix: NotificationMatrixDto = {
                          ...DEFAULT_NOTIFICATION_MATRIX,
                          ...(prefs.dashboard_config?.notification_matrix ?? {}),
                        };
                        const setMatrix = (next: NotificationMatrixDto) =>
                          setPrefs((p) => ({
                            ...p,
                            dashboard_config: {
                              ...p.dashboard_config,
                              notification_matrix: next,
                            },
                          }));
                        const eventMeta: Record<
                          NotificationEventKey,
                          { title: string; desc: string }
                        > = {
                          entry_confirmed: {
                            title: "Entry Confirmed",
                            desc: "When a pending setup triggers its live entry confirmation.",
                          },
                          tp1_hit: {
                            title: "TP1 Target Hit",
                            desc: "First take-profit reached (scale out / move SL to BE).",
                          },
                          tp2_hit: {
                            title: "TP2 Target Hit",
                            desc: "Final target achieved and trade completed.",
                          },
                          sl_hit: {
                            title: "Stop-Loss Hit",
                            desc: "Stop-loss triggered with post-outcome AI review.",
                          },
                          invalidated: {
                            title: "Setup Invalidated",
                            desc: "Invalidation breached or missed move before entry.",
                          },
                          expired: {
                            title: "Setup Expired",
                            desc: "Timeframe horizon elapsed without hitting TP or SL.",
                          },
                          stagnation_warning: {
                            title: "Stagnation Warning",
                            desc: "Active trade stalls sideways after 10+ candles.",
                          },
                        };

                        return (
                          <>
                            <div className="space-y-2.5 rounded-xl border border-subtle bg-surface-muted/30 p-4">
                              <label className="flex cursor-pointer items-center justify-between gap-3">
                                <span className="text-xs font-bold text-ink">
                                  Enable Email Notifications
                                </span>
                                <input
                                  type="checkbox"
                                  checked={prefs.email_alerts_enabled}
                                  onChange={(e) =>
                                    setPrefs((p) => ({
                                      ...p,
                                      email_alerts_enabled: e.target.checked,
                                    }))
                                  }
                                  className="h-4 w-4 rounded accent-amber-500"
                                />
                              </label>
                              <label className="flex cursor-pointer items-center justify-between gap-3">
                                <span className="text-xs text-ink-secondary">
                                  Email only for Real-Money trades
                                </span>
                                <input
                                  type="checkbox"
                                  checked={matrix.real_money_email_only}
                                  disabled={!prefs.email_alerts_enabled}
                                  onChange={(e) =>
                                    setMatrix({
                                      ...matrix,
                                      real_money_email_only: e.target.checked,
                                    })
                                  }
                                  className="h-4 w-4 rounded accent-amber-500 disabled:opacity-40"
                                />
                              </label>
                            </div>

                            <div className="space-y-2">
                              <div className="grid grid-cols-[minmax(0,1fr)_64px_64px] items-center px-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                <span>Event</span>
                                <span className="text-center">In-App</span>
                                <span className="text-center">Email</span>
                              </div>
                              {NOTIFICATION_EVENT_KEYS.map((key) => {
                                const meta = eventMeta[key];
                                const row = matrix[key] ?? {
                                  in_app: true,
                                  email: false,
                                };
                                return (
                                  <div
                                    key={key}
                                    className="grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-2 rounded-xl border border-subtle bg-surface-muted/25 px-3.5 py-2.5"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-bold text-ink">
                                        {meta.title}
                                      </p>
                                      <p className="mt-0.5 text-[11px] text-ink-muted">
                                        {meta.desc}
                                      </p>
                                    </div>
                                    <div className="flex justify-center">
                                      <input
                                        type="checkbox"
                                        checked={row.in_app}
                                        onChange={() =>
                                          setMatrix({
                                            ...matrix,
                                            [key]: {
                                              ...row,
                                              in_app: !row.in_app,
                                            },
                                          })
                                        }
                                        aria-label={`${meta.title} in-app`}
                                        className="h-4 w-4 rounded accent-emerald-500"
                                      />
                                    </div>
                                    <div className="flex justify-center">
                                      <input
                                        type="checkbox"
                                        checked={row.email}
                                        disabled={!prefs.email_alerts_enabled}
                                        onChange={() =>
                                          setMatrix({
                                            ...matrix,
                                            [key]: {
                                              ...row,
                                              email: !row.email,
                                            },
                                          })
                                        }
                                        aria-label={`${meta.title} email`}
                                        className="h-4 w-4 rounded accent-amber-500 disabled:opacity-40"
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </>
                        );
                      })()}

                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                          Default Alert Proximity Threshold
                        </p>
                        <div className="mt-2.5 grid grid-cols-4 gap-2 sm:flex sm:flex-wrap">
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
                              className={`rounded-full border px-3 py-1.5 text-center font-mono text-xs font-semibold transition ${
                                prefs.alert_default_proximity_pct === pct
                                  ? "border-amber-500/70 bg-amber-500/[0.14] text-brand-text"
                                  : "border-subtle bg-surface-muted/30 text-ink-secondary hover:text-ink"
                              }`}
                            >
                              ±{pct}%
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col-reverse gap-2.5 border-t border-subtle pt-5 sm:flex-row sm:items-center sm:justify-between">
                      <button
                        type="button"
                        disabled={sendingTestEmail || !accessToken}
                        onClick={async () => {
                          if (!accessToken) return;
                          setSendingTestEmail(true);
                          setError(null);
                          setStatusMessage(null);
                          try {
                            const res = await sendTestNotificationEmail(accessToken);
                            if (!res.delivered) {
                              setError(
                                res.error || "Unable to deliver test email right now."
                              );
                            } else {
                              setStatusMessage(
                                res.mode === "brevo"
                                  ? `Test email sent to ${res.email}.`
                                  : `Test email logged for ${res.email} (dev mode).`
                              );
                            }
                          } catch (err) {
                            setError(
                              err instanceof ApiError
                                ? err.message
                                : "Could not send test email."
                            );
                          } finally {
                            setSendingTestEmail(false);
                          }
                        }}
                        className="w-full rounded-lg border border-subtle bg-surface-muted/40 px-4 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-60 sm:w-auto"
                      >
                        {sendingTestEmail ? "Sending..." : "Send Test Email"}
                      </button>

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
                              dashboard_config: {
                                ...prefs.dashboard_config,
                                notification_matrix: {
                                  ...DEFAULT_NOTIFICATION_MATRIX,
                                  ...(prefs.dashboard_config
                                    ?.notification_matrix ?? {}),
                                },
                              },
                            },
                            "Alert & notification settings saved."
                          )
                        }
                        className="cm-gold-btn w-full rounded-lg px-5 py-2 text-xs font-bold disabled:opacity-60 sm:w-auto"
                      >
                        {saving
                          ? "Saving..."
                          : "Save Alert & Notification Settings"}
                      </button>
                    </div>
                  </section>
                )}

                {/* 6. ACCOUNT & SECURITY (2FA) */}

                {activeSection === "security" && (
                  <Suspense
                    fallback={
                      <div className="space-y-3 rounded-2xl border border-subtle bg-surface p-6">
                        <div className="screener-shimmer h-5 w-48 rounded" />
                        <div className="screener-shimmer h-20 w-full rounded-xl" />
                      </div>
                    }
                  >
                    <SecurityTab
                      onStatus={setStatusMessage}
                      onError={setError}
                    />
                  </Suspense>
                )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
