export type DrawingTool =
  | "cursor"
  | "eraser"
  | "trendline"
  | "ray"
  | "extended_line"
  | "info_line"
  | "trend_angle"
  | "horizontal"
  | "horizontal_ray"
  | "vertical"
  | "channel"
  | "regression_trend"
  | "disjoint_channel"
  | "fibonacci"
  | "fib_extension"
  | "fib_ext_basic"
  | "fib_fan"
  | "fib_channel"
  | "fib_time_zones"
  | "fib_arc"
  | "pitchfork"
  | "schiff_pitchfork"
  | "gann"
  | "gann_box"
  | "elliott_impulse"
  | "elliott_correction"
  | "xabcd"
  | "head_shoulders"
  | "rectangle"
  | "ellipse"
  | "triangle"
  | "brush"
  | "arrow"
  | "text"
  | "callout"
  | "price_label"
  | "long_position"
  | "short_position"
  | "measure";

export type CreatableDrawingTool = Exclude<DrawingTool, "cursor" | "eraser">;

export type ChartType =
  | "candles"
  | "line"
  | "bars"
  | "area"
  | "hollow"
  | "heikin_ashi"
  | "renko"
  | "kagi"
  | "point_figure"
  | "linebreak"
  | "range_bars"
  | "tick"
  | "volume_candles"
  | "baseline"
  | "high_low"
  | "footprint"
  | "volume_profile"
  | "market_profile"
  | "dom"
  | "liquidity_heatmap";

export type ChartTypeGroup =
  | "Traditional Price Charts"
  | "Advanced Candlestick & Price"
  | "Price & Volatility Charts"
  | "Advanced Trading & Order Flow";

export type PriceScaleModeKey = "normal" | "log" | "percent";

export interface DrawingToolMeta {
  id: DrawingTool;
  label: string;
  short: string;
  hint: string;
  group:
    | "Navigation"
    | "Lines & Channels"
    | "Fibonacci & Gann"
    | "Patterns & Waves"
    | "Shapes & Notes"
    | "Trading & Measure";
}

