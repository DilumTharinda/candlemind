import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import {
  BacktestLabSkeleton,
  TrackRecordSkeleton,
} from "../components/LoadingSkeletons";
import { useAuth } from "../context/AuthContext";
import {
  ApiError,
  checkAlerts,
  createAlert,
  deleteAlert,
  evaluatePredictions,
  fetchAlerts,
  fetchBacktestReport,
  fetchTrackRecord,
  requestPredictionReview,
  type AlertCondition,
  type AlertDto,
  type BacktestReportDto,
  type MarketCategory,
  type TrackRecordEntryDto,
  type TrackRecordResponseDto,
} from "../lib/api";

const STATUS_TABS = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "wins", label: "Wins (TP)" },
  { id: "losses", label: "Losses (SL)" },
  { id: "no_trade", label: "No Trade" },
] as const;

function fmtPrice(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  if (Math.abs(n) >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (Math.abs(n) >= 1) return n.toFixed(2);
  return n.toFixed(4);
}

function statusBadge(entry: TrackRecordEntryDto): { label: string; cls: string } {
  const s = entry.outcome?.outcome_status ?? entry.status;
  if (s === "hit_tp") {
    return {
      label: "HIT TP",
      cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
    };
  }
  if (s === "hit_sl") {
    return {
      label: "HIT SL",
      cls: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400",
    };
  }
  if (s === "expired") {
    return {
      label: "EXPIRED",
      cls: "border-slate-500/40 bg-slate-500/15 text-slate-600 dark:text-slate-300",
    };
  }
  if (entry.direction === "no_trade" || s === "skipped_low_rr") {
    return {
      label: "NO TRADE",
      cls: "border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400",
    };
  }
  return {
    label: "ACTIVE",
    cls: "border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-400",
  };
}

function conditionLabel(cond: AlertCondition): string {
  switch (cond) {
    case "price_near_sl":
      return "Near Stop-Loss";
    case "price_near_target":
      return "Near Target";
    case "price_above":
      return "Price Above";
    case "price_below":
      return "Price Below";
  }
}

export function TrackRecordPage() {
  const { accessToken } = useAuth();
  const navigate = useNavigate();

  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [symbolFilter, setSymbolFilter] = useState("");
  const [data, setData] = useState<TrackRecordResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Alerts state (FR-44)
  const [alerts, setAlerts] = useState<AlertDto[]>([]);
  const [alertsChecking, setAlertsChecking] = useState(false);
  const [newSymbol, setNewSymbol] = useState("BTC/USDT");
  const [newMarket, setNewMarket] = useState<MarketCategory>("spot");
  const [newCondition, setNewCondition] = useState<AlertCondition>("price_near_sl");
  const [newPrice, setNewPrice] = useState("");
  const [newProximity, setNewProximity] = useState("1.0");
  const [alertSubmitting, setAlertSubmitting] = useState(false);

  // Phase A: Historical Replay Backtest & Confidence Calibration
  const [btSymbol, setBtSymbol] = useState("BTC/USDT");
  const [btMarket, setBtMarket] = useState<MarketCategory>("spot");
  const [btTimeframe, setBtTimeframe] = useState("1h");
  const [btLoading, setBtLoading] = useState(false);
  const [btReport, setBtReport] = useState<BacktestReportDto | null>(null);
  const [btError, setBtError] = useState<string | null>(null);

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

  const loadHistory = useCallback(async () => {
    if (!accessToken) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchTrackRecord(accessToken, {
        status: statusFilter,
        symbol: symbolFilter.trim() || undefined,
        limit: 50,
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
  }, [accessToken, statusFilter, symbolFilter]);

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

  async function handleEvaluateLive() {
    if (!accessToken) return;
    setEvaluating(true);
    setNotice(null);
    setError(null);
    try {
      const res = await evaluatePredictions(accessToken);
      setNotice(
        `Evaluated ${res.evaluated} active prediction(s) · ${res.closed} closed against live candles.`
      );
      await loadHistory();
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

  async function handleGenerateReview(predictionId: string) {
    if (!accessToken) return;
    setReviewingId(predictionId);
    setError(null);
    try {
      await requestPredictionReview(accessToken, predictionId);
      setNotice("Post-outcome analysis generated and saved.");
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
        setNotice(`Added proximity alert(s) for ${entry.symbol}: ${created.join(" & ")}.`);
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

  async function handleCreateAlert(e: FormEvent) {
    e.preventDefault();
    if (!accessToken || !newSymbol.trim() || !newPrice) return;
    const priceNum = Number(newPrice);
    if (!Number.isFinite(priceNum) || priceNum <= 0) {
      setError("Please enter a valid positive target price.");
      return;
    }
    setAlertSubmitting(true);
    setError(null);
    try {
      await createAlert(accessToken, {
        symbol: newSymbol.trim().toUpperCase(),
        market: newMarket,
        condition: newCondition,
        target_price: priceNum,
        proximity_percent: Number(newProximity) || 1.0,
      });
      setNewPrice("");
      setNotice(`Alert created for ${newSymbol.trim().toUpperCase()}.`);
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

  function openCompareOnChart(entry: TrackRecordEntryDto) {
    const slug = encodeURIComponent(entry.symbol.replace(/\//g, "-"));
    navigate(
      `/chart/${slug}?market=${encodeURIComponent(entry.market)}&tf=${encodeURIComponent(entry.timeframe)}&ai=1&compare=1&predictionId=${encodeURIComponent(entry.id)}`
    );
  }

  const stats = data?.stats;

  return (
    <AppShell title="Track Record & Alerts" fullWidth>
      <div className="space-y-6">
        {/* Header */}
        <section className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-ink sm:text-2xl">
                  Prediction Track Record
                </h1>
              </div>
              <p className="mt-1 text-xs text-ink-secondary sm:text-sm">
                Permanent log of every AI prediction, real market outcomes,
                post-outcome AI reviews on misses, and SL/target proximity
                alerts.
              </p>
            </div>
            <button
              type="button"
              disabled={evaluating}
              onClick={() => void handleEvaluateLive()}
              className="shrink-0 rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:opacity-60"
            >
              {evaluating ? "Evaluating..." : "↻ Evaluate Live Outcomes"}
            </button>
          </div>
        </section>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-500 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-600 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {/* KPI Strip */}
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="rounded-xl border border-subtle bg-surface p-4">
            <p className="text-[11px] font-medium text-ink-muted">Win Rate</p>
            <p className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400">
              {stats ? `${stats.win_rate_percent}%` : "—"}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-secondary">
              {stats ? `${stats.wins} W / ${stats.losses} L decided` : "Loading..."}
            </p>
          </div>
          <div className="rounded-xl border border-subtle bg-surface p-4">
            <p className="text-[11px] font-medium text-ink-muted">
              Avg Realized R
            </p>
            <p
              className={`mt-1 font-mono text-2xl font-bold ${
                (stats?.avg_realized_r ?? 0) >= 0
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-500"
              }`}
            >
              {stats
                ? `${stats.avg_realized_r > 0 ? "+" : ""}${stats.avg_realized_r}R`
                : "—"}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-secondary">
              Across closed setups
            </p>
          </div>
          <div className="rounded-xl border border-subtle bg-surface p-4">
            <p className="text-[11px] font-medium text-ink-muted">
              Closed Trades
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-ink">
              {stats?.closed_count ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-secondary">
              {stats ? `${stats.expired_count} expired · ${stats.no_trade_count} no-trade` : ""}
            </p>
          </div>
          <div className="rounded-xl border border-subtle bg-surface p-4">
            <p className="text-[11px] font-medium text-ink-muted">
              Active Setups
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-brand-text">
              {stats?.active_count ?? 0}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-secondary">
              {stats ? `${stats.total_predictions} logged total` : ""}
            </p>
          </div>
        </section>

        {/* Filter Bar */}
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  statusFilter === tab.id
                    ? "border-brand bg-brand text-brand-fg"
                    : "border-subtle bg-surface text-ink-secondary hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <input
            type="text"
            value={symbolFilter}
            onChange={(e) => setSymbolFilter(e.target.value)}
            placeholder="Filter by symbol (e.g. BTC)"
            className="w-full rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none sm:w-56"
          />
        </section>

        {/* Prediction History Cards */}
        <section className="space-y-3">
          {loading && data && (
            <div className="screener-scan-bar h-1 w-full rounded-full" />
          )}
          {loading && !data ? (
            <TrackRecordSkeleton />
          ) : !data || data.entries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-subtle bg-surface p-8 text-center">
              <p className="text-sm font-semibold text-ink">
                No predictions match this filter yet
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                Run an AI analysis from any chart to permanently log it here.
              </p>
            </div>
          ) : (
            data.entries.map((entry) => {
              const badge = statusBadge(entry);
              const isMissed =
                entry.status === "hit_sl" ||
                entry.outcome?.outcome_status === "hit_sl";
              const isActiveTrade =
                entry.status === "active" && entry.direction !== "no_trade";

              return (
                <article
                  key={entry.id}
                  className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-bold text-ink">
                          {entry.symbol}
                        </span>
                        <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-bold uppercase text-ink-muted">
                          {entry.market} · {entry.timeframe}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                            entry.direction === "long"
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              : entry.direction === "short"
                                ? "border-rose-500/40 bg-rose-500/10 text-rose-500"
                                : "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {entry.direction.replace("_", " ")}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {entry.outcome?.realized_r !== null &&
                          entry.outcome?.realized_r !== undefined && (
                            <span
                              className={`rounded bg-surface-muted px-2 py-0.5 font-mono text-[10px] font-bold ${
                                entry.outcome.realized_r >= 0
                                  ? "text-emerald-600 dark:text-emerald-400"
                                  : "text-rose-500"
                              }`}
                            >
                              {entry.outcome.realized_r > 0 ? "+" : ""}
                              {entry.outcome.realized_r}R
                            </span>
                          )}
                      </div>
                      <h3 className="mt-1.5 text-sm font-semibold text-ink">
                        {entry.headline}
                      </h3>
                      <p className="mt-0.5 text-[11px] text-ink-muted">
                        Logged {new Date(entry.created_at).toLocaleString()} ·
                        Confidence {entry.confidence}% · {entry.model_used}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {isActiveTrade && (
                        <button
                          type="button"
                          onClick={() => void handleQuickWatch(entry)}
                          className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                        >
                          🔔 Watch SL/TP
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openCompareOnChart(entry)}
                        className="rounded-lg bg-brand/15 px-3 py-1.5 text-[11px] font-bold text-brand-text transition hover:bg-brand/25"
                      >
                        Compare on Chart →
                      </button>
                    </div>
                  </div>

                  {entry.direction !== "no_trade" && (
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div className="rounded-lg bg-surface-muted/40 px-3 py-2 text-[11px]">
                        <p className="text-[9px] font-semibold uppercase text-ink-muted">
                          Entry
                        </p>
                        <p className="font-mono font-bold text-ink">
                          ${fmtPrice(entry.entry_price)}
                        </p>
                      </div>
                      <div className="rounded-lg bg-rose-500/5 px-3 py-2 text-[11px]">
                        <p className="text-[9px] font-semibold uppercase text-rose-500">
                          Stop-Loss {entry.outcome?.hit_stop_loss ? "✗ HIT" : ""}
                        </p>
                        <p className="font-mono font-bold text-rose-500">
                          ${fmtPrice(entry.stop_loss)}
                        </p>
                      </div>
                      {entry.targets.map((t) => (
                        <div
                          key={t.target_index}
                          className="rounded-lg bg-emerald-500/5 px-3 py-2 text-[11px]"
                        >
                          <p className="text-[9px] font-semibold uppercase text-emerald-600 dark:text-emerald-400">
                            TP{t.target_index} ({t.risk_reward}R){" "}
                            {t.hit ? "✓ HIT" : ""}
                          </p>
                          <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            ${fmtPrice(t.price)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* FR-24 Post-Outcome AI Review on Missed Predictions */}
                  {isMissed && (
                    <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-500/5 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500">
                          Post-Outcome Analysis
                        </p>
                        <button
                          type="button"
                          disabled={reviewingId === entry.id}
                          onClick={() => void handleGenerateReview(entry.id)}
                          className="rounded border border-rose-500/40 bg-surface px-2 py-0.5 text-[10px] font-semibold text-rose-500 hover:bg-rose-500/10 disabled:opacity-60"
                        >
                          {reviewingId === entry.id
                            ? "Writing..."
                            : entry.outcome?.ai_review_text
                              ? "Refresh Review"
                              : "Generate AI Review"}
                        </button>
                      </div>
                      {entry.outcome?.ai_review_text ? (
                        <p className="mt-1.5 whitespace-pre-line text-xs leading-relaxed text-ink-secondary">
                          {entry.outcome.ai_review_text}
                        </p>
                      ) : (
                        <p className="mt-1 text-xs text-ink-muted">
                          Click &ldquo;Generate AI Review&rdquo; to compare this
                          missed setup against the actual candles and learn what
                          changed.
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </section>

        {/* SL & Target Proximity Alerts Section (FR-44) */}
        <section
          id="alerts"
          className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-ink">
                  SL &amp; Target Proximity Alerts
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Checked automatically every 15 minutes via Cloudflare Cron — or
                check live right now.
              </p>
            </div>
            <button
              type="button"
              disabled={alertsChecking}
              onClick={() => void handleCheckAlerts()}
              className="rounded-lg border border-brand/50 bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand-text hover:bg-brand/20 disabled:opacity-60"
            >
              {alertsChecking ? "Checking..." : "Check Alerts Now"}
            </button>
          </div>

          <form
            onSubmit={handleCreateAlert}
            className="mt-4 grid grid-cols-1 gap-2.5 rounded-xl border border-subtle bg-surface-muted/30 p-3.5 sm:grid-cols-2 lg:grid-cols-6"
          >
            <input
              type="text"
              value={newSymbol}
              onChange={(e) => setNewSymbol(e.target.value)}
              placeholder="BTC/USDT"
              className="rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
            />
            <select
              value={newMarket}
              onChange={(e) => setNewMarket(e.target.value as MarketCategory)}
              className="rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
            >
              <option value="spot">Spot</option>
              <option value="futures">Futures</option>
              <option value="stocks">Stocks</option>
              <option value="commodities">Commodities</option>
              <option value="forex">Forex</option>
            </select>
            <select
              value={newCondition}
              onChange={(e) =>
                setNewCondition(e.target.value as AlertCondition)
              }
              className="rounded-lg border border-subtle bg-surface px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
            >
              <option value="price_near_sl">Near Stop-Loss</option>
              <option value="price_near_target">Near Profit Target</option>
              <option value="price_above">Price Above</option>
              <option value="price_below">Price Below</option>
            </select>
            <input
              type="number"
              step="any"
              value={newPrice}
              onChange={(e) => setNewPrice(e.target.value)}
              placeholder="Target price"
              className="rounded-lg border border-subtle bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-brand focus:outline-none"
            />
            <input
              type="number"
              step="0.1"
              min="0.1"
              max="20"
              value={newProximity}
              onChange={(e) => setNewProximity(e.target.value)}
              placeholder="Proximity %"
              className="rounded-lg border border-subtle bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={alertSubmitting}
              className="rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg hover:bg-brand-hover disabled:opacity-60"
            >
              {alertSubmitting ? "Adding..." : "+ Add Alert"}
            </button>
          </form>

          {alerts.length === 0 ? (
            <p className="mt-4 text-center text-xs text-ink-muted">
              No proximity alerts configured yet.
            </p>
          ) : (
            <div className="mt-4 divide-y divide-subtle">
              {alerts.map((a) => (
                <div
                  key={a.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-ink">
                        {a.symbol}
                      </span>
                      <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                        {conditionLabel(a.condition)}
                      </span>
                      <span className="font-mono text-ink-secondary">
                        ${fmtPrice(a.target_price)} (±{a.proximity_percent}%)
                      </span>
                      {a.is_triggered ? (
                        <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-500">
                          TRIGGERED
                        </span>
                      ) : (
                        <span className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                          WATCHING
                        </span>
                      )}
                    </div>
                    {a.message && (
                      <p className="mt-0.5 text-[11px] text-rose-500 dark:text-rose-300">
                        {a.message}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAlert(a.id)}
                    className="rounded-md border border-subtle px-2 py-1 text-[10px] font-semibold text-ink-muted hover:border-rose-500/40 hover:text-rose-500"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Phase A: Historical Replay Backtest & Calibration Report */}
        <section className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-ink">
                  Backtest &amp; Confidence Calibration Lab
                </h2>
              </div>
              <p className="mt-0.5 text-xs text-ink-secondary">
                Zero-look-ahead historical replay with round-trip fees,
                slippage, funding drag, and 60/40 walk-forward validation
                against an EMA20/50 trend-following baseline.
              </p>
            </div>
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

          {btError && (
            <p className="mt-3 text-xs text-rose-500">{btError}</p>
          )}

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

              {/* Walk-Forward 60/40 In-Sample vs Out-of-Sample Validation */}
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
                      <p className="text-[10px] text-ink-muted">
                        {btReport.walkForward.inSample.trades} trades
                      </p>
                    </div>
                    <div className="rounded-lg border border-subtle bg-surface p-2.5 text-[11px]">
                      <p className="text-[10px] font-semibold text-ink-muted">
                        Out-of-Sample (Unseen 40%)
                      </p>
                      <p
                        className={`mt-0.5 font-mono font-bold ${
                          btReport.walkForward.outOfSample.expectancyR >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-500"
                        }`}
                      >
                        {btReport.walkForward.outOfSample.winRatePercent}% Win ·{" "}
                        {btReport.walkForward.outOfSample.expectancyR > 0
                          ? "+"
                          : ""}
                        {btReport.walkForward.outOfSample.expectancyR}R
                      </p>
                      <p className="text-[10px] text-ink-muted">
                        {btReport.walkForward.outOfSample.trades} unseen trades
                      </p>
                    </div>
                    <div className="rounded-lg border border-subtle bg-surface p-2.5 text-[11px]">
                      <p className="text-[10px] font-semibold text-ink-muted">
                        EMA Baseline (Unseen 40%)
                      </p>
                      <p className="mt-0.5 font-mono font-bold text-ink">
                        {btReport.walkForward.baselineOutOfSampleExpectancyR > 0
                          ? "+"
                          : ""}
                        {btReport.walkForward.baselineOutOfSampleExpectancyR}R
                      </p>
                      <p className="text-[10px] text-ink-muted">
                        Net of fees &amp; slippage
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Per-Setup Archetype Breakdown */}
              {btReport.bySetupType && btReport.bySetupType.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                    Expectancy by Setup Archetype
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {btReport.bySetupType.map((st) => (
                      <div
                        key={st.label}
                        className="rounded-lg border border-subtle bg-surface-muted/30 p-2.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate font-semibold capitalize text-ink">
                            {st.label.replace(/_/g, " ")}
                          </span>
                          <span className="shrink-0 text-[10px] text-ink-muted">
                            {st.trades} trades
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-ink-secondary">
                          {st.winRatePercent}% Win ·{" "}
                          <span
                            className={`font-bold ${
                              st.expectancyR >= 0
                                ? "text-emerald-600 dark:text-emerald-400"
                                : "text-rose-500"
                            }`}
                          >
                            {st.expectancyR > 0 ? "+" : ""}
                            {st.expectancyR}R
                          </span>
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {btReport.calibrationBands.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                    Confidence Calibration (Predicted vs Actual Hit Rate)
                  </p>
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {btReport.calibrationBands.map((b) => (
                      <div
                        key={b.band}
                        className="rounded-lg border border-subtle bg-surface-muted/30 p-2.5 text-[11px]"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono font-bold text-ink">
                            {b.band}
                          </span>
                          <span className="text-[10px] text-ink-muted">
                            {b.trades} trades
                          </span>
                        </div>
                        <p className="mt-1 text-ink-secondary">
                          Pred {b.avgPredictedConfidence}% → Actual{" "}
                          <span className="font-bold text-ink">
                            {b.actualWinRatePercent}%
                          </span>
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-[10px] text-ink-muted">
                {btReport.disclaimer}
              </p>
            </div>
          )}
        </section>

        <p className="rounded-lg border border-subtle bg-surface-muted/30 px-4 py-2.5 text-center text-[11px] text-ink-muted">
          Decision support only — not financial advice. CandleMind never places
          trades automatically.
        </p>
      </div>
    </AppShell>
  );
}
