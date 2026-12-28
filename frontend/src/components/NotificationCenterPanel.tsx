import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import type { AlertDto } from "../lib/api";

type NotificationCategory = "all" | "ai_signals" | "price_alerts" | "risk" | "system";

const READ_STORAGE_KEY = "candlemind_read_notifications_v1";

function loadReadIds(): Set<string> {
  try {
    const raw = localStorage.getItem(READ_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveReadIds(ids: Set<string>) {
  try {
    localStorage.setItem(READ_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-500)));
  } catch {
    // ignore storage quota errors
  }
}

function classifyAlert(a: AlertDto): Exclude<NotificationCategory, "all"> {
  const cond = String(a.condition || "").toLowerCase();
  if (cond === "event:ai_prediction" || cond === "event:entry_confirmed") {
    return "ai_signals";
  }
  if (
    cond === "event:tp1_hit" ||
    cond === "event:tp2_hit" ||
    cond === "price_near_target" ||
    cond === "price_above" ||
    cond === "price_below"
  ) {
    return "price_alerts";
  }
  if (
    cond === "event:sl_hit" ||
    cond === "event:invalidated" ||
    cond === "event:stagnation_warning" ||
    cond === "price_near_sl"
  ) {
    return "risk";
  }
  return "system";
}

function formatAlertMeta(a: AlertDto): {
  title: string;
  tags: Array<{ label: string; cls: string }>;
  iconBg: string;
} {
  const cond = String(a.condition || "").toLowerCase();
  if (cond === "event:ai_prediction") {
    return {
      title: `AI Prediction Triggered · ${a.symbol}`,
      tags: [
        { label: "AI Signal", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
        { label: a.market.toUpperCase(), cls: "bg-surface-muted text-ink-secondary" },
      ],
      iconBg: "border-amber-500/35 bg-amber-500/12 text-amber-500 dark:text-amber-400",
    };
  }
  if (cond === "event:entry_confirmed") {
    return {
      title: `Entry Confirmed · ${a.symbol}`,
      tags: [
        { label: "Entry Live", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
        { label: a.market.toUpperCase(), cls: "bg-surface-muted text-ink-secondary" },
      ],
      iconBg: "border-amber-500/35 bg-amber-500/12 text-amber-500 dark:text-amber-400",
    };
  }
  if (cond === "event:tp1_hit" || cond === "event:tp2_hit") {
    return {
      title: `Price Target Achieved · ${a.symbol}`,
      tags: [
        { label: "Target Hit", cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
        {
          label: cond === "event:tp2_hit" ? "TP2 Reached" : "TP1 Reached",
          cls: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
        },
      ],
      iconBg: "border-emerald-500/35 bg-emerald-500/12 text-emerald-500 dark:text-emerald-400",
    };
  }
  if (cond === "event:sl_hit") {
    return {
      title: `Stop-Loss Triggered · ${a.symbol}`,
      tags: [
        { label: "Risk Alert", cls: "bg-rose-500/15 text-rose-600 dark:text-rose-400" },
        { label: "SL Hit", cls: "bg-rose-500/10 text-rose-600 dark:text-rose-400" },
      ],
      iconBg: "border-rose-500/35 bg-rose-500/12 text-rose-500",
    };
  }
  if (cond === "price_near_sl") {
    return {
      title: `Risk Warning · ${a.symbol}`,
      tags: [
        { label: "Risk Alert", cls: "bg-rose-500/15 text-rose-600 dark:text-rose-400" },
        { label: "Stop-Loss Proximity", cls: "bg-rose-500/10 text-rose-600 dark:text-rose-400" },
      ],
      iconBg: "border-rose-500/35 bg-rose-500/12 text-rose-500",
    };
  }
  if (cond === "event:invalidated") {
    return {
      title: `Setup Invalidated · ${a.symbol}`,
      tags: [
        { label: "Invalidated", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
        { label: "Risk", cls: "bg-rose-500/10 text-rose-600 dark:text-rose-400" },
      ],
      iconBg: "border-rose-500/35 bg-rose-500/12 text-rose-500",
    };
  }
  if (cond === "event:stagnation_warning") {
    return {
      title: `Stagnation Warning · ${a.symbol}`,
      tags: [{ label: "Risk Alert", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400" }],
      iconBg: "border-amber-500/35 bg-amber-500/12 text-amber-500",
    };
  }
  if (cond === "price_near_target" || cond === "price_above" || cond === "price_below") {
    return {
      title: `Price Alert · ${a.symbol}`,
      tags: [
        {
          label:
            cond === "price_near_target"
              ? "Target Proximity"
              : cond === "price_above"
                ? "Price Above"
                : "Price Below",
          cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
        },
        {
          label: a.is_triggered ? "Triggered" : "Watching",
          cls: a.is_triggered
            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
            : "bg-surface-muted text-ink-secondary",
        },
      ],
      iconBg: "border-emerald-500/35 bg-emerald-500/12 text-emerald-500 dark:text-emerald-400",
    };
  }
  return {
    title: cond === "event:expired" ? `Setup Expired · ${a.symbol}` : `System · ${a.symbol}`,
    tags: [{ label: cond === "event:expired" ? "Expired" : "System", cls: "bg-surface-muted text-ink-secondary" }],
    iconBg: "border-subtle bg-surface-muted/70 text-ink-secondary",
  };
}

function formatRelativeTime(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "Just now";
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function CategoryIcon({ cat }: { cat: Exclude<NotificationCategory, "all"> }) {
  if (cat === "ai_signals") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
      </svg>
    );
  }
  if (cat === "risk") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
        <path d="M12 8v4" />
        <path d="M12 16h.01" />
      </svg>
    );
  }
  if (cat === "price_alerts") {
    return (
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="12" cy="12" r="9" />
        <circle cx="12" cy="12" r="5" />
        <circle cx="12" cy="12" r="1.5" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="7" rx="1.5" />
      <rect x="3" y="13" width="18" height="7" rx="1.5" />
    </svg>
  );
}

interface NotificationCenterPanelProps {
  open: boolean;
  alerts: AlertDto[];
  loading: boolean;
  onClose: () => void;
  onDismiss: (id: string) => void;
  onUnreadChange?: (count: number) => void;
}

export function NotificationCenterPanel({
  open,
  alerts,
  loading,
  onClose,
  onDismiss,
  onUnreadChange,
}: NotificationCenterPanelProps) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [activeCategory, setActiveCategory] = useState<NotificationCategory>("all");
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds());

  const counts = useMemo(() => {
    const c = { all: alerts.length, ai_signals: 0, price_alerts: 0, risk: 0, system: 0 };
    for (const a of alerts) {
      c[classifyAlert(a)] += 1;
    }
    return c;
  }, [alerts]);

  const unreadCount = useMemo(
    () => alerts.filter((a) => !readIds.has(a.id)).length,
    [alerts, readIds]
  );

  useEffect(() => {
    onUnreadChange?.(unreadCount);
  }, [unreadCount, onUnreadChange]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return alerts.filter((a) => {
      const cat = classifyAlert(a);
      if (activeCategory !== "all" && cat !== activeCategory) return false;
      if (!q) return true;
      const meta = formatAlertMeta(a);
      return (
        meta.title.toLowerCase().includes(q) ||
        a.symbol.toLowerCase().includes(q) ||
        (a.message ?? "").toLowerCase().includes(q)
      );
    });
  }, [alerts, activeCategory, query]);

  if (!open) return null;

  function markRead(id: string) {
    setReadIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      saveReadIds(next);
      return next;
    });
  }

  function markAllRead() {
    const next = new Set(readIds);
    for (const a of alerts) next.add(a.id);
    setReadIds(next);
    saveReadIds(next);
  }

  function openSettings() {
    onClose();
    navigate("/settings?section=alerts");
  }

  const tabs: Array<{ id: NotificationCategory; label: string; count: number }> = [
    { id: "all", label: "All", count: counts.all },
    { id: "ai_signals", label: "AI Signals", count: counts.ai_signals },
    { id: "price_alerts", label: "Price Alerts", count: counts.price_alerts },
    { id: "risk", label: "Risk", count: counts.risk },
    { id: "system", label: "System", count: counts.system },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/45 backdrop-blur-[1px] sm:bg-transparent sm:backdrop-blur-none"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Notifications"
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full flex-col border-l border-subtle bg-surface shadow-2xl sm:mr-3 sm:mt-16 sm:h-[min(680px,calc(100dvh-5rem))] sm:w-[440px] sm:rounded-2xl sm:border"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-subtle px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-bold text-ink">Notifications</h2>
            <span className="rounded-full border border-subtle bg-surface-muted px-2.5 py-0.5 text-[11px] font-semibold text-ink-secondary">
              {unreadCount} Unread
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllRead}
                className="text-xs font-semibold text-amber-600 transition hover:text-amber-500 dark:text-amber-400"
              >
                Mark all as read
              </button>
            )}
            <button
              type="button"
              onClick={openSettings}
              aria-label="Notification settings"
              title="Notification settings"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-transparent text-amber-500 transition hover:border-subtle hover:bg-surface-muted dark:text-amber-400"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="3" />
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
              </svg>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close notifications"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle text-ink-muted hover:text-ink sm:hidden"
            >
              ×
            </button>
          </div>
        </div>

        {/* Search & Category Pills */}
        <div className="space-y-2.5 border-b border-subtle px-4 py-3">
          <div className="relative">
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-muted"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search notifications..."
              className="w-full rounded-xl border border-subtle bg-surface-muted/40 py-2 pl-9 pr-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
          </div>

          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeCategory === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveCategory(tab.id)}
                  className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    active
                      ? "bg-amber-400 text-slate-950"
                      : "border border-subtle bg-surface-muted/40 text-ink-secondary hover:text-ink"
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>
        </div>

        {/* List */}
        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3">
          {loading && alerts.length === 0 ? (
            <div className="flex h-40 items-center justify-center text-xs text-ink-muted">
              Loading notifications...
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex h-44 flex-col items-center justify-center rounded-2xl border border-dashed border-subtle p-6 text-center">
              <p className="text-xs font-semibold text-ink">No notifications</p>
              <p className="mt-1 text-[11px] text-ink-muted">
                AI prediction triggers, entry confirmations, TP/SL hits, and price alerts appear here.
              </p>
            </div>
          ) : (
            filtered.map((a) => {
              const cat = classifyAlert(a);
              const meta = formatAlertMeta(a);
              const isUnread = !readIds.has(a.id);
              const chartPath = `/chart/${encodeURIComponent(a.symbol)}?market=${encodeURIComponent(a.market)}`;

              return (
                <div
                  key={a.id}
                  onClick={() => markRead(a.id)}
                  className={`rounded-2xl border p-3.5 transition ${
                    isUnread
                      ? "border-amber-500/25 bg-surface-muted/45"
                      : "border-subtle bg-surface-muted/20"
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-3.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                        isUnread ? "bg-amber-400" : "bg-transparent"
                      }`}
                    />
                    <span
                      className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${meta.iconBg}`}
                    >
                      <CategoryIcon cat={cat} />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="truncate text-xs font-bold text-ink">
                          {meta.title}
                        </p>
                        <span className="shrink-0 text-[10px] text-ink-muted">
                          {formatRelativeTime(a.triggered_at ?? a.created_at)}
                        </span>
                      </div>

                      <p className="mt-1 text-[11px] leading-relaxed text-ink-secondary">
                        {a.message ||
                          `${a.symbol} (${a.market.toUpperCase()}) target $${a.target_price}`}
                      </p>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {meta.tags.map((tag, idx) => (
                            <span
                              key={idx}
                              className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${tag.cls}`}
                            >
                              {tag.label}
                            </span>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {a.prediction_id && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                markRead(a.id);
                                onClose();
                                navigate(
                                  `/track-record?analysisId=${encodeURIComponent(a.prediction_id!)}`
                                );
                              }}
                              className={`rounded-lg px-2.5 py-1 text-[10px] font-bold transition ${
                                cat === "risk"
                                  ? "bg-rose-500 text-white hover:bg-rose-400"
                                  : "bg-amber-400 text-slate-950 hover:bg-amber-300"
                              }`}
                            >
                              {cat === "risk" ? "Review Risk" : "View Analysis"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              markRead(a.id);
                              onClose();
                              navigate(chartPath);
                            }}
                            className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-[10px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                          >
                            On Chart
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDismiss(a.id);
                            }}
                            className="rounded-lg border border-subtle bg-surface px-2 py-1 text-[10px] font-semibold text-ink-muted transition hover:border-rose-500/40 hover:text-rose-500"
                          >
                            Dismiss
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-subtle px-4 py-3 text-[11px]">
          <span className="text-ink-muted">
            Showing {filtered.length} of {alerts.length} ·{" "}
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate("/watcher");
              }}
              className="font-semibold text-amber-600 hover:underline dark:text-amber-400"
            >
              View Watcher
            </button>
          </span>
          <button
            type="button"
            onClick={openSettings}
            className="font-semibold text-amber-600 hover:underline dark:text-amber-400"
          >
            Notification settings
          </button>
        </div>
      </div>
    </div>
  );
}