export const DRAWING_TOOL_GROUPS: Array<{
  group: DrawingToolMeta["group"];
  tools: DrawingToolMeta[];
}> = [
  {
    group: "Navigation",
    tools: [
      {
        id: "cursor",
        label: "Crosshair / Select",
        short: "Cursor",
        hint: "Pan, zoom, or click a drawing to select it",
        group: "Navigation",
      },
      {
        id: "eraser",
        label: "Eraser (Click to Delete)",
        short: "Eraser",
        hint: "Click any drawing on the chart to remove it",
        group: "Navigation",
      },
    ],
  },
  {
    group: "Lines & Channels",
    tools: [
      {
        id: "trendline",
        label: "Trend Line",
        short: "Trend",
        hint: "Click start and end points",
        group: "Lines & Channels",
      },
      {
        id: "ray",
        label: "Ray",
        short: "Ray",
        hint: "Click origin and direction point",
        group: "Lines & Channels",
      },
      {
        id: "extended_line",
        label: "Extended Line",
        short: "Ext Line",
        hint: "Infinite line through two points",
        group: "Lines & Channels",
      },
      {
        id: "info_line",
        label: "Info Line",
        short: "Info",
        hint: "Trendline with price, %, bars & angle stats",
        group: "Lines & Channels",
      },
      {
        id: "trend_angle",
        label: "Trend Angle",
        short: "Angle",
        hint: "Trendline with degree angle arc",
        group: "Lines & Channels",
      },
      {
        id: "horizontal",
        label: "Horizontal Line",
        short: "H-Line",
        hint: "Click chart to place horizontal level",
        group: "Lines & Channels",
      },
      {
        id: "horizontal_ray",
        label: "Horizontal Ray",
        short: "H-Ray",
        hint: "Click chart to extend horizontal line right",
        group: "Lines & Channels",
      },
      {
        id: "vertical",
        label: "Vertical Line",
        short: "V-Line",
        hint: "Click chart to place vertical marker",
        group: "Lines & Channels",
      },
      {
        id: "channel",
        label: "Parallel Channel",
        short: "Channel",
        hint: "Click start and end points of channel",
        group: "Lines & Channels",
      },
      {
        id: "regression_trend",
        label: "Regression Trend",
        short: "Reg Trend",
        hint: "Click range start and end for linear regression channel",
        group: "Lines & Channels",
      },
      {
        id: "disjoint_channel",
        label: "Disjoint Channel",
        short: "Disjoint",
        hint: "Click two points for diverging/converging channel",
        group: "Lines & Channels",
      },
    ],
  },
  {
    group: "Fibonacci & Gann",
    tools: [
      {
        id: "fibonacci",
        label: "Fibonacci Retracement",
        short: "Fib",
        hint: "Click swing high/low and opposite swing",
        group: "Fibonacci & Gann",
      },
      {
        id: "fib_ext_basic",
        label: "Fibonacci Extension",
        short: "Fib Ext",
        hint: "Click swing origin and extension target",
        group: "Fibonacci & Gann",
      },
      {
        id: "fib_extension",
        label: "Trend-Based Fib Extension",
        short: "Trend Fib",
        hint: "Click swing low/high and projection target",
        group: "Fibonacci & Gann",
      },
      {
        id: "fib_fan",
        label: "Fibonacci Fan",
        short: "Fib Fan",
        hint: "Click pivot origin and trend swing",
        group: "Fibonacci & Gann",
      },
      {
        id: "fib_channel",
        label: "Fibonacci Channel",
        short: "Fib Ch",
        hint: "Click start and end for Fib parallel levels",
        group: "Fibonacci & Gann",
      },
      {
        id: "fib_time_zones",
        label: "Fibonacci Time Zones",
        short: "Fib Time",
        hint: "Click base interval start and end",
        group: "Fibonacci & Gann",
      },
      {
        id: "fib_arc",
        label: "Fibonacci Arc",
        short: "Fib Arc",
        hint: "Click pivot center and swing radius",
        group: "Fibonacci & Gann",
      },
      {
        id: "pitchfork",
        label: "Andrews' Pitchfork",
        short: "Pitchfork",
        hint: "Click 3 pivots (origin, high, low)",
        group: "Fibonacci & Gann",
      },
      {
        id: "schiff_pitchfork",
        label: "Schiff Pitchfork",
        short: "Schiff",
        hint: "Click 3 pivots for shifted-origin pitchfork",
        group: "Fibonacci & Gann",
      },
      {
        id: "gann",
        label: "Gann Fan",
        short: "Gann Fan",
        hint: "Click pivot origin and trend point",
        group: "Fibonacci & Gann",
      },
      {
        id: "gann_box",
        label: "Gann Box",
        short: "Gann Box",
        hint: "Click opposite corners for Gann price/time grid",
        group: "Fibonacci & Gann",
      },
    ],
  },
  {
    group: "Patterns & Waves",
    tools: [
      {
        id: "elliott_impulse",
        label: "Elliott Impulse Wave (1-5)",
        short: "Impulse",
        hint: "Click 6 points (0, 1, 2, 3, 4, 5)",
        group: "Patterns & Waves",
      },
      {
        id: "elliott_correction",
        label: "Elliott Correction (A-B-C)",
        short: "ABC Wave",
        hint: "Click 4 points (0, A, B, C)",
        group: "Patterns & Waves",
      },
      {
        id: "xabcd",
        label: "XABCD Harmonic Pattern",
        short: "XABCD",
        hint: "Click 5 points (X, A, B, C, D)",
        group: "Patterns & Waves",
      },
      {
        id: "head_shoulders",
        label: "Head and Shoulders",
        short: "H&S",
        hint: "Click 7 points (L-Base, LS, N1, Head, N2, RS, R-Base)",
        group: "Patterns & Waves",
      },
    ],
  },
  {
    group: "Shapes & Notes",
    tools: [
      {
        id: "rectangle",
        label: "Rectangle / Zone Box",
        short: "Box",
        hint: "Click opposite corners of supply/demand zone",
        group: "Shapes & Notes",
      },
      {
        id: "ellipse",
        label: "Circle / Ellipse",
        short: "Ellipse",
        hint: "Click center and outer edge",
        group: "Shapes & Notes",
      },
      {
        id: "triangle",
        label: "Triangle Pattern",
        short: "Triangle",
        hint: "Click base and apex point",
        group: "Shapes & Notes",
      },
      {
        id: "brush",
        label: "Brush (Freehand)",
        short: "Brush",
        hint: "Hold and drag on chart to sketch freely",
        group: "Shapes & Notes",
      },
      {
        id: "arrow",
        label: "Arrow Marker",
        short: "Arrow",
        hint: "Click tail and arrowhead points",
        group: "Shapes & Notes",
      },
      {
        id: "text",
        label: "Text Annotation",
        short: "Text",
        hint: "Click chart to place a note",
        group: "Shapes & Notes",
      },
      {
        id: "callout",
        label: "Callout Bubble",
        short: "Callout",
        hint: "Click target point, then bubble location",
        group: "Shapes & Notes",
      },
      {
        id: "price_label",
        label: "Price Label Tag",
        short: "Price Tag",
        hint: "Click chart to stamp exact price tag",
        group: "Shapes & Notes",
      },
    ],
  },
  {
    group: "Trading & Measure",
    tools: [
      {
        id: "long_position",
        label: "Long Position (R:R)",
        short: "Long",
        hint: "Click entry price, then target price",
        group: "Trading & Measure",
      },
      {
        id: "short_position",
        label: "Short Position (R:R)",
        short: "Short",
        hint: "Click entry price, then target price",
        group: "Trading & Measure",
      },
      {
        id: "measure",
        label: "Price Range Measure",
        short: "Measure",
        hint: "Click two points to measure price & % change",
        group: "Trading & Measure",
      },
    ],
  },
];

