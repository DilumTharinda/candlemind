import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

import { AppShell } from "../../components/AppShell";
import {
  BacktestLabSkeleton,
  TrackRecordSkeleton,
} from "../../components/LoadingSkeletons";
import { useAuth } from "../../context/AuthContext";
import {
  ApiError,
  checkAlerts,
  createAlert,
  deleteAlert,
  deleteUserPrediction,
  evaluatePredictions,
  fetchAlerts,
  fetchBacktestReport,
  fetchMarketCandles,
  fetchTrackRecord,
  fetchUserPreferences,
  requestPredictionReview,
  togglePredictionTracking,
  updatePredictionNotificationSettings,
  updateTradeJournal,
  type AlertCondition,
  type AlertDto,
  type BacktestReportDto,
  type MarketCategory,
  type PredictionNotificationSettingsDto,
  type TrackRecordEntryDto,
  type TrackRecordResponseDto,
} from "../../lib/api";
import { fmtPrice } from "../../lib/format";
import { ScreenerDropdown } from "../candle-radar/CandleRadarDropdown";
import { AnalysisDetailSubPage } from "./WatcherDetailSubPage";
import { AnalysisTrackCard } from "./WatcherCard";
import { NotificationPrefsDrawer } from "./WatcherNotificationDrawer";
import {
  RealMoneyPerformanceHero,
  type TrackPeriodKey,
} from "./RealMoneyPerformanceHero";
import {
  computeUnrealizedPnl,
  exportTrackRecordCsv,
  SOURCE_FILTERS,
  STATUS_TABS,
  TRADE_FILTERS,
} from "./WatcherHelpers";
import { TradeJournalModal, type JournalModalMode } from "./TradeJournalModal";

type PageTab = "record" | "backtest";

