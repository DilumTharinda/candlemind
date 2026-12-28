import { useEffect, useMemo, useState, type FormEvent } from "react";

import {
  DEFAULT_CHART_APPEARANCE,
  DEFAULT_DRAWING_STYLE,
  DEFAULT_INDICATOR_SETTINGS,
} from "../../components/Chart/chartConstants";
import type {
  OhlcvCandle,
  OscillatorIndicatorId,
  OverlayIndicatorId,
} from "../../components/Chart/indicators";
import {
  DEFAULT_PREDICTION_NOTIFICATION_SETTINGS,
  fetchMarketCandles,
  NOTIFICATION_EVENT_KEYS,
  type AlertCondition,
  type AlertDto,
  type NotificationEventKey,
  type PredictionNotificationSettingsDto,
  type TrackRecordEntryDto,
} from "../../lib/api";
import {
  subscribeToLiveCandles,
  type LiveCandleTick,
  type WsConnectionStatus,
} from "../../lib/exchangeWs";
import { fmtPrice } from "../../lib/format";
import { TradingChart } from "../chart/TradingChart/TradingChart";
import { ScreenerDropdown } from "../candle-radar/CandleRadarDropdown";
import {
  computeUnrealizedPnl,
  conditionLabel,
  fmtPct,
  fmtUsd,
  statusBadge,
} from "./WatcherHelpers";

function deriveAiIndicators(entry: TrackRecordEntryDto): {
  overlays: OverlayIndicatorId[];
  oscillators: OscillatorIndicatorId[];
  labels: string[];
} {
  const rawSelected =
    entry.chart_tools?.selectedIndicators ??
    entry.execution_plan?.entryConfirmation?.selectedIndicators ??
    [];
  const selected = rawSelected.map((s) => s.toLowerCase());

  if (selected.length > 0) {
    const overlays: OverlayIndicatorId[] = ["volume"];
    const pushOverlay = (id: OverlayIndicatorId) => {
      if (!overlays.includes(id)) overlays.push(id);
    };
    const oscillators: OscillatorIndicatorId[] = [];
    const pushOsc = (id: OscillatorIndicatorId) => {
      if (!oscillators.includes(id)) oscillators.push(id);
    };

    for (const label of selected) {
      if (label.includes("ema")) pushOverlay("ema");
      if (label.includes("supertrend")) pushOverlay("supertrend");
      if (
        label.includes("bollinger") ||
        label === "bb" ||
        label.startsWith("bb ")
      ) {
        pushOverlay("bb");
      }
      if (label.includes("keltner")) pushOverlay("keltner");
      if (label.includes("donchian")) pushOverlay("donchian");
      if (label.includes("vwap")) pushOverlay("vwap");
      if (label.includes("vpvr") || label.includes("poc")) pushOverlay("vpvr");
      if (
        label.includes("parabolic") ||
        label.includes("psar") ||
        label === "sar"
      ) {
        pushOverlay("psar");
      }
      if (label.includes("ichimoku")) pushOverlay("ichimoku");

      if (label.includes("adx")) pushOsc("adx");
      if (label.includes("mfi")) pushOsc("mfi");
      if (label.includes("obv")) pushOsc("obv");
      if (label.includes("cmf")) pushOsc("cmf");
      if (label.includes("a/d") || label.includes("ad_line")) pushOsc("ad_line");
      if (label.includes("stochrsi") || label.includes("stoch_rsi")) {
        pushOsc("stoch_rsi");
      }
      if (label.includes("tsi")) pushOsc("tsi");
      if (label.includes("macd")) pushOsc("macd");
      if (label.includes("rsi") && !label.includes("stoch")) pushOsc("rsi");
      if (label.includes("atr")) pushOsc("atr");
    }

    if (!overlays.some((id) => id !== "volume")) pushOverlay("ema");
    return {
      overlays: overlays.slice(0, 4),
      oscillators: oscillators.length > 0 ? oscillators.slice(0, 2) : ["rsi"],
      labels: rawSelected,
    };
  }

  const corpus = `${entry.headline} ${entry.explanation} ${entry.risk_warnings.join(" ")}`.toLowerCase();
  const overlays: OverlayIndicatorId[] = ["ema", "volume"];
  if (
    corpus.includes("bollinger") ||
    corpus.includes("squeeze") ||
    corpus.includes("volatility")
  ) {
    overlays.push("bb");
  }
  if (corpus.includes("vwap")) overlays.push("vwap");

  const oscillators: OscillatorIndicatorId[] = [];
  if (
    corpus.includes("rsi") ||
    corpus.includes("overbought") ||
    corpus.includes("oversold")
  ) {
    oscillators.push("rsi");
  }
  if (corpus.includes("macd")) oscillators.push("macd");
  if (oscillators.length === 0) oscillators.push("rsi");

  return {
    overlays,
    oscillators: oscillators.slice(0, 2),
    labels: [...overlays.filter((o) => o !== "volume"), ...oscillators].map((s) =>
      s.toUpperCase()
    ),
  };
}

const NOOP = () => {};