const TOOL_META_MAP = new Map<DrawingTool, DrawingToolMeta>(
  DRAWING_TOOL_GROUPS.flatMap((g) => g.tools.map((t) => [t.id, t]))
);

export function getDrawingToolMeta(tool: DrawingTool): DrawingToolMeta {
  return (
    TOOL_META_MAP.get(tool) ?? {
      id: tool,
      label: tool,
      short: tool,
      hint: "",
      group: "Navigation",
    }
  );
}

export const ALL_TIMEFRAMES = [
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "4h",
  "6h",
  "8h",
  "12h",
  "1d",
  "3d",
  "1w",
  "1M",
];

export const CHART_TYPES: Array<{
  id: ChartType;
  label: string;
  short: string;
  group: ChartTypeGroup;
}> = [
  // 1. Traditional Price Charts
  { id: "candles", label: "Japanese Candlestick Chart", short: "Candles", group: "Traditional Price Charts" },
  { id: "line", label: "Line Chart", short: "Line", group: "Traditional Price Charts" },
  { id: "bars", label: "Bar Chart (OHLC)", short: "Bars", group: "Traditional Price Charts" },
  { id: "area", label: "Area Chart", short: "Area", group: "Traditional Price Charts" },
  { id: "hollow", label: "Hollow Candlestick Chart", short: "Hollow", group: "Traditional Price Charts" },
  // 2. Advanced Candlestick & Price
  { id: "heikin_ashi", label: "Heikin Ashi Chart", short: "Heikin Ashi", group: "Advanced Candlestick & Price" },
  { id: "renko", label: "Renko Chart", short: "Renko", group: "Advanced Candlestick & Price" },
  { id: "kagi", label: "Kagi Chart", short: "Kagi", group: "Advanced Candlestick & Price" },
  { id: "point_figure", label: "Point & Figure Chart", short: "P&F", group: "Advanced Candlestick & Price" },
  { id: "linebreak", label: "Three Line Break Chart", short: "Line Break", group: "Advanced Candlestick & Price" },
  // 3. Price & Volatility Charts
  { id: "range_bars", label: "Range Bar Chart", short: "Range", group: "Price & Volatility Charts" },
  { id: "tick", label: "Tick Chart", short: "Tick", group: "Price & Volatility Charts" },
  { id: "volume_candles", label: "Volume Candlestick Chart", short: "Vol Candles", group: "Price & Volatility Charts" },
  { id: "baseline", label: "Baseline Chart", short: "Baseline", group: "Price & Volatility Charts" },
  { id: "high_low", label: "High-Low Chart", short: "High-Low", group: "Price & Volatility Charts" },
  // 4. Advanced Trading & Order Flow
  { id: "footprint", label: "Footprint Chart", short: "Footprint", group: "Advanced Trading & Order Flow" },
  { id: "volume_profile", label: "Volume Profile", short: "Vol Profile", group: "Advanced Trading & Order Flow" },
  { id: "market_profile", label: "Market Profile (TPO)", short: "TPO", group: "Advanced Trading & Order Flow" },
  { id: "dom", label: "Depth of Market (DOM)", short: "DOM", group: "Advanced Trading & Order Flow" },
  { id: "liquidity_heatmap", label: "Liquidity Heatmap", short: "Heatmap", group: "Advanced Trading & Order Flow" },
];