export function WatcherPage() {
  const { accessToken } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const selectedAnalysisId = searchParams.get("analysisId");

  const [activeTab, setActiveTab] = useState<PageTab>(() =>
    location.hash === "#backtest" ? "backtest" : "record"
  );

  useEffect(() => {
    if (location.hash === "#alerts") {
      setNotifDrawerOpen(true);
    } else if (location.hash === "#backtest") {
      setActiveTab("backtest");
    }
  }, [location.hash]);

  // Track Record state
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sourceFilter, setSourceFilter] = useState<string>("all");
  const [tradeFilter, setTradeFilter] = useState<string>("all");
  const [symbolFilter, setSymbolFilter] = useState("");
  const [period, setPeriod] = useState<TrackPeriodKey>("monthly");
  const [data, setData] = useState<TrackRecordResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [dailyLossLimitPct, setDailyLossLimitPct] = useState(3.0);

  // Live prices map for open real-money floating PnL
  const [livePrices, setLivePrices] = useState<Record<string, number>>({});

  // Journal Modal & Notification Drawer
  const [journalModal, setJournalModal] = useState<{
    open: boolean;
    mode: JournalModalMode;
    entry: TrackRecordEntryDto | null;
  }>({ open: false, mode: "enter", entry: null });
  const [journalSubmitting, setJournalSubmitting] = useState(false);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);

  // Alerts state (managed inside AnalysisDetailSubPage)
  const [alerts, setAlerts] = useState<AlertDto[]>([]);
  const [alertsChecking, setAlertsChecking] = useState(false);
  const [alertSubmitting, setAlertSubmitting] = useState(false);

  // Backtest Lab state
  const [btSymbol, setBtSymbol] = useState("BTC/USDT");
  const [btMarket, setBtMarket] = useState<MarketCategory>("spot");
  const [btTimeframe, setBtTimeframe] = useState("1h");
  const [btLoading, setBtLoading] = useState(false);
  const [btReport, setBtReport] = useState<BacktestReportDto | null>(null);
  const [btError, setBtError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTrackRecord(accessToken, {
        status: statusFilter,
        source_mode: sourceFilter !== "all" ? sourceFilter : undefined,
        symbol: symbolFilter.trim() || undefined,
        limit: 100,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to load track record right now."
      );
    } finally {
      setLoading(false);
    }
  }, [accessToken, statusFilter, sourceFilter, symbolFilter]);

  const loadAlerts = useCallback(async () => {
    if (!accessToken) return;
    try {
      const res = await fetchAlerts(accessToken);
      setAlerts(res.alerts);
    } catch {
      // non-fatal
    }
  }, [accessToken]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    void loadAlerts();
  }, [loadAlerts]);

  useEffect(() => {
    if (!accessToken) return;
    fetchUserPreferences(accessToken)
      .then(({ preferences }) => {
        if (preferences.daily_loss_limit_percent > 0) {
          setDailyLossLimitPct(preferences.daily_loss_limit_percent);
        }
      })
      .catch(() => {});
  }, [accessToken]);

  // Poll live prices for open real-money trades every 20s
  const openRealTrades = useMemo(
    () =>
      (data?.entries ?? []).filter(
        (e) =>
          e.trade_journal?.entered_real_money &&
          e.trade_journal.trade_state === "open"
      ),
    [data?.entries]
  );

  useEffect(() => {
    if (openRealTrades.length === 0) return;
    let cancelled = false;
    const uniquePairs = Array.from(
      new Map(
        openRealTrades.map((t) => [`${t.symbol}|${t.market}`, t])
      ).values()
    );

    const poll = async () => {
      const updates: Record<string, number> = {};
      await Promise.allSettled(
        uniquePairs.map(async (item) => {
          const res = await fetchMarketCandles(
            item.symbol,
            "5m",
            2,
            item.market
          );
          const last = res.candles[res.candles.length - 1];
          const px = last ? Number(last.close) : NaN;
          if (Number.isFinite(px) && px > 0) {
            updates[`${item.symbol}|${item.market}`] = px;
          }
        })
      );
      if (!cancelled && Object.keys(updates).length > 0) {
        setLivePrices((prev) => ({ ...prev, ...updates }));
      }
    };

    void poll();
    const timer = window.setInterval(() => void poll(), 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [openRealTrades]);

  const floatingUnrealizedUsd = useMemo(() => {
    return openRealTrades.reduce((sum, entry) => {
      const livePx = livePrices[`${entry.symbol}|${entry.market}`];
      const u = computeUnrealizedPnl(entry, livePx);
      return sum + (u?.pnlUsd ?? 0);
    }, 0);
  }, [openRealTrades, livePrices]);

  const visibleEntries = useMemo(() => {
    const base = data?.entries ?? [];
    if (tradeFilter === "real_open") {
      return base.filter(
        (e) =>
          e.trade_journal?.entered_real_money &&
          e.trade_journal.trade_state === "open"
      );
    }
    if (tradeFilter === "real_closed") {
      return base.filter(
        (e) =>
          e.trade_journal?.entered_real_money &&
          e.trade_journal.trade_state === "closed"
      );
    }
    if (tradeFilter === "real_all") {
      return base.filter((e) => e.trade_journal?.entered_real_money);
    }
    return base;
  }, [data?.entries, tradeFilter]);

  async function handleEvaluateLive() {
    if (!accessToken) return;
    setEvaluating(true);
    setNotice(null);
    setError(null);
    try {
      const res = await evaluatePredictions(accessToken);
      setNotice(
        `Evaluated ${res.evaluated} tracked setup(s) · ${res.closed} closed against live candles.`
      );
      await Promise.all([loadHistory(), loadAlerts()]);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to evaluate open predictions."
      );
    } finally {
      setEvaluating(false);
    }
  }

  async function handleToggleTracking(entry: TrackRecordEntryDto) {
    if (!accessToken) return;
    const nextEnabled = entry.tracking_enabled === false;
    setTogglingId(entry.id);
    setError(null);
    try {
      await togglePredictionTracking(accessToken, entry.id, nextEnabled);
      setNotice(
        `${entry.symbol} tracking ${nextEnabled ? "resumed" : "paused"}.`
      );
      await loadHistory();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to update tracking mode."
      );
    } finally {
      setTogglingId(null);
    }
  }

  async function handleDeleteEntry(entry: TrackRecordEntryDto) {
    if (!accessToken) return;
    setDeletingId(entry.id);
    setError(null);
    try {
      await deleteUserPrediction(accessToken, entry.id);
      setNotice(`Deleted ${entry.symbol} analysis from Watcher.`);
      await loadHistory();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to delete analysis."
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function handleSubmitJournal(payload: {
    action: "enter" | "close" | "unmark";
    invested_amount_usd?: number;
    leverage?: number;
    actual_entry_price?: number;
    actual_exit_price?: number;
    notes?: string | null;
    mistake_tag?: string | null;
  }) {
    if (!accessToken || !journalModal.entry) return;
    setJournalSubmitting(true);
    setError(null);
    try {
      await updateTradeJournal(accessToken, journalModal.entry.id, payload);
      setNotice(
        payload.action === "enter"
          ? `Marked ${journalModal.entry.symbol} as entered with real money.`
          : payload.action === "close"
            ? `Closed ${journalModal.entry.symbol} trade and updated real-money PnL.`
            : `Removed real-money flag from ${journalModal.entry.symbol}.`
      );
      setJournalModal({ open: false, mode: "enter", entry: null });
      await loadHistory();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to update trade journal."
      );
    } finally {
      setJournalSubmitting(false);
    }
  }

  async function handleGenerateReview(predictionId: string) {
    if (!accessToken) return;
    setReviewingId(predictionId);
    setError(null);
    try {
      await requestPredictionReview(accessToken, predictionId);
      setNotice("Post-outcome AI analysis generated and saved.");
      await loadHistory();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Unable to generate AI review right now."
      );
    } finally {
      setReviewingId(null);
    }
  }

  async function handleQuickWatch(entry: TrackRecordEntryDto) {
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    try {
      const created: string[] = [];
      if (entry.stop_loss !== null) {
        await createAlert(accessToken, {
          symbol: entry.symbol,
          market: entry.market,
          condition: "price_near_sl",
          target_price: entry.stop_loss,
          proximity_percent: 1.0,
          prediction_id: entry.id,
        });
        created.push(`SL $${fmtPrice(entry.stop_loss)}`);
      }
      const tp1 = entry.targets[0];
      if (tp1) {
        await createAlert(accessToken, {
          symbol: entry.symbol,
          market: entry.market,
          condition: "price_near_target",
          target_price: tp1.price,
          proximity_percent: 1.0,
          prediction_id: entry.id,
        });
        created.push(`TP1 $${fmtPrice(tp1.price)}`);
      }
      if (created.length > 0) {
        setNotice(
          `Added proximity alert(s) for ${entry.symbol}: ${created.join(" & ")}.`
        );
        await loadAlerts();
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not create proximity alerts."
      );
    }
  }

  async function handleCreateAlertForEntry(payload: {
    entry: TrackRecordEntryDto;
    condition: AlertCondition;
    target_price: number;
    proximity_percent: number;
  }) {
    if (!accessToken) return;
    setAlertSubmitting(true);
    setError(null);
    try {
      await createAlert(accessToken, {
        symbol: payload.entry.symbol,
        market: payload.entry.market,
        condition: payload.condition,
        target_price: payload.target_price,
        proximity_percent: payload.proximity_percent,
        prediction_id: payload.entry.id,
      });
      setNotice(`Alert created for ${payload.entry.symbol}.`);
      await loadAlerts();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Could not create alert. Please try again."
      );
    } finally {
      setAlertSubmitting(false);
    }
  }

  async function handleCheckAlerts() {
    if (!accessToken) return;
    setAlertsChecking(true);
    setError(null);
    try {
      const res = await checkAlerts(accessToken);
      setAlerts(res.alerts);
      setNotice(
        `Checked ${res.checked} active alert(s) · ${res.triggered} newly triggered.`
      );
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Unable to check alerts."
      );
    } finally {
      setAlertsChecking(false);
    }
  }

  async function handleDeleteAlert(id: string) {
    if (!accessToken) return;
    try {
      await deleteAlert(accessToken, id);
      setAlerts((prev) => prev.filter((a) => a.id !== id));
    } catch {
      // non-fatal
    }
  }

  async function handleRunBacktest(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !btSymbol.trim()) return;
    setBtLoading(true);
    setBtError(null);
    try {
      const report = await fetchBacktestReport(accessToken, {
        symbol: btSymbol.trim().toUpperCase(),
        market: btMarket,
        timeframe: btTimeframe,
        minRiskReward: 1.5,
      });
      setBtReport(report);
    } catch (err) {
      setBtError(
        err instanceof ApiError
          ? err.message
          : "Unable to run historical backtest right now."
      );
    } finally {
      setBtLoading(false);
    }
  }

  function openCompareOnChart(entry: TrackRecordEntryDto) {
    const slug = encodeURIComponent(entry.symbol.replace(/\//g, "-"));
    navigate(
      `/chart/${slug}?market=${encodeURIComponent(entry.market)}&tf=${encodeURIComponent(entry.timeframe)}&ai=1&compare=1&predictionId=${encodeURIComponent(entry.id)}`
    );
  }

  const selectedEntry = useMemo(
    () =>
      selectedAnalysisId
        ? (data?.entries ?? []).find((e) => e.id === selectedAnalysisId) ?? null
        : null,
    [selectedAnalysisId, data?.entries]
  );

  function openAnalysisDetail(entry: TrackRecordEntryDto) {
    const next = new URLSearchParams(searchParams);
    next.set("analysisId", entry.id);
    setSearchParams(next);
  }

  function closeAnalysisDetail() {
    const next = new URLSearchParams(searchParams);
    next.delete("analysisId");
    setSearchParams(next);
  }

  return (
    <AppShell title="Watcher & Alerts" fullWidth>
      {selectedAnalysisId && selectedEntry ? (
        <AnalysisDetailSubPage
          entry={selectedEntry}
          livePrice={livePrices[`${selectedEntry.symbol}|${selectedEntry.market}`]}
          reviewing={reviewingId === selectedEntry.id}
          alerts={alerts}
          alertsChecking={alertsChecking}
          alertSubmitting={alertSubmitting}
          onBack={closeAnalysisDetail}
          onOpenJournal={(e, mode) =>
            setJournalModal({ open: true, mode, entry: e })
          }
          onOpenFullChart={openCompareOnChart}
          onGenerateReview={(id) => void handleGenerateReview(id)}
          onQuickWatch={(e) => void handleQuickWatch(e)}
          onCreateAlertForEntry={handleCreateAlertForEntry}
          onCheckAlerts={() => void handleCheckAlerts()}
          onDeleteAlert={(id) => void handleDeleteAlert(id)}
          onSaveNotificationSettings={async (
            predictionId: string,
            settings: PredictionNotificationSettingsDto
          ) => {
            if (!accessToken) return;
            const res = await updatePredictionNotificationSettings(
              accessToken,
              predictionId,
              settings
            );
            setData((prev) =>
              prev
                ? {
                    ...prev,
                    entries: prev.entries.map((it) =>
                      it.id === predictionId ? res.entry : it
                    ),
                  }
                : prev
            );
          }}
        />
      ) : selectedAnalysisId && loading ? (
        <TrackRecordSkeleton />
      ) : (
      <div className="space-y-5 pb-6">
        {/* Hero Header Banner */}
        <section className="tr-hero-banner rounded-2xl border p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand/15 text-brand-text ring-1 ring-brand/30 sm:h-12 sm:w-12">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="5" />
                  <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                  <path d="m16 8 5-5" />
                  <path d="M17 3h4v4" />
                </svg>
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">
                  Watcher
                </h1>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Analyze AI Mode &amp; Drawing Mode performance with real-money
                  trades and live alert controls.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setNotifDrawerOpen(true)}
                className="rounded-lg border border-subtle bg-surface-muted/60 px-3 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
              >
                Notifications
              </button>
              <button
                type="button"
                disabled={!data || data.entries.length === 0}
                onClick={() => data && exportTrackRecordCsv(visibleEntries)}
                className="rounded-lg border border-subtle bg-surface-muted/60 px-3 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-45"
              >
                Export CSV
              </button>
              <button
                type="button"
                disabled={evaluating}
                onClick={() => void handleEvaluateLive()}
                className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:opacity-60"
              >
                {evaluating ? "Evaluating..." : "↻ Evaluate Live"}
              </button>
            </div>
          </div>

          {/* 2-Tab Switcher */}
          <div className="relative z-10 mt-4 flex flex-wrap gap-1.5 border-t border-subtle/70 pt-3">
            {(
              [
                { id: "record", label: "Watcher", count: data?.stats.total_predictions },
                { id: "backtest", label: "Backtest Lab" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  navigate(
                    tab.id === "record"
                      ? "/watcher"
                      : `/watcher#${tab.id}`,
                    { replace: true }
                  );
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-semibold transition ${
                  activeTab === tab.id
                    ? "border-brand/60 bg-brand/20 text-brand-text shadow-sm"
                    : "border-subtle/80 bg-surface/60 text-ink-secondary hover:text-ink"
                }`}
              >
                <span>{tab.label}</span>
                {"count" in tab && tab.count !== undefined && (
                  <span className="rounded-full bg-surface-muted px-1.5 py-0.5 text-[10px] font-bold text-ink-muted">
                    {tab.count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </section>

        {error && (
          <div className="tr-fade-up rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-500 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="tr-fade-up rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-600 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {/* TAB 1: TRACK RECORD */}
        {activeTab === "record" && (
          <div className="space-y-4">
            <RealMoneyPerformanceHero
              stats={data?.stats}
              dailyLossLimitPct={dailyLossLimitPct}
              floatingUnrealizedUsd={floatingUnrealizedUsd}
              period={period}
              onPeriodChange={setPeriod}
            />

            {/* Professional Dropdown Filter Bar */}
            <section className="rounded-2xl border border-subtle bg-surface p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,180px))_1fr_auto] lg:items-end">
                <ScreenerDropdown
                  label="Source"
                  value={sourceFilter}
                  options={SOURCE_FILTERS.map((sf) => ({
                    value: sf.id,
                    label: sf.label,
                  }))}
                  onChange={setSourceFilter}
                />

                <ScreenerDropdown
                  label="Trade Filter"
                  value={tradeFilter}
                  options={TRADE_FILTERS.map((tf) => ({
                    value: tf.id,
                    label: tf.label,
                  }))}
                  onChange={setTradeFilter}
                />

                <ScreenerDropdown
                  label="Status"
                  value={statusFilter}
                  options={STATUS_TABS.map((tab) => ({
                    value: tab.id,
                    label: tab.id === "all" ? "All Statuses" : tab.label,
                  }))}
                  onChange={setStatusFilter}
                />

                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Search Symbol
                  </span>
                  <div className="relative">
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-muted"
                    >
                      <circle cx="11" cy="11" r="8" />
                      <path d="m21 21-4.3-4.3" />
                    </svg>
                    <input
                      type="text"
                      value={symbolFilter}
                      onChange={(e) => setSymbolFilter(e.target.value)}
                      placeholder="e.g. BTC, ETH, SOL"
                      className="w-full rounded-lg border border-subtle bg-surface-muted/70 py-2 pl-8 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand/40"
                    />
                  </div>
                </div>

                {(sourceFilter !== "all" ||
                  tradeFilter !== "all" ||
                  statusFilter !== "all" ||
                  symbolFilter.trim() !== "") && (
                  <button
                    type="button"
                    onClick={() => {
                      setSourceFilter("all");
                      setTradeFilter("all");
                      setStatusFilter("all");
                      setSymbolFilter("");
                    }}
                    className="h-[34px] shrink-0 rounded-lg border border-subtle px-3 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                  >
                    Reset
                  </button>
                )}
              </div>
            </section>

            {/* Analysis Cards */}
            <section className="space-y-3 px-3 sm:px-5 lg:px-6">
              {loading && data && (
                <div className="screener-scan-bar h-1 w-full rounded-full" />
              )}
              {loading && !data ? (
                <TrackRecordSkeleton />
              ) : visibleEntries.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-subtle bg-surface p-10 text-center">
                  <p className="text-sm font-semibold text-ink">
                    No analyses match these filters
                  </p>
                  <p className="mt-1 text-xs text-ink-secondary">
                    Run an AI prediction or save a Drawing Mode setup from any
                    chart to track it here.
                  </p>
                </div>
              ) : (
                visibleEntries.map((entry) => (
                  <AnalysisTrackCard
                    key={entry.id}
                    entry={entry}
                    livePrice={livePrices[`${entry.symbol}|${entry.market}`]}
                    togglingTrack={togglingId === entry.id}
                    deleting={deletingId === entry.id}
                    onOpenDetail={openAnalysisDetail}
                    onToggleTracking={(e) => void handleToggleTracking(e)}
                    onOpenJournal={(e, mode) =>
                      setJournalModal({ open: true, mode, entry: e })
                    }
                    onDelete={(e) => void handleDeleteEntry(e)}
                    onCompareChart={openCompareOnChart}
                  />
                ))
              )}
            </section>
          </div>
        )}

        {/* TAB 2: BACKTEST LAB */}
        {activeTab === "backtest" && (
          <section
            id="backtest"
            className="tr-fade-up rounded-2xl border border-subtle bg-surface p-4 sm:p-5"
          >
            <div>
              <h2 className="text-base font-bold text-ink">
                Backtest &amp; Confidence Calibration Lab
              </h2>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Zero-look-ahead historical replay with round-trip fees,
                slippage, funding drag, and 60/40 walk-forward validation
                against an EMA20/50 trend-following baseline.
              </p>
            </div>

            <form
              onSubmit={handleRunBacktest}
              className="mt-4 flex flex-wrap items-center gap-2"
            >
              <input
                type="text"
                value={btSymbol}
                onChange={(e) => setBtSymbol(e.target.value)}
                placeholder="BTC/USDT"
                className="w-36 rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              />
              <select
                value={btMarket}
                onChange={(e) => setBtMarket(e.target.value as MarketCategory)}
                className="rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
              >
                <option value="spot">Spot</option>
                <option value="futures">Futures</option>
                <option value="stocks">Stocks</option>
              </select>
              <select
                value={btTimeframe}
                onChange={(e) => setBtTimeframe(e.target.value)}
                className="rounded-lg border border-subtle bg-surface-muted/50 px-3 py-1.5 font-mono text-xs text-ink focus:border-brand focus:outline-none"
              >
                <option value="15m">15m</option>
                <option value="1h">1h</option>
                <option value="4h">4h</option>
                <option value="1d">1d</option>
              </select>
              <button
                type="submit"
                disabled={btLoading}
                className="rounded-lg bg-brand px-4 py-1.5 text-xs font-bold text-brand-fg hover:bg-brand-hover disabled:opacity-60"
              >
                {btLoading ? "Replaying..." : "Run Backtest"}
              </button>
            </form>

            {btError && <p className="mt-3 text-xs text-rose-500">{btError}</p>}
            {btLoading && !btReport && (
              <BacktestLabSkeleton symbol={btSymbol} timeframe={btTimeframe} />
            )}
            {btLoading && btReport && (
              <div className="screener-scan-bar mt-3 h-1 w-full rounded-full" />
            )}

            {btReport && (
              <div className="mt-4 space-y-4">
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-lg bg-surface-muted/40 p-3">
                    <p className="text-[10px] font-semibold uppercase text-ink-muted">
                      Engine Win Rate
                    </p>
                    <p className="mt-0.5 font-mono text-lg font-bold text-ink">
                      {btReport.overall.winRatePercent}%
                    </p>
                    <p className="text-[10px] text-ink-secondary">
                      vs {btReport.baselineEmaTrend.winRatePercent}% baseline
                    </p>
                  </div>
                  <div className="rounded-lg bg-surface-muted/40 p-3">
                    <p className="text-[10px] font-semibold uppercase text-ink-muted">
                      Net Expectancy
                    </p>
                    <p
                      className={`mt-0.5 font-mono text-lg font-bold ${
                        btReport.overall.expectancyR >= 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-500"
                      }`}
                    >
                      {btReport.overall.expectancyR > 0 ? "+" : ""}
                      {btReport.overall.expectancyR}R
                    </p>
                    <p className="text-[10px] text-ink-secondary">
                      {btReport.costAssumptions
                        ? `Gross ${btReport.overall.grossExpectancyR && btReport.overall.grossExpectancyR > 0 ? "+" : ""}${btReport.overall.grossExpectancyR ?? btReport.overall.expectancyR}R · Cost -${btReport.costAssumptions.avgCostDragR}R`
                        : `vs ${btReport.baselineEmaTrend.expectancyR > 0 ? "+" : ""}${btReport.baselineEmaTrend.expectancyR}R baseline`}
                    </p>
                  </div>
                  <div className="rounded-lg bg-surface-muted/40 p-3">
                    <p className="text-[10px] font-semibold uppercase text-ink-muted">
                      Profit Factor
                    </p>
                    <p className="mt-0.5 font-mono text-lg font-bold text-ink">
                      {btReport.overall.profitFactor}
                    </p>
                    <p className="text-[10px] text-ink-secondary">
                      Max DD: -{btReport.overall.maxDrawdownR}R
                    </p>
                  </div>
                  <div className="rounded-lg bg-surface-muted/40 p-3">
                    <p className="text-[10px] font-semibold uppercase text-ink-muted">
                      No-Trade Discipline
                    </p>
                    <p className="mt-0.5 font-mono text-lg font-bold text-brand-text">
                      {btReport.skippedNoTrade}/{btReport.signalsEvaluated}
                    </p>
                    <p className="text-[10px] text-ink-secondary">
                      {btReport.overall.trades} trades taken
                    </p>
                  </div>
                </div>

                {btReport.walkForward && (
                  <div className="rounded-xl border border-subtle bg-surface-muted/25 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                        Walk-Forward Validation ({btReport.walkForward.splitRatio})
                      </p>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                          btReport.walkForward.overfitWarning
                            ? "border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-300"
                            : btReport.walkForward.beatsBaselineOutOfSample
                              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : "border-subtle bg-surface text-ink-secondary"
                        }`}
                      >
                        {btReport.walkForward.overfitWarning
                          ? "Overfit Caution: OOS Negative"
                          : btReport.walkForward.beatsBaselineOutOfSample
                            ? "Beats Baseline Out-of-Sample"
                            : "Neutral Out-of-Sample"}
                      </span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="rounded-lg border border-subtle bg-surface p-2.5 text-[11px]">
                        <p className="text-[10px] font-semibold text-ink-muted">
                          In-Sample (First 60%)
                        </p>
                        <p className="mt-0.5 font-mono font-bold text-ink">
                          {btReport.walkForward.inSample.winRatePercent}% Win ·{" "}
                          {btReport.walkForward.inSample.expectancyR > 0 ? "+" : ""}
                          {btReport.walkForward.inSample.expectancyR}R
                        </p>
                      </div>
                      <div className="rounded-lg border border-subtle bg-surface p-2.5 text-[11px]">
                        <p className="text-[10px] font-semibold text-ink-muted">
                          Out-of-Sample (Unseen 40%)
                        </p>
                        <p className="mt-0.5 font-mono font-bold text-ink">
                          {btReport.walkForward.outOfSample.winRatePercent}% Win ·{" "}
                          {btReport.walkForward.outOfSample.expectancyR > 0 ? "+" : ""}
                          {btReport.walkForward.outOfSample.expectancyR}R
                        </p>
                      </div>
                      <div className="rounded-lg border border-subtle bg-surface p-2.5 text-[11px]">
                        <p className="text-[10px] font-semibold text-ink-muted">
                          EMA Baseline (Unseen 40%)
                        </p>
                        <p className="mt-0.5 font-mono font-bold text-ink">
                          {btReport.walkForward.baselineOutOfSampleExpectancyR > 0 ? "+" : ""}
                          {btReport.walkForward.baselineOutOfSampleExpectancyR}R
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <p className="text-[10px] text-ink-muted">
                  {btReport.disclaimer}
                </p>
              </div>
            )}
          </section>
        )}

        <p className="rounded-lg border border-subtle bg-surface-muted/30 px-4 py-2.5 text-center text-[11px] text-ink-muted">
          Decision support only — not financial advice. CandleMind never places
          trades automatically.
        </p>
      </div>
      )}

      <TradeJournalModal
        open={journalModal.open}
        mode={journalModal.mode}
        entry={journalModal.entry}
        livePrice={
          journalModal.entry
            ? livePrices[`${journalModal.entry.symbol}|${journalModal.entry.market}`]
            : null
        }
        submitting={journalSubmitting}
        onClose={() =>
          setJournalModal({ open: false, mode: "enter", entry: null })
        }
        onSubmit={handleSubmitJournal}
      />

      <NotificationPrefsDrawer
        open={notifDrawerOpen}
        accessToken={accessToken}
        onClose={() => setNotifDrawerOpen(false)}
      />
    </AppShell>
  );
}