interface AnalysisDetailSubPageProps {
  entry: TrackRecordEntryDto;
  livePrice?: number | null;
  reviewing: boolean;
  alerts: AlertDto[];
  alertsChecking: boolean;
  alertSubmitting: boolean;
  onBack: () => void;
  onOpenJournal: (entry: TrackRecordEntryDto, mode: "enter" | "close") => void;
  onOpenFullChart: (entry: TrackRecordEntryDto) => void;
  onGenerateReview: (predictionId: string) => void;
  onQuickWatch: (entry: TrackRecordEntryDto) => void;
  onCreateAlertForEntry: (payload: {
    entry: TrackRecordEntryDto;
    condition: AlertCondition;
    target_price: number;
    proximity_percent: number;
  }) => Promise<void>;
  onCheckAlerts: () => void;
  onDeleteAlert: (id: string) => void;
  onSaveNotificationSettings: (
    predictionId: string,
    settings: PredictionNotificationSettingsDto
  ) => Promise<void>;
}

const NOTIF_EVENT_META: Record<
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

const SOURCE_CATEGORY_LABEL: Record<string, string> = {
  news: "News",
  market_data: "Market Data",
  indicators: "Indicators",
  fundamentals: "Fundamentals",
};

export function AnalysisDetailSubPage({
  entry,
  livePrice,
  reviewing,
  alerts,
  alertsChecking,
  alertSubmitting,
  onBack,
  onOpenJournal,
  onOpenFullChart,
  onGenerateReview,
  onQuickWatch,
  onCreateAlertForEntry,
  onCheckAlerts,
  onDeleteAlert,
  onSaveNotificationSettings,
}: AnalysisDetailSubPageProps) {
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [chartLoading, setChartLoading] = useState(true);
  const [chartError, setChartError] = useState<string | null>(null);
  const [latestTick, setLatestTick] = useState<LiveCandleTick | null>(null);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>("connecting");
  const [mainHeight, setMainHeight] = useState(() =>
    typeof window !== "undefined" && window.innerWidth < 640 ? 340 : 440
  );
  const [subHeights, setSubHeights] = useState<Record<string, number>>({});
  const [alertCond, setAlertCond] = useState<AlertCondition>("price_near_sl");
  const [alertPrice, setAlertPrice] = useState("");
  const [alertProximity, setAlertProximity] = useState("1.0");
  const [alertFormError, setAlertFormError] = useState<string | null>(null);
  const [notifPrefs, setNotifPrefs] =
    useState<PredictionNotificationSettingsDto>(() =>
      entry.notification_settings
        ? {
            in_app_enabled: entry.notification_settings.in_app_enabled,
            email_enabled: entry.notification_settings.email_enabled,
            events: {
              ...DEFAULT_PREDICTION_NOTIFICATION_SETTINGS.events,
              ...entry.notification_settings.events,
            },
          }
        : DEFAULT_PREDICTION_NOTIFICATION_SETTINGS
    );
  const [notifSaving, setNotifSaving] = useState(false);
  const [notifFeedback, setNotifFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    setNotifPrefs(
      entry.notification_settings
        ? {
            in_app_enabled: entry.notification_settings.in_app_enabled,
            email_enabled: entry.notification_settings.email_enabled,
            events: {
              ...DEFAULT_PREDICTION_NOTIFICATION_SETTINGS.events,
              ...entry.notification_settings.events,
            },
          }
        : DEFAULT_PREDICTION_NOTIFICATION_SETTINGS
    );
    setNotifFeedback(null);
  }, [entry.id, entry.notification_settings]);

  async function handleSaveNotifPrefs() {
    setNotifSaving(true);
    setNotifFeedback(null);
    try {
      await onSaveNotificationSettings(entry.id, notifPrefs);
      setNotifFeedback({
        type: "ok",
        text: "Notification preferences saved for this prediction.",
      });
    } catch (err) {
      setNotifFeedback({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not save notification settings.",
      });
    } finally {
      setNotifSaving(false);
    }
  }

  useEffect(() => {
    const defaultPx =
      entry.stop_loss ?? entry.targets[0]?.price ?? entry.entry_price;
    setAlertCond(entry.stop_loss !== null ? "price_near_sl" : "price_above");
    setAlertPrice(
      defaultPx && Number.isFinite(defaultPx) && defaultPx > 0
        ? String(Number(defaultPx.toPrecision(6)))
        : ""
    );
    setAlertProximity("1.0");
    setAlertFormError(null);
  }, [entry.id, entry.stop_loss, entry.targets, entry.entry_price]);

  const indicatorPlan = useMemo(() => deriveAiIndicators(entry), [entry]);

  useEffect(() => {
    let cancelled = false;
    setChartLoading(true);
    setChartError(null);
    setLatestTick(null);

    fetchMarketCandles(entry.symbol, entry.timeframe, 260, entry.market)
      .then((res) => {
        if (cancelled) return;
        const mapped: OhlcvCandle[] = res.candles
          .map((c) => ({
            time: Number(c.time),
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            volume: Number(c.volume),
          }))
          .filter(
            (c) =>
              Number.isFinite(c.time) &&
              Number.isFinite(c.open) &&
              Number.isFinite(c.close)
          );
        setCandles(mapped);
      })
      .catch(() => {
        if (!cancelled) {
          setChartError("Unable to load live chart candles for this analysis.");
        }
      })
      .finally(() => {
        if (!cancelled) setChartLoading(false);
      });

    const unsub = subscribeToLiveCandles(
      entry.symbol,
      entry.timeframe,
      entry.market,
      (tick) => {
        if (!cancelled) setLatestTick(tick);
      },
      (status) => {
        if (!cancelled) setWsStatus(status);
      }
    );

    return () => {
      cancelled = true;
      unsub();
    };
  }, [entry.symbol, entry.timeframe, entry.market]);

  const badge = statusBadge(entry);
  const clampedConfidence = Math.max(
    0,
    Math.min(100, Math.round(entry.confidence ?? 0))
  );
  const confRingRadius = 26;
  const confRingCircumference = 2 * Math.PI * confRingRadius;
  const confRingOffset =
    confRingCircumference * (1 - clampedConfidence / 100);
  const confTierColor =
    clampedConfidence >= 72
      ? {
          stroke: "#10b981",
          text: "text-emerald-500 dark:text-emerald-400",
        }
      : clampedConfidence >= 55
        ? {
            stroke: "#f59e0b",
            text: "text-amber-500 dark:text-amber-400",
          }
        : {
            stroke: "#94a3b8",
            text: "text-ink-secondary",
          };
  const isDrawing = entry.source_mode === "drawing";
  const isLong = entry.direction === "long";
  const isShort = entry.direction === "short";
  const canEnterRealMoney = isLong || isShort;
  const journal = entry.trade_journal;
  const isRealMoney = Boolean(journal?.entered_real_money);
  const isRealOpen = isRealMoney && journal?.trade_state === "open";
  const isRealClosed = isRealMoney && journal?.trade_state === "closed";
  const floating = isRealOpen
    ? computeUnrealizedPnl(entry, latestTick?.close ?? livePrice)
    : null;

  const outcomeStatus = entry.outcome?.outcome_status ?? entry.status;
  const needsOutcomeReview =
    outcomeStatus === "hit_sl" ||
    outcomeStatus === "untriggered" ||
    outcomeStatus === "expired";

  const reviewHeading =
    outcomeStatus === "untriggered"
      ? "Invalidation / Untriggered AI Review"
      : outcomeStatus === "expired"
        ? "Expired Setup AI Review"
        : "Stop-Loss Post-Outcome AI Review";

  const reviewAccent =
    outcomeStatus === "hit_sl"
      ? "border-rose-500/35 bg-rose-500/[0.06]"
      : outcomeStatus === "untriggered"
        ? "border-amber-500/35 bg-amber-500/[0.06]"
        : "border-subtle bg-surface-muted/35";

  const createdLabel = (() => {
    const d = new Date(entry.created_at);
    return Number.isNaN(d.getTime())
      ? ""
      : d.toLocaleString(undefined, {
          month: "short",
          day: "numeric",
          year: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        });
  })();

  const directionSurface = isLong
    ? "tr-card-long border-l-emerald-500"
    : isShort
      ? "tr-card-short border-l-rose-500"
      : "tr-card-notrade border-l-amber-500";

  const canWatchQuick =
    canEnterRealMoney &&
    (entry.status === "active" || entry.status === "pending_confirmation");

  const entryAlerts = useMemo(
    () =>
      alerts.filter(
        (a) =>
          a.prediction_id === entry.id ||
          (a.symbol.toUpperCase() === entry.symbol.toUpperCase() &&
            a.market === entry.market)
      ),
    [alerts, entry.id, entry.symbol, entry.market]
  );

  const sourcesUsed = Array.isArray(entry.sources_used)
    ? entry.sources_used
    : [];

  async function handleAlertSubmit(e: FormEvent) {
    e.preventDefault();
    const px = Number(alertPrice);
    if (!Number.isFinite(px) || px <= 0) {
      setAlertFormError("Enter a valid positive target price.");
      return;
    }
    setAlertFormError(null);
    await onCreateAlertForEntry({
      entry,
      condition: alertCond,
      target_price: px,
      proximity_percent: Number(alertProximity) || 1.0,
    });
  }

  return (
    <div className="tr-fade-up space-y-4 pb-8">
      {/* Sub-Page Header */}
      <section
        className={`rounded-2xl border border-subtle border-l-[3px] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none ${directionSurface}`}
      >
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 space-y-2.5">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 rounded-lg border border-subtle bg-surface px-3.5 py-2 text-xs font-bold text-ink shadow-sm transition hover:border-brand/60 hover:text-brand-text"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M19 12H5" />
                  <path d="m12 19-7-7 7-7" />
                </svg>
                <span>Back to Watcher</span>
              </button>

              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-mono text-xl font-bold text-ink sm:text-2xl">
                  {entry.symbol}
                </h1>
                <span className="rounded-md bg-surface-muted px-2 py-0.5 text-[11px] font-semibold uppercase text-ink-secondary">
                  {entry.market} · {entry.timeframe}
                </span>
                <span className="rounded-md bg-surface-muted px-2 py-0.5 text-[11px] font-semibold text-ink-secondary">
                  {isDrawing ? "Drawing Mode" : "AI Mode"}
                </span>
                {canEnterRealMoney && (
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-bold uppercase ${
                      isLong
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : "bg-rose-500/15 text-rose-500"
                    }`}
                  >
                    {isLong ? "Long" : "Short"}
                  </span>
                )}
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}
                >
                  {badge.label}
                </span>
                <span className="text-[11px] text-ink-muted">{createdLabel}</span>
              </div>

              <p className="text-xs font-medium text-ink-secondary sm:text-sm">
                {entry.headline}
              </p>
            </div>

            <div
              className="relative flex h-16 w-16 shrink-0 items-center justify-center sm:hidden"
              aria-label={`${clampedConfidence}% confidence`}
            >
              <svg
                width="64"
                height="64"
                viewBox="0 0 64 64"
                className="-rotate-90"
              >
                <circle
                  cx="32"
                  cy="32"
                  r={confRingRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4.5"
                  className="text-subtle/70"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={confRingRadius}
                  fill="none"
                  stroke={confTierColor.stroke}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={confRingCircumference}
                  strokeDashoffset={confRingOffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
                <span className={`font-mono text-sm font-bold ${confTierColor.text}`}>
                  {clampedConfidence}%
                </span>
                <span className="mt-0.5 text-[8px] font-medium text-ink-muted">
                  Confidence
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div
              className="relative hidden h-16 w-16 shrink-0 items-center justify-center sm:flex"
              aria-label={`${clampedConfidence}% confidence`}
            >
              <svg
                width="64"
                height="64"
                viewBox="0 0 64 64"
                className="-rotate-90"
              >
                <circle
                  cx="32"
                  cy="32"
                  r={confRingRadius}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="4.5"
                  className="text-subtle/70"
                />
                <circle
                  cx="32"
                  cy="32"
                  r={confRingRadius}
                  fill="none"
                  stroke={confTierColor.stroke}
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeDasharray={confRingCircumference}
                  strokeDashoffset={confRingOffset}
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center leading-none">
                <span className={`font-mono text-sm font-bold ${confTierColor.text}`}>
                  {clampedConfidence}%
                </span>
                <span className="mt-0.5 text-[8px] font-medium text-ink-muted">
                  Confidence
                </span>
              </div>
            </div>
            {isRealOpen ? (
              <button
                type="button"
                onClick={() => onOpenJournal(entry, "close")}
                className="rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
              >
                Close Trade
              </button>
            ) : isRealClosed ? (
              <button
                type="button"
                onClick={() => onOpenJournal(entry, "close")}
                className="rounded-lg border border-subtle bg-surface-muted/60 px-3.5 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
              >
                Edit Journal
              </button>
            ) : (
              <button
                type="button"
                disabled={!canEnterRealMoney}
                onClick={() => onOpenJournal(entry, "enter")}
                className="rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40"
              >
                Enter Trade
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenFullChart(entry)}
              className="rounded-lg border border-subtle bg-surface-muted/60 px-3.5 py-2 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              Open Full Chart →
            </button>
          </div>
        </div>
      </section>

      {/* View-Only Live Chart with AI Drawings & Relevant Indicators */}
      <section className="overflow-hidden rounded-2xl border border-subtle bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex h-2 w-2 rounded-full ${
                wsStatus === "connected" ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            <span className="text-xs font-bold text-ink">
              View-Only Live Chart
            </span>
            <span className="rounded bg-surface-muted px-2 py-0.5 text-[10px] font-semibold text-ink-muted">
              AI Drawings &amp; Indicators Only
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {indicatorPlan.labels.slice(0, 6).map((label) => (
              <span
                key={label}
                className="rounded border border-subtle bg-surface-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary"
              >
                {label}
              </span>
            ))}
          </div>
        </div>

        <div className="p-2">
          {chartLoading ? (
            <div className="flex h-[440px] items-center justify-center rounded-xl bg-canvas/40 text-xs text-ink-muted">
              Loading live {entry.symbol} ({entry.timeframe}) chart...
            </div>
          ) : chartError ? (
            <div className="flex h-[320px] items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/5 px-4 text-xs text-rose-500">
              {chartError}
            </div>
          ) : (
            <TradingChart
              symbol={entry.symbol}
              timeframe={entry.timeframe}
              market={entry.market}
              candles={candles}
              latestTick={latestTick}
              chartType="candles"
              scaleMode="normal"
              autoScale={true}
              resetSignal={0}
              activeOverlays={indicatorPlan.overlays}
              activeOscillators={indicatorPlan.oscillators}
              indicatorSettings={DEFAULT_INDICATOR_SETTINGS}
              appearance={DEFAULT_CHART_APPEARANCE}
              activeTool="cursor"
              defaultDrawingStyle={DEFAULT_DRAWING_STYLE}
              magnetMode={false}
              drawings={[]}
              hideDrawings={false}
              lockDrawings={true}
              selectedDrawingId={null}
              mainHeight={mainHeight}
              subHeights={subHeights}
              predictionOverlay={
                canEnterRealMoney
                  ? {
                      id: entry.id,
                      direction: entry.direction as "long" | "short",
                      entry: entry.entry_price,
                      stopLoss: entry.stop_loss,
                      targets: entry.targets,
                      createdAt: entry.created_at,
                      timeframe: entry.timeframe,
                      timeHorizonHours: entry.time_horizon_hours ?? null,
                      entryZone: entry.entry_zone ?? null,
                      executionPlan: entry.execution_plan ?? null,
                      compareMode: true,
                      hideConfirmationHud: true,
                      chartTools: entry.chart_tools ?? null,
                    }
                  : null
              }
              onMainHeightChange={setMainHeight}
              onSubHeightChange={(oscId, h) =>
                setSubHeights((prev) => ({ ...prev, [oscId]: h }))
              }
              onSelectDrawing={NOOP}
              onAddDrawing={NOOP}
              onDeleteDrawing={NOOP}
              onToolComplete={NOOP}
            />
          )}
        </div>
      </section>

      {/* Post-Outcome AI Review (SL Hit / Invalidated / Expired) — Placed Below Chart */}
      {needsOutcomeReview && (
        <section className={`rounded-2xl border p-4 sm:p-5 ${reviewAccent}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-ink">{reviewHeading}</h2>
              {entry.outcome?.realized_r !== null &&
                entry.outcome?.realized_r !== undefined && (
                  <p className="mt-0.5 font-mono text-[11px] font-semibold text-ink-secondary">
                    Realized Outcome:{" "}
                    <span
                      className={
                        entry.outcome.realized_r >= 0
                          ? "text-emerald-500"
                          : "text-rose-500"
                      }
                    >
                      {entry.outcome.realized_r > 0 ? "+" : ""}
                      {entry.outcome.realized_r}R
                    </span>
                    {entry.outcome.closed_price !== null
                      ? ` · Closed @ $${fmtPrice(entry.outcome.closed_price)}`
                      : ""}
                  </p>
                )}
            </div>
            <button
              type="button"
              disabled={reviewing}
              onClick={() => onGenerateReview(entry.id)}
              className="rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-50"
            >
              {reviewing
                ? "Generating..."
                : entry.outcome?.ai_review_text
                  ? "Regenerate Review"
                  : "Generate AI Review"}
            </button>
          </div>

          {(entry.no_trade_reason || entry.invalidation_basis) && (
            <p className="mt-2.5 text-xs text-ink-secondary">
              <strong className="text-ink">Trigger / Invalidation Basis:</strong>{" "}
              {entry.no_trade_reason || entry.invalidation_basis}
            </p>
          )}

          {entry.outcome?.ai_review_text ? (
            <p className="mt-3 whitespace-pre-line rounded-xl border border-subtle/70 bg-surface/80 p-3.5 text-xs leading-relaxed text-ink-secondary">
              {entry.outcome.ai_review_text}
            </p>
          ) : (
            <p className="mt-2.5 text-xs text-ink-muted">
              No AI review has been generated for this{" "}
              {outcomeStatus === "untriggered"
                ? "invalidated/untriggered"
                : outcomeStatus === "expired"
                  ? "expired"
                  : "stop-loss"}{" "}
              setup yet. Click <strong>Generate AI Review</strong> to analyze
              what happened in live price action.
            </p>
          )}
        </section>
      )}

      {/* Balanced Top Breakdown Grid: Equal-Height Left (2/3) + Right Stack (1/3) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:items-stretch">
        {/* Left 2/3: Full AI Analysis */}
        <section className="flex min-w-0 flex-col rounded-2xl border border-subtle bg-surface p-4 sm:p-5 lg:col-span-2">
          <h2 className="text-sm font-bold text-ink">Full AI Analysis</h2>
          <p className="mt-2 whitespace-pre-line break-words text-xs leading-relaxed text-ink-secondary sm:text-sm">
            {entry.explanation}
          </p>

          {(entry.key_factors.bullish.length > 0 ||
            entry.key_factors.bearish.length > 0) && (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0 rounded-xl border border-emerald-500/25 bg-emerald-500/[0.04] p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                  Bullish Factors
                </p>
                {entry.key_factors.bullish.length === 0 ? (
                  <p className="mt-1.5 text-xs text-ink-muted">None listed.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 break-words text-xs leading-relaxed text-ink-secondary">
                    {entry.key_factors.bullish.map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500/80" />
                        <span className="min-w-0">{f}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="min-w-0 rounded-xl border border-rose-500/25 bg-rose-500/[0.04] p-3.5">
                <p className="text-[11px] font-bold uppercase tracking-wide text-rose-500">
                  Bearish Factors
                </p>
                {entry.key_factors.bearish.length === 0 ? (
                  <p className="mt-1.5 text-xs text-ink-muted">None listed.</p>
                ) : (
                  <ul className="mt-2 space-y-1.5 break-words text-xs leading-relaxed text-ink-secondary">
                    {entry.key_factors.bearish.map((f, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500/80" />
                        <span className="min-w-0">{f}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {entry.risk_warnings.length > 0 && (
            <div className="mt-4 min-w-0 rounded-xl border border-amber-500/30 bg-amber-500/[0.05] p-3.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">
                Risk Warnings
              </p>
              <ul className="mt-2 space-y-1.5 break-words text-xs leading-relaxed text-ink-secondary">
                {entry.risk_warnings.map((w, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500/80" />
                    <span className="min-w-0">{w}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Right 1/3: Trade Plan, Technical Context, Real-Money Journal & Alerts */}
        <div className="flex min-w-0 flex-col gap-4">
          <section className="rounded-2xl border border-subtle bg-surface p-4">
            <h2 className="text-sm font-bold text-ink">Trade Plan</h2>
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted/45 px-3 py-2">
                <span className="text-ink-muted">Entry Price</span>
                <span className="font-mono font-bold text-ink">
                  ${fmtPrice(entry.entry_price)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted/45 px-3 py-2">
                <span className="text-ink-muted">Stop-Loss</span>
                <span className="font-mono font-bold text-rose-500">
                  {entry.stop_loss !== null ? `$${fmtPrice(entry.stop_loss)}` : "—"}
                </span>
              </div>
              {entry.targets.map((t) => (
                <div
                  key={t.target_index}
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted/45 px-3 py-2"
                >
                  <span className="truncate text-ink-muted">
                    {t.hit ? "✓ " : ""}
                    {t.label} ({t.risk_reward}R)
                  </span>
                  <span className="shrink-0 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    ${fmtPrice(t.price)}
                  </span>
                </div>
              ))}
              <div className="flex items-center justify-between border-t border-subtle pt-2 text-[11px]">
                <span className="text-ink-muted">Confidence</span>
                <span className="font-mono font-bold text-ink">
                  {entry.confidence}%
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-ink-muted">Model</span>
                <span className="truncate font-mono text-ink-secondary">
                  {entry.model_used}
                </span>
              </div>
            </div>
          </section>

          {(entry.technical_summary || entry.mtf_alignment) && (
            <section className="rounded-2xl border border-subtle bg-surface p-4">
              <h2 className="text-sm font-bold text-ink">Technical Context</h2>
              <div className="mt-3 space-y-1.5 text-xs">
                {entry.technical_summary && (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink-muted">Rating</span>
                      <span className="font-semibold capitalize text-ink">
                        {entry.technical_summary.rating.replace(/_/g, " ")} (
                        {entry.technical_summary.score})
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink-muted">Structure</span>
                      <span className="capitalize text-ink">
                        {entry.technical_summary.marketStructure.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink-muted">Wyckoff</span>
                      <span className="capitalize text-ink">
                        {entry.technical_summary.wyckoffPhase.replace(/_/g, " ")}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-ink-muted">Regime</span>
                      <span className="capitalize text-ink">
                        {entry.technical_summary.regime.replace(/_/g, " ")}
                      </span>
                    </div>
                  </>
                )}
                {entry.mtf_alignment && (
                  <div className="flex items-center justify-between gap-2 border-t border-subtle pt-2">
                    <span className="text-ink-muted">MTF Alignment</span>
                    <span className="font-semibold capitalize text-ink">
                      {entry.mtf_alignment.overallBias.replace(/_/g, " ")} (
                      {entry.mtf_alignment.confluenceScore})
                    </span>
                  </div>
                )}
              </div>
            </section>
          )}

          {isRealMoney && journal && (
            <section className="rounded-2xl border border-subtle bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink">
                  Real-Money Journal
                </h2>
                <button
                  type="button"
                  onClick={() =>
                    onOpenJournal(entry, isRealOpen ? "enter" : "close")
                  }
                  className="text-[11px] font-semibold text-brand-text hover:underline"
                >
                  Edit
                </button>
              </div>
              <div className="mt-3 space-y-1.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-ink-muted">Invested</span>
                  <span className="font-mono font-semibold text-ink">
                    {fmtUsd(journal.invested_amount_usd)} · {journal.leverage}×
                  </span>
                </div>
                {journal.actual_entry_price && (
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Actual Entry</span>
                    <span className="font-mono text-ink">
                      ${fmtPrice(journal.actual_entry_price)}
                    </span>
                  </div>
                )}
                {isRealClosed && journal.actual_exit_price && (
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Actual Exit</span>
                    <span className="font-mono text-ink">
                      ${fmtPrice(journal.actual_exit_price)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between gap-2 border-t border-subtle pt-2 font-mono font-bold">
                  <span className="font-sans font-medium text-ink-muted">
                    {isRealClosed ? "Realized PnL" : "Unrealized PnL"}
                  </span>
                  {isRealClosed ? (
                    <span
                      className={
                        (journal.realized_pnl_usd ?? 0) >= 0
                          ? "text-emerald-500"
                          : "text-rose-500"
                      }
                    >
                      {fmtUsd(journal.realized_pnl_usd ?? 0, true)} (
                      {fmtPct(journal.realized_pnl_pct ?? 0, true)})
                    </span>
                  ) : floating ? (
                    <span
                      className={
                        floating.pnlUsd >= 0
                          ? "text-emerald-500"
                          : "text-rose-500"
                      }
                    >
                      {fmtUsd(floating.pnlUsd, true)} (
                      {fmtPct(floating.pnlPct, true)})
                    </span>
                  ) : (
                    <span className="text-ink-muted">Pending...</span>
                  )}
                </div>
                {journal.mistake_tag && (
                  <p className="break-words pt-1 text-[11px] text-ink-secondary">
                    <strong className="text-ink">Tag:</strong>{" "}
                    {journal.mistake_tag}
                  </p>
                )}
                {journal.notes && (
                  <p className="break-words pt-1 text-[11px] text-ink-secondary">
                    <strong className="text-ink">Notes:</strong> {journal.notes}
                  </p>
                )}
              </div>
            </section>
          )}

          {/* Price Alerts · Right Column beside Trade Plan */}
          <section className="flex flex-1 flex-col rounded-2xl border border-subtle bg-surface p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink">
                Price Alerts
              </h2>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={!canWatchQuick}
                  onClick={() => onQuickWatch(entry)}
                  title={
                    canWatchQuick
                      ? "Auto-create proximity alerts for SL & TP1"
                      : "Quick-watch is only available for active or awaiting setups"
                  }
                  className="rounded-lg border border-subtle bg-surface-muted/60 px-2 py-1 text-[10px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                >
                  + SL/TP1
                </button>
                <button
                  type="button"
                  disabled={alertsChecking}
                  onClick={onCheckAlerts}
                  className="rounded-lg border border-subtle bg-surface-muted/60 px-2 py-1 text-[10px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-50"
                >
                  {alertsChecking ? "..." : "Check"}
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleAlertSubmit(e)}
              className="mt-3 space-y-2.5"
            >
              <ScreenerDropdown
                label="Condition"
                value={alertCond}
                options={[
                  { value: "price_near_sl", label: "Near Stop-Loss" },
                  { value: "price_near_target", label: "Near Target" },
                  { value: "price_above", label: "Price Above" },
                  { value: "price_below", label: "Price Below" },
                ]}
                onChange={(val) => setAlertCond(val as AlertCondition)}
              />
              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Target Price ($)
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={alertPrice}
                    onChange={(e) => setAlertPrice(e.target.value)}
                    placeholder="0.00"
                    required
                    className="w-full min-w-0 rounded-lg border border-subtle bg-surface-muted/70 px-2.5 py-2 font-mono text-xs text-ink focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand/40"
                  />
                </label>
                <label className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Proximity (%)
                  </span>
                  <input
                    type="number"
                    step="0.1"
                    min="0.1"
                    max="20"
                    value={alertProximity}
                    onChange={(e) => setAlertProximity(e.target.value)}
                    placeholder="1.0"
                    className="w-full min-w-0 rounded-lg border border-subtle bg-surface-muted/70 px-2.5 py-2 font-mono text-xs text-ink focus:border-brand focus:outline-none focus:ring-1 focus:ring-brand/40"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={alertSubmitting}
                className="w-full rounded-lg bg-brand px-3 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:opacity-50"
              >
                {alertSubmitting ? "Adding..." : "+ Set Alert"}
              </button>
            </form>
            {alertFormError && (
              <p className="mt-2 text-xs text-rose-500">{alertFormError}</p>
            )}

            {entryAlerts.length === 0 ? (
              <div className="mt-3 flex flex-1 items-center justify-center rounded-xl border border-dashed border-subtle p-4 text-center text-[11px] text-ink-muted">
                No alerts set for {entry.symbol} yet.
              </div>
            ) : (
              <div className="mt-3 flex-1 space-y-2">
                {entryAlerts.map((a) => {
                  const isEvent = String(a.condition).startsWith("event:");
                  return (
                    <div
                      key={a.id}
                      className={`rounded-xl border px-3 py-2 text-[11px] ${
                        a.is_triggered
                          ? isEvent
                            ? "border-brand/35 bg-brand/10"
                            : "border-rose-500/35 bg-rose-500/10"
                          : "border-subtle bg-surface-muted/30"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold uppercase text-ink">
                          {conditionLabel(a.condition)}
                        </span>
                        <button
                          type="button"
                          onClick={() => onDeleteAlert(a.id)}
                          className="shrink-0 text-[10px] font-semibold text-ink-muted hover:text-rose-500"
                        >
                          Dismiss
                        </button>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                        {!isEvent && (
                          <span className="font-mono text-ink-secondary">
                            ${fmtPrice(a.target_price)} (±{a.proximity_percent}%)
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold uppercase ${
                            a.is_triggered
                              ? isEvent
                                ? "text-brand-text"
                                : "text-rose-500"
                              : "text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {a.is_triggered
                            ? isEvent
                              ? "Event"
                              : "Triggered"
                            : "Watching"}
                        </span>
                      </div>
                      {a.message && (
                        <p className="mt-1 break-words text-ink-secondary">
                          {a.message}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Full-Width: Per-Prediction Alert & Email Preferences */}
      <section className="rounded-2xl border border-subtle bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">
              Alert &amp; Email Preferences
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              Choose In-App (web) and Email delivery separately for this
              prediction. Web notifications are ON by default; Email is OFF by
              default.
            </p>
          </div>
          <span className="rounded-full border border-subtle bg-surface-muted/60 px-2.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
            Web: {notifPrefs.in_app_enabled ? "ON" : "OFF"} · Email:{" "}
            {notifPrefs.email_enabled ? "ON" : "OFF"}
          </span>
        </div>

        <div className="mt-4 space-y-2 rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="text-xs font-bold text-ink">
              Enable Web (In-App) Notifications
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.in_app_enabled}
              onChange={(e) =>
                setNotifPrefs((p) => ({
                  ...p,
                  in_app_enabled: e.target.checked,
                }))
              }
              className="h-4 w-4 rounded accent-emerald-500"
            />
          </label>
          <label className="flex cursor-pointer items-center justify-between gap-3">
            <span className="text-xs font-semibold text-ink-secondary">
              Enable Email Notifications for this prediction
            </span>
            <input
              type="checkbox"
              checked={notifPrefs.email_enabled}
              onChange={(e) => {
                const enabled = e.target.checked;
                setNotifPrefs((p) => {
                  const hasAnyEmailEnabled = Object.values(p.events).some(
                    (ev) => ev?.email
                  );
                  if (enabled && !hasAnyEmailEnabled) {
                    const nextEvents = { ...p.events };
                    for (const coreKey of [
                      "entry_confirmed",
                      "tp1_hit",
                      "tp2_hit",
                      "sl_hit",
                    ] as const) {
                      nextEvents[coreKey] = {
                        ...(nextEvents[coreKey] ?? { in_app: true, email: false }),
                        email: true,
                      };
                    }
                    return {
                      ...p,
                      email_enabled: true,
                      events: nextEvents,
                    };
                  }
                  return {
                    ...p,
                    email_enabled: enabled,
                  };
                });
              }}
              className="h-4 w-4 rounded accent-amber-500"
            />
          </label>
        </div>

        <div className="mt-4 space-y-2">
          <div className="grid grid-cols-[minmax(0,1fr)_64px_64px] items-center px-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            <span>Event</span>
            <span className="text-center">In-App</span>
            <span className="text-center">Email</span>
          </div>
          {NOTIFICATION_EVENT_KEYS.map((key) => {
            const meta = NOTIF_EVENT_META[key];
            const row = notifPrefs.events[key] ?? { in_app: true, email: false };
            return (
              <div
                key={key}
                className="grid grid-cols-[minmax(0,1fr)_64px_64px] items-center gap-2 rounded-xl border border-subtle bg-surface-muted/25 px-3 py-2.5"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink">{meta.title}</p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {meta.desc}
                  </p>
                </div>
                <div className="flex justify-center">
                  <input
                    type="checkbox"
                    checked={row.in_app}
                    disabled={!notifPrefs.in_app_enabled}
                    onChange={() =>
                      setNotifPrefs((prev) => ({
                        ...prev,
                        events: {
                          ...prev.events,
                          [key]: { ...row, in_app: !row.in_app },
                        },
                      }))
                    }
                    aria-label={`${meta.title} web notification`}
                    className="h-4 w-4 rounded accent-emerald-500 disabled:opacity-40"
                  />
                </div>
                <div className="flex justify-center">
                  <input
                    type="checkbox"
                    checked={row.email}
                    disabled={!notifPrefs.email_enabled}
                    onChange={() =>
                      setNotifPrefs((prev) => ({
                        ...prev,
                        events: {
                          ...prev.events,
                          [key]: { ...row, email: !row.email },
                        },
                      }))
                    }
                    aria-label={`${meta.title} email notification`}
                    className="h-4 w-4 rounded accent-amber-500 disabled:opacity-40"
                  />
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          {notifFeedback ? (
            <p
              className={`text-xs font-medium ${
                notifFeedback.type === "ok"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-rose-500"
              }`}
            >
              {notifFeedback.text}
            </p>
          ) : (
            <span />
          )}
          <button
            type="button"
            disabled={notifSaving}
            onClick={() => void handleSaveNotifPrefs()}
            className="cm-gold-btn rounded-lg px-4 py-2 text-xs font-bold disabled:opacity-60"
          >
            {notifSaving ? "Saving..." : "Save Notification Settings"}
          </button>
        </div>
      </section>

      {/* Full-Width: Analysis Resources & Data Sources */}
      <section className="rounded-2xl border border-subtle bg-surface p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-ink">
              Analysis Resources &amp; Data Sources
            </h2>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              News articles, market feeds, technical indicators, and fundamental
              signals referenced by this analysis.
            </p>
          </div>
          <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
            {sourcesUsed.length} source{sourcesUsed.length === 1 ? "" : "s"}
          </span>
        </div>

        {sourcesUsed.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-subtle p-4 text-center text-xs text-ink-muted">
            No external resource metadata was recorded for this setup.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-subtle/70 border-t border-subtle">
            {sourcesUsed.map((src, idx) => (
              <li
                key={`${src.name}-${idx}`}
                className="flex flex-col gap-1.5 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wide text-brand-text">
                      {SOURCE_CATEGORY_LABEL[src.category] ?? src.category}
                    </span>
                    {src.dataQuality && (
                      <>
                        <span className="text-ink-muted/40">·</span>
                        <span className="text-[10px] font-semibold uppercase text-ink-muted">
                          {src.dataQuality}
                        </span>
                      </>
                    )}
                    <span className="text-ink-muted/40">·</span>
                    <span className="break-words text-xs font-semibold text-ink">
                      {src.name}
                    </span>
                  </div>
                  <p className="mt-1 break-words text-xs leading-relaxed text-ink-secondary">
                    {src.detail}
                  </p>
                </div>
                {src.url && (
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex shrink-0 items-center gap-1 self-start text-[11px] font-semibold text-brand-text hover:underline"
                  >
                    <span>Open</span>
                    <span>↗</span>
                  </a>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Full-Width: Multi-Agent Reasoning Pipeline */}
      {Array.isArray(entry.agent_steps) && entry.agent_steps.length > 0 && (
        <section className="rounded-2xl border border-subtle bg-surface p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-ink">
              Vector Engine — Multi-Agent Pipeline
            </h2>
            <span className="rounded-full bg-surface-muted px-2.5 py-0.5 text-[10px] font-semibold text-ink-secondary">
              {entry.agent_steps.length} step
              {entry.agent_steps.length === 1 ? "" : "s"}
            </span>
          </div>
          <ol className="mt-3 divide-y divide-subtle/70 border-t border-subtle">
            {entry.agent_steps.map((step, idx) => {
              const v = step.verdict.toLowerCase();
              const verdictCls =
                v === "bullish" || v === "approved"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : v === "bearish" || v === "rejected"
                    ? "text-rose-500"
                    : v === "caution"
                      ? "text-amber-600 dark:text-amber-400"
                      : "text-ink-muted";
              return (
                <li
                  key={`${step.agent}-${idx}`}
                  className="flex items-start gap-3 py-3"
                >
                  <span className="mt-0.5 font-mono text-[11px] font-bold text-ink-muted">
                    {String(idx + 1).padStart(2, "0")}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-ink">
                        {step.agent}
                      </span>
                      <span
                        className={`font-mono text-[10px] font-bold uppercase ${verdictCls}`}
                      >
                        {step.verdict}
                        {step.score !== null ? ` · ${step.score}` : ""}
                      </span>
                    </div>
                    <p className="mt-1 break-words text-xs leading-relaxed text-ink-secondary">
                      {step.summary}
                    </p>
                    {Array.isArray(step.highlights) &&
                      step.highlights.length > 0 && (
                        <ul className="mt-1.5 space-y-1 text-[11px] text-ink-muted">
                          {step.highlights.map((h, hi) => (
                            <li key={hi} className="flex items-start gap-2">
                              <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-ink-muted/60" />
                              <span className="min-w-0 break-words">{h}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}
