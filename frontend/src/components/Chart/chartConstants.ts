export type DrawingTool =
  | "cursor"
  | "eraser"
  | "trendline"
  | "ray"
  | "horizontal"
  | "vertical"
  | "channel"
  | "fibonacci"
  | "fib_extension"
  | "gann"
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
  | "hollow"
  | "bars"
  | "line"
  | "area"
  | "baseline"
  | "heikin_ashi"
  | "renko"
  | "linebreak";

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
        label: "Trendline",
        short: "Trend",
        hint: "Click start and end points",
        group: "Lines & Channels",
      },
      {
        id: "ray",
        label: "Ray (Extended Line)",
        short: "Ray",
        hint: "Click origin and direction point",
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
        id: "fib_extension",
        label: "Trend-Based Fib Extension",
        short: "Fib Ext",
        hint: "Click swing low/high and projection target",
        group: "Fibonacci & Gann",
      },
      {
        id: "gann",
        label: "Gann Fan",
        short: "Gann",
        hint: "Click pivot origin and trend point",
        group: "Fibonacci & Gann",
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

export const CHART_TYPES: Array<{ id: ChartType; label: string; short: string }> = [
  { id: "candles", label: "Candles", short: "Candles" },
  { id: "hollow", label: "Hollow Candles", short: "Hollow" },
  { id: "bars", label: "OHLC Bars", short: "Bars" },
  { id: "line", label: "Line", short: "Line" },
  { id: "area", label: "Area", short: "Area" },
  { id: "baseline", label: "Baseline", short: "Baseline" },
  { id: "heikin_ashi", label: "Heikin Ashi", short: "Heikin Ashi" },
  { id: "renko", label: "Renko Bricks (Pro)", short: "Renko" },
  { id: "linebreak", label: "Line Break (Pro)", short: "Line Break" },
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

export interface IndicatorSettings {
  emaFast: number;
  emaSlow: number;
  emaFastColor: string;
  emaSlowColor: string;
  smaPeriod: number;
  smaColor: string;
  bbPeriod: number;
  bbMult: number;
  bbColor: string;
  kcPeriod: number;
  kcMult: number;
  kcColor: string;
  vwapColor: string;
  ichiTenkan: number;
  ichiKijun: number;
  ichiTenkanColor: string;
  ichiKijunColor: string;
  elliottLookback: number;
  elliottColor: string;
  rsiPeriod: number;
  rsiOverbought: number;
  rsiOversold: number;
  rsiColor: string;
  macdFast: number;
  macdSlow: number;
  macdSignal: number;
  macdColor: string;
  macdSignalColor: string;
  stochPeriod: number;
  stochColor: string;
  cciPeriod: number;
  cciColor: string;
  williamsPeriod: number;
  williamsColor: string;
  atrPeriod: number;
  atrColor: string;
  adxPeriod: number;
  adxColor: string;
  obvColor: string;
}

export const DEFAULT_INDICATOR_SETTINGS: IndicatorSettings = {
  emaFast: 20,
  emaSlow: 50,
  emaFastColor: "#f3a938",
  emaSlowColor: "#38bdf8",
  smaPeriod: 200,
  smaColor: "#a855f7",
  bbPeriod: 20,
  bbMult: 2,
  bbColor: "#60a5fa",
  kcPeriod: 20,
  kcMult: 2,
  kcColor: "#14b8a6",
  vwapColor: "#ec4899",
  ichiTenkan: 9,
  ichiKijun: 26,
  ichiTenkanColor: "#ef4444",
  ichiKijunColor: "#3b82f6",
  elliottLookback: 5,
  elliottColor: "#facc15",
  rsiPeriod: 14,
  rsiOverbought: 70,
  rsiOversold: 30,
  rsiColor: "#f3a938",
  macdFast: 12,
  macdSlow: 26,
  macdSignal: 9,
  macdColor: "#38bdf8",
  macdSignalColor: "#f3a938",
  stochPeriod: 14,
  stochColor: "#a855f7",
  cciPeriod: 20,
  cciColor: "#14b8a6",
  williamsPeriod: 14,
  williamsColor: "#ec4899",
  atrPeriod: 14,
  atrColor: "#f59e0b",
  adxPeriod: 14,
  adxColor: "#10b981",
  obvColor: "#38bdf8",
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