export type DrawingLineStyle = "solid" | "dashed" | "dotted";

export interface TimeframeVisibility {
  minutes: boolean;
  hours: boolean;
  days: boolean;
  weeks: boolean;
  months: boolean;
}

export const DEFAULT_VISIBILITY: TimeframeVisibility = {
  minutes: true,
  hours: true,
  days: true,
  weeks: true,
  months: true,
};

export function isVisibleOnTimeframe(
  timeframe: string,
  vis?: TimeframeVisibility
): boolean {
  if (!vis) return true;
  if (timeframe.endsWith("m")) return vis.minutes;
  if (timeframe.endsWith("h")) return vis.hours;
  if (timeframe.endsWith("d")) return vis.days;
  if (timeframe.endsWith("w")) return vis.weeks;
  if (timeframe.endsWith("M")) return vis.months;
  return true;
}

export interface DrawingStyle {
  color: string;
  lineWidth: number;
  lineStyle: DrawingLineStyle;
  fillOpacity: number;
  extendRight?: boolean;
  showLabel?: boolean;
  fontSize?: number;
  visibility?: TimeframeVisibility;
}

export const DEFAULT_DRAWING_STYLE: DrawingStyle = {
  color: "#f5a623",
  lineWidth: 2,
  lineStyle: "solid",
  fillOpacity: 0.14,
  extendRight: false,
  showLabel: true,
  fontSize: 11,
  visibility: { ...DEFAULT_VISIBILITY },
};

export const DRAWING_COLOR_PRESETS = [
  "#f5a623",
  "#10b981",
  "#ef4444",
  "#38bdf8",
  "#a855f7",
  "#ec4899",
  "#facc15",
  "#f8fafc",
];

export type PerToolDrawingStyles = Partial<
  Record<CreatableDrawingTool, DrawingStyle>
>;

export function resolveDrawingStyle(
  tool: DrawingTool,
  globalStyle: DrawingStyle,
  perTool?: PerToolDrawingStyles
): DrawingStyle {
  if (tool === "cursor" || tool === "eraser" || !perTool) return globalStyle;
  return perTool[tool] ?? globalStyle;
}

export interface IndicatorSettings {
  // Trend (10)
  wmaPeriod: number;
  wmaColor: string;
  emaFast: number;
  emaSlow: number;
  emaFastColor: string;
  emaSlowColor: string;
  smaPeriod: number;
  smaColor: string;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  macdColor: string;
  macdSignalColor: string;
  supertrendPeriod: number;
  supertrendMult: number;
  supertrendUpColor: string;
  supertrendDownColor: string;
  ichiTenkan: number;
  ichiKijun: number;
  ichiSenkouB: number;
  ichiTenkanColor: string;
  ichiKijunColor: string;
  bbPeriod: number;
  bbMult: number;
  bbColor: string;
  sarStep: number;
  sarMax: number;
  sarColor: string;
  adxPeriod: number;
  adxColor: string;
  donchianPeriod: number;
  donchianColor: string;
  // Momentum (8)
  rsiPeriod: number;
  rsiOverbought: number;
  rsiOversold: number;
  rsiColor: string;
  stochPeriod: number;
  stochD: number;
  stochColor: string;
  stochRsiPeriod: number;
  stochRsiColor: string;
  cciPeriod: number;
  cciColor: string;
  williamsPeriod: number;
  williamsColor: string;
  rocPeriod: number;
  rocColor: string;
  momentumPeriod: number;
  momentumColor: string;
  tsiLong: number;
  tsiShort: number;
  tsiColor: string;
  // Volume (6)
  volumeUpColor: string;
  volumeDownColor: string;
  vwapColor: string;
  obvColor: string;
  mfiPeriod: number;
  mfiColor: string;
  cmfPeriod: number;
  cmfColor: string;
  adLineColor: string;
  // Volatility (3)
  atrPeriod: number;
  atrColor: string;
  kcPeriod: number;
  kcMult: number;
  kcColor: string;
  stdDevPeriod: number;
  stdDevColor: string;
  // Support & Resistance (3)
  autoFibLookback: number;
  autoFibColor: string;
  pivotColor: string;
  vpvrRows: number;
  vpvrPocColor: string;
  // Legacy / Elliott
  elliottLookback: number;
  elliottColor: string;
}

