import { useState } from "react";

import type { ChartDrawing } from "../../pages/chart/drawing/DrawingOverlay";
import { getDrawingToolMeta } from "./chartConstants";
import {
  OSCILLATOR_INDICATORS,
  OVERLAY_INDICATORS,
  type OscillatorIndicatorId,
  type OverlayIndicatorId,
} from "./indicators";

/* ───────────────────────── Object Tree Drawer (TradingView) ───────────────────────── */

interface ObjectTreeDrawerProps {
  open: boolean;
  activeOverlays: OverlayIndicatorId[];
  activeOscillators: OscillatorIndicatorId[];
  drawings: ChartDrawing[];
  selectedDrawingId: string | null;
  onSelectDrawing: (id: string) => void;
  onEditDrawing: (id: string) => void;
  onToggleDrawingHidden: (id: string) => void;
  onToggleDrawingLocked: (id: string) => void;
  onDeleteDrawing: (id: string) => void;
  onRemoveOverlay: (id: OverlayIndicatorId) => void;
  onRemoveOscillator: (id: OscillatorIndicatorId) => void;
  onOpenIndicatorSettings: (focusId: string) => void;
  onClose: () => void;
}

export function ObjectTreeDrawer({
  open,
  activeOverlays,
  activeOscillators,
  drawings,
  selectedDrawingId,
  onSelectDrawing,
  onEditDrawing,
  onToggleDrawingHidden,
  onToggleDrawingLocked,
  onDeleteDrawing,
  onRemoveOverlay,
  onRemoveOscillator,
  onOpenIndicatorSettings,
  onClose,
}: ObjectTreeDrawerProps) {
  if (!open) return null;

  return (
    <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-xl border border-subtle bg-surface lg:sticky lg:top-[68px] lg:max-h-[calc(100vh-84px)] lg:w-64">
      <div className="flex items-center justify-between border-b border-subtle px-3 py-2">
        <span className="text-xs font-bold text-ink">Object Tree</span>
        <button
          type="button"
          onClick={onClose}
          className="rounded px-1.5 py-0.5 text-xs text-ink-muted hover:bg-surface-muted hover:text-ink"
        >
          ✕
        </button>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto p-2.5 text-xs">
        {/* Indicators */}
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Indicators ({activeOverlays.length + activeOscillators.length})
          </div>
          <div className="space-y-1">
            {activeOverlays.map((id) => {
              const meta = OVERLAY_INDICATORS.find((o) => o.id === id);
              if (!meta) return null;
              return (
                <div
                  key={id}
                  className="flex items-center justify-between rounded-lg border border-subtle/60 bg-surface-muted/40 px-2 py-1"
                >
                  <span className="truncate font-medium text-ink">
                    {meta.short}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onOpenIndicatorSettings(id)}
                      className="text-ink-muted hover:text-brand"
                      title="Edit settings"
                    >
                      ⚙
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveOverlay(id)}
                      className="text-ink-muted hover:text-rose-500"
                      title="Remove"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
            {activeOscillators.map((id) => {
              const meta = OSCILLATOR_INDICATORS.find((o) => o.id === id);
              if (!meta) return null;
              return (
                <div
                  key={id}
                  className="flex items-center justify-between rounded-lg border border-subtle/60 bg-surface-muted/40 px-2 py-1"
                >
                  <span className="truncate font-medium text-emerald-500">
                    {meta.short} (Pane)
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onOpenIndicatorSettings(id)}
                      className="text-ink-muted hover:text-brand"
                      title="Edit settings"
                    >
                      ⚙
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveOscillator(id)}
                      className="text-ink-muted hover:text-rose-500"
                      title="Remove"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Drawings */}
        <div>
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Drawings ({drawings.length})
          </div>
          {drawings.length === 0 ? (
            <p className="px-1 py-2 text-[11px] text-ink-muted">
              No drawings on this chart yet.
            </p>
          ) : (
            <div className="space-y-1">
              {drawings.map((d) => {
                const meta = getDrawingToolMeta(d.tool);
                const selected = selectedDrawingId === d.id;
                return (
                  <div
                    key={d.id}
                    className={`flex items-center justify-between rounded-lg border px-2 py-1 ${
                      selected
                        ? "border-brand bg-brand/10"
                        : "border-subtle/60 bg-surface-muted/40"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectDrawing(d.id)}
                      className="flex flex-1 items-center gap-1.5 truncate text-left"
                    >
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-full"
                        style={{ backgroundColor: d.style?.color ?? "#f5a623" }}
                      />
                      <span className="truncate font-medium text-ink">
                        {d.text || meta.short}
                      </span>
                    </button>
                    <div className="flex items-center gap-1 text-[11px]">
                      <button
                        type="button"
                        onClick={() => onToggleDrawingHidden(d.id)}
                        title={d.hidden ? "Show" : "Hide"}
                        className="text-ink-muted hover:text-ink"
                      >
                        {d.hidden ? "🙈" : "👁"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleDrawingLocked(d.id)}
                        title={d.locked ? "Unlock" : "Lock"}
                        className="text-ink-muted hover:text-ink"
                      >
                        {d.locked ? "🔒" : "🔓"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditDrawing(d.id)}
                        title="Settings"
                        className="text-ink-muted hover:text-brand"
                      >
                        ⚙
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDrawing(d.id)}
                        title="Delete"
                        className="text-ink-muted hover:text-rose-500"
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}

/* ───────────────────────── Go To Date Modal ───────────────────────── */

export function GoToDateModal({
  open,
  onJump,
  onClose,
}: {
  open: boolean;
  onJump: (unixSeconds: number) => void;
  onClose: () => void;
}) {
  const [dateStr, setDateStr] = useState(
    new Date().toISOString().slice(0, 16)
  );

  if (!open) return null;

  function handleSubmit() {
    const ms = Date.parse(dateStr);
    if (!Number.isNaN(ms)) {
      onJump(Math.floor(ms / 1000));
      onClose();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-subtle bg-surface p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="mb-3 text-sm font-bold text-ink">Go to Date</h3>
        <input
          type="datetime-local"
          value={dateStr}
          onChange={(e) => setDateStr(e.target.value)}
          className="mb-4 w-full rounded-lg border border-subtle bg-surface-muted px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-subtle px-3 py-1.5 text-xs font-semibold text-ink-secondary"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            className="rounded-lg bg-brand px-4 py-1.5 text-xs font-semibold text-canvas"
          >
            Go
          </button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Keyboard Shortcuts Modal ───────────────────────── */

const SHORTCUTS = [
  { key: "/", desc: "Open multi-market Symbol Search" },
  { key: "Ctrl+Z", desc: "Undo last drawing action" },
  { key: "Ctrl+Y", desc: "Redo drawing action" },
  { key: "Delete / Backspace", desc: "Delete selected drawing" },
  { key: "Double-Click Drawing", desc: "Open TradingView Drawing Settings" },
  { key: "Right-Click Chart", desc: "Open Chart Context Menu" },
  { key: "Escape", desc: "Reset tool to Cursor & close modals" },
  { key: "?", desc: "Show Keyboard Shortcuts" },
];

export function ShortcutsModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-subtle bg-surface p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-sm font-bold text-ink">Keyboard Shortcuts</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-1.5 py-0.5 text-xs text-ink-muted hover:text-ink"
          >
            ✕
          </button>
        </div>
        <div className="space-y-1.5 text-xs">
          {SHORTCUTS.map((s) => (
            <div
              key={s.key}
              className="flex items-center justify-between rounded-lg border border-subtle/60 bg-surface-muted/40 px-3 py-2"
            >
              <span className="text-ink-secondary">{s.desc}</span>
              <kbd className="rounded border border-subtle bg-surface px-2 py-0.5 font-mono text-[11px] font-semibold text-ink">
                {s.key}
              </kbd>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Right-Click Context Menu ───────────────────────── */

export interface ChartContextMenuState {
  x: number;
  y: number;
  price: number | null;
}

export function ChartContextMenu({
  menu,
  onCopyPrice,
  onAddHLine,
  onResetView,
  onGoToDate,
  onOpenSettings,
  onClose,
}: {
  menu: ChartContextMenuState | null;
  onCopyPrice: (price: number) => void;
  onAddHLine: (price: number) => void;
  onResetView: () => void;
  onGoToDate: () => void;
  onOpenSettings: () => void;
  onClose: () => void;
}) {
  if (!menu) return null;

  return (
    <div
      style={{ left: menu.x, top: menu.y }}
      className="fixed z-50 w-52 rounded-xl border border-subtle bg-surface p-1.5 text-xs shadow-2xl"
      onMouseLeave={onClose}
    >
      {menu.price !== null && (
        <>
          <button
            type="button"
            onClick={() => {
              onCopyPrice(menu.price!);
              onClose();
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-ink-secondary hover:bg-surface-muted hover:text-ink"
          >
            <span>Copy Price</span>
            <span className="font-mono text-[10px] text-ink-muted">
              {menu.price.toFixed(2)}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onAddHLine(menu.price!);
              onClose();
            }}
            className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-ink-secondary hover:bg-surface-muted hover:text-ink"
          >
            <span>Add Horizontal Line</span>
          </button>
          <div className="my-1 h-px bg-subtle" />
        </>
      )}
      <button
        type="button"
        onClick={() => {
          onResetView();
          onClose();
        }}
        className="w-full rounded-lg px-2.5 py-1.5 text-left text-ink-secondary hover:bg-surface-muted hover:text-ink"
      >
        Reset Chart View
      </button>
      <button
        type="button"
        onClick={() => {
          onGoToDate();
          onClose();
        }}
        className="w-full rounded-lg px-2.5 py-1.5 text-left text-ink-secondary hover:bg-surface-muted hover:text-ink"
      >
        Go to Date...
      </button>
      <button
        type="button"
        onClick={() => {
          onOpenSettings();
          onClose();
        }}
        className="w-full rounded-lg px-2.5 py-1.5 text-left text-ink-secondary hover:bg-surface-muted hover:text-ink"
      >
        Chart Settings...
      </button>
    </div>
  );
}
