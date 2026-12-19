import { useEffect, useRef, useState } from "react";

import {
  ALL_TIMEFRAMES,
  CHART_TYPES,
  DRAWING_TOOL_GROUPS,
  type ChartLayoutMode,
  type ChartTemplate,
  type ChartType,
  type DrawingTool,
  getDrawingToolMeta,
} from "./chartConstants";
import {
  OSCILLATOR_INDICATORS,
  OVERLAY_INDICATORS,
  type OscillatorIndicatorId,
  type OverlayIndicatorId,
} from "./indicators";

function useDropdownClose(onClose: () => void) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onClose();
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [onClose]);

  return ref;
}

/* ───────────────────────── Timeframes Dropdown ───────────────────────── */

interface TimeframesDropdownProps {
  value: string;
  favorites: string[];
  onSelect: (tf: string) => void;
  onToggleFavorite: (tf: string) => void;
}

export function TimeframesDropdown({
  value,
  favorites,
  onSelect,
  onToggleFavorite,
}: TimeframesDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useDropdownClose(() => setOpen(false));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="All timeframes (star to pin)"
        className="inline-flex items-center gap-1 rounded-md border border-subtle bg-surface-muted/70 px-2 py-1 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
      >
        <span>{value}</span>
        <span className="text-[10px]">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-1.5 w-48 rounded-xl border border-subtle bg-surface p-1.5 shadow-xl">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Timeframes (★ to pin)
          </div>
          <div className="max-h-64 space-y-0.5 overflow-y-auto">
            {ALL_TIMEFRAMES.map((tf) => {
              const active = value === tf;
              const starred = favorites.includes(tf);
              return (
                <div
                  key={tf}
                  className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                    active
                      ? "bg-brand/15 font-semibold text-brand-text"
                      : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(tf);
                      setOpen(false);
                    }}
                    className="flex-1 text-left"
                  >
                    {tf}
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleFavorite(tf)}
                    title={starred ? "Remove from favorites" : "Pin to toolbar"}
                    className={`ml-2 text-sm leading-none transition ${
                      starred ? "text-brand" : "text-ink-muted hover:text-brand"
                    }`}
                  >
                    {starred ? "★" : "☆"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Chart Type Dropdown ───────────────────────── */

interface ChartTypeDropdownProps {
  value: ChartType;
  onSelect: (type: ChartType) => void;
}

export function ChartTypeDropdown({ value, onSelect }: ChartTypeDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useDropdownClose(() => setOpen(false));
  const current = CHART_TYPES.find((c) => c.id === value) ?? CHART_TYPES[0];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title="Chart Style"
        className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted/70 px-2.5 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
      >
        <span>{current.short}</span>
        <span className="text-[10px]">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-1.5 w-44 rounded-xl border border-subtle bg-surface p-1.5 shadow-xl">
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Chart Style
          </div>
          {CHART_TYPES.map((ct) => (
            <button
              key={ct.id}
              type="button"
              onClick={() => {
                onSelect(ct.id);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                value === ct.id
                  ? "bg-brand/15 font-semibold text-brand-text"
                  : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
              }`}
            >
              <span>{ct.label}</span>
              {value === ct.id && <span className="text-[10px]">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Drawing Tools Dropdown ───────────────────────── */

interface DrawingToolsDropdownProps {
  activeTool: DrawingTool;
  favorites: DrawingTool[];
  onSelect: (tool: DrawingTool) => void;
  onToggleFavorite: (tool: DrawingTool) => void;
}

export function DrawingToolsDropdown({
  activeTool,
  favorites,
  onSelect,
  onToggleFavorite,
}: DrawingToolsDropdownProps) {
  const [open, setOpen] = useState(false);
  const ref = useDropdownClose(() => setOpen(false));
  const meta = getDrawingToolMeta(activeTool);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
          activeTool !== "cursor"
            ? "border-brand/60 bg-brand/15 text-brand-text"
            : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
        }`}
      >
        <span>Tools: {meta.short}</span>
        <span className="text-[10px]">▾</span>
      </button>

      {open && (
        <div className="absolute left-0 top-full z-40 mt-1.5 w-64 max-w-[calc(100vw-24px)] rounded-xl border border-subtle bg-surface p-2 shadow-xl">
          <div className="max-h-80 space-y-2 overflow-y-auto pr-0.5">
            {DRAWING_TOOL_GROUPS.map((grp) => (
              <div key={grp.group}>
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  {grp.group}
                </div>
                <div className="space-y-0.5">
                  {grp.tools.map((tool) => {
                    const active = activeTool === tool.id;
                    const starred = favorites.includes(tool.id);
                    return (
                      <div
                        key={tool.id}
                        className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                          active
                            ? "bg-brand/15 font-semibold text-brand-text"
                            : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onSelect(tool.id);
                            setOpen(false);
                          }}
                          className="flex-1 text-left"
                        >
                          {tool.label}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleFavorite(tool.id)}
                          title={
                            starred
                              ? "Remove from Favorites Bar"
                              : "Pin to Favorites Bar"
                          }
                          className={`ml-2 text-sm leading-none transition ${
                            starred
                              ? "text-brand"
                              : "text-ink-muted hover:text-brand"
                          }`}
                        >
                          {starred ? "★" : "☆"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Indicators Dropdown (Multi-Oscillator + Settings) ───────────────────────── */

interface IndicatorsDropdownProps {
  activeOverlays: OverlayIndicatorId[];
  activeOscillators: OscillatorIndicatorId[];
  favoriteOverlays: OverlayIndicatorId[];
  favoriteOscillators: OscillatorIndicatorId[];
  onToggleOverlay: (id: OverlayIndicatorId) => void;
  onToggleOscillator: (id: OscillatorIndicatorId) => void;
  onToggleFavoriteOverlay: (id: OverlayIndicatorId) => void;
  onToggleFavoriteOscillator: (id: OscillatorIndicatorId) => void;
  onOpenSettings: (focusId?: string) => void;
}

export function IndicatorsDropdown({
  activeOverlays,
  activeOscillators,
  favoriteOverlays,
  favoriteOscillators,
  onToggleOverlay,
  onToggleOscillator,
  onToggleFavoriteOverlay,
  onToggleFavoriteOscillator,
  onOpenSettings,
}: IndicatorsDropdownProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useDropdownClose(() => setOpen(false));

  const q = search.trim().toLowerCase();
  const filteredOverlays = OVERLAY_INDICATORS.filter(
    (ind) =>
      !q ||
      ind.label.toLowerCase().includes(q) ||
      ind.short.toLowerCase().includes(q)
  );
  const filteredOscillators = OSCILLATOR_INDICATORS.filter(
    (osc) =>
      !q ||
      osc.label.toLowerCase().includes(q) ||
      osc.short.toLowerCase().includes(q)
  );

  const activeCount = activeOverlays.length + activeOscillators.length;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted/70 px-2.5 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
      >
        <span>Indicators ({activeCount})</span>
        <span className="text-[10px]">▾</span>
      </button>

      {open && (
        <div className="absolute right-0 top-full z-40 mt-1.5 w-72 max-w-[calc(100vw-24px)] rounded-xl border border-subtle bg-surface p-2 shadow-xl lg:left-0 lg:right-auto lg:w-80">
          <div className="mb-2 flex items-center gap-1.5">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search indicators..."
              className="w-full rounded-lg border border-subtle bg-surface-muted px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              title="Edit all indicator settings"
              className="rounded-lg border border-subtle bg-surface-muted px-2 py-1.5 text-xs text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              ⚙
            </button>
          </div>

          <div className="max-h-80 space-y-2.5 overflow-y-auto pr-0.5">
            {filteredOverlays.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Overlays (multi-select · ★ pin · ⚙ edit)
                </div>
                <div className="space-y-0.5">
                  {filteredOverlays.map((ind) => {
                    const isOn = activeOverlays.includes(ind.id);
                    const starred = favoriteOverlays.includes(ind.id);
                    return (
                      <div
                        key={ind.id}
                        className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                          isOn
                            ? "bg-brand/15 font-semibold text-brand-text"
                            : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onToggleOverlay(ind.id)}
                          className="flex flex-1 items-center gap-2 text-left"
                        >
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              isOn ? "bg-brand" : "bg-subtle"
                            }`}
                          />
                          <span>{ind.label}</span>
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onOpenSettings(ind.id);
                            }}
                            title={`Edit ${ind.label} settings`}
                            className="px-1 text-xs text-ink-muted hover:text-ink"
                          >
                            ⚙
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleFavoriteOverlay(ind.id)}
                            title={
                              starred
                                ? "Remove from Favorites Bar"
                                : "Pin to Favorites Bar"
                            }
                            className={`text-sm leading-none transition ${
                              starred
                                ? "text-brand"
                                : "text-ink-muted hover:text-brand"
                            }`}
                          >
                            {starred ? "★" : "☆"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {filteredOscillators.length > 0 && (
              <div>
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Sub-Pane Oscillators (add multiple!)
                </div>
                <div className="space-y-0.5">
                  {filteredOscillators.map((osc) => {
                    const isOn = activeOscillators.includes(osc.id);
                    const starred = favoriteOscillators.includes(osc.id);
                    return (
                      <div
                        key={osc.id}
                        className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                          isOn
                            ? "bg-brand/15 font-semibold text-brand-text"
                            : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onToggleOscillator(osc.id)}
                          className="flex flex-1 items-center gap-2 text-left"
                        >
                          <span
                            className={`inline-block h-2 w-2 rounded-full ${
                              isOn ? "bg-brand" : "bg-subtle"
                            }`}
                          />
                          <span>{osc.label}</span>
                        </button>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onOpenSettings(osc.id);
                            }}
                            title={`Edit ${osc.label} settings`}
                            className="px-1 text-xs text-ink-muted hover:text-ink"
                          >
                            ⚙
                          </button>
                          <button
                            type="button"
                            onClick={() => onToggleFavoriteOscillator(osc.id)}
                            title={
                              starred
                                ? "Remove from Favorites Bar"
                                : "Pin to Favorites Bar"
                            }
                            className={`text-sm leading-none transition ${
                              starred
                                ? "text-brand"
                                : "text-ink-muted hover:text-brand"
                            }`}
                          >
                            {starred ? "★" : "☆"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Templates Dropdown (TradingView Pro) ───────────────────────── */

interface TemplatesDropdownProps {
  templates: ChartTemplate[];
  onSaveTemplate: (name: string) => void;
  onApplyTemplate: (template: ChartTemplate) => void;
  onDeleteTemplate: (id: string) => void;
}

export function TemplatesDropdown({
  templates,
  onSaveTemplate,
  onApplyTemplate,
  onDeleteTemplate,
}: TemplatesDropdownProps) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const [name, setName] = useState("");
  const ref = useDropdownClose(() => setOpen(false));

  function toggleOpen() {
    if (!open && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setAlignRight(rect.left + 272 > window.innerWidth);
    }
    setOpen((o) => !o);
  }

  function handleSave() {
    const trimmed = name.trim();
    if (!trimmed) return;
    onSaveTemplate(trimmed);
    setName("");
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        title="Save & Load Indicator Templates"
        className="inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface-muted/70 px-2.5 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
      >
        <span>Templates</span>
        <span className="text-[10px]">▾</span>
      </button>

      {open && (
        <div
          className={`absolute ${alignRight ? "right-0" : "left-0"} top-full z-50 mt-1.5 w-64 rounded-xl border border-subtle bg-surface p-2 shadow-xl`}
        >
          <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Save Current Setup
          </div>
          <div className="mb-2 flex gap-1.5">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") handleSave();
              }}
              placeholder="e.g. Swing RSI+MACD"
              className="w-full rounded-lg border border-subtle bg-surface-muted px-2 py-1 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSave}
              className="rounded-lg bg-brand px-2.5 py-1 text-xs font-semibold text-canvas"
            >
              Save
            </button>
          </div>

          <div className="border-t border-subtle pt-1.5">
            <div className="px-1 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
              Saved Templates ({templates.length})
            </div>
            {templates.length === 0 ? (
              <p className="px-1 py-2 text-[11px] text-ink-muted">
                No templates saved yet.
              </p>
            ) : (
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center justify-between rounded-lg px-2 py-1.5 text-xs text-ink-secondary hover:bg-surface-muted hover:text-ink"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onApplyTemplate(tpl);
                        setOpen(false);
                      }}
                      className="flex-1 text-left font-medium"
                    >
                      {tpl.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTemplate(tpl.id)}
                      className="ml-2 text-xs text-ink-muted hover:text-rose-500"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Multi-Chart Layout Dropdown (TradingView Pro) ───────────────────────── */

interface LayoutDropdownProps {
  value: ChartLayoutMode;
  onSelect: (mode: ChartLayoutMode) => void;
}

export function LayoutDropdown({ value, onSelect }: LayoutDropdownProps) {
  const [open, setOpen] = useState(false);
  const [alignRight, setAlignRight] = useState(false);
  const ref = useDropdownClose(() => setOpen(false));

  function toggleOpen() {
    if (!open && ref.current) {
      const rect = ref.current.getBoundingClientRect();
      setAlignRight(rect.left + 190 > window.innerWidth);
    }
    setOpen((o) => !o);
  }

  const labels: Record<ChartLayoutMode, string> = {
    single: "1 Chart",
    split_h: "2 Split (H)",
    split_v: "2 Split (V)",
    grid_4: "4 Grid (2×2)",
  };

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={toggleOpen}
        title="Multi-Chart Layout"
        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
          value !== "single"
            ? "border-brand/60 bg-brand/15 text-brand-text"
            : "border-subtle bg-surface-muted/70 text-ink-secondary hover:border-brand/50 hover:text-ink"
        }`}
      >
        <span>{labels[value]}</span>
        <span className="text-[10px]">▾</span>
      </button>

      {open && (
        <div
          className={`absolute ${alignRight ? "right-0" : "left-0"} top-full z-50 mt-1.5 w-44 rounded-xl border border-subtle bg-surface p-1.5 shadow-xl`}
        >
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
            Chart Layout
          </div>
          {(["single", "split_h", "split_v", "grid_4"] as ChartLayoutMode[]).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                onSelect(m);
                setOpen(false);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                value === m
                  ? "bg-brand/15 font-semibold text-brand-text"
                  : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
              }`}
            >
              <span>{labels[m]}</span>
              {value === m && <span className="text-[10px]">✓</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
