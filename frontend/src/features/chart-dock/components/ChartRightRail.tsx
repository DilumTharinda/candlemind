import { useEffect, useRef, useState } from "react";

import type { RightDockTab } from "../types";

interface ChartRightRailProps {
  activeTab: RightDockTab;
  triggeredAlertsCount: number;
  aiModeActive: boolean;
  signalsOpen: boolean;
  onSelectTab: (tab: Exclude<RightDockTab, null>) => void;
  onToggleAiMode: () => void;
  onOpenSignals: () => void;
  onOpenCandleRadar: () => void;
  onOpenSettings: () => void;
}

function RailButton({
  active = false,
  title,
  badge,
  onClick,
  children,
}: {
  active?: boolean;
  title: string;
  badge?: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={`relative flex h-9 w-9 items-center justify-center rounded-lg transition ${
        active
          ? "bg-surface-muted text-ink ring-1 ring-subtle"
          : "text-ink-secondary hover:bg-surface-muted/70 hover:text-ink"
      }`}
    >
      {children}
      {typeof badge === "number" && badge > 0 && (
        <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white shadow">
          {badge > 9 ? "9+" : badge}
        </span>
      )}
    </button>
  );
}

export function ChartRightRail({
  activeTab,
  triggeredAlertsCount,
  aiModeActive,
  signalsOpen,
  onSelectTab,
  onToggleAiMode,
  onOpenSignals,
  onOpenCandleRadar,
  onOpenSettings,
}: ChartRightRailProps) {
  const [revealed, setRevealed] = useState(false);
  const hideTimerRef = useRef<number | null>(null);

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  };

  const showRail = () => {
    clearHideTimer();
    setRevealed(true);
  };

  const scheduleHide = () => {
    clearHideTimer();
    hideTimerRef.current = window.setTimeout(() => {
      setRevealed(false);
      hideTimerRef.current = null;
    }, 180);
  };

  useEffect(() => {
    return () => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  return (
    <div className="hidden [@media(hover:hover)_and_(pointer:fine)]:block">
      {/* Thin right-edge hover hot-zone with subtle handle indicator */}
      <div
        aria-hidden="true"
        onMouseEnter={showRail}
        className="fixed bottom-2 right-0 top-16 z-40 flex w-3.5 items-center justify-end"
      >
        <div
          className={`relative flex h-12 w-1 items-center justify-center rounded-l-full bg-ink-muted/35 transition-opacity duration-200 ${
            revealed ? "opacity-0" : "opacity-100"
          }`}
        >
          {triggeredAlertsCount > 0 && (
            <span className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-rose-500 shadow" />
          )}
        </div>
      </div>

      {/* Floating auto-hide rail */}
      <aside
        onMouseEnter={showRail}
        onMouseLeave={scheduleHide}
        onFocus={showRail}
        onBlur={scheduleHide}
        className={`fixed bottom-2 right-1.5 top-16 z-40 flex w-11 flex-col items-center justify-between rounded-xl border border-subtle bg-rail/95 py-2 shadow-2xl backdrop-blur-md transition-all duration-200 ${
          revealed
            ? "pointer-events-auto translate-x-0 opacity-100"
            : "pointer-events-none translate-x-[calc(100%+12px)] opacity-0"
        }`}
      >
      {/* Top Group */}
      <div className="flex flex-col items-center gap-1.5">
        <RailButton
          active={activeTab === "watchlist"}
          title="Watchlist, details and news"
          onClick={() => onSelectTab("watchlist")}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <rect x="4" y="4" width="16" height="16" rx="2" />
            <path d="M8 9h8M8 13h8M8 17h5" />
          </svg>
        </RailButton>

        <RailButton
          active={activeTab === "alerts"}
          title="Alerts & Log"
          badge={triggeredAlertsCount}
          onClick={() => onSelectTab("alerts")}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <circle cx="12" cy="13" r="8" />
            <path d="M12 9v4l2.5 2.5M5 3L2 6M22 6l-3-3" />
          </svg>
        </RailButton>

        <RailButton
          active={activeTab === "objects"}
          title="Object Tree (Drawings)"
          onClick={() => onSelectTab("objects")}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <path d="m12 3 9 5-9 5-9-5 9-5Z" />
            <path d="m3 12 9 5 9-5" />
            <path d="m3 16 9 5 9-5" />
          </svg>
        </RailButton>
      </div>

      {/* Bottom Group */}
      <div className="flex flex-col items-center gap-1.5">
        <RailButton
          active={aiModeActive}
          title="Vector Engine AI Analysis"
          onClick={onToggleAiMode}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <path d="m12 3 1.8 5.4L19 10l-5.2 1.6L12 17l-1.8-5.4L5 10l5.2-1.6L12 3Z" />
          </svg>
        </RailButton>

        <RailButton
          active={signalsOpen}
          title="TrendFollower Signals"
          onClick={onOpenSignals}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <circle cx="12" cy="12" r="8" />
            <path d="M12 12l4-4" />
            <circle cx="12" cy="12" r="1.5" fill="currentColor" />
          </svg>
        </RailButton>

        <RailButton title="CandleRadar Screener" onClick={onOpenCandleRadar}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <circle cx="12" cy="12" r="9" />
            <path d="M12 12L18 7M12 3v2M21 12h-2M12 21v-2M3 12h2" />
          </svg>
        </RailButton>

        <RailButton title="Chart Settings" onClick={onOpenSettings}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
          </svg>
        </RailButton>
      </div>
    </aside>
    </div>
  );
}