export const DEFAULT_INDICATOR_SETTINGS: IndicatorSettings = {
  // Trend (10)
  wmaPeriod: 20,
  wmaColor: "#22d3ee",
  emaFast: 20,
  emaSlow: 50,
  emaFastColor: "#f3a938",
  emaSlowColor: "#38bdf8",
  smaPeriod: 200,
  smaColor: "#a855f7",
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  macdColor: "#38bdf8",
  macdSignalColor: "#f3a938",
  supertrendPeriod: 10,
  supertrendMult: 3,
  supertrendUpColor: "#10b981",
  supertrendDownColor: "#f43f5e",
  ichiTenkan: 9,
  ichiKijun: 26,
  ichiSenkouB: 52,
  ichiTenkanColor: "#ef4444",
  ichiKijunColor: "#3b82f6",
  bbPeriod: 20,
  bbMult: 2,
  bbColor: "#60a5fa",
  sarStep: 0.02,
  sarMax: 0.2,
  sarColor: "#fbbf24",
  adxPeriod: 14,
  adxColor: "#10b981",
  donchianPeriod: 20,
  donchianColor: "#818cf8",
  // Momentum (8)
  rsiPeriod: 14,
  rsiOverbought: 70,
  rsiOversold: 30,
  rsiColor: "#f3a938",
  stochPeriod: 14,
  stochD: 3,
  stochColor: "#a855f7",
  stochRsiPeriod: 14,
  stochRsiColor: "#c084fc",
  cciPeriod: 20,
  cciColor: "#14b8a6",
  williamsPeriod: 14,
  williamsColor: "#ec4899",
  rocPeriod: 12,
  rocColor: "#38bdf8",
  momentumPeriod: 10,
  momentumColor: "#fb923c",
  tsiLong: 25,
  tsiShort: 13,
  tsiColor: "#22d3ee",
  // Volume (6)
  volumeUpColor: "#10b981",
  volumeDownColor: "#ef4444",
  vwapColor: "#ec4899",
  obvColor: "#38bdf8",
  mfiPeriod: 14,
  mfiColor: "#10b981",
  cmfPeriod: 20,
  cmfColor: "#14b8a6",
  adLineColor: "#60a5fa",
  // Volatility (3)
  atrPeriod: 14,
  atrColor: "#f59e0b",
  kcPeriod: 20,
  kcMult: 2,
  kcColor: "#14b8a6",
  stdDevPeriod: 20,
  stdDevColor: "#f97316",
  // Support & Resistance (3)
  autoFibLookback: 120,
  autoFibColor: "#f3a938",
  pivotColor: "#f3a938",
  vpvrRows: 24,
  vpvrPocColor: "#f5a623",
  // Legacy / Elliott
  elliottLookback: 5,
  elliottColor: "#facc15",
};

export interface ChartAppearance {
  upColor: string;
  downColor: string;
  showGrid: boolean;
  crosshairMagnet: boolean;
  priceScalePosition: "right" | "left";
}

export const DEFAULT_CHART_APPEARANCE: ChartAppearance = {
  upColor: "#10b981",
  downColor: "#ef4444",
  showGrid: true,
  crosshairMagnet: false,
  priceScalePosition: "right",
};

export type ChartLayoutMode = "single" | "split_h" | "split_v" | "grid_4";

export interface ChartTemplate {
  id: string;
  name: string;
  chartType: ChartType;
  overlays: string[];
  oscillators: string[];
  indicatorSettings: IndicatorSettings;
  appearance: ChartAppearance;
}
