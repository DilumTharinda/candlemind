import { useEffect, useMemo, useRef, useState } from "react";

import {
  DEFAULT_CHART_APPEARANCE,
  DEFAULT_DRAWING_STYLE,
  DEFAULT_INDICATOR_SETTINGS,
  DRAWING_TOOL_GROUPS,
  getDrawingToolMeta,
  type ChartAppearance,
  type ChartTemplate,
  type CreatableDrawingTool,
  type DrawingLineStyle,
  type DrawingStyle,
  type IndicatorSettings,
  type PerToolDrawingStyles,
} from "./chartConstants";
import { ChartColorPicker } from "./ChartColorPicker";
import {
  AlertsTab,
  CanvasTab,
  EventsTab,
  ScalesAndLinesTab,
  StatusLineTab,
  SymbolTab,
  TradeFramingTab,
} from "./ChartSettingsAppearanceTabs";
import { INDICATOR_CATEGORIES, type IndicatorCategoryKey } from "./indicators";

export type SettingsSection =
  | "symbol"
  | "status_line"
  | "scales"
  | "canvas"
  | "trade_framing"
  | "alerts"
  | "events"
  | "indicators"
  | "drawing"
  | "heights";

interface ChartSettingsModalProps {
  open: boolean;
  initialTab?: SettingsSection;
  focusIndicator?: string | null;
  indicatorSettings: IndicatorSettings;
  drawingStyle: DrawingStyle;
  perToolStyles?: PerToolDrawingStyles;
  appearance: ChartAppearance;
  mainHeight: number;
  templates?: ChartTemplate[];
  publicViewOnly?: boolean;
  onSaveTemplate?: (name: string) => void;
  onApplyTemplate?: (tpl: ChartTemplate) => void;
  onDeleteTemplate?: (id: string) => void;
  onChangeIndicatorSettings: (next: IndicatorSettings) => void;
  onChangeDrawingStyle: (next: DrawingStyle) => void;
  onChangePerToolStyles?: (next: PerToolDrawingStyles) => void;
  onChangeAppearance: (next: ChartAppearance) => void;
  onChangeMainHeight: (height: number) => void;
  onFitHeights: () => void;
  onResetHeights: () => void;
  onClose: () => void;
}

const PRIMARY_SIDEBAR_SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  mobileLabel: string;
  publicAllowed?: boolean;
}> = [
  { id: "symbol", label: "Symbol", mobileLabel: "Symbol", publicAllowed: true },
  {
    id: "status_line",
    label: "Status line",
    mobileLabel: "Status",
    publicAllowed: true,
  },
  {
    id: "scales",
    label: "Scales and lines",
    mobileLabel: "Scales",
    publicAllowed: true,
  },
  { id: "canvas", label: "Canvas", mobileLabel: "Canvas", publicAllowed: true },
  { id: "trade_framing", label: "Trade Framing", mobileLabel: "Framing" },
  { id: "alerts", label: "Alerts", mobileLabel: "Alerts" },
  { id: "events", label: "Events", mobileLabel: "Events" },
];

const EXTRA_SIDEBAR_SECTIONS: Array<{
  id: SettingsSection;
  label: string;
  mobileLabel: string;
}> = [
  { id: "indicators", label: "Indicators (30)", mobileLabel: "Indicators" },
  { id: "drawing", label: "Drawing Tools (30)", mobileLabel: "Tools" },
  { id: "heights", label: "Frame Heights", mobileLabel: "Heights" },
];

function SectionIcon({ id }: { id: SettingsSection }) {
  const cls = "h-3.5 w-3.5 shrink-0";
  switch (id) {
    case "symbol":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <path d="M9 4v16M9 7h0M15 4v16M7 7h4v8H7zM13 10h4v6h-4z" />
        </svg>
      );
    case "status_line":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <path d="M4 6h16M4 11h10M4 16h14M4 20h7" />
        </svg>
      );
    case "scales":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <path d="M6 4v16M4 6l2-2 2 2M4 18h16M18 16l2 2-2 2" />
        </svg>
      );
    case "canvas":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      );
    case "trade_framing":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <path d="M3 17l6-6 4 4 8-8M16 7h5v5" />
        </svg>
      );
    case "alerts":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2.5 2.5M5 3L2 6M22 6l-3-3" />
        </svg>
      );
    case "events":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M16 3v4M8 3v4M3 10h18" />
        </svg>
      );
    case "indicators":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <path d="M4 19h16M6 15l4-5 4 3 4-6" />
        </svg>
      );
    case "drawing":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <path d="M4 20L20 4M6 4h0M18 20h0" />
        </svg>
      );
    case "heights":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={cls}>
          <path d="M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4" />
        </svg>
      );
  }
}

type IndField =
  | {
      kind: "number";
      key: keyof IndicatorSettings;
      label: string;
      min?: number;
      max?: number;
      step?: number;
    }
  | {
      kind: "color";
      key: keyof IndicatorSettings;
      label: string;
    };

