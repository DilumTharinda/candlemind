import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import type {
  ChatMessageDto,
  MarketCategory,
  PredictionDto,
} from "../../lib/api";

interface Props {
  open: boolean;
  initialTab?: "prediction" | "chat";
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  minRiskReward: number;
  activeModel?: string;
  loading: boolean;
  error: string | null;
  prediction: PredictionDto | null;
  history: PredictionDto[];
  showOverlay: boolean;
  chatMessages: ChatMessageDto[];
  chatLoading: boolean;
  chatError: string | null;
  onMinRiskRewardChange: (val: number) => void;
  onAnalyze: (forceRefresh?: boolean) => void;
  onSendChat: (message: string) => void;
  onDeleteChatMessage: (messageId: string) => void;
  onClearChat: () => void;
  onSelectHistory: (pred: PredictionDto) => void;
  onDeletePrediction: (predictionId: string) => void;
  onQuickWatchAlerts?: (pred: PredictionDto) => Promise<void> | void;
  onToggleOverlay: () => void;
  onClose: () => void;
}

const QUICK_PROMPTS = [
  "What are the best coins to trade today?",
  "Analyze market fundamentals, macro & sentiment",
  "Compare BTC, ETH, and SOL technical setups",
  "What invalidates the active chart setup?",
];

