import { useState } from "react";

import type { ChartDrawing } from "../../pages/chart/drawing/DrawingOverlay";
import {
  DEFAULT_DRAWING_STYLE,
  DEFAULT_VISIBILITY,
  DRAWING_COLOR_PRESETS,
  type DrawingLineStyle,
  type TimeframeVisibility,
  getDrawingToolMeta,
} from "./chartConstants";

interface DrawingSettingsModalProps {
  drawing: ChartDrawing | null;
  onUpdate: (updated: ChartDrawing) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

export function DrawingSettingsModal({
  drawing,
  onUpdate,
  onDelete,
  onClose,
}: DrawingSettingsModalProps) {
  const [tab, setTab] = useState<"style" | "text" | "coordinates" | "visibility">(
    "style"
  );

  if (!drawing) return null;

  const meta = getDrawingToolMeta(drawing.tool);
  const style = drawing.style ?? { ...DEFAULT_DRAWING_STYLE };
  const vis: TimeframeVisibility = style.visibility ?? { ...DEFAULT_VISIBILITY };

  const patchStyle = (partial: Partial<typeof style>) => {
    onUpdate({
      ...drawing,
      style: { ...style, ...partial },
    });
  };

  const patchVis = (key: keyof TimeframeVisibility, value: boolean) => {
    patchStyle({ visibility: { ...vis, [key]: value } });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* TradingView Header */}
        <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
          <div>
            <h2 className="text-sm font-bold text-ink">{meta.label}</h2>
            <p className="text-[11px] text-ink-muted">
              Double-click any drawing on the chart to open settings
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            ✕
          </button>
        </div>

        {/* TradingView 4-Tab Bar */}
        <div className="flex gap-1 border-b border-subtle px-5 pt-1.5">
          {(
            [
              { id: "style", label: "Style" },
              { id: "text", label: "Text" },
              { id: "coordinates", label: "Coordinates" },
              { id: "visibility", label: "Visibility" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`border-b-2 px-3 py-2 text-xs font-semibold transition ${
                tab === t.id
                  ? "border-brand text-brand-text"
                  : "border-transparent text-ink-secondary hover:text-ink"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="space-y-4 p-5 text-xs">
          {tab === "style" && (
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 font-semibold text-ink">Color</div>
                <div className="flex flex-wrap items-center gap-2">
                  {DRAWING_COLOR_PRESETS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => patchStyle({ color: c })}
                      style={{ backgroundColor: c }}
                      className={`h-6 w-6 rounded-full border-2 transition ${
                        style.color === c
                          ? "scale-110 border-white ring-2 ring-brand"
                          : "border-transparent"
                      }`}
                    />
                  ))}
                  <input
                    type="color"
                    value={style.color}
                    onChange={(e) => patchStyle({ color: e.target.value })}
                    className="h-7 w-10 cursor-pointer rounded border border-subtle bg-transparent"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="mb-1 font-semibold text-ink">Thickness</div>
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => patchStyle({ lineWidth: w })}
                        className={`rounded-md border px-2.5 py-1 font-semibold ${
                          style.lineWidth === w
                            ? "border-brand bg-brand/15 text-brand-text"
                            : "border-subtle text-ink-secondary"
                        }`}
                      >
                        {w}px
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-1 font-semibold text-ink">Line Style</div>
                  <div className="flex gap-1">
                    {(["solid", "dashed", "dotted"] as DrawingLineStyle[]).map(
                      (st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => patchStyle({ lineStyle: st })}
                          className={`rounded-md border px-2 py-1 capitalize ${
                            style.lineStyle === st
                              ? "border-brand bg-brand/15 text-brand-text"
                              : "border-subtle text-ink-secondary"
                          }`}
                        >
                          {st}
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>

              <div>
                <div className="mb-1 font-semibold text-ink">
                  Background / Fill Opacity ({Math.round(style.fillOpacity * 100)}%)
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.6}
                  step={0.02}
                  value={style.fillOpacity}
                  onChange={(e) =>
                    patchStyle({ fillOpacity: Number(e.target.value) })
                  }
                  className="w-full accent-brand"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex items-center gap-2 text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={Boolean(style.extendRight)}
                    onChange={(e) =>
                      patchStyle({ extendRight: e.target.checked })
                    }
                    className="h-4 w-4 accent-brand"
                  />
                  Extend Right
                </label>
                <label className="flex items-center gap-2 text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={style.showLabel !== false}
                    onChange={(e) =>
                      patchStyle({ showLabel: e.target.checked })
                    }
                    className="h-4 w-4 accent-brand"
                  />
                  Show Price / Level Labels
                </label>
              </div>
            </div>
          )}

          {tab === "text" && (
            <div className="space-y-3">
              <label className="flex flex-col gap-1.5 font-semibold text-ink">
                Annotation Text
                <input
                  type="text"
                  value={drawing.text ?? ""}
                  onChange={(e) =>
                    onUpdate({ ...drawing, text: e.target.value })
                  }
                  placeholder="Enter label or note..."
                  className="rounded-lg border border-subtle bg-surface-muted px-3 py-2 text-xs text-ink focus:border-brand focus:outline-none"
                />
              </label>

              <label className="flex flex-col gap-1.5 font-semibold text-ink">
                Font Size ({style.fontSize ?? 11}px)
                <input
                  type="range"
                  min={9}
                  max={20}
                  value={style.fontSize ?? 11}
                  onChange={(e) =>
                    patchStyle({ fontSize: Number(e.target.value) })
                  }
                  className="w-full accent-brand"
                />
              </label>
            </div>
          )}

          {tab === "coordinates" && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1 font-semibold text-ink">
                  Point 1 — Price
                  <input
                    type="number"
                    step="any"
                    value={drawing.p1.price}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isNaN(val)) {
                        onUpdate({
                          ...drawing,
                          p1: { ...drawing.p1, price: val },
                        });
                      }
                    }}
                    className="rounded-lg border border-subtle bg-surface-muted px-2.5 py-1.5 font-mono text-ink focus:border-brand focus:outline-none"
                  />
                </label>
                <div className="flex flex-col gap-1">
                  <span className="font-semibold text-ink">Point 1 — Time</span>
                  <span className="rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1.5 font-mono text-[11px] text-ink-muted">
                    {new Date(drawing.p1.time * 1000).toISOString().slice(0, 16).replace("T", " ")}
                  </span>
                </div>
              </div>

              {drawing.p2 && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="flex flex-col gap-1 font-semibold text-ink">
                    Point 2 — Price
                    <input
                      type="number"
                      step="any"
                      value={drawing.p2.price}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (!Number.isNaN(val) && drawing.p2) {
                          onUpdate({
                            ...drawing,
                            p2: { ...drawing.p2, price: val },
                          });
                        }
                      }}
                      className="rounded-lg border border-subtle bg-surface-muted px-2.5 py-1.5 font-mono text-ink focus:border-brand focus:outline-none"
                    />
                  </label>
                  <div className="flex flex-col gap-1">
                    <span className="font-semibold text-ink">Point 2 — Time</span>
                    <span className="rounded-lg border border-subtle bg-surface-muted/50 px-2.5 py-1.5 font-mono text-[11px] text-ink-muted">
                      {new Date(drawing.p2.time * 1000).toISOString().slice(0, 16).replace("T", " ")}
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "visibility" && (
            <div className="space-y-2">
              <p className="text-ink-muted">
                Choose which timeframe groups display this drawing:
              </p>
              {(
                [
                  { key: "minutes", label: "Minutes (1m – 30m)" },
                  { key: "hours", label: "Hours (1h – 12h)" },
                  { key: "days", label: "Days (1d – 3d)" },
                  { key: "weeks", label: "Weeks (1w)" },
                  { key: "months", label: "Months (1M)" },
                ] as const
              ).map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between rounded-lg border border-subtle bg-surface-muted/40 px-3 py-2 text-ink"
                >
                  <span>{item.label}</span>
                  <input
                    type="checkbox"
                    checked={vis[item.key]}
                    onChange={(e) => patchVis(item.key, e.target.checked)}
                    className="h-4 w-4 accent-brand"
                  />
                </label>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-subtle px-5 py-3">
          <button
            type="button"
            onClick={() => {
              onDelete(drawing.id);
              onClose();
            }}
            className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-500 hover:bg-rose-500/20"
          >
            Delete Object
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-brand px-4 py-1.5 text-xs font-semibold text-canvas hover:opacity-95"
          >
            Ok
          </button>
        </div>
      </div>
    </div>
  );
}