interface IndCardConfig {
  id: string;
  label: string;
  category: IndicatorCategoryKey;
  fields: IndField[];
}

const ALL_INDICATOR_CONFIGS: IndCardConfig[] = [
  // Trend (10)
  {
    id: "ma",
    label: "Moving Average (WMA)",
    category: "trend",
    fields: [
      { kind: "number", key: "wmaPeriod", label: "Length", min: 2, max: 500 },
      { kind: "color", key: "wmaColor", label: "Color" },
    ],
  },
  {
    id: "ema",
    label: "EMA (Fast / Slow)",
    category: "trend",
    fields: [
      { kind: "number", key: "emaFast", label: "Fast", min: 2, max: 300 },
      { kind: "number", key: "emaSlow", label: "Slow", min: 2, max: 500 },
      { kind: "color", key: "emaFastColor", label: "Fast" },
      { kind: "color", key: "emaSlowColor", label: "Slow" },
    ],
  },
  {
    id: "sma",
    label: "Simple Moving Average (SMA)",
    category: "trend",
    fields: [
      { kind: "number", key: "smaPeriod", label: "Length", min: 2, max: 500 },
      { kind: "color", key: "smaColor", label: "Color" },
    ],
  },
  {
    id: "macd",
    label: "MACD",
    category: "trend",
    fields: [
      { kind: "number", key: "macdFast", label: "Fast", min: 2, max: 100 },
      { kind: "number", key: "macdSlow", label: "Slow", min: 2, max: 200 },
      { kind: "number", key: "macdSignal", label: "Signal", min: 2, max: 100 },
      { kind: "color", key: "macdColor", label: "MACD" },
      { kind: "color", key: "macdSignalColor", label: "Signal" },
    ],
  },
  {
    id: "supertrend",
    label: "Supertrend",
    category: "trend",
    fields: [
      { kind: "number", key: "supertrendPeriod", label: "ATR", min: 2, max: 100 },
      { kind: "number", key: "supertrendMult", label: "Mult", min: 0.5, max: 10, step: 0.5 },
      { kind: "color", key: "supertrendUpColor", label: "Up" },
      { kind: "color", key: "supertrendDownColor", label: "Down" },
    ],
  },
  {
    id: "ichimoku",
    label: "Ichimoku Cloud",
    category: "trend",
    fields: [
      { kind: "number", key: "ichiTenkan", label: "Tenkan", min: 2, max: 100 },
      { kind: "number", key: "ichiKijun", label: "Kijun", min: 2, max: 150 },
      { kind: "number", key: "ichiSenkouB", label: "Span B", min: 2, max: 200 },
      { kind: "color", key: "ichiTenkanColor", label: "Tenkan" },
      { kind: "color", key: "ichiKijunColor", label: "Kijun" },
    ],
  },
  {
    id: "bb",
    label: "Bollinger Bands",
    category: "trend",
    fields: [
      { kind: "number", key: "bbPeriod", label: "Length", min: 2, max: 200 },
      { kind: "number", key: "bbMult", label: "StdDev", min: 0.5, max: 6, step: 0.1 },
      { kind: "color", key: "bbColor", label: "Color" },
    ],
  },
  {
    id: "psar",
    label: "Parabolic SAR",
    category: "trend",
    fields: [
      { kind: "number", key: "sarStep", label: "Step", min: 0.005, max: 0.2, step: 0.005 },
      { kind: "number", key: "sarMax", label: "Max", min: 0.05, max: 1, step: 0.05 },
      { kind: "color", key: "sarColor", label: "Color" },
    ],
  },
  {
    id: "adx",
    label: "ADX (Trend Strength)",
    category: "trend",
    fields: [
      { kind: "number", key: "adxPeriod", label: "Length", min: 2, max: 100 },
      { kind: "color", key: "adxColor", label: "Color" },
    ],
  },
  {
    id: "donchian",
    label: "Donchian Channels",
    category: "trend",
    fields: [
      { kind: "number", key: "donchianPeriod", label: "Length", min: 2, max: 200 },
      { kind: "color", key: "donchianColor", label: "Color" },
    ],
  },
  // Momentum (8)
  {
    id: "rsi",
    label: "RSI (Relative Strength Index)",
    category: "momentum",
    fields: [
      { kind: "number", key: "rsiPeriod", label: "Length", min: 2, max: 100 },
      { kind: "number", key: "rsiOverbought", label: "Upper", min: 50, max: 99 },
      { kind: "number", key: "rsiOversold", label: "Lower", min: 1, max: 50 },
      { kind: "color", key: "rsiColor", label: "Color" },
    ],
  },
  {
    id: "stoch",
    label: "Stochastic Oscillator",
    category: "momentum",
    fields: [
      { kind: "number", key: "stochPeriod", label: "%K Len", min: 2, max: 100 },
      { kind: "number", key: "stochD", label: "%D", min: 1, max: 30 },
      { kind: "color", key: "stochColor", label: "Color" },
    ],
  },
  {
    id: "stoch_rsi",
    label: "Stochastic RSI",
    category: "momentum",
    fields: [
      { kind: "number", key: "stochRsiPeriod", label: "Length", min: 2, max: 100 },
      { kind: "color", key: "stochRsiColor", label: "Color" },
    ],
  },
  {
    id: "cci",
    label: "CCI (Commodity Channel)",
    category: "momentum",
    fields: [
      { kind: "number", key: "cciPeriod", label: "Length", min: 2, max: 200 },
      { kind: "color", key: "cciColor", label: "Color" },
    ],
  },
  {
    id: "williams",
    label: "Williams %R",
    category: "momentum",
    fields: [
      { kind: "number", key: "williamsPeriod", label: "Length", min: 2, max: 100 },
      { kind: "color", key: "williamsColor", label: "Color" },
    ],
  },
  {
    id: "roc",
    label: "ROC (Rate of Change)",
    category: "momentum",
    fields: [
      { kind: "number", key: "rocPeriod", label: "Length", min: 1, max: 200 },
      { kind: "color", key: "rocColor", label: "Color" },
    ],
  },
  {
    id: "mom",
    label: "Momentum Indicator",
    category: "momentum",
    fields: [
      { kind: "number", key: "momentumPeriod", label: "Length", min: 1, max: 200 },
      { kind: "color", key: "momentumColor", label: "Color" },
    ],
  },
  {
    id: "tsi",
    label: "TSI (True Strength Index)",
    category: "momentum",
    fields: [
      { kind: "number", key: "tsiLong", label: "Long", min: 2, max: 100 },
      { kind: "number", key: "tsiShort", label: "Short", min: 2, max: 100 },
      { kind: "color", key: "tsiColor", label: "Color" },
    ],
  },
  // Volume (6)
  {
    id: "volume",
    label: "Volume Histogram",
    category: "volume",
    fields: [
      { kind: "color", key: "volumeUpColor", label: "Up" },
      { kind: "color", key: "volumeDownColor", label: "Down" },
    ],
  },
  {
    id: "vwap",
    label: "VWAP",
    category: "volume",
    fields: [{ kind: "color", key: "vwapColor", label: "Color" }],
  },
  {
    id: "obv",
    label: "OBV (On-Balance Volume)",
    category: "volume",
    fields: [{ kind: "color", key: "obvColor", label: "Color" }],
  },
  {
    id: "mfi",
    label: "MFI (Money Flow Index)",
    category: "volume",
    fields: [
      { kind: "number", key: "mfiPeriod", label: "Length", min: 2, max: 100 },
      { kind: "color", key: "mfiColor", label: "Color" },
    ],
  },
  {
    id: "cmf",
    label: "CMF (Chaikin Money Flow)",
    category: "volume",
    fields: [
      { kind: "number", key: "cmfPeriod", label: "Length", min: 2, max: 100 },
      { kind: "color", key: "cmfColor", label: "Color" },
    ],
  },
  {
    id: "ad_line",
    label: "A/D Line",
    category: "volume",
    fields: [{ kind: "color", key: "adLineColor", label: "Color" }],
  },
  // Volatility (3)
  {
    id: "atr",
    label: "ATR (Average True Range)",
    category: "volatility",
    fields: [
      { kind: "number", key: "atrPeriod", label: "Length", min: 2, max: 100 },
      { kind: "color", key: "atrColor", label: "Color" },
    ],
  },
  {
    id: "keltner",
    label: "Keltner Channels",
    category: "volatility",
    fields: [
      { kind: "number", key: "kcPeriod", label: "Length", min: 2, max: 200 },
      { kind: "number", key: "kcMult", label: "Mult", min: 0.5, max: 6, step: 0.1 },
      { kind: "color", key: "kcColor", label: "Color" },
    ],
  },
  {
    id: "stddev",
    label: "Standard Deviation",
    category: "volatility",
    fields: [
      { kind: "number", key: "stdDevPeriod", label: "Length", min: 2, max: 200 },
      { kind: "color", key: "stdDevColor", label: "Color" },
    ],
  },
  // Support & Resistance (3)
  {
    id: "fibonacci",
    label: "Auto Fibonacci Retracement",
    category: "support_resistance",
    fields: [
      { kind: "number", key: "autoFibLookback", label: "Lookback", min: 20, max: 400 },
      { kind: "color", key: "autoFibColor", label: "Color" },
    ],
  },
  {
    id: "pivots",
    label: "Pivot Points",
    category: "support_resistance",
    fields: [{ kind: "color", key: "pivotColor", label: "Pivot" }],
  },
  {
    id: "vpvr",
    label: "Volume Profile (VPVR)",
    category: "support_resistance",
    fields: [
      { kind: "number", key: "vpvrRows", label: "Rows", min: 8, max: 60 },
      { kind: "color", key: "vpvrPocColor", label: "POC" },
    ],
  },
];

