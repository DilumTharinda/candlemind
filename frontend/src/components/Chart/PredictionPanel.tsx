import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

import { PredictionCardSkeleton } from "../LoadingSkeletons";
import {
  DEFAULT_AI_MODELS,
  type AiModelOption,
  type ChatMessageDto,
  type MarketCategory,
  type PredictionDto,
} from "../../lib/api";

interface Props {
  open: boolean;
  initialTab?: "prediction" | "chat";
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  minRiskReward: number;
  activeModel?: string;
  availableModels?: AiModelOption[];
  modelSaving?: boolean;
  onModelChange?: (modelId: string) => void;
  loading: boolean;
  error: string | null;
  prediction: PredictionDto | null;
  history: PredictionDto[];
  showOverlay: boolean;
  isFullscreen?: boolean;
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

function fmtPctDelta(entry: number, target: number | null): string | null {
  if (!Number.isFinite(entry) || entry <= 0 || target === null || !Number.isFinite(target)) {
    return null;
  }
  const pct = ((target - entry) / entry) * 100;
  return `${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%`;
}

function directionBadge(dir: PredictionDto["direction"]): {
  label: string;
  cls: string;
  accentBar: string;
} {
  if (dir === "long") {
    return {
      label: "LONG SETUP",
      cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40",
      accentBar: "border-l-emerald-500",
    };
  }
  if (dir === "short") {
    return {
      label: "SHORT SETUP",
      cls: "bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/40",
      accentBar: "border-l-rose-500",
    };
  }
  return {
    label: "NO TRADE",
    cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/40",
    accentBar: "border-l-amber-500",
  };
}

/* ───────────────────────── Standard Crisp SVG Icons ───────────────────────── */

function SparkleIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M10 2.5 11.9 8.1 17.5 10 11.9 11.9 10 17.5 8.1 11.9 2.5 10 8.1 8.1 10 2.5Zm8.5 11 1 2.9 2.9 1-2.9 1-1 2.9-1-2.9-2.9-1 2.9-1 1-2.9Z" />
    </svg>
  );
}

function ChatBubbleIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
    </svg>
  );
}

function BellIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );
}

function CheckIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function CpuIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <rect x="9" y="9" width="6" height="6" />
      <path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3" />
    </svg>
  );
}

function DocumentIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="16" y1="13" x2="8" y2="13" />
      <line x1="16" y1="17" x2="8" y2="17" />
    </svg>
  );
}

function AlertTriangleIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  );
}

function CloseIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </svg>
  );
}

