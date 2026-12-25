import { useEffect, useRef, useState } from "react";

import {
  ALL_TIMEFRAMES,
  CHART_TYPES,
  DRAWING_TOOL_GROUPS,
  type ChartLayoutMode,
  type ChartTemplate,
  type ChartType,
  type ChartTypeGroup,
  type DrawingTool,
  getDrawingToolMeta,
} from "./chartConstants";
import {
  ALL_INDICATORS_CATALOG,
  INDICATOR_CATEGORIES,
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
        <div className="fixed inset-x-3 top-[60px] z-[70] max-h-[75vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl lg:absolute lg:inset-x-auto lg:left-0 lg:top-full lg:z-40 lg:mt-1.5 lg:w-48 lg:shadow-xl">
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

const CHART_TYPE_GROUP_ORDER: ChartTypeGroup[] = [
  "Traditional Price Charts",
  "Advanced Candlestick & Price",
  "Price & Volatility Charts",
  "Advanced Trading & Order Flow",
];

function ChartTypeIcon({ type }: { type: ChartType }) {
  const base = {
    className: "h-3.5 w-3.5 shrink-0 opacity-85",
    viewBox: "0 0 18 18",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  switch (type) {
    case "line":
      return <svg {...base}><polyline points="2 13 6 8 10 11 16 4" /></svg>;
    case "area":
      return (
        <svg {...base}>
          <path d="M2 13 6 8 10 11 16 4v11H2z" fill="currentColor" fillOpacity="0.2" stroke="none" />
          <polyline points="2 13 6 8 10 11 16 4" />
        </svg>
      );
    case "baseline":
      return (
        <svg {...base}>
          <line x1="2" y1="9.5" x2="16" y2="9.5" strokeDasharray="2 2" />
          <polyline points="2 12 6 5 10 13 16 6" />
        </svg>
      );
    case "bars":
      return (
        <svg {...base}>
          <line x1="5" y1="4" x2="5" y2="14" /><line x1="3" y1="11" x2="5" y2="11" /><line x1="5" y1="7" x2="7" y2="7" />
          <line x1="12" y1="3" x2="12" y2="15" /><line x1="10" y1="6" x2="12" y2="6" /><line x1="12" y1="12" x2="14" y2="12" />
        </svg>
      );
    case "hollow":
      return (
        <svg {...base}>
          <line x1="5.5" y1="2.5" x2="5.5" y2="15.5" />
          <rect x="3.5" y="5.5" width="4" height="6.5" fill="var(--color-surface, #0f1623)" />
          <line x1="12.5" y1="3" x2="12.5" y2="15" />
          <rect x="10.5" y="6.5" width="4" height="5" fill="currentColor" />
        </svg>
      );
    case "renko":
      return (
        <svg {...base}>
          <rect x="2.5" y="10" width="4" height="4" fill="currentColor" fillOpacity="0.35" />
          <rect x="6.5" y="6.5" width="4" height="4" fill="currentColor" fillOpacity="0.35" />
          <rect x="10.5" y="3" width="4" height="4" fill="currentColor" fillOpacity="0.35" />
        </svg>
      );
    case "kagi":
      return <svg {...base}><polyline points="3 14 3 5 8 5 8 12 13 12 13 4 16 4" /></svg>;
    case "point_figure":
      return (
        <svg {...base}>
          <path d="M3.5 5l3 3m0-3l-3 3M3.5 10l3 3m0-3l-3 3" />
          <circle cx="12.5" cy="7.5" r="2" />
          <circle cx="12.5" cy="12.5" r="2" />
        </svg>
      );
    case "linebreak":
      return (
        <svg {...base}>
          <rect x="2.5" y="8" width="3.5" height="6" />
          <rect x="7.2" y="5" width="3.5" height="7" fill="currentColor" fillOpacity="0.35" />
          <rect x="12" y="3" width="3.5" height="8" fill="currentColor" fillOpacity="0.35" />
        </svg>
      );
    case "high_low":
      return (
        <svg {...base}>
          <line x1="4" y1="5" x2="4" y2="14" />
          <line x1="9" y1="3" x2="9" y2="12" />
          <line x1="14" y1="6" x2="14" y2="15" />
        </svg>
      );
    case "volume_profile":
    case "market_profile":
      return (
        <svg {...base}>
          <rect x="10" y="3" width="5" height="2.2" fill="currentColor" fillOpacity="0.5" />
          <rect x="6" y="6.5" width="9" height="2.2" fill="currentColor" fillOpacity="0.7" />
          <rect x="3.5" y="10" width="11.5" height="2.2" fill="currentColor" fillOpacity="0.9" />
          <rect x="8.5" y="13.5" width="6.5" height="2.2" fill="currentColor" fillOpacity="0.5" />
        </svg>
      );
    case "dom":
      return (
        <svg {...base}>
          <rect x="2.5" y="3" width="13" height="3" fill="#f43f5e" fillOpacity="0.45" stroke="none" />
          <rect x="5" y="6.5" width="10.5" height="2.5" fill="#f43f5e" fillOpacity="0.3" stroke="none" />
          <rect x="4" y="10" width="11.5" height="2.5" fill="#10b981" fillOpacity="0.35" stroke="none" />
          <rect x="2.5" y="13" width="13" height="3" fill="#10b981" fillOpacity="0.5" stroke="none" />
        </svg>
      );
    case "liquidity_heatmap":
      return (
        <svg {...base}>
          <rect x="2.5" y="3.5" width="13" height="3" rx="0.8" fill="#f59e0b" fillOpacity="0.65" stroke="none" />
          <rect x="2.5" y="8" width="13" height="2" rx="0.8" fill="#38bdf8" fillOpacity="0.45" stroke="none" />
          <rect x="2.5" y="12" width="13" height="3.2" rx="0.8" fill="#06b6d4" fillOpacity="0.7" stroke="none" />
        </svg>
      );
    case "footprint":
      return (
        <svg {...base}>
          <rect x="3" y="4" width="5" height="10" rx="0.8" />
          <rect x="10" y="3" width="5" height="11" rx="0.8" />
          <line x1="3" y1="7.5" x2="8" y2="7.5" />
          <line x1="3" y1="10.8" x2="8" y2="10.8" />
          <line x1="10" y1="6.8" x2="15" y2="6.8" />
          <line x1="10" y1="10.5" x2="15" y2="10.5" />
        </svg>
      );
    default:
      return (
        <svg {...base}>
          <line x1="5.5" y1="2.5" x2="5.5" y2="15.5" />
          <rect x="3.5" y="5.5" width="4" height="6.5" fill="#10b981" stroke="#10b981" />
          <line x1="12.5" y1="3" x2="12.5" y2="15" />
          <rect x="10.5" y="6.5" width="4" height="5" fill="#f43f5e" stroke="#f43f5e" />
        </svg>
      );
  }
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
        title={`Chart Style: ${current.label}`}
        className="inline-flex max-w-[215px] items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted/70 px-2.5 py-1 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
      >
        <ChartTypeIcon type={current.id} />
        <span className="truncate">{current.label}</span>
        <span className="shrink-0 text-[10px]">▾</span>
      </button>

      {open && (
        <div className="fixed inset-x-3 bottom-4 z-[80] max-h-[70vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl lg:absolute lg:inset-x-auto lg:bottom-auto lg:left-0 lg:top-full lg:z-[70] lg:mt-1.5 lg:w-64 lg:max-h-[75vh]">
          {CHART_TYPE_GROUP_ORDER.map((groupName, gIdx) => {
            const items = CHART_TYPES.filter((ct) => ct.group === groupName);
            return (
              <div
                key={groupName}
                className={gIdx > 0 ? "mt-1.5 border-t border-subtle/70 pt-1.5" : ""}
              >
                <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  {groupName}
                </div>
                {items.map((ct) => (
                  <button
                    key={ct.id}
                    type="button"
                    onClick={() => {
                      onSelect(ct.id);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                      value === ct.id
                        ? "bg-brand/15 font-semibold text-brand-text"
                        : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <ChartTypeIcon type={ct.id} />
                      <span className="truncate">{ct.label}</span>
                    </span>
                    {value === ct.id && <span className="shrink-0 text-[10px]">✓</span>}
                  </button>
                ))}
              </div>
            );
          })}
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
        <div className="fixed inset-x-3 top-[60px] z-[70] max-h-[75vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-2 shadow-2xl lg:absolute lg:inset-x-auto lg:left-0 lg:top-full lg:z-40 lg:mt-1.5 lg:w-64 lg:shadow-xl">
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
  compactOnMobile?: boolean;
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
  compactOnMobile = false,
}: IndicatorsDropdownProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const ref = useDropdownClose(() => setOpen(false));

  const q = search.trim().toLowerCase();
  const categorizedGroups = INDICATOR_CATEGORIES.map((cat) => ({
    ...cat,
    items: ALL_INDICATORS_CATALOG.filter(
      (item) =>
        item.category === cat.key &&
        (!q ||
          item.label.toLowerCase().includes(q) ||
          item.short.toLowerCase().includes(q) ||
          cat.label.toLowerCase().includes(q))
    ),
  })).filter((g) => g.items.length > 0);

  const activeCount = activeOverlays.length + activeOscillators.length;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={`Indicators (${activeCount})`}
        aria-label={`Indicators (${activeCount})`}
        className={`inline-flex items-center gap-1 rounded-lg border border-subtle bg-surface-muted/70 text-xs font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink ${
          compactOnMobile ? "px-2 py-1.5 sm:gap-1.5 sm:px-2.5" : "gap-1.5 px-2.5 py-1.5"
        }`}
      >
        {compactOnMobile ? (
          <>
            <span className="inline-flex items-center gap-1 sm:hidden">
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <line x1="4" y1="21" x2="4" y2="14" />
                <line x1="4" y1="10" x2="4" y2="3" />
                <line x1="12" y1="21" x2="12" y2="12" />
                <line x1="12" y1="8" x2="12" y2="3" />
                <line x1="20" y1="21" x2="20" y2="16" />
                <line x1="20" y1="12" x2="20" y2="3" />
                <line x1="1" y1="14" x2="7" y2="14" />
                <line x1="9" y1="8" x2="15" y2="8" />
                <line x1="17" y1="16" x2="23" y2="16" />
              </svg>
              <span>{activeCount}</span>
            </span>
            <span className="hidden sm:inline">Indicators ({activeCount})</span>
          </>
        ) : (
          <span>Indicators ({activeCount})</span>
        )}
        <span className="text-[10px]">▾</span>
      </button>

      {open && (
        <div className="fixed inset-x-3 top-[60px] z-[70] max-h-[75vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-2 shadow-2xl lg:absolute lg:inset-x-auto lg:left-0 lg:right-auto lg:top-full lg:z-40 lg:mt-1.5 lg:w-96 lg:shadow-xl">
          <div className="mb-2 flex items-center gap-1.5">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search 30+ indicators (e.g. Supertrend, MFI, TSI)..."
              className="w-full rounded-lg border border-subtle bg-surface-muted px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
              title="Edit indicator settings"
              className="rounded-lg border border-subtle bg-surface-muted px-2 py-1.5 text-xs text-ink-secondary transition hover:border-brand/50 hover:text-ink"
            >
              ⚙
            </button>
          </div>

          <div className="max-h-96 space-y-2.5 overflow-y-auto pr-0.5">
            {categorizedGroups.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-ink-muted">
                No indicators matching &ldquo;{search}&rdquo;
              </p>
            ) : (
              categorizedGroups.map((group) => (
                <div key={group.key}>
                  <div className="flex items-center justify-between px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                    <span>{group.label}</span>
                    <span className="font-mono text-[9px]">
                      {group.items.length}
                    </span>
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const isOverlay = item.kind === "overlay";
                      const isOn = isOverlay
                        ? activeOverlays.includes(item.id as OverlayIndicatorId)
                        : activeOscillators.includes(
                            item.id as OscillatorIndicatorId
                          );
                      const starred = isOverlay
                        ? favoriteOverlays.includes(
                            item.id as OverlayIndicatorId
                          )
                        : favoriteOscillators.includes(
                            item.id as OscillatorIndicatorId
                          );
                      return (
                        <div
                          key={`${item.kind}-${item.id}`}
                          className={`flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition ${
                            isOn
                              ? "bg-brand/15 font-semibold text-brand-text"
                              : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              isOverlay
                                ? onToggleOverlay(item.id as OverlayIndicatorId)
                                : onToggleOscillator(
                                    item.id as OscillatorIndicatorId
                                  )
                            }
                            className="flex min-w-0 flex-1 items-center gap-2 text-left"
                          >
                            <span
                              className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                                isOn ? "bg-brand" : "bg-subtle"
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                            <span className="shrink-0 rounded border border-subtle/70 bg-surface-muted/70 px-1 py-0.2 font-mono text-[9px] text-ink-muted">
                              {isOverlay ? "Overlay" : "Pane"}
                            </span>
                          </button>
                          <div className="ml-1 flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setOpen(false);
                                onOpenSettings(item.id);
                              }}
                              title={`Edit ${item.label} settings`}
                              className="px-1 text-xs text-ink-muted hover:text-ink"
                            >
                              ⚙
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isOverlay
                                  ? onToggleFavoriteOverlay(
                                      item.id as OverlayIndicatorId
                                    )
                                  : onToggleFavoriteOscillator(
                                      item.id as OscillatorIndicatorId
                                    )
                              }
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
              ))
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
          className={`fixed inset-x-3 top-[60px] z-[70] max-h-[75vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-2 shadow-2xl lg:absolute lg:inset-x-auto ${alignRight ? "lg:right-0" : "lg:left-0"} lg:top-full lg:z-50 lg:mt-1.5 lg:w-64 lg:shadow-xl`}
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
          className={`fixed inset-x-3 top-[60px] z-[70] max-h-[75vh] overflow-y-auto rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl lg:absolute lg:inset-x-auto ${alignRight ? "lg:right-0" : "lg:left-0"} lg:top-full lg:z-50 lg:mt-1.5 lg:w-44 lg:shadow-xl`}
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