function fmtPrice(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  if (n >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(2);
  return n.toFixed(4);
}

function directionBadge(dir: PredictionDto["direction"]): {
  label: string;
  cls: string;
} {
  if (dir === "long") {
    return {
      label: "LONG SETUP",
      cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40",
    };
  }
  if (dir === "short") {
    return {
      label: "SHORT SETUP",
      cls: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/40",
    };
  }
  return {
    label: "NO TRADE",
    cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40",
  };
}

const PANEL_WIDTH_STORAGE_KEY = "candlemind_ai_panel_width";

const MIN_PANEL_WIDTH = 380;
const MAX_PANEL_WIDTH = 680;

function readPanelWidth(): number {
  try {
    const n = Number(localStorage.getItem(PANEL_WIDTH_STORAGE_KEY));
    if (Number.isFinite(n) && n >= MIN_PANEL_WIDTH && n <= MAX_PANEL_WIDTH) {
      return n;
    }
  } catch {
    // ignore
  }
  return 400;
}

export function PredictionPanel({
  open,
  initialTab = "prediction",
  symbol,
  market,
  timeframe,
  minRiskReward,
  activeModel,
  loading,
  error,
  prediction,
  history,
  showOverlay,
  chatMessages,
  chatLoading,
  chatError,
  onMinRiskRewardChange,
  onAnalyze,
  onSendChat,
  onDeleteChatMessage,
  onClearChat,
  onSelectHistory,
  onDeletePrediction,
  onQuickWatchAlerts,
  onToggleOverlay,
  onClose,
}: Props) {
  const [activeTab, setActiveTab] = useState<"prediction" | "chat">(initialTab);
  const [draft, setDraft] = useState("");
  const [agentsExpanded, setAgentsExpanded] = useState(false);
  const [watchSavedId, setWatchSavedId] = useState<string | null>(null);
  const [panelWidth, setPanelWidth] = useState<number>(readPanelWidth);
  const [isPopup, setIsPopup] = useState(false);
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [popupPos, setPopupPos] = useState<{ x: number; y: number }>(() => ({
    x: typeof window !== "undefined" ? Math.max(24, window.innerWidth - 440) : 60,
    y: 76,
  }));
  const [popupSize, setPopupSize] = useState<{ w: number; h: number }>({
    w: 420,
    h: 620,
  });
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (activeTab === "chat") {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [chatMessages.length, chatLoading, activeTab]);

  if (!open) return null;

  const badge = prediction ? directionBadge(prediction.direction) : null;

  function submitChat() {
    const clean = draft.trim();
    if (!clean || chatLoading) return;
    setDraft("");
    onSendChat(clean);
  }

  function startDockedResize(e: React.MouseEvent) {
    e.preventDefault();
    const startX = e.clientX;
    const startW = panelWidth;
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(
        MIN_PANEL_WIDTH,
        Math.min(MAX_PANEL_WIDTH, startW + (startX - ev.clientX))
      );
      setPanelWidth(next);
    };
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const finalW = Math.max(
        MIN_PANEL_WIDTH,
        Math.min(MAX_PANEL_WIDTH, startW + (startX - ev.clientX))
      );
      try {
        localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(Math.round(finalW)));
      } catch {
        // ignore
      }
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function startPopupDrag(e: React.MouseEvent) {
    if (!isPopup) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const origX = popupPos.x;
    const origY = popupPos.y;
    const onMove = (ev: MouseEvent) => {
      const maxX = Math.max(16, window.innerWidth - 180);
      const maxY = Math.max(16, window.innerHeight - 80);
      setPopupPos({
        x: Math.max(8, Math.min(maxX, origX + (ev.clientX - startX))),
        y: Math.max(8, Math.min(maxY, origY + (ev.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function startPopupResize(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startY = e.clientY;
    const startW = popupSize.w;
    const startH = popupSize.h;
    const onMove = (ev: MouseEvent) => {
      setPopupSize({
        w: Math.max(MIN_PANEL_WIDTH, Math.min(760, startW + (ev.clientX - startX))),
        h: Math.max(380, Math.min(window.innerHeight - 32, startH + (ev.clientY - startY))),
      });
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  return (
    <aside
      style={
        isPopup
          ? {
              left: popupPos.x,
              top: popupPos.y,
              width: popupSize.w,
              height: popupSize.h,
            }
          : ({ ["--ai-panel-w" as string]: `${panelWidth}px` } as React.CSSProperties)
      }
      className={
        isPopup
          ? "fixed z-50 flex max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-xl border border-brand/40 bg-surface shadow-2xl"
          : `relative flex w-full flex-col overflow-hidden rounded-xl border border-subtle bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:h-[calc(100vh-140px)] lg:max-h-[840px] lg:w-[var(--ai-panel-w)] lg:max-w-none lg:shrink-0 lg:shadow-none dark:shadow-none ${
              mobileExpanded ? "max-h-[82vh]" : "max-h-[56vh]"
            }`
      }
    >
      {/* Left-Edge Width Resize Handle (Docked Desktop Mode) */}
      {!isPopup && (
        <div
          role="separator"
          aria-orientation="vertical"
          title="Drag left or right to resize AI panel width"
          onMouseDown={startDockedResize}
          className="group absolute inset-y-0 -left-1.5 z-20 hidden w-3 cursor-col-resize items-center justify-center lg:flex"
        >
          <div className="h-12 w-1 rounded-full bg-subtle transition group-hover:bg-brand" />
        </div>
      )}

      {/* Header (Draggable handle in Popup Mode) */}
      <div
        onMouseDown={startPopupDrag}
        className={`flex items-center justify-between gap-2 border-b border-subtle px-4 py-3 ${
          isPopup ? "cursor-move select-none bg-surface-muted/40" : ""
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2 w-2 shrink-0 rounded-full bg-brand" />
            <h2 className="whitespace-nowrap text-sm font-bold text-ink">
              AI Mode Assistant
            </h2>
            <Link
              to="/settings"
              title="Switch active AI model in Settings"
              className="shrink-0 rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-semibold text-brand-text hover:bg-brand/25"
            >
              {activeModel ? activeModel.replace(/^gemini-/, "G-") : "Gemini"}
            </Link>
          </div>
          <p className="mt-0.5 truncate text-[11px] text-ink-muted">
            {symbol} · {timeframe} · {market.toUpperCase()}
            {isPopup ? " · Drag to move" : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            title={mobileExpanded ? "Compact height" : "Expand height"}
            aria-label={mobileExpanded ? "Compact panel height" : "Expand panel height"}
            className="inline-flex h-7 items-center justify-center rounded-lg border border-subtle bg-surface px-2 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink lg:hidden"
          >
            {mobileExpanded ? "▼ Compact" : "▲ Expand"}
          </button>
          <button
            type="button"
            onClick={() => setIsPopup((v) => !v)}
            title={
              isPopup
                ? "Dock AI panel back beside chart"
                : "Pop out as movable floating window"
            }
            aria-label={isPopup ? "Dock AI panel" : "Pop out AI panel"}
            className={`hidden h-7 w-7 items-center justify-center rounded-lg border transition lg:inline-flex ${
              isPopup
                ? "border-brand/60 bg-brand/15 text-brand-text"
                : "border-subtle bg-surface text-ink-muted hover:border-brand/50 hover:text-ink"
            }`}
          >
            {isPopup ? (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <path d="M15 3v18" />
                <path d="m8 9 3 3-3 3" />
              </svg>
            ) : (
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M15 3h6v6" />
                <path d="M10 14 21 3" />
                <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
              </svg>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit AI Mode"
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-subtle bg-surface text-xs text-ink-muted transition hover:border-rose-500/40 hover:text-ink"
          >
            ✕
          </button>
        </div>
      </div>

      {/* Mode Sub-Tabs: Prediction | AI Chat */}
      <div className="grid grid-cols-2 gap-1.5 border-b border-subtle bg-surface-muted/40 p-2">
        <button
          type="button"
          onClick={() => setActiveTab("prediction")}
          className={`rounded-lg py-1.5 text-xs font-semibold transition ${
            activeTab === "prediction"
              ? "bg-surface text-brand-text shadow-sm ring-1 ring-brand/40"
              : "text-ink-muted hover:text-ink"
          }`}
        >
          ✦ AI Prediction
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("chat")}
          className={`rounded-lg py-1.5 text-xs font-semibold transition ${
            activeTab === "chat"
              ? "bg-surface text-brand-text shadow-sm ring-1 ring-brand/40"
              : "text-ink-muted hover:text-ink"
          }`}
        >
          💬 AI Chat {chatMessages.length > 0 ? `(${chatMessages.length})` : ""}
        </button>
      </div>

      {/* ─── TAB 1: AI PREDICTION ─── */}
      {activeTab === "prediction" && (
        <>
          <div className="border-b border-subtle bg-surface-muted/30 px-4 py-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="whitespace-nowrap font-medium text-ink-secondary">
                Min Risk/Reward
              </span>
              <div className="flex items-center gap-1">
                {[1.5, 2.0, 2.5, 3.0].map((rr) => (
                  <button
                    key={rr}
                    type="button"
                    onClick={() => onMinRiskRewardChange(rr)}
                    className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold transition ${
                      minRiskReward === rr
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle bg-surface text-ink-muted hover:text-ink"
                    }`}
                  >
                    {rr}:1
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => onAnalyze(false)}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:opacity-60"
            >
              {loading ? (
                <>
                  <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-fg border-t-transparent" />
                  Analyzing signals, MTF &amp; news...
                </>
              ) : (
                <>
                  ✦ Run AI Analysis ({symbol} · {timeframe})
                </>
              )}
            </button>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500 dark:text-rose-400">
                <p className="font-semibold">Unable to generate prediction</p>
                <p className="mt-1 leading-relaxed">{error}</p>
              </div>
            )}

            {!prediction && !loading && !error && (
              <div className="rounded-xl border border-dashed border-subtle bg-surface-muted/30 p-5 text-center">
                <p className="text-sm font-semibold text-ink">
                  Grounded AI Trade Analysis
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                  Combines live technical indicators, SMC structure,
                  multi-timeframe alignment, and market news sentiment into a
                  clear trade thesis with verified Entry, Stop-Loss, and
                  Targets.
                </p>
              </div>
            )}

            {prediction && badge && (
              <div className="space-y-3.5">
                {prediction.cached && (
                  <div className="flex items-start justify-between gap-2 rounded-xl border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-700 dark:text-sky-300">
                    <div className="min-w-0">
                      <p className="font-bold uppercase tracking-wide text-[10px]">
                        Cached · Recent Analysis
                      </p>
                      <p className="mt-0.5 leading-snug">
                        {prediction.precheck_reason ??
                          "Reused fresh analysis — conditions have not changed materially."}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onAnalyze(true)}
                      className="shrink-0 rounded-md border border-sky-500/40 bg-surface px-2 py-1 text-[10px] font-semibold text-sky-600 transition hover:bg-sky-500/15 dark:text-sky-300 disabled:opacity-60"
                    >
                      Force Re-run
                    </button>
                  </div>
                )}

                <div className="rounded-xl border border-subtle bg-surface-muted/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                    <span className="font-mono text-xs font-semibold text-ink">
                      Confidence: {prediction.confidence}%
                    </span>
                  </div>

                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                    <div
                      style={{ width: `${prediction.confidence}%` }}
                      className={`h-full rounded-full ${
                        prediction.direction === "long"
                          ? "bg-emerald-500"
                          : prediction.direction === "short"
                            ? "bg-rose-500"
                            : "bg-amber-500"
                      }`}
                    />
                  </div>

                  <h3 className="mt-3 text-sm font-bold leading-snug text-ink">
                    {prediction.headline}
                  </h3>

                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span>Model: {prediction.model_used}</span>
                      {prediction.engine_version && (
                        <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[9px] font-semibold text-ink-secondary">
                          {prediction.engine_version}
                        </span>
                      )}
                      {prediction.scoring_mode && (
                        <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-brand-text">
                          {prediction.scoring_mode.replace("_", " ")}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {prediction.direction !== "no_trade" && (
                        <button
                          type="button"
                          onClick={onToggleOverlay}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                            showOverlay
                              ? "border-brand bg-brand/15 text-brand-text"
                              : "border-subtle bg-surface text-ink-secondary hover:text-ink"
                          }`}
                        >
                          {showOverlay ? "● On Chart" : "○ Draw"}
                        </button>
                      )}
                      {prediction.direction !== "no_trade" &&
                        prediction.status === "active" &&
                        onQuickWatchAlerts && (
                          <button
                            type="button"
                            onClick={async () => {
                              await onQuickWatchAlerts(prediction);
                              setWatchSavedId(prediction.id);
                              window.setTimeout(() => setWatchSavedId(null), 2500);
                            }}
                            title="Create SL & TP1 proximity alerts"
                            className="rounded-md border border-subtle bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
                          >
                            {watchSavedId === prediction.id
                              ? "✓ Watching"
                              : "🔔 Watch"}
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => setActiveTab("chat")}
                        className="rounded-md border border-subtle bg-surface px-2 py-0.5 text-[11px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
                      >
                        💬 Question AI
                      </button>
                    </div>
                  </div>
                </div>

                {prediction.direction === "no_trade" &&
                  prediction.no_trade_reason && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                      <p className="text-[10px] font-semibold uppercase tracking-wide">
                        Why No Trade
                      </p>
                      <p className="mt-1 leading-relaxed">
                        {prediction.no_trade_reason}
                      </p>
                    </div>
                  )}

                {prediction.direction !== "no_trade" && (
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-subtle bg-surface p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-ink-muted">
                        Entry Price
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-bold text-brand-text">
                        ${fmtPrice(prediction.entry_price)}
                      </p>
                    </div>

                    <div className="rounded-lg border border-rose-500/30 bg-rose-500/5 p-2.5">
                      <p className="text-[10px] font-semibold uppercase text-rose-500">
                        Stop-Loss
                      </p>
                      <p className="mt-0.5 font-mono text-sm font-bold text-rose-500">
                        ${fmtPrice(prediction.stop_loss)}
                      </p>
                    </div>

                    {prediction.targets.map((t) => (
                      <div
                        key={t.target_index}
                        className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-2.5"
                      >
                        <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-emerald-600 dark:text-emerald-400">
                          <span>TP{t.target_index}</span>
                          <span className="font-mono">
                            {t.risk_reward}:1 R:R
                          </span>
                        </div>
                        <p className="mt-0.5 font-mono text-sm font-bold text-emerald-600 dark:text-emerald-400">
                          ${fmtPrice(t.price)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {prediction.invalidation_basis && (
                  <p className="text-[11px] text-ink-muted">
                    <span className="font-semibold text-ink-secondary">
                      Stop-Loss Basis:
                    </span>{" "}
                    {prediction.invalidation_basis}
                  </p>
                )}

                {/* Phase D: Model Cold Warning Guard */}
                {prediction.model_health?.status === "cold" &&
                  prediction.model_health.warning && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                      <p className="text-[10px] font-bold uppercase tracking-wide">
                        ⚠ Model Health: Cold Streak Guard
                      </p>
                      <p className="mt-1 leading-relaxed">
                        {prediction.model_health.warning}
                      </p>
                    </div>
                  )}

                {/* Phase C: Retest Entry Zone, Time Horizon & Scenario Framing */}
                {(prediction.entry_zone || prediction.time_horizon_hours || prediction.scenario) && (
                  <div className="rounded-xl border border-subtle bg-surface p-3 text-[11px] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Trade Plan &amp; Horizon
                      </p>
                      {prediction.time_horizon_hours && (
                        <span className="rounded bg-surface-muted px-2 py-0.5 font-mono text-[10px] font-semibold text-ink-secondary">
                          Horizon: ~{prediction.time_horizon_hours}h
                        </span>
                      )}
                    </div>
                    {prediction.entry_zone && (
                      <div className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-surface-muted/40 px-2.5 py-1.5">
                        <span className="font-semibold text-ink">
                          {prediction.entry_zone.mode === "wait_for_retest"
                            ? "Wait for Retest Zone"
                            : "Entry Zone (Near Market)"}
                        </span>
                        <span className="font-mono font-bold text-brand-text">
                          ${fmtPrice(prediction.entry_zone.low)} – ${fmtPrice(prediction.entry_zone.high)}
                        </span>
                        <p className="w-full text-[10px] text-ink-muted">
                          {prediction.entry_zone.basis}
                        </p>
                      </div>
                    )}
                    {prediction.scenario && (
                      <div className="space-y-1 text-[11px] text-ink-secondary leading-snug">
                        <p>
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            Base case:
                          </span>{" "}
                          {prediction.scenario.baseCase}
                        </p>
                        <p>
                          <span className="font-semibold text-rose-500">
                            Invalidation:
                          </span>{" "}
                          {prediction.scenario.invalidationCase}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <div className="rounded-xl border border-subtle bg-surface p-3.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Market Analysis &amp; Rationale
                  </p>
                  <div className="mt-2 space-y-2.5 text-xs leading-relaxed text-ink-secondary">
                    {prediction.explanation
                      .split(/\n{2,}/)
                      .map((para) => para.trim())
                      .filter(Boolean)
                      .map((para, i) => (
                        <p key={i} className="whitespace-pre-line">
                          {para}
                        </p>
                      ))}
                  </div>
                </div>

                {/* Phase 8: Multi-Timeframe Agreement Check (FR-18) */}
                {prediction.mtf_agreement && (
                  <div className="rounded-xl border border-subtle bg-surface p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Multi-Timeframe Agreement
                      </p>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                          prediction.mtf_agreement.agreementLevel === "strong"
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                            : prediction.mtf_agreement.agreementLevel ===
                                "moderate"
                              ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                              : "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {prediction.mtf_agreement.agreementLevel} (
                        {prediction.mtf_agreement.alignedCount}/
                        {prediction.mtf_agreement.totalTimeframes})
                      </span>
                    </div>
                    <div className="mt-2 grid grid-cols-4 gap-1.5">
                      {prediction.mtf_agreement.timeframes.map((tf) => (
                        <div
                          key={tf.timeframe}
                          className={`rounded-lg border px-2 py-1.5 text-center text-[10px] ${
                            tf.bias === "bullish"
                              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                              : tf.bias === "bearish"
                                ? "border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                : "border-subtle bg-surface-muted/50 text-ink-muted"
                          }`}
                        >
                          <p className="font-mono font-bold">{tf.timeframe}</p>
                          <p className="capitalize">{tf.bias}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Phase 8: Collapsible 5-Agent Reasoning Breakdown (FR-20) */}
                {prediction.agent_steps && prediction.agent_steps.length > 0 && (
                  <div className="rounded-xl border border-subtle bg-surface">
                    <button
                      type="button"
                      onClick={() => setAgentsExpanded((v) => !v)}
                      className="flex w-full items-center justify-between px-3.5 py-2.5 text-left"
                    >
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        5-Agent Reasoning Breakdown ({prediction.agent_steps.length})
                      </span>
                      <span className="text-[11px] font-semibold text-brand-text">
                        {agentsExpanded ? "Hide ▲" : "Inspect ▼"}
                      </span>
                    </button>
                    {agentsExpanded && (
                      <div className="space-y-2 border-t border-subtle p-3">
                        {prediction.agent_steps.map((step, i) => (
                          <div
                            key={`${step.agent}-${i}`}
                            className="rounded-lg bg-surface-muted/50 p-2.5 text-[11px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="font-bold text-ink">
                                {i + 1}. {step.agent}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                  step.verdict === "bullish" ||
                                  step.verdict === "approved"
                                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                    : step.verdict === "bearish" ||
                                        step.verdict === "rejected"
                                      ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                      : step.verdict === "caution"
                                        ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                                        : "bg-surface text-ink-muted"
                                }`}
                              >
                                {step.verdict}
                                {step.score !== null ? ` · ${step.score}` : ""}
                              </span>
                            </div>
                            <p className="mt-1 leading-snug text-ink-secondary">
                              {step.summary}
                            </p>
                            {step.highlights.length > 0 && (
                              <ul className="mt-1.5 space-y-0.5 text-[10px] text-ink-muted">
                                {step.highlights.map((h, hi) => (
                                  <li key={hi}>• {h}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Cited Data & News Sources Used */}
                {prediction.sources_used &&
                  prediction.sources_used.length > 0 && (
                    <div className="rounded-xl border border-subtle bg-surface p-3.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Sources &amp; Data Used ({prediction.sources_used.length})
                      </p>
                      <div className="mt-2 space-y-1.5">
                        {prediction.sources_used.map((src, idx) => (
                          <div
                            key={`${src.name}-${idx}`}
                            className="flex items-start justify-between gap-2 rounded-lg bg-surface-muted/50 px-2.5 py-1.5 text-[11px]"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-ink">
                                  {src.name}
                                </span>
                                <span className="rounded bg-surface px-1.5 py-0.5 text-[9px] font-bold uppercase text-ink-muted">
                                  {src.category.replace("_", " ")}
                                </span>
                                {src.dataQuality && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                      src.dataQuality === "measured"
                                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                        : "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                                    }`}
                                  >
                                    {src.dataQuality}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-ink-secondary leading-snug">
                                {src.detail}
                              </p>
                            </div>
                            {src.url && (
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noreferrer"
                                className="shrink-0 font-semibold text-brand-text hover:underline"
                              >
                                Open ↗
                              </a>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {prediction.why_this_might_fail &&
                  prediction.why_this_might_fail.length > 0 && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        Why This Might Fail
                      </p>
                      <ul className="mt-1.5 space-y-1 text-[11px] text-ink-secondary">
                        {prediction.why_this_might_fail.map((item, i) => (
                          <li key={i} className="leading-snug">
                            • {item}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                {(prediction.key_factors.bullish.length > 0 ||
                  prediction.key_factors.bearish.length > 0) && (
                  <div className="grid grid-cols-1 gap-2.5">
                    {prediction.key_factors.bullish.length > 0 && (
                      <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                          Bullish Evidence
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-ink-secondary">
                          {prediction.key_factors.bullish.map((b, i) => (
                            <li key={i}>{b}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {prediction.key_factors.bearish.length > 0 && (
                      <div className="rounded-xl border border-rose-500/25 bg-rose-500/5 p-3">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500">
                          Bearish / Opposing Evidence
                        </p>
                        <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-ink-secondary">
                          {prediction.key_factors.bearish.map((b, i) => (
                            <li key={i}>{b}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {prediction.risk_warnings.length > 0 && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-3">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      Risk &amp; Volatility Warnings
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs text-ink-secondary">
                      {prediction.risk_warnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {history.length > 0 && (
              <div className="border-t border-subtle pt-3">
                <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Your Recent Predictions
                </p>
                <div className="space-y-1.5">
                  {history.slice(0, 8).map((item) => {
                    const b = directionBadge(item.direction);
                    const active = prediction?.id === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`flex items-center justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-xs transition ${
                          active
                            ? "border-brand bg-brand/10"
                            : "border-subtle bg-surface hover:border-brand/40"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectHistory(item)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <p className="font-mono font-semibold text-ink">
                            {item.symbol} · {item.timeframe}
                          </p>
                          <p className="truncate text-[11px] text-ink-muted">
                            {item.headline}
                          </p>
                        </button>
                        <span
                          className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${b.cls}`}
                        >
                          {item.direction.toUpperCase()}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeletePrediction(item.id);
                          }}
                          title="Delete saved prediction"
                          aria-label={`Delete ${item.symbol} prediction`}
                          className="shrink-0 rounded p-1 text-xs text-ink-muted transition hover:bg-rose-500/15 hover:text-rose-500"
                        >
                          ✕
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* ─── TAB 2: AI CHAT PANEL (FR-23) ─── */}
      {activeTab === "chat" && (
        <div className="flex min-h-0 flex-1 flex-col">
          {chatMessages.length > 0 && (
            <div className="flex items-center justify-between border-b border-subtle bg-surface-muted/30 px-4 py-1.5 text-[11px] text-ink-muted">
              <span>{chatMessages.length} message(s)</span>
              <button
                type="button"
                onClick={onClearChat}
                className="font-semibold text-rose-500 transition hover:underline"
              >
                Clear chat
              </button>
            </div>
          )}

          <div className="flex-1 space-y-3 overflow-y-auto p-4">
            {chatMessages.length === 0 ? (
              <div className="space-y-3">
                <div className="rounded-xl border border-dashed border-subtle bg-surface-muted/30 p-4 text-center">
                  <p className="text-sm font-semibold text-ink">
                    Chat with CandleMind AI
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                    Ask about{" "}
                    <span className="font-semibold text-ink">
                      any coin, stock, gold, best setups today, technicals,
                      fundamentals, or news
                    </span>{" "}
                    — or challenge the active {symbol} ({timeframe}) setup.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    Quick Questions
                  </p>
                  {QUICK_PROMPTS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => onSendChat(q)}
                      disabled={chatLoading}
                      className="block w-full rounded-lg border border-subtle bg-surface px-3 py-2 text-left text-xs text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`group flex items-start gap-1.5 ${
                    msg.role === "user" ? "justify-end" : "justify-start"
                  }`}
                >
                  {msg.role === "user" && (
                    <button
                      type="button"
                      onClick={() => onDeleteChatMessage(msg.id)}
                      title="Delete message"
                      aria-label="Delete message"
                      className="mt-1 rounded p-0.5 text-[10px] text-ink-muted opacity-0 transition hover:bg-rose-500/15 hover:text-rose-500 group-hover:opacity-100"
                    >
                      ✕
                    </button>
                  )}
                  <div
                    className={`max-w-[86%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === "user"
                        ? "bg-brand text-brand-fg font-medium"
                        : "border border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                    {msg.revised && (
                      <span className="mt-2 inline-block rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-semibold text-brand-text">
                        ✦ Prediction revised &amp; updated
                      </span>
                    )}
                  </div>
                  {msg.role === "assistant" && (
                    <button
                      type="button"
                      onClick={() => onDeleteChatMessage(msg.id)}
                      title="Delete message"
                      aria-label="Delete message"
                      className="mt-1 rounded p-0.5 text-[10px] text-ink-muted opacity-0 transition hover:bg-rose-500/15 hover:text-rose-500 group-hover:opacity-100"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))
            )}

            {chatLoading && (
              <div className="flex justify-start">
                <div className="rounded-xl border border-subtle bg-surface-muted/50 px-3.5 py-2.5 text-xs text-ink-muted">
                  Analyzing live chart context...
                </div>
              </div>
            )}

            {chatError && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-500">
                {chatError}
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitChat();
            }}
            className="border-t border-subtle bg-surface p-3"
          >
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder="Ask about any coin, best trades, news, fundamentals..."
                className="flex-1 rounded-lg border border-subtle bg-surface-muted px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
              />
              <button
                type="submit"
                disabled={chatLoading || !draft.trim()}
                className="rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:opacity-50"
              >
                Send
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mandatory NFR-7 Disclaimer Footer */}
      <div className="relative border-t border-subtle bg-surface-muted/50 px-4 py-2.5 text-[10px] leading-relaxed text-ink-muted">
        Not financial advice — decision support only. CandleMind never places
        trades automatically.
        {isPopup && (
          <div
            onMouseDown={startPopupResize}
            title="Drag corner to resize popup window"
            className="absolute bottom-0 right-0 flex h-4 w-4 cursor-nwse-resize items-end justify-end p-0.5 text-[10px] leading-none text-ink-muted hover:text-brand"
          >
            ◢
          </div>
        )}
      </div>
    </aside>
  );
}