function ChevronIcon({
  rotated = false,
  className = "h-3.5 w-3.5",
}: {
  rotated?: boolean;
  className?: string;
}) {
  return (
    <svg
      className={`${className} transition-transform duration-200 ${rotated ? "rotate-180" : ""}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

function LinkMetaIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
      <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
    </svg>
  );
}

function DatabaseMetaIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <ellipse cx="12" cy="5" rx="9" ry="3" />
      <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
      <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
    </svg>
  );
}

function ShieldCheckIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
      <path d="m9 12 2 2 4-4" />
    </svg>
  );
}

function SendIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  );
}

function ConfidenceRing({
  value,
  direction,
}: {
  value: number;
  direction: PredictionDto["direction"];
}) {
  const clamped = Math.max(0, Math.min(100, value));
  const ringColor =
    direction === "long"
      ? "#10b981"
      : direction === "short"
        ? "#f59e0b"
        : "#f59e0b";

  return (
    <div className="relative flex h-16 w-16 shrink-0 items-center justify-center">
      <svg
        width="64"
        height="64"
        viewBox="0 0 64 64"
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx="32"
          cy="32"
          r="26"
          fill="none"
          stroke="currentColor"
          strokeWidth="4.5"
          className="text-surface-muted"
        />
        <circle
          cx="32"
          cy="32"
          r="26"
          fill="none"
          stroke={ringColor}
          strokeWidth="4.5"
          strokeLinecap="round"
          pathLength={100}
          strokeDasharray={`${clamped} 100`}
          style={{ transition: "stroke-dasharray 700ms ease" }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-sm font-extrabold leading-none text-amber-500 dark:text-amber-400">
          {clamped}%
        </span>
        <span className="mt-0.5 text-[8px] font-medium text-ink-muted">
          Confidence
        </span>
      </div>
    </div>
  );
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
  availableModels,
  modelSaving = false,
  onModelChange,
  loading,
  error,
  prediction,
  history,
  showOverlay,
  isFullscreen = false,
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
  const [accountEquityInput, setAccountEquityInput] = useState<string>("10000");
  const [selectedRiskPct, setSelectedRiskPct] = useState<number>(1.0);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const modelMenuRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    if (!modelMenuOpen) return;
    function handleOutside(ev: MouseEvent) {
      if (
        modelMenuRef.current &&
        !modelMenuRef.current.contains(ev.target as Node)
      ) {
        setModelMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [modelMenuOpen]);

  if (!open) return null;

  const modelOptions =
    availableModels && availableModels.length > 0
      ? availableModels
      : DEFAULT_AI_MODELS;
  const currentModelId = activeModel || "gemini-3.5-flash-lite";
  const currentModelOption = modelOptions.find((m) => m.id === currentModelId);
  const currentModelLabel =
    currentModelOption?.name ??
    currentModelId.replace(/^gemini-/, "Gemini ");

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

  // Build vertical trade ladder rows ordered visually from top to bottom
  const tradeLadderRows =
    prediction && prediction.direction !== "no_trade"
      ? (() => {
          const slPct = fmtPctDelta(prediction.entry_price, prediction.stop_loss);
          const slRow = {
            key: "sl",
            kind: "sl" as const,
            label: "STOP-LOSS",
            price: prediction.stop_loss,
            rightBadge: prediction.invalidation_basis
              ? `${prediction.invalidation_basis}${slPct ? ` (${slPct})` : ""}`
              : slPct ?? "Invalidation Level",
          };
          const entryRow = {
            key: "entry",
            kind: "entry" as const,
            label: "ENTRY PRICE",
            price: prediction.entry_price,
            rightBadge:
              prediction.entry_zone?.mode === "wait_for_retest"
                ? `Retest $${fmtPrice(prediction.entry_zone.low)}–$${fmtPrice(prediction.entry_zone.high)}`
                : "Execution Level",
          };
          const tpRows = prediction.targets.map((t) => {
            const tpPct = fmtPctDelta(prediction.entry_price, t.price);
            return {
              key: `tp-${t.target_index}`,
              kind: "tp" as const,
              label: `TAKE PROFIT ${t.target_index}`,
              price: t.price,
              rightBadge: `${t.risk_reward}:1 R:R${tpPct ? ` (${tpPct})` : ""}`,
            };
          });

          // For SHORT setups, Stop-Loss sits above Entry and Targets sit below;
          // for LONG setups, Targets sit above Entry and Stop-Loss sits below.
          return prediction.direction === "short"
            ? [slRow, entryRow, ...tpRows]
            : [...[...tpRows].reverse(), entryRow, slRow];
        })()
      : [];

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
          : `relative flex w-full flex-col overflow-hidden rounded-xl border border-subtle bg-surface shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:sticky lg:w-[var(--ai-panel-w)] lg:max-w-none lg:shrink-0 lg:shadow-none dark:shadow-none ${
              isFullscreen
                ? "lg:top-0 lg:h-[calc(100vh-88px)]"
                : "lg:top-[68px] lg:h-[calc(100vh-84px)]"
            } ${
              mobileExpanded ? "max-h-[82vh]" : "max-h-[56vh] lg:max-h-none"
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
        ref={modelMenuRef}
        onMouseDown={startPopupDrag}
        className={`relative flex items-center justify-between gap-2 border-b border-subtle px-4 py-3 ${
          isPopup ? "cursor-move select-none bg-surface-muted/40" : ""
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2.5 w-2.5 shrink-0 rounded-full bg-brand shadow-[0_0_8px_rgba(245,158,11,0.7)]" />
            <h2 className="whitespace-nowrap text-sm font-bold text-ink">
              AI Mode Assistant
            </h2>
            <div className="shrink-0">
              <button
                type="button"
                disabled={modelSaving}
                onClick={() => setModelMenuOpen((v) => !v)}
                title="Switch active Gemini AI model"
                aria-haspopup="listbox"
                aria-expanded={modelMenuOpen}
                className="inline-flex items-center gap-1 rounded-full border border-brand/35 bg-brand/10 px-2 py-0.5 text-[10px] font-semibold text-brand-text transition hover:border-brand/60 hover:bg-brand/20 disabled:opacity-60"
              >
                <span className="max-w-[125px] truncate">
                  {modelSaving ? "Switching..." : currentModelLabel}
                </span>
                <ChevronIcon rotated={modelMenuOpen} className="h-3 w-3 shrink-0" />
              </button>

              {modelMenuOpen && (
                <div
                  role="listbox"
                  aria-label="Select Gemini AI model"
                  className="absolute left-3 right-3 top-full z-50 mt-1 overflow-hidden rounded-xl border border-subtle bg-surface shadow-2xl"
                >
                  <div className="border-b border-subtle bg-surface-muted/40 px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                      Select Gemini Model
                    </p>
                  </div>
                  <div className="max-h-72 divide-y divide-subtle/60 overflow-y-auto">
                    {modelOptions.map((m) => {
                      const isSelected = m.id === currentModelId;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => {
                            setModelMenuOpen(false);
                            if (m.id !== currentModelId) {
                              onModelChange?.(m.id);
                            }
                          }}
                          className={`flex w-full items-start justify-between gap-2 px-3 py-2.5 text-left transition ${
                            isSelected
                              ? "bg-brand/10"
                              : "hover:bg-surface-muted/50"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-bold text-ink">
                                {m.name}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                  m.tier.toLowerCase().includes("free")
                                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                    : m.tier === "Flagship"
                                      ? "bg-brand/15 text-brand-text"
                                      : "bg-surface-muted text-ink-muted"
                                }`}
                              >
                                {m.tier}
                              </span>
                            </div>
                            <p className="mt-0.5 font-mono text-[10px] text-ink-muted">
                              {m.id} · {m.speed}
                            </p>
                            <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-ink-secondary">
                              {m.description}
                            </p>
                          </div>
                          {isSelected && (
                            <CheckIcon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <div className="border-t border-subtle bg-surface-muted/30 px-3 py-1.5 text-right">
                    <Link
                      to="/settings"
                      onClick={() => setModelMenuOpen(false)}
                      className="text-[10px] font-semibold text-brand-text hover:underline"
                    >
                      All AI Settings →
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
          <p className="mt-1 flex items-center gap-1.5 truncate text-[11px] text-ink-muted">
            <LinkMetaIcon className="h-3 w-3 shrink-0" />
            <span className="font-mono font-medium text-ink-secondary">
              {symbol}
            </span>
            <span>·</span>
            <span>{timeframe}</span>
            <span>·</span>
            <DatabaseMetaIcon className="h-3 w-3 shrink-0" />
            <span>{market.toUpperCase()}</span>
            {isPopup ? " · Drag to move" : ""}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMobileExpanded((v) => !v)}
            title={mobileExpanded ? "Compact height" : "Expand height"}
            aria-label={mobileExpanded ? "Compact panel height" : "Expand panel height"}
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-subtle bg-surface px-2 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink lg:hidden"
          >
            <ChevronIcon rotated={mobileExpanded} className="h-3 w-3" />
            {mobileExpanded ? "Compact" : "Expand"}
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
                : "border-subtle bg-surface-muted/50 text-ink-muted hover:border-brand/50 hover:text-ink"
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
            className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-subtle bg-surface-muted/50 text-ink-muted transition hover:border-rose-500/40 hover:text-ink"
          >
            <CloseIcon className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Mode Sub-Tabs: AI Prediction | AI Chat */}
      <div className="border-b border-subtle bg-surface-muted/30 p-2">
        <div className="grid grid-cols-2 gap-1 rounded-lg border border-subtle/80 bg-surface p-1">
          <button
            type="button"
            onClick={() => setActiveTab("prediction")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
              activeTab === "prediction"
                ? "border border-brand/40 bg-brand/15 text-brand-text shadow-sm"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <SparkleIcon className="h-3.5 w-3.5" />
            AI Prediction
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("chat")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition ${
              activeTab === "chat"
                ? "border border-brand/40 bg-brand/15 text-brand-text shadow-sm"
                : "text-ink-muted hover:text-ink"
            }`}
          >
            <ChatBubbleIcon className="h-3.5 w-3.5" />
            AI Chat {chatMessages.length > 0 ? `(${chatMessages.length})` : ""}
          </button>
        </div>
      </div>

      {/* ─── TAB 1: AI PREDICTION ─── */}
      {activeTab === "prediction" && (
        <>
          <div className="space-y-2.5 border-b border-subtle bg-surface-muted/20 px-4 py-3">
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
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-amber-500 via-brand to-amber-500 px-4 py-2.5 text-xs font-bold text-brand-fg shadow-[0_2px_12px_rgba(245,158,11,0.28)] transition hover:brightness-105 disabled:opacity-60"
            >
              <SparkleIcon className={`h-3.5 w-3.5 ${loading ? "animate-pulse" : ""}`} />
              {loading
                ? "Analyzing signals, MTF & news..."
                : `Run AI Analysis (${symbol} · ${timeframe})`}
            </button>
          </div>

          <div className="flex-1 space-y-3.5 overflow-y-auto p-4">
            {loading && !prediction && (
              <PredictionCardSkeleton symbol={symbol} timeframe={timeframe} />
            )}

            {loading && prediction && (
              <div className="screener-scan-bar h-1 w-full rounded-full" />
            )}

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
                      <p className="text-[10px] font-bold uppercase tracking-wide">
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

                {/* Hero Verdict Card with Left Accent Bar & Circular Confidence Ring */}
                <div
                  className={`rounded-xl border border-subtle border-l-[3px] bg-surface-muted/35 p-3.5 ${badge.accentBar}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <span
                        className={`inline-block rounded-full border px-2.5 py-0.5 text-[10px] font-bold tracking-wide ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                      <h3 className="mt-2 text-sm font-bold leading-snug text-ink">
                        {prediction.headline}
                      </h3>
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                        <span className="inline-flex items-center gap-1">
                          <CpuIcon className="h-3 w-3 shrink-0" />
                          Model: {prediction.model_used}
                        </span>
                        {prediction.scoring_mode && (
                          <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-brand-text">
                            {prediction.scoring_mode.replace("_", " ")}
                          </span>
                        )}
                      </div>
                    </div>

                    <ConfidenceRing
                      value={prediction.confidence}
                      direction={prediction.direction}
                    />
                  </div>

                  {/* Action Buttons with Standard Icons */}
                  <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-subtle/60 pt-2.5">
                    {prediction.direction !== "no_trade" && (
                      <button
                        type="button"
                        onClick={onToggleOverlay}
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                          showOverlay
                            ? "border-brand/60 bg-brand/15 text-brand-text"
                            : "border-subtle bg-surface text-ink-secondary hover:text-ink"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            showOverlay ? "bg-brand" : "bg-ink-muted"
                          }`}
                        />
                        {showOverlay ? "On Chart" : "Draw"}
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
                          className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                        >
                          {watchSavedId === prediction.id ? (
                            <>
                              <CheckIcon className="h-3 w-3 text-emerald-500" />
                              Watching
                            </>
                          ) : (
                            <>
                              <BellIcon className="h-3 w-3 text-amber-500" />
                              Watch
                            </>
                          )}
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => setActiveTab("chat")}
                      className="inline-flex items-center gap-1.5 rounded-md border border-subtle bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                    >
                      <ChatBubbleIcon className="h-3 w-3" />
                      Ask AI
                    </button>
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

                {/* Asymmetric AI Risk Reviewer Status */}
                {prediction.ai_risk_review && (
                  <div
                    className={`rounded-xl border p-3 text-[11px] ${
                      prediction.ai_risk_review.decision === "veto"
                        ? "border-rose-500/40 bg-rose-500/10"
                        : prediction.ai_risk_review.decision === "downgrade"
                          ? "border-amber-500/40 bg-amber-500/10"
                          : "border-emerald-500/30 bg-emerald-500/[0.06]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink">
                        <ShieldCheckIcon
                          className={`h-3.5 w-3.5 shrink-0 ${
                            prediction.ai_risk_review.decision === "veto"
                              ? "text-rose-500"
                              : prediction.ai_risk_review.decision === "downgrade"
                                ? "text-amber-500"
                                : "text-emerald-500"
                          }`}
                        />
                        AI Risk Review
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {prediction.ai_risk_review.priced_in_assessment !==
                          "no_major_catalyst" && (
                          <span className="rounded bg-surface px-1.5 py-0.5 text-[9px] font-semibold capitalize text-ink-secondary">
                            {prediction.ai_risk_review.priced_in_assessment.replace(
                              /_/g,
                              " "
                            )}
                          </span>
                        )}
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${
                            prediction.ai_risk_review.decision === "veto"
                              ? "border-rose-500/45 bg-rose-500/15 text-rose-600 dark:text-rose-300"
                              : prediction.ai_risk_review.decision === "downgrade"
                                ? "border-amber-500/45 bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                : "border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          }`}
                        >
                          {prediction.ai_risk_review.decision === "veto"
                            ? "Vetoed"
                            : prediction.ai_risk_review.decision === "downgrade"
                              ? `Downgraded (${prediction.ai_risk_review.applied_confidence_delta}%)`
                              : "Approved"}
                        </span>
                      </div>
                    </div>
                    {prediction.ai_risk_review.rationale && (
                      <p className="mt-1.5 leading-snug text-ink-secondary">
                        {prediction.ai_risk_review.rationale}
                      </p>
                    )}
                    {prediction.ai_risk_review.event_flags.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {prediction.ai_risk_review.event_flags.map((flag, idx) => (
                          <span
                            key={idx}
                            className="rounded border border-subtle bg-surface px-1.5 py-0.5 text-[9px] font-medium text-ink-secondary"
                          >
                            {flag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Institutional Context Pills (HTF Bias, Dealing Range, Kill-Zone, OI Regime) */}
                {prediction.trader_context && (
                  <div className="flex flex-wrap gap-1.5">
                    {prediction.trader_context.htfGate && (
                      <span className="rounded-md border border-subtle bg-surface-muted/45 px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
                        1W/1D:{" "}
                        <strong className="uppercase text-ink">
                          {prediction.trader_context.htfGate.htfBias}
                        </strong>
                      </span>
                    )}
                    {prediction.trader_context.dealingRangeZone && (
                      <span className="rounded-md border border-subtle bg-surface-muted/45 px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
                        Zone:{" "}
                        <strong className="capitalize text-ink">
                          {prediction.trader_context.dealingRangeZone}
                        </strong>
                      </span>
                    )}
                    <span className="rounded-md border border-subtle bg-surface-muted/45 px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
                      {prediction.trader_context.session.liquidityQuality ===
                      "prime_killzone"
                        ? "Kill-Zone Active"
                        : prediction.trader_context.session.liquidityQuality ===
                            "thin_liquidity"
                          ? "Thin Liquidity"
                          : "Standard Session"}
                    </span>
                    {prediction.trader_context.oiPriceRegime &&
                      prediction.trader_context.oiPriceRegime !==
                        "neutral_positioning" && (
                        <span className="rounded-md border border-brand/35 bg-brand/10 px-2 py-0.5 text-[10px] font-semibold capitalize text-brand-text">
                          OI:{" "}
                          {prediction.trader_context.oiPriceRegime.replace(
                            /_/g,
                            " "
                          )}
                        </span>
                      )}
                  </div>
                )}

                {/* Vertical Connected Trade-Level Ladder */}
                {tradeLadderRows.length > 0 && (
                  <div className="relative space-y-2 pl-5">
                    {/* Vertical connector line */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute bottom-4 left-[5px] top-4 w-[2px] rounded-full bg-gradient-to-b from-rose-500/60 via-amber-500/60 to-emerald-500/60"
                    />
                    {tradeLadderRows.map((row) => {
                      const dotCls =
                        row.kind === "sl"
                          ? "bg-rose-500 ring-rose-500/25"
                          : row.kind === "entry"
                            ? "bg-amber-400 ring-amber-400/25"
                            : "bg-emerald-500 ring-emerald-500/25";
                      const rowCls =
                        row.kind === "sl"
                          ? "border-rose-500/35 bg-rose-500/[0.08]"
                          : row.kind === "entry"
                            ? "border-amber-500/40 bg-amber-500/[0.09]"
                            : "border-emerald-500/35 bg-emerald-500/[0.08]";
                      const labelCls =
                        row.kind === "sl"
                          ? "text-rose-500 dark:text-rose-400"
                          : row.kind === "entry"
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-emerald-600 dark:text-emerald-400";
                      const pillCls =
                        row.kind === "sl"
                          ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                          : row.kind === "entry"
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";

                      return (
                        <div key={row.key} className="relative flex items-center">
                          <span
                            aria-hidden="true"
                            className={`absolute -left-[19px] h-2.5 w-2.5 rounded-full ring-4 ${dotCls}`}
                          />
                          <div
                            className={`flex w-full items-center justify-between gap-2 rounded-lg border px-3 py-2 ${rowCls}`}
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`shrink-0 text-[10px] font-bold tracking-wide ${labelCls}`}
                              >
                                {row.label}
                              </span>
                              <span className="text-ink-muted">·</span>
                              <span className="font-mono text-xs font-extrabold text-ink">
                                ${fmtPrice(row.price)}
                              </span>
                            </div>
                            <span
                              className={`max-w-[52%] truncate rounded px-2 py-0.5 text-[10px] font-semibold ${pillCls}`}
                              title={row.rightBadge}
                            >
                              {row.rightBadge}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* 3-Column Quick Technical Signal Strip */}
                {prediction.technical_summary && (
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-lg border border-subtle bg-surface-muted/35 px-2.5 py-2">
                      <p className="text-[9px] font-semibold uppercase tracking-wide text-ink-muted">
                        Structure
                      </p>
                      <p
                        className={`mt-0.5 truncate text-[11px] font-bold capitalize ${
                          prediction.technical_summary.marketStructure === "bullish"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : prediction.technical_summary.marketStructure === "bearish"
                              ? "text-rose-500 dark:text-rose-400"
                              : "text-ink"
                        }`}
                        title={`${prediction.technical_summary.marketStructure} ${prediction.technical_summary.wyckoffPhase}`}
                      >
                        {prediction.technical_summary.marketStructure}{" "}
                        {prediction.technical_summary.wyckoffPhase}
                      </p>
                    </div>

                    <div className="rounded-lg border border-subtle bg-surface-muted/35 px-2.5 py-2">
                      <p className="text-[9px] font-semibold uppercase tracking-wide text-ink-muted">
                        Technical
                      </p>
                      <p
                        className={`mt-0.5 truncate text-[11px] font-bold capitalize ${
                          prediction.technical_summary.score >= 15
                            ? "text-emerald-600 dark:text-emerald-400"
                            : prediction.technical_summary.score <= -15
                              ? "text-rose-500 dark:text-rose-400"
                              : "text-amber-600 dark:text-amber-400"
                        }`}
                      >
                        {prediction.technical_summary.rating.replace("_", " ")} (
                        {prediction.technical_summary.score > 0 ? "+" : ""}
                        {prediction.technical_summary.score})
                      </p>
                    </div>

                    <div className="rounded-lg border border-subtle bg-surface-muted/35 px-2.5 py-2">
                      <p className="text-[9px] font-semibold uppercase tracking-wide text-ink-muted">
                        Regime
                      </p>
                      <p className="mt-0.5 truncate text-[11px] font-bold capitalize text-ink">
                        {prediction.technical_summary.regime.replace(/_/g, " ")}
                      </p>
                    </div>
                  </div>
                )}

                {/* Model Cold Warning Guard */}
                {prediction.model_health?.status === "cold" &&
                  prediction.model_health.warning && (
                    <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                      <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide">
                        <AlertTriangleIcon className="h-3.5 w-3.5 shrink-0" />
                        Model Health: Cold Streak Guard
                      </p>
                      <p className="mt-1 leading-relaxed">
                        {prediction.model_health.warning}
                      </p>
                    </div>
                  )}

                {/* Market Analysis & Rationale */}
                <div className="rounded-xl border border-subtle bg-surface-muted/25 p-3.5">
                  <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                    <DocumentIcon className="h-3.5 w-3.5 text-ink-secondary" />
                    Market Analysis &amp; Rationale
                  </p>
                  <div className="mt-2.5 space-y-2.5 text-xs leading-relaxed text-ink-secondary">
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

                {/* Execution Plan, Entry Zone & Horizon */}
                {(prediction.entry_zone ||
                  prediction.execution_plan ||
                  prediction.time_horizon_hours ||
                  prediction.scenario) && (
                  <div className="space-y-2 rounded-xl border border-subtle bg-surface p-3 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Execution Plan &amp; Liquidity Targets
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
                          ${fmtPrice(prediction.entry_zone.low)} – $
                          {fmtPrice(prediction.entry_zone.high)}
                        </span>
                        <p className="w-full text-[10px] text-ink-muted">
                          {prediction.entry_zone.basis}
                        </p>
                      </div>
                    )}
                    {prediction.execution_plan && (
                      <div className="space-y-1.5 rounded-lg border border-subtle/80 bg-surface-muted/25 p-2.5 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="font-semibold text-ink">
                            Scale-Out: {prediction.execution_plan.tp1AllocationPercent}% TP1 /{" "}
                            {prediction.execution_plan.tp2AllocationPercent}% TP2
                          </span>
                          {prediction.execution_plan.moveStopToBreakEvenAtTp1 && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                              SL → Break-Even @ TP1
                            </span>
                          )}
                        </div>
                        <p className="text-[10px] leading-snug text-ink-secondary">
                          <strong className="text-ink">Trigger:</strong>{" "}
                          {prediction.execution_plan.entryTrigger}
                        </p>
                        <p className="text-[10px] leading-snug text-ink-muted">
                          TP1 Draw: {prediction.execution_plan.target1Basis} · TP2 Draw:{" "}
                          {prediction.execution_plan.target2Basis}
                        </p>
                        {prediction.execution_plan.entryConfirmation && (
                          <div className="mt-1.5 border-t border-subtle/70 pt-1.5">
                            <p className="text-[10px] font-bold text-brand-text">
                              Entry Confirmation ·{" "}
                              {prediction.execution_plan.entryConfirmation.label}
                            </p>
                            <ol className="mt-1 space-y-0.5 text-[10px] leading-snug text-ink-secondary">
                              {prediction.execution_plan.entryConfirmation.checklist.map(
                                (item, idx) => (
                                  <li key={idx}>
                                    <span className="font-mono font-bold text-ink">
                                      {idx + 1}.
                                    </span>{" "}
                                    {item}
                                  </li>
                                )
                              )}
                            </ol>
                          </div>
                        )}
                      </div>
                    )}
                    {prediction.scenario && (
                      <div className="space-y-1 text-[11px] leading-snug text-ink-secondary">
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

                {/* Interactive Position Size & Safe Leverage Calculator (Phase G) */}
                {prediction.direction !== "no_trade" &&
                  prediction.stop_loss !== null &&
                  (() => {
                    const equity = Math.max(
                      50,
                      Number(accountEquityInput) ||
                        prediction.risk_management?.defaultAccountEquityUsd ||
                        10000
                    );
                    const sizeMult =
                      prediction.risk_management?.sizeMultiplier ??
                      prediction.model_health?.recommendedSizeMultiplier ??
                      1.0;
                    const effRiskPct = Number(
                      (selectedRiskPct * sizeMult).toFixed(2)
                    );
                    const riskUsd = Number(
                      ((equity * effRiskPct) / 100).toFixed(2)
                    );
                    const stopDist = Math.abs(
                      prediction.entry_price - prediction.stop_loss
                    );
                    const stopDistPct =
                      prediction.entry_price > 0
                        ? Number(
                            ((stopDist / prediction.entry_price) * 100).toFixed(2)
                          )
                        : 0;
                    const units = stopDist > 0 ? riskUsd / stopDist : 0;
                    const notional = Number(
                      (units * prediction.entry_price).toFixed(2)
                    );
                    const isLeveraged =
                      prediction.market === "futures" ||
                      prediction.market === "margin" ||
                      prediction.market === "forex";
                    const maxLev = isLeveraged
                      ? Math.min(5, Math.max(1, Math.ceil(notional / equity)))
                      : 1;

                    return (
                      <div className="space-y-2.5 rounded-xl border border-subtle bg-surface p-3 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                            Position Sizing &amp; Risk Guard
                          </p>
                          {sizeMult < 1 && (
                            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9px] font-bold text-amber-600 dark:text-amber-300">
                              Cold-Streak Scale {sizeMult}x
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="flex items-center gap-1.5 text-[11px] text-ink-secondary">
                            <span>Equity ($):</span>
                            <input
                              type="number"
                              min="50"
                              step="100"
                              value={accountEquityInput}
                              onChange={(e) =>
                                setAccountEquityInput(e.target.value)
                              }
                              className="w-24 rounded-md border border-subtle bg-surface-muted/50 px-2 py-0.5 font-mono text-xs font-semibold text-ink focus:border-brand focus:outline-none"
                            />
                          </label>
                          <div className="flex items-center gap-1">
                            {[0.5, 1.0, 1.5, 2.0].map((rp) => (
                              <button
                                key={rp}
                                type="button"
                                onClick={() => setSelectedRiskPct(rp)}
                                className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                                  selectedRiskPct === rp
                                    ? "border-brand bg-brand/15 text-brand-text"
                                    : "border-subtle bg-surface-muted/30 text-ink-muted hover:text-ink"
                                }`}
                              >
                                {rp}%
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 rounded-lg bg-surface-muted/35 p-2">
                          <div>
                            <p className="text-[9px] font-semibold uppercase text-ink-muted">
                              1R Risk ({effRiskPct}%)
                            </p>
                            <p className="font-mono text-xs font-bold text-rose-500">
                              ${riskUsd.toLocaleString()}
                            </p>
                          </div>
                          <div>
                            <p className="text-[9px] font-semibold uppercase text-ink-muted">
                              Size (Units)
                            </p>
                            <p className="truncate font-mono text-xs font-bold text-ink">
                              {units >= 100
                                ? units.toFixed(2)
                                : units >= 1
                                  ? units.toFixed(4)
                                  : units.toFixed(5)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[9px] font-semibold uppercase text-ink-muted">
                              Notional · Lev
                            </p>
                            <p className="truncate font-mono text-xs font-bold text-brand-text">
                              ${Math.round(notional).toLocaleString()} · ≤{maxLev}x
                            </p>
                          </div>
                        </div>

                        <p className="text-[10px] text-ink-muted">
                          Stop distance {stopDistPct}% · Daily loss cap:{" "}
                          {prediction.risk_management?.dailyLossCapR ?? 3}R · Weekly
                          cap: {prediction.risk_management?.weeklyLossCapR ?? 6}R
                        </p>
                      </div>
                    );
                  })()}

                {/* Multi-Timeframe Agreement */}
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
                    <div
                      className={`mt-2 grid gap-1.5 ${
                        prediction.mtf_agreement.timeframes.length >= 5
                          ? "grid-cols-5"
                          : "grid-cols-4"
                      }`}
                    >
                      {prediction.mtf_agreement.timeframes.map((tf) => (
                        <div
                          key={tf.timeframe}
                          className={`rounded-lg px-2 py-1.5 text-center text-[10px] ${
                            tf.bias === "bullish"
                              ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                              : tf.bias === "bearish"
                                ? "bg-rose-500/12 text-rose-600 dark:text-rose-400"
                                : "bg-surface-muted/60 text-ink-muted"
                          }`}
                        >
                          <p className="font-mono font-bold">{tf.timeframe}</p>
                          <p className="capitalize">{tf.bias}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Collapsible 5-Agent Reasoning Breakdown */}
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
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-brand-text">
                        {agentsExpanded ? "Hide" : "Inspect"}
                        <ChevronIcon rotated={agentsExpanded} className="h-3.5 w-3.5" />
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
                              <p className="mt-0.5 leading-snug text-ink-secondary">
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
                                Open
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
                      <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                        <AlertTriangleIcon className="h-3 w-3 shrink-0" />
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
                    <p className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                      <AlertTriangleIcon className="h-3 w-3 shrink-0" />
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
                          className="shrink-0 rounded p-1 text-ink-muted transition hover:bg-rose-500/15 hover:text-rose-500"
                        >
                          <CloseIcon className="h-3 w-3" />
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

      {/* ─── TAB 2: AI CHAT PANEL ─── */}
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
                      className="mt-1 rounded p-0.5 text-ink-muted opacity-0 transition hover:bg-rose-500/15 hover:text-rose-500 group-hover:opacity-100"
                    >
                      <CloseIcon className="h-3 w-3" />
                    </button>
                  )}
                  <div
                    className={`max-w-[86%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                      msg.role === "user"
                        ? "bg-brand font-medium text-brand-fg"
                        : "border border-subtle bg-surface-muted/60 text-ink"
                    }`}
                  >
                    <p className="whitespace-pre-wrap">{msg.content}</p>
                    {msg.revised && (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-semibold text-brand-text">
                        <SparkleIcon className="h-2.5 w-2.5" />
                        Prediction revised &amp; updated
                      </span>
                    )}
                  </div>
                  {msg.role === "assistant" && (
                    <button
                      type="button"
                      onClick={() => onDeleteChatMessage(msg.id)}
                      title="Delete message"
                      aria-label="Delete message"
                      className="mt-1 rounded p-0.5 text-ink-muted opacity-0 transition hover:bg-rose-500/15 hover:text-rose-500 group-hover:opacity-100"
                    >
                      <CloseIcon className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))
            )}

            {chatLoading && (
              <div className="space-y-1.5 rounded-xl border border-subtle bg-surface-muted/40 p-3">
                <p className="text-[11px] font-medium text-ink-secondary">
                  Analyzing live chart context...
                </p>
                <div className="screener-scan-bar h-1 w-full rounded-full" />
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:opacity-50"
              >
                <SendIcon className="h-3.5 w-3.5" />
                Send
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mandatory Disclaimer Footer */}
      <div className="relative border-t border-subtle bg-surface-muted/50 px-4 py-2.5 text-[10px] leading-relaxed text-ink-muted">
        Not financial advice — decision support only. CandleMind never places
        trades automatically.
        {isPopup && (
          <div
            onMouseDown={startPopupResize}
            title="Drag corner to resize popup window"
            className="absolute bottom-0 right-0 flex h-4 w-4 cursor-nwse-resize items-end justify-end p-0.5 text-ink-muted hover:text-brand"
          >
            <svg className="h-2.5 w-2.5" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
              <path d="M11 1v10H1L11 1z" />
            </svg>
          </div>
        )}
      </div>
    </aside>
  );
}
