import { useEffect, useRef, useState } from "react";

import {
  REPLAY_SPEED_OPTIONS,
  REPLAY_SPEED_STORAGE_KEY,
  type ReplaySpeed,
  type ReplayStepMode,
  formatStepLabel,
  readStoredCustomSteps,
  writeStoredCustomSteps,
} from "./replayTypes";

interface ReplayControlBarProps {
  timeframe: string;
  displayedCount: number;
  totalCount: number;
  selectingBar: boolean;
  playing: boolean;
  speed: ReplaySpeed;
  stepMode: ReplayStepMode;
  onStartSelectBar: () => void;
  onJumpToDate: (dateStr: string) => void;
  onStartFromFirst: () => void;
  onRandomBar: () => void;
  onTogglePlay: () => void;
  onSpeedChange: (speed: ReplaySpeed) => void;
  onStepModeChange: (step: ReplayStepMode) => void;
  onStepForward: () => void;
  onJumpToRealtime: () => void;
  onExit: () => void;
}

type OpenMenu = "select" | "speed" | "step" | null;

export function ReplayControlBar({
  timeframe,
  displayedCount,
  totalCount,
  selectingBar,
  playing,
  speed,
  stepMode,
  onStartSelectBar,
  onJumpToDate,
  onStartFromFirst,
  onRandomBar,
  onTogglePlay,
  onSpeedChange,
  onStepModeChange,
  onStepForward,
  onJumpToRealtime,
  onExit,
}: ReplayControlBarProps) {
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [dateInput, setDateInput] = useState("");
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [customSteps, setCustomSteps] = useState<number[]>(readStoredCustomSteps);
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [customStepDraft, setCustomStepDraft] = useState("20");
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const startDrag = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
    const onMove = (ev: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      setOffset({
        x: d.origX + (ev.clientX - d.startX),
        y: d.origY + (ev.clientY - d.startY),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  useEffect(() => {
    if (!openMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setShowDatePicker(false);
        setShowCustomInput(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpenMenu(null);
        setShowDatePicker(false);
        setShowCustomInput(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const handleSelectSpeed = (next: ReplaySpeed) => {
    onSpeedChange(next);
    try {
      window.localStorage.setItem(REPLAY_SPEED_STORAGE_KEY, String(next));
    } catch {
      // ignore
    }
    setOpenMenu(null);
  };

  const handleAddCustomStep = () => {
    const n = Math.floor(Number(customStepDraft));
    if (!Number.isFinite(n) || n < 1 || n > 500) return;
    const nextList = Array.from(new Set([...customSteps, n])).sort((a, b) => a - b);
    setCustomSteps(nextList);
    writeStoredCustomSteps(nextList);
    onStepModeChange({ kind: "bars", count: n });
    setShowCustomInput(false);
    setOpenMenu(null);
  };

  const speedLabel =
    REPLAY_SPEED_OPTIONS.find((opt) => opt.value === speed)?.label ?? `${speed}x`;

  return (
    <div
      ref={rootRef}
      style={{
        transform: `translate(calc(-50% + ${offset.x}px), ${offset.y}px)`,
      }}
      className="pointer-events-auto absolute bottom-10 left-1/2 z-40 flex w-fit max-w-[calc(100%-16px)] flex-wrap items-center gap-1.5 rounded-xl border border-subtle bg-surface/95 px-2.5 py-1.5 text-xs shadow-2xl backdrop-blur-md"
    >
      {/* Drag grip handle to reposition floating Replay overlay */}
      <div
        role="presentation"
        title="Drag to move Replay controls"
        onMouseDown={startDrag}
        className="flex h-7 w-4 shrink-0 cursor-grab items-center justify-center rounded text-ink-muted transition hover:bg-surface-muted/70 hover:text-ink active:cursor-grabbing"
      >
        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="9" cy="6" r="1.5" />
          <circle cx="15" cy="6" r="1.5" />
          <circle cx="9" cy="12" r="1.5" />
          <circle cx="15" cy="12" r="1.5" />
          <circle cx="9" cy="18" r="1.5" />
          <circle cx="15" cy="18" r="1.5" />
        </svg>
      </div>

      {/* Left/Center TradingView-style control cluster */}
      <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
        {/* Split button: Select bar + dropdown */}
        <div className="relative inline-flex items-center">
          <button
            type="button"
            onClick={() => {
              setOpenMenu(null);
              onStartSelectBar();
            }}
            title="Click a bar on the chart to start Replay"
            className={`inline-flex h-8 items-center gap-1.5 rounded-l-lg border px-2.5 font-semibold transition ${
              selectingBar
                ? "border-[#2962ff] bg-[#2962ff]/15 text-[#2962ff] dark:text-[#60a5fa]"
                : "border-subtle bg-surface-muted/70 text-ink hover:border-brand/50"
            }`}
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="6" y1="4" x2="6" y2="20" />
              <line x1="10" y1="4" x2="10" y2="20" />
              <polyline points="17 8 13 12 17 16" />
              <line x1="13" y1="12" x2="21" y2="12" />
            </svg>
            <span>Select bar</span>
          </button>
          <button
            type="button"
            aria-label="Select bar options"
            onClick={() => {
              setShowDatePicker(false);
              setOpenMenu((m) => (m === "select" ? null : "select"));
            }}
            className={`inline-flex h-8 w-6 items-center justify-center rounded-r-lg border border-l-0 text-[10px] transition ${
              openMenu === "select" || selectingBar
                ? "border-[#2962ff] bg-[#2962ff]/15 text-[#2962ff] dark:text-[#60a5fa]"
                : "border-subtle bg-surface-muted/70 text-ink-muted hover:text-ink"
            }`}
          >
            ▾
          </button>

          {openMenu === "select" && (
            <div className="absolute bottom-full left-0 z-50 mb-2 w-56 rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl">
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onStartSelectBar();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-muted"
              >
                <span>Select bar on chart</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDatePicker((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-muted"
              >
                <span>Jump to date...</span>
                <span className="text-[10px] text-ink-muted">
                  {showDatePicker ? "▴" : "▾"}
                </span>
              </button>
              {showDatePicker && (
                <div className="mx-1 mb-1 flex items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted/50 p-1.5">
                  <input
                    type="date"
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value)}
                    className="min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-[11px] text-ink focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!dateInput}
                    onClick={() => {
                      if (!dateInput) return;
                      onJumpToDate(dateInput);
                      setOpenMenu(null);
                      setShowDatePicker(false);
                    }}
                    className="rounded bg-brand px-2 py-0.5 text-[10px] font-bold text-canvas disabled:opacity-40"
                  >
                    Go
                  </button>
                </div>
              )}
              <div className="my-1 border-t border-subtle/70" />
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onStartFromFirst();
                }}
                className="flex w-full items-center rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-muted"
              >
                Start from first bar
              </button>
              <button
                type="button"
                onClick={() => {
                  setOpenMenu(null);
                  onRandomBar();
                }}
                className="flex w-full items-center rounded-lg px-2.5 py-2 text-left text-xs font-medium text-ink transition hover:bg-surface-muted"
              >
                Random bar
              </button>
            </div>
          )}
        </div>

        <div className="mx-0.5 hidden h-5 w-px bg-subtle sm:block" />

        {/* Play / Pause */}
        <button
          type="button"
          disabled={selectingBar}
          onClick={onTogglePlay}
          title="Play / Pause (Shift+Space)"
          aria-label={playing ? "Pause replay" : "Play replay"}
          className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition disabled:opacity-40 ${
            playing
              ? "border-brand/60 bg-brand/15 text-brand-text"
              : "border-subtle bg-surface-muted/70 text-ink hover:border-brand/50"
          }`}
        >
          {playing ? (
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          ) : (
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <polygon points="7 5 19 12 7 19 7 5" />
            </svg>
          )}
        </button>

        {/* Speed Selector Popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() =>
              setOpenMenu((m) => (m === "speed" ? null : "speed"))
            }
            title="Replay speed"
            className={`inline-flex h-8 min-w-[44px] items-center justify-center rounded-lg border px-2 font-mono text-[11px] font-bold transition ${
              openMenu === "speed"
                ? "border-brand/60 bg-brand/15 text-brand-text"
                : "border-subtle bg-surface-muted/70 text-ink hover:border-brand/50"
            }`}
          >
            {speedLabel}
          </button>

          {openMenu === "speed" && (
            <div className="absolute bottom-full left-1/2 z-50 mb-2 w-52 -translate-x-1/2 rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl">
              <div className="px-2.5 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                Replay Speed
              </div>
              <div className="space-y-0.5">
                {REPLAY_SPEED_OPTIONS.map((opt) => {
                  const active = speed === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => handleSelectSpeed(opt.value)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition ${
                        active
                          ? "bg-ink text-canvas font-bold"
                          : "text-ink hover:bg-surface-muted"
                      }`}
                    >
                      <span className="font-mono font-semibold">{opt.label}</span>
                      <span
                        className={`text-[10px] ${
                          active ? "text-canvas/80" : "text-ink-muted"
                        }`}
                      >
                        {opt.cadence}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Active timeframe indicator */}
        <span className="hidden h-8 items-center rounded-lg px-2 font-mono text-[11px] font-bold uppercase text-ink-secondary sm:inline-flex">
          {timeframe}
        </span>

        <div className="mx-0.5 hidden h-5 w-px bg-subtle sm:block" />

        {/* Step Forward + Step Size Dropdown */}
        <div className="relative inline-flex items-center">
          <button
            type="button"
            disabled={selectingBar}
            onClick={onStepForward}
            title="Step forward (Shift+→)"
            aria-label="Step forward"
            className="inline-flex h-8 items-center gap-1 rounded-l-lg border border-subtle bg-surface-muted/70 px-2 font-semibold text-ink transition hover:border-brand/50 disabled:opacity-40"
          >
            <svg
              className="h-3.5 w-3.5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polygon points="5 5 14 12 5 19 5 5" />
              <line x1="18" y1="5" x2="18" y2="19" />
            </svg>
            <span className="hidden sm:inline">{formatStepLabel(stepMode)}</span>
          </button>
          <button
            type="button"
            aria-label="Step size options"
            onClick={() => {
              setShowCustomInput(false);
              setOpenMenu((m) => (m === "step" ? null : "step"));
            }}
            className={`inline-flex h-8 w-6 items-center justify-center rounded-r-lg border border-l-0 text-[10px] transition ${
              openMenu === "step"
                ? "border-brand/60 bg-brand/15 text-brand-text"
                : "border-subtle bg-surface-muted/70 text-ink-muted hover:text-ink"
            }`}
          >
            {openMenu === "step" ? "▴" : "▾"}
          </button>

          {openMenu === "step" && (
            <div className="absolute bottom-full right-0 z-50 mb-2 w-48 rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl">
              <button
                type="button"
                onClick={() => {
                  onStepModeChange({ kind: "bars", count: 1 });
                  setOpenMenu(null);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition ${
                  stepMode.kind === "bars" && stepMode.count === 1
                    ? "bg-ink font-bold text-canvas"
                    : "text-ink hover:bg-surface-muted"
                }`}
              >
                <span>1 step</span>
                <span className="font-mono text-[10px] uppercase opacity-75">
                  {timeframe}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onStepModeChange({ kind: "session_close" });
                  setOpenMenu(null);
                }}
                className={`mt-0.5 flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                  stepMode.kind === "session_close"
                    ? "bg-ink font-bold text-canvas"
                    : "text-ink hover:bg-surface-muted"
                }`}
              >
                To session close
              </button>
              <div className="my-1 border-t border-subtle/70" />
              {[1, 5, 10, ...customSteps]
                .filter((v, i, arr) => arr.indexOf(v) === i)
                .sort((a, b) => a - b)
                .map((count) => {
                  const active =
                    stepMode.kind === "bars" && stepMode.count === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => {
                        onStepModeChange({ kind: "bars", count });
                        setOpenMenu(null);
                      }}
                      className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                        active
                          ? "bg-brand/15 font-semibold text-brand-text"
                          : "text-ink hover:bg-surface-muted"
                      }`}
                    >
                      {count === 1 ? "1 bar" : `${count} bars`}
                    </button>
                  );
                })}
              <div className="my-1 border-t border-subtle/70" />
              {!showCustomInput ? (
                <button
                  type="button"
                  onClick={() => setShowCustomInput(true)}
                  className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-ink-secondary transition hover:bg-surface-muted hover:text-ink"
                >
                  <span>+</span>
                  <span>Add custom step...</span>
                </button>
              ) : (
                <div className="flex items-center gap-1 px-1 py-0.5">
                  <input
                    type="number"
                    min={1}
                    max={500}
                    value={customStepDraft}
                    onChange={(e) => setCustomStepDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddCustomStep();
                    }}
                    className="w-16 rounded border border-subtle bg-surface-muted px-2 py-1 font-mono text-[11px] text-ink focus:border-brand focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomStep}
                    className="flex-1 rounded bg-brand px-2 py-1 text-[10px] font-bold text-canvas"
                  >
                    Add
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Jump to real-time */}
        <button
          type="button"
          onClick={onJumpToRealtime}
          title="Jump to real-time chart and exit Replay"
          aria-label="Jump to real-time"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle bg-surface-muted/70 text-ink transition hover:border-brand/50"
        >
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="4 5 11 12 4 19 4 5" />
            <polygon points="12 5 19 12 12 19 12 5" />
            <line x1="21" y1="5" x2="21" y2="19" />
          </svg>
        </button>
      </div>

      {/* Right: bar counter + exit */}
      <div className="flex items-center gap-2">
        <span className="hidden font-mono text-[11px] text-ink-muted sm:inline">
          {selectingBar ? "Select start bar" : `${displayedCount} / ${totalCount}`}
        </span>
        <button
          type="button"
          onClick={onExit}
          title="Exit Replay"
          aria-label="Exit Replay"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-subtle text-ink-muted transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-400"
        >
          <svg
            className="h-4 w-4"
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
        </button>
      </div>
    </div>
  );
}