const CREATABLE_TOOL_GROUPS = DRAWING_TOOL_GROUPS.filter(
  (g) => g.group !== "Navigation"
).map((g) => ({
  group: g.group,
  tools: g.tools
    .map((t) => t.id)
    .filter(
      (id): id is CreatableDrawingTool => id !== "cursor" && id !== "eraser"
    ),
}));

export function ChartSettingsModal({
  open,
  initialTab = "symbol",
  focusIndicator = null,
  indicatorSettings,
  drawingStyle,
  perToolStyles = {},
  appearance,
  mainHeight,
  templates = [],
  publicViewOnly = false,
  onSaveTemplate,
  onApplyTemplate,
  onDeleteTemplate,
  onChangeIndicatorSettings,
  onChangeDrawingStyle,
  onChangePerToolStyles,
  onChangeAppearance,
  onChangeMainHeight,
  onFitHeights,
  onResetHeights,
  onClose,
}: ChartSettingsModalProps) {
  const [section, setSection] = useState<SettingsSection>(initialTab);
  const [indSearch, setIndSearch] = useState("");
  const [indCat, setIndCat] = useState<IndicatorCategoryKey | "all">("all");
  const [selectedToolKey, setSelectedToolKey] = useState<
    "global" | CreatableDrawingTool
  >("global");
  const [toolDropdownOpen, setToolDropdownOpen] = useState(false);
  const [toolSearch, setToolSearch] = useState("");
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const toolDropdownRef = useRef<HTMLDivElement | null>(null);
  const templateMenuRef = useRef<HTMLDivElement | null>(null);
  const snapshotRef = useRef<{
    appearance: ChartAppearance;
    indicatorSettings: IndicatorSettings;
    drawingStyle: DrawingStyle;
    perToolStyles: PerToolDrawingStyles;
    mainHeight: number;
  } | null>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!toolDropdownOpen && !templateMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        toolDropdownOpen &&
        toolDropdownRef.current &&
        !toolDropdownRef.current.contains(e.target as Node)
      ) {
        setToolDropdownOpen(false);
      }
      if (
        templateMenuOpen &&
        templateMenuRef.current &&
        !templateMenuRef.current.contains(e.target as Node)
      ) {
        setTemplateMenuOpen(false);
        setSavingTemplate(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setToolDropdownOpen(false);
        setTemplateMenuOpen(false);
        setSavingTemplate(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [toolDropdownOpen, templateMenuOpen]);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      snapshotRef.current = {
        appearance: { ...appearance },
        indicatorSettings: { ...indicatorSettings },
        drawingStyle: { ...drawingStyle },
        perToolStyles: { ...perToolStyles },
        mainHeight,
      };
      setSection(publicViewOnly ? "symbol" : initialTab);
      setToolDropdownOpen(false);
      setTemplateMenuOpen(false);
      setSavingTemplate(false);
      setTemplateName("");
      if (focusIndicator) {
        setIndCat("all");
        setIndSearch("");
      }
    }
    wasOpenRef.current = open;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab, focusIndicator, publicViewOnly]);

  const handleCancel = () => {
    const snap = snapshotRef.current;
    if (snap) {
      onChangeAppearance(snap.appearance);
      onChangeIndicatorSettings(snap.indicatorSettings);
      onChangeDrawingStyle(snap.drawingStyle);
      onChangePerToolStyles?.(snap.perToolStyles);
      onChangeMainHeight(snap.mainHeight);
    }
    onClose();
  };

  const handleOk = () => {
    snapshotRef.current = null;
    onClose();
  };

  const patchAppearance = (patch: Partial<ChartAppearance>) => {
    onChangeAppearance({ ...appearance, ...patch });
  };

  const visiblePrimarySections = publicViewOnly
    ? PRIMARY_SIDEBAR_SECTIONS.filter((s) => s.publicAllowed)
    : PRIMARY_SIDEBAR_SECTIONS;

  const filteredIndicators = useMemo(() => {
    const q = indSearch.trim().toLowerCase();
    return ALL_INDICATOR_CONFIGS.filter((cfg) => {
      if (indCat !== "all" && cfg.category !== indCat) return false;
      if (!q) return true;
      return (
        cfg.label.toLowerCase().includes(q) || cfg.id.toLowerCase().includes(q)
      );
    });
  }, [indSearch, indCat]);

  if (!open) return null;

  const updateInd = <K extends keyof IndicatorSettings>(
    key: K,
    val: IndicatorSettings[K]
  ) => {
    onChangeIndicatorSettings({ ...indicatorSettings, [key]: val });
  };

  const resetOneIndicator = (cfg: IndCardConfig) => {
    const next = { ...indicatorSettings };
    for (const f of cfg.fields) {
      (next as Record<string, unknown>)[f.key] =
        DEFAULT_INDICATOR_SETTINGS[f.key];
    }
    onChangeIndicatorSettings(next);
  };

  const activeToolStyle: DrawingStyle =
    selectedToolKey === "global"
      ? drawingStyle
      : perToolStyles[selectedToolKey] ?? drawingStyle;

  const isToolCustomized =
    selectedToolKey !== "global" && Boolean(perToolStyles[selectedToolKey]);

  const updateSelectedToolStyle = (patch: Partial<DrawingStyle>) => {
    const nextStyle = { ...activeToolStyle, ...patch };
    if (selectedToolKey === "global") {
      onChangeDrawingStyle(nextStyle);
    } else if (onChangePerToolStyles) {
      onChangePerToolStyles({
        ...perToolStyles,
        [selectedToolKey]: nextStyle,
      });
    }
  };

  const resetSelectedTool = () => {
    if (selectedToolKey === "global") {
      onChangeDrawingStyle({ ...DEFAULT_DRAWING_STYLE });
    } else if (onChangePerToolStyles) {
      const next = { ...perToolStyles };
      delete next[selectedToolKey];
      onChangePerToolStyles(next);
    }
  };

  const highlightCard = (id: string) =>
    focusIndicator === id
      ? "border-brand ring-1 ring-brand bg-brand/5"
      : "border-subtle bg-surface-muted/40";

  const customToolCount = Object.keys(perToolStyles).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 backdrop-blur-sm sm:p-4"
      onClick={handleCancel}
    >
      <div
        className="flex h-[92vh] max-h-[700px] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl sm:h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-subtle px-4 py-3 sm:px-5">
          <h2 className="text-base font-bold text-ink">Settings</h2>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Close settings"
            className="shrink-0 rounded-lg p-1 text-sm font-semibold text-ink-muted hover:bg-surface-muted hover:text-ink"
          >
            ✕
          </button>
        </div>

        {/* Left Sidebar (desktop) / Scrollable Tabs (mobile) + Content */}
        <div className="flex flex-1 flex-col overflow-hidden sm:flex-row">
          <nav className="no-scrollbar flex shrink-0 flex-nowrap gap-1 overflow-x-auto border-b border-subtle bg-surface-muted/25 p-2 sm:w-52 sm:flex-col sm:overflow-y-auto sm:overflow-x-hidden sm:border-b-0 sm:border-r">
            {visiblePrimarySections.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSection(s.id)}
                className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition sm:w-full sm:px-3 sm:text-xs ${
                  section === s.id
                    ? "bg-surface-muted text-ink shadow-sm ring-1 ring-subtle"
                    : "text-ink-secondary hover:bg-surface-muted/70 hover:text-ink"
                }`}
              >
                <SectionIcon id={s.id} />
                <span className="sm:hidden">{s.mobileLabel}</span>
                <span className="hidden sm:inline">{s.label}</span>
              </button>
            ))}

            {!publicViewOnly && (
              <>
                <div className="mx-1 hidden border-t border-subtle/80 sm:my-1.5 sm:block" />
                {EXTRA_SIDEBAR_SECTIONS.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSection(s.id)}
                    className={`flex shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition sm:w-full sm:px-3 sm:text-xs ${
                      section === s.id
                        ? "bg-brand/15 text-brand-text"
                        : "text-ink-secondary hover:bg-surface-muted/70 hover:text-ink"
                    }`}
                  >
                    <SectionIcon id={s.id} />
                    <span className="sm:hidden">{s.mobileLabel}</span>
                    <span className="hidden sm:inline">{s.label}</span>
                  </button>
                ))}
              </>
            )}
          </nav>

          <div className="flex-1 space-y-4 overflow-y-auto p-3.5 text-xs sm:p-5">
            {section === "symbol" && (
              <SymbolTab appearance={appearance} onPatch={patchAppearance} />
            )}
            {section === "status_line" && (
              <StatusLineTab appearance={appearance} onPatch={patchAppearance} />
            )}
            {section === "scales" && (
              <ScalesAndLinesTab appearance={appearance} onPatch={patchAppearance} />
            )}
            {section === "canvas" && (
              <CanvasTab appearance={appearance} onPatch={patchAppearance} />
            )}
            {section === "trade_framing" && !publicViewOnly && (
              <TradeFramingTab appearance={appearance} onPatch={patchAppearance} />
            )}
            {section === "alerts" && !publicViewOnly && (
              <AlertsTab appearance={appearance} onPatch={patchAppearance} />
            )}
            {section === "events" && !publicViewOnly && (
              <EventsTab appearance={appearance} onPatch={patchAppearance} />
            )}
            {/* ─── All 30 Indicators ─── */}
            {section === "indicators" && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <input
                    type="text"
                    value={indSearch}
                    onChange={(e) => setIndSearch(e.target.value)}
                    placeholder="Search 30 indicators..."
                    className="min-w-0 flex-1 rounded-lg border border-subtle bg-surface-muted/60 px-3 py-1.5 text-xs text-ink focus:border-brand focus:outline-none sm:max-w-xs"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onChangeIndicatorSettings({ ...DEFAULT_INDICATOR_SETTINGS })
                    }
                    className="shrink-0 whitespace-nowrap rounded-md border border-subtle px-2.5 py-1.5 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                  >
                    Reset All
                  </button>
                </div>

                <div className="no-scrollbar flex flex-nowrap gap-1 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
                  <button
                    type="button"
                    onClick={() => setIndCat("all")}
                    className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                      indCat === "all"
                        ? "border-brand bg-brand/15 text-brand-text"
                        : "border-subtle text-ink-secondary hover:text-ink"
                    }`}
                  >
                    All (30)
                  </button>
                  {INDICATOR_CATEGORIES.map((cat) => (
                    <button
                      key={cat.key}
                      type="button"
                      onClick={() => setIndCat(cat.key)}
                      className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold transition ${
                        indCat === cat.key
                          ? "border-brand bg-brand/15 text-brand-text"
                          : "border-subtle text-ink-secondary hover:text-ink"
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2">
                  {filteredIndicators.map((cfg) => (
                    <div
                      key={cfg.id}
                      className={`rounded-xl border p-3 ${highlightCard(cfg.id)}`}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink truncate">
                          {cfg.label}
                        </span>
                        <button
                          type="button"
                          onClick={() => resetOneIndicator(cfg)}
                          className="shrink-0 text-[10px] font-medium text-ink-muted hover:text-brand-text"
                        >
                          Reset
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        {cfg.fields.map((f) => {
                          if (f.kind === "number") {
                            const rawVal =
                              indicatorSettings[f.key] ??
                              DEFAULT_INDICATOR_SETTINGS[f.key];
                            return (
                              <label
                                key={String(f.key)}
                                className="flex flex-col gap-1 text-[11px] text-ink-secondary"
                              >
                                {f.label}
                                <input
                                  type="number"
                                  min={f.min}
                                  max={f.max}
                                  step={f.step ?? 1}
                                  value={Number(rawVal)}
                                  onChange={(e) => {
                                    const num = Number(e.target.value);
                                    if (Number.isFinite(num)) {
                                      updateInd(
                                        f.key,
                                        num as IndicatorSettings[typeof f.key]
                                      );
                                    }
                                  }}
                                  className="min-w-0 w-full rounded-md border border-subtle bg-surface px-2 py-1 text-xs text-ink focus:border-brand focus:outline-none"
                                />
                              </label>
                            );
                          }
                          const colVal = String(
                            indicatorSettings[f.key] ??
                              DEFAULT_INDICATOR_SETTINGS[f.key]
                          );
                          return (
                            <div
                              key={String(f.key)}
                              className="flex items-center justify-between gap-2 rounded-md border border-subtle/60 bg-surface/60 px-2 py-1 text-[11px] text-ink-secondary"
                            >
                              <span>{f.label}</span>
                              <ChartColorPicker
                                size="sm"
                                title={`${cfg.label} ${f.label} color & opacity`}
                                value={colVal}
                                fallback={String(
                                  DEFAULT_INDICATOR_SETTINGS[f.key] ?? "#f3a938"
                                )}
                                onChange={(nextColor) =>
                                  updateInd(
                                    f.key,
                                    nextColor as IndicatorSettings[typeof f.key]
                                  )
                                }
                              />
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ─── Global Default + All 30 Individual Drawing Tools ─── */}
            {section === "drawing" && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-ink">
                      Individual Tool Defaults
                    </span>
                    <span className="ml-2 rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-semibold text-brand-text">
                      {customToolCount} custom
                    </span>
                  </div>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={resetSelectedTool}
                      className="rounded-md border border-subtle px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                    >
                      {selectedToolKey === "global"
                        ? "Reset Global"
                        : "Use Global"}
                    </button>
                    {customToolCount > 0 && onChangePerToolStyles && (
                      <button
                        type="button"
                        onClick={() => onChangePerToolStyles({})}
                        className="rounded-md border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-400 hover:bg-rose-500/10"
                      >
                        Reset All Tools
                      </button>
                    )}
                  </div>
                </div>

                {/* Custom Themed Tool Selector Dropdown */}
                <div ref={toolDropdownRef} className="relative flex flex-col gap-1">
                  <span className="text-[11px] font-semibold text-ink-secondary">
                    Select Tool to Customize
                  </span>
                  <button
                    type="button"
                    onClick={() => setToolDropdownOpen((o) => !o)}
                    aria-expanded={toolDropdownOpen}
                    className={`flex w-full items-center justify-between rounded-lg border bg-surface-muted/70 px-3 py-2 text-left text-xs font-semibold text-ink transition ${
                      toolDropdownOpen
                        ? "border-brand ring-1 ring-brand/40"
                        : "border-subtle hover:border-brand/50"
                    }`}
                  >
                    <span className="truncate">
                      {selectedToolKey === "global"
                        ? "Global Default (Applies to uncustomized tools)"
                        : `${getDrawingToolMeta(selectedToolKey).label}${
                            perToolStyles[selectedToolKey] ? " (Custom)" : ""
                          }`}
                    </span>
                    <span className="ml-2 shrink-0 text-[10px] text-ink-muted">
                      ▾
                    </span>
                  </button>

                  {toolDropdownOpen && (
                    <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-xl border border-subtle bg-surface shadow-2xl">
                      <div className="border-b border-subtle/70 p-2">
                        <input
                          type="text"
                          value={toolSearch}
                          onChange={(e) => setToolSearch(e.target.value)}
                          placeholder="Search 30 drawing tools..."
                          autoFocus
                          className="w-full rounded-lg border border-subtle bg-surface-muted/70 px-2.5 py-1.5 text-xs text-ink focus:border-brand focus:outline-none"
                        />
                      </div>
                      <div className="max-h-60 overflow-y-auto p-1.5">
                        {!toolSearch.trim() && (
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedToolKey("global");
                              setToolDropdownOpen(false);
                            }}
                            className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                              selectedToolKey === "global"
                                ? "bg-brand/15 font-semibold text-brand-text"
                                : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                            }`}
                          >
                            <span>Global Default (All uncustomized tools)</span>
                            {selectedToolKey === "global" && (
                              <span className="text-[10px]">✓</span>
                            )}
                          </button>
                        )}

                        {CREATABLE_TOOL_GROUPS.map((grp) => {
                          const q = toolSearch.trim().toLowerCase();
                          const matching = grp.tools.filter((toolId) => {
                            if (!q) return true;
                            const m = getDrawingToolMeta(toolId);
                            return (
                              m.label.toLowerCase().includes(q) ||
                              toolId.toLowerCase().includes(q)
                            );
                          });
                          if (matching.length === 0) return null;
                          return (
                            <div
                              key={grp.group}
                              className="mt-1.5 border-t border-subtle/60 pt-1.5"
                            >
                              <div className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                                {grp.group}
                              </div>
                              {matching.map((toolId) => {
                                const selected = selectedToolKey === toolId;
                                const isCustom = Boolean(perToolStyles[toolId]);
                                return (
                                  <button
                                    key={toolId}
                                    type="button"
                                    onClick={() => {
                                      setSelectedToolKey(toolId);
                                      setToolDropdownOpen(false);
                                      setToolSearch("");
                                    }}
                                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs transition ${
                                      selected
                                        ? "bg-brand/15 font-semibold text-brand-text"
                                        : "text-ink-secondary hover:bg-surface-muted hover:text-ink"
                                    }`}
                                  >
                                    <span className="truncate">
                                      {getDrawingToolMeta(toolId).label}
                                    </span>
                                    <span className="flex shrink-0 items-center gap-1.5">
                                      {isCustom && (
                                        <span className="rounded bg-brand/20 px-1.5 py-0.5 text-[9px] font-semibold text-brand-text">
                                          Custom
                                        </span>
                                      )}
                                      {selected && (
                                        <span className="text-[10px]">✓</span>
                                      )}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-4 rounded-xl border border-subtle bg-surface-muted/40 p-4">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-ink">
                      {selectedToolKey === "global"
                        ? "Global Default Style"
                        : getDrawingToolMeta(selectedToolKey).label}
                    </span>
                    {selectedToolKey !== "global" && (
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          isToolCustomized
                            ? "bg-brand/20 text-brand-text"
                            : "bg-surface text-ink-muted"
                        }`}
                      >
                        {isToolCustomized ? "Custom Override" : "Inherits Global"}
                      </span>
                    )}
                  </div>

                  <div>
                    <div className="mb-1.5 font-semibold text-ink">
                      Color &amp; Opacity
                    </div>
                    <ChartColorPicker
                      title="Drawing color, opacity & line style"
                      value={activeToolStyle.color}
                      fallback={DEFAULT_DRAWING_STYLE.color}
                      onChange={(c) => updateSelectedToolStyle({ color: c })}
                      lineStyle={activeToolStyle.lineStyle}
                      onChangeLineStyle={(s) =>
                        updateSelectedToolStyle({ lineStyle: s })
                      }
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <div className="mb-1 font-semibold text-ink">
                        Line Width ({activeToolStyle.lineWidth}px)
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {[1, 2, 3, 4, 5].map((w) => (
                          <button
                            key={w}
                            type="button"
                            onClick={() =>
                              updateSelectedToolStyle({ lineWidth: w })
                            }
                            className={`rounded-md border px-2.5 py-1 font-semibold ${
                              activeToolStyle.lineWidth === w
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
                      <div className="mb-1 font-semibold text-ink">
                        Line Style
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {(["solid", "dashed", "dotted"] as DrawingLineStyle[]).map(
                          (st) => (
                            <button
                              key={st}
                              type="button"
                              onClick={() =>
                                updateSelectedToolStyle({ lineStyle: st })
                              }
                              className={`rounded-md border px-2 py-1 capitalize ${
                                activeToolStyle.lineStyle === st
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
                      Fill Opacity ({Math.round(activeToolStyle.fillOpacity * 100)}%)
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.5}
                      step={0.02}
                      value={activeToolStyle.fillOpacity}
                      onChange={(e) =>
                        updateSelectedToolStyle({
                          fillOpacity: Number(e.target.value),
                        })
                      }
                      className="w-full accent-brand"
                    />
                  </div>

                  <label className="flex items-center justify-between font-medium text-ink">
                    Show Price &amp; Ratio Labels
                    <input
                      type="checkbox"
                      checked={activeToolStyle.showLabel !== false}
                      onChange={(e) =>
                        updateSelectedToolStyle({ showLabel: e.target.checked })
                      }
                      className="h-4 w-4 accent-brand"
                    />
                  </label>
                </div>
              </div>
            )}

            {/* ─── Frame Heights ─── */}
            {section === "heights" && !publicViewOnly && (
              <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/40 p-3 sm:p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    Main Chart Height: {mainHeight}px
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={onFitHeights}
                      className="rounded-md border border-brand/50 bg-brand/15 px-2.5 py-1 text-[11px] font-semibold text-brand-text"
                    >
                      Fit to Screen
                    </button>
                    <button
                      type="button"
                      onClick={onResetHeights}
                      className="rounded-md border border-subtle px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                    >
                      Reset Heights
                    </button>
                  </div>
                </div>
                <input
                  type="range"
                  min={240}
                  max={1050}
                  step={10}
                  value={mainHeight}
                  onChange={(e) => onChangeMainHeight(Number(e.target.value))}
                  className="w-full accent-brand"
                />
                <p className="text-[11px] text-ink-muted">
                  You can also drag the grip divider under any pane or click the
                  − / + buttons on each chart frame.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Footer: Template Dropdown + Reset All + Cancel / Ok */}
        <div className="flex items-center justify-between gap-2 border-t border-subtle px-4 py-2.5 sm:px-5 sm:py-3">
          <div className="flex items-center gap-2">
            <div ref={templateMenuRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  setTemplateMenuOpen((o) => !o);
                  setSavingTemplate(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-brand/50 hover:text-ink"
              >
                <span>Template</span>
                <span className="text-[10px]">
                  {templateMenuOpen ? "▴" : "▾"}
                </span>
              </button>

              {templateMenuOpen && (
                <div className="absolute bottom-full left-0 z-50 mb-2 w-56 overflow-hidden rounded-xl border border-subtle bg-surface p-1.5 shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      onChangeAppearance({ ...DEFAULT_CHART_APPEARANCE });
                      setTemplateMenuOpen(false);
                    }}
                    className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-ink hover:bg-surface-muted"
                  >
                    Apply defaults
                  </button>
                  {onSaveTemplate && !publicViewOnly && (
                    <>
                      {savingTemplate ? (
                        <form
                          className="mt-1 flex gap-1 px-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            const trimmed = templateName.trim();
                            if (!trimmed) return;
                            onSaveTemplate(trimmed);
                            setTemplateName("");
                            setSavingTemplate(false);
                            setTemplateMenuOpen(false);
                          }}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={templateName}
                            onChange={(e) => setTemplateName(e.target.value)}
                            placeholder="Template name..."
                            className="min-w-0 flex-1 rounded-md border border-subtle bg-canvas px-2 py-1 text-[11px] text-ink focus:border-brand focus:outline-none"
                          />
                          <button
                            type="submit"
                            className="rounded-md bg-brand px-2 py-1 text-[11px] font-semibold text-canvas"
                          >
                            Save
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setSavingTemplate(true)}
                          className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-ink hover:bg-surface-muted"
                        >
                          Save as...
                        </button>
                      )}
                    </>
                  )}

                  {templates.length > 0 && onApplyTemplate && (
                    <div className="mt-1.5 border-t border-subtle/70 pt-1.5">
                      <div className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Saved
                      </div>
                      {templates.map((tpl) => (
                        <div
                          key={tpl.id}
                          className="flex items-center justify-between gap-1 rounded-lg px-2 py-1 hover:bg-surface-muted"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onApplyTemplate(tpl);
                              setTemplateMenuOpen(false);
                            }}
                            className="min-w-0 flex-1 truncate text-left text-xs text-ink"
                          >
                            {tpl.name}
                          </button>
                          {onDeleteTemplate && (
                            <button
                              type="button"
                              onClick={() => onDeleteTemplate(tpl.id)}
                              title="Delete template"
                              className="shrink-0 px-1 text-[10px] text-ink-muted hover:text-rose-400"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                onChangeAppearance({ ...DEFAULT_CHART_APPEARANCE });
                if (!publicViewOnly) {
                  onChangeIndicatorSettings({ ...DEFAULT_INDICATOR_SETTINGS });
                  onChangeDrawingStyle({ ...DEFAULT_DRAWING_STYLE });
                  onChangePerToolStyles?.({});
                }
              }}
              title="Reset all chart settings to default"
              className="rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-rose-500/40 hover:text-rose-400"
            >
              Reset All
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancel}
              className="rounded-lg border border-subtle bg-surface px-4 py-1.5 text-xs font-semibold text-ink transition hover:bg-surface-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleOk}
              className="rounded-lg bg-ink px-4 py-1.5 text-xs font-semibold text-canvas transition hover:opacity-90"
            >
              Ok
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
