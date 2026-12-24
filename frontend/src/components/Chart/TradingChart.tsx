import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LogicalRange,
  type SeriesType,
  type Time,
  type UTCTimestamp,
  createChart,
} from "lightweight-charts";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";

import { useTheme } from "../../context/ThemeContext";

const LOCAL_TIMEZONE: string = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
})();

const LOCAL_UTC_OFFSET_LABEL: string = (() => {
  const offsetMin = -new Date().getTimezoneOffset();
  if (offsetMin === 0) return "UTC";
  const sign = offsetMin > 0 ? "+" : "-";
  const abs = Math.abs(offsetMin);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m === 0 ? `UTC${sign}${h}` : `UTC${sign}${h}:${String(m).padStart(2, "0")}`;
})();

function timeToDate(time: Time): Date | null {
  if (typeof time === "number") return new Date(time * 1000);
  if (typeof time === "string") {
    const parsed = new Date(time);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  if (time && typeof time === "object" && "year" in time) {
    return new Date(Date.UTC(time.year, time.month - 1, time.day));
  }
  return null;
}

function formatLocalCrosshairTime(time: Time): string {
  const date = timeToDate(time);
  if (!date) return "";
  return new Intl.DateTimeFormat(undefined, {
    timeZone: LOCAL_TIMEZONE,
    day: "2-digit",
    month: "short",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function formatLocalTickMark(
  time: Time,
  tickMarkType: TickMarkType,
  locale: string
): string {
  const date = timeToDate(time);
  if (!date) return "";
  const loc = locale || undefined;
  switch (tickMarkType) {
    case TickMarkType.Year:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        year: "numeric",
      }).format(date);
    case TickMarkType.Month:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        month: "short",
      }).format(date);
    case TickMarkType.DayOfMonth:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        day: "numeric",
      }).format(date);
    case TickMarkType.TimeWithSeconds:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      }).format(date);
    case TickMarkType.Time:
    default:
      return new Intl.DateTimeFormat(loc, {
        timeZone: LOCAL_TIMEZONE,
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(date);
  }
}
import type {
  MarketCategory,
  SmcFvgDto,
  SmcOrderBlockDto,
} from "../../lib/api";
import type { LiveCandleTick } from "../../lib/exchangeWs";
import { AiPredictionOverlay } from "./AiPredictionOverlay";
import {
  findPredictionAnchorIndex,
  resolveEffectiveTargets,
  type PredictionOverlayData,
} from "./predictionOverlayUtils";
import {
  type ChartDrawing,
  type CoordinateConverter,
  DrawingOverlay,
} from "./DrawingOverlay";
import type {
  ChartAppearance,
  ChartType,
  DrawingStyle,
  DrawingTool,
  IndicatorSettings,
  PriceScaleModeKey,
} from "./chartConstants";
import {
  OVERLAY_INDICATORS,
  type OhlcvCandle,
  type OscillatorIndicatorId,
  type OverlayIndicatorId,
  calcADX,
  calcATR,
  calcAutoLevels,
  calcBollingerBands,
  calcCCI,
  calcEMA,
  calcElliottSwings,
  calcIchimoku,
  calcKeltnerChannels,
  calcMACD,
  calcOBV,
  calcRSI,
  calcSMA,
  calcStochastic,
  calcVWAP,
  calcVolumeProfile,
  calcWilliamsR,
} from "./indicators";

export interface CompareSeriesData {
  symbol: string;
  candles: OhlcvCandle[];
}

interface TradingChartProps {
  symbol: string;
  timeframe: string;
  market: MarketCategory;
  candles: OhlcvCandle[];
  latestTick: LiveCandleTick | null;
  chartType: ChartType;
  scaleMode: PriceScaleModeKey;
  autoScale: boolean;
  resetSignal: number;
  activeOverlays: OverlayIndicatorId[];
  activeOscillators: OscillatorIndicatorId[];
  indicatorSettings: IndicatorSettings;
  appearance: ChartAppearance;
  activeTool: DrawingTool;
  defaultDrawingStyle: DrawingStyle;
  magnetMode: boolean;
  drawings: ChartDrawing[];
  hideDrawings: boolean;
  lockDrawings: boolean;
  selectedDrawingId: string | null;
  mainHeight: number;
  subHeights: Record<string, number>;
  compareData?: CompareSeriesData | null;
  smcOverlay?: {
    orderBlocks: SmcOrderBlockDto[];
    fairValueGaps: SmcFvgDto[];
  } | null;
  predictionOverlay?: PredictionOverlayData | null;
  jumpToTime?: number | null;
  onMainHeightChange: (height: number) => void;
  onSubHeightChange: (oscId: OscillatorIndicatorId, height: number) => void;
  onSelectDrawing: (id: string | null) => void;
  onEditDrawing?: (id: string) => void;
  onAddDrawing: (drawing: ChartDrawing) => void;
  onUpdateDrawing?: (drawing: ChartDrawing) => void;
  onDeleteDrawing: (id: string) => void;
  onToolComplete: () => void;
  onRemoveOverlay?: (id: OverlayIndicatorId) => void;
  onRemoveOscillator?: (id: OscillatorIndicatorId) => void;
  onOpenIndicatorSettings?: (focusId?: string) => void;
  onClearCompare?: () => void;
  onLoadMoreHistory?: () => void;
  onContextMenuPrice?: (info: { x: number; y: number; price: number | null }) => void;
  onRegisterScreenshot?: (fn: (() => string | null) | null) => void;
  onVisibleRangeChange?: (range: { from: number; to: number } | null) => void;
}

function toHeikinAshi(candles: OhlcvCandle[]): OhlcvCandle[] {
  const result: OhlcvCandle[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen =
      i === 0
        ? (c.open + c.close) / 2
        : (result[i - 1].open + result[i - 1].close) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);
    result.push({
      time: c.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: c.volume,
    });
  }
  return result;
}

function toRenko(candles: OhlcvCandle[]): OhlcvCandle[] {
  if (candles.length < 5) return candles;
  const avgRange =
    candles.slice(-30).reduce((s, c) => s + (c.high - c.low), 0) /
    Math.min(30, candles.length);
  const brick = Math.max(avgRange * 0.75, 0.0001);
  const out: OhlcvCandle[] = [];
  let refPrice = candles[0].close;
  for (const c of candles) {
    const diff = c.close - refPrice;
    if (Math.abs(diff) >= brick) {
      const dir = diff > 0 ? 1 : -1;
      const nextClose = refPrice + dir * brick * Math.floor(Math.abs(diff) / brick);
      out.push({
        time: c.time,
        open: refPrice,
        high: Math.max(refPrice, nextClose),
        low: Math.min(refPrice, nextClose),
        close: nextClose,
        volume: c.volume,
      });
      refPrice = nextClose;
    }
  }
  return out.length >= 2 ? out : candles;
}

function toLineBreak(candles: OhlcvCandle[]): OhlcvCandle[] {
  if (candles.length < 5) return candles;
  const out: OhlcvCandle[] = [candles[0]];
  for (let i = 1; i < candles.length; i++) {
    const recent = out.slice(-3);
    const maxC = Math.max(...recent.map((b) => Math.max(b.open, b.close)));
    const minC = Math.min(...recent.map((b) => Math.min(b.open, b.close)));
    const prev = out[out.length - 1];
    const close = candles[i].close;
    if (close > maxC) {
      out.push({
        time: candles[i].time,
        open: Math.max(prev.open, prev.close),
        high: close,
        low: Math.max(prev.open, prev.close),
        close,
        volume: candles[i].volume,
      });
    } else if (close < minC) {
      out.push({
        time: candles[i].time,
        open: Math.min(prev.open, prev.close),
        high: Math.min(prev.open, prev.close),
        low: close,
        close,
        volume: candles[i].volume,
      });
    }
  }
  return out.length >= 2 ? out : candles;
}

function timeframeToSeconds(tf: string): number {
  const n = parseInt(tf, 10) || 1;
  if (tf.endsWith("m")) return n * 60;
  if (tf.endsWith("h")) return n * 3600;
  if (tf.endsWith("d")) return n * 86400;
  if (tf.endsWith("w")) return n * 7 * 86400;
  if (tf.endsWith("M")) return n * 30 * 86400;
  return 3600;
}

function formatCountdown(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const pad = (v: number) => String(v).padStart(2, "0");
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

function formatNum(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1000) {
    return value.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 1) return value.toFixed(2);
  if (abs >= 0.01) return value.toFixed(4);
  return value.toFixed(6);
}

function computePriceFormat(referencePrice: number): {
  type: "price";
  precision: number;
  minMove: number;
} {
  const abs = Math.abs(referencePrice);
  if (!Number.isFinite(abs) || abs === 0) {
    return { type: "price", precision: 2, minMove: 0.01 };
  }
  if (abs >= 100) return { type: "price", precision: 2, minMove: 0.01 };
  if (abs >= 1) return { type: "price", precision: 3, minMove: 0.001 };
  if (abs >= 0.01) return { type: "price", precision: 4, minMove: 0.0001 };
  if (abs >= 0.0001) return { type: "price", precision: 6, minMove: 0.000001 };
  return { type: "price", precision: 8, minMove: 0.00000001 };
}

function padSeriesWithLeadingWhitespace<T extends { time: number }>(
  candles: OhlcvCandle[],
  points: T[],
  mapPoint: (p: T) => { time: UTCTimestamp; value: number; color?: string }
): Array<{ time: UTCTimestamp; value?: number; color?: string }> {
  if (points.length === 0) return [];
  const firstPointTime = points[0].time;
  const out: Array<{ time: UTCTimestamp; value?: number; color?: string }> = [];
  for (const c of candles) {
    if (c.time < firstPointTime) {
      out.push({ time: c.time as UTCTimestamp });
    } else {
      break;
    }
  }
  for (const p of points) {
    out.push(mapPoint(p));
  }
  return out;
}

function formatVol(value: number): string {
  if (value >= 1_000_000_000) return `${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(2)}K`;
  return value.toFixed(2);
}

function toLwPriceScaleMode(mode: PriceScaleModeKey): PriceScaleMode {
  if (mode === "log") return PriceScaleMode.Logarithmic;
  if (mode === "percent") return PriceScaleMode.Percentage;
  return PriceScaleMode.Normal;
}

function oscTitle(
  id: OscillatorIndicatorId,
  s: IndicatorSettings
): string {
  switch (id) {
    case "rsi":
      return `RSI (${s.rsiPeriod})`;
    case "macd":
      return `MACD (${s.macdFast}, ${s.macdSlow}, ${s.macdSignal})`;
    case "stoch":
      return `Stochastic (${s.stochPeriod})`;
    case "cci":
      return `CCI (${s.cciPeriod})`;
    case "williams":
      return `Williams %R (${s.williamsPeriod})`;
    case "atr":
      return `ATR (${s.atrPeriod})`;
    case "adx":
      return `ADX (${s.adxPeriod})`;
    case "obv":
      return "OBV";
  }
}

/* ───────────────────────── Draggable Pane Divider ───────────────────────── */

function ResizeHandle({
  currentHeight,
  minHeight,
  maxHeight,
  onChangeHeight,
  onReset,
}: {
  currentHeight: number;
  minHeight: number;
  maxHeight: number;
  onChangeHeight: (nextHeight: number) => void;
  onReset: () => void;
}) {
  function handlePointerDown(e: ReactMouseEvent<HTMLDivElement>) {
    e.preventDefault();
    const startY = e.clientY;
    const startHeight = currentHeight;
    const onMove = (ev: MouseEvent) => {
      const next = Math.min(
        maxHeight,
        Math.max(minHeight, Math.round(startHeight + (ev.clientY - startY)))
      );
      onChangeHeight(next);
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      title="Drag up/down to resize height (double-click to reset)"
      onMouseDown={handlePointerDown}
      onDoubleClick={onReset}
      className="group flex h-3.5 cursor-row-resize items-center justify-center border-t border-subtle/60 bg-surface-muted/30 transition hover:bg-brand/20"
    >
      <div className="h-1 w-14 rounded-full bg-ink-muted/40 transition group-hover:w-24 group-hover:bg-brand" />
    </div>
  );
}

/* ───────────────────────── Individual Oscillator Sub-Pane ───────────────────────── */

interface OscillatorSubPaneProps {
  oscId: OscillatorIndicatorId;
  candles: OhlcvCandle[];
  settings: IndicatorSettings;
  height: number;
  chartColors: { bg: string; text: string; grid: string; border: string };
  showGrid: boolean;
  visibleRange: LogicalRange | null;
  onHeightChange: (nextH: number) => void;
  onOpenSettings?: (focusId?: string) => void;
  onRemove?: (id: OscillatorIndicatorId) => void;
}

const OscillatorSubPane = memo(function OscillatorSubPane({
  oscId,
  candles,
  settings,
  height,
  chartColors,
  showGrid,
  visibleRange,
  onHeightChange,
  onOpenSettings,
  onRemove,
}: OscillatorSubPaneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || candles.length === 0) return;

    const subChart = createChart(container, {
      width: container.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: chartColors.bg },
        textColor: chartColors.text,
      },
      grid: {
        vertLines: { color: showGrid ? chartColors.grid : "transparent" },
        horzLines: { color: showGrid ? chartColors.grid : "transparent" },
      },
      rightPriceScale: { borderColor: chartColors.border },
      handleScroll: {
        mouseWheel: false,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
        mouseWheel: false,
        pinch: true,
      },
      localization: {
        timeFormatter: formatLocalCrosshairTime,
      },
      timeScale: {
        borderColor: chartColors.border,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: formatLocalTickMark,
      },
    });
    chartRef.current = subChart;

    const addSubLine = (
      points: Array<{ time: number; value: number }>,
      color: string,
      priceFormat?: { type: "price"; precision: number; minMove: number }
    ) => {
      const s = subChart.addSeries(LineSeries, {
        color,
        lineWidth: 2,
        priceLineVisible: false,
        ...(priceFormat ? { priceFormat } : {}),
      });
      s.setData(
        padSeriesWithLeadingWhitespace(candles, points, (p) => ({
          time: p.time as UTCTimestamp,
          value: p.value,
        }))
      );
      return s;
    };

    if (oscId === "rsi") {
      const s = addSubLine(calcRSI(candles, settings.rsiPeriod), settings.rsiColor);
      s.createPriceLine({
        price: settings.rsiOverbought,
        color: "#ef4444",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: String(settings.rsiOverbought),
      });
      s.createPriceLine({
        price: settings.rsiOversold,
        color: "#10b981",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: String(settings.rsiOversold),
      });
    } else if (oscId === "macd") {
      const m = calcMACD(
        candles,
        settings.macdFast,
        settings.macdSlow,
        settings.macdSignal
      );
      const maxAbs = Math.max(
        ...m.macd.map((p) => Math.abs(p.value)),
        ...m.histogram.map((p) => Math.abs(p.value)),
        0
      );
      const macdFmt = computePriceFormat(maxAbs > 0 ? maxAbs : 0.01);
      const hist = subChart.addSeries(HistogramSeries, {
        priceFormat: macdFmt,
        priceLineVisible: false,
      });
      hist.setData(
        padSeriesWithLeadingWhitespace(candles, m.histogram, (h) => ({
          time: h.time as UTCTimestamp,
          value: h.value,
          color: h.color,
        }))
      );
      addSubLine(m.macd, settings.macdColor, macdFmt);
      addSubLine(m.signal, settings.macdSignalColor, macdFmt);
    } else if (oscId === "stoch") {
      addSubLine(calcStochastic(candles, settings.stochPeriod), settings.stochColor);
    } else if (oscId === "cci") {
      addSubLine(calcCCI(candles, settings.cciPeriod), settings.cciColor);
    } else if (oscId === "williams") {
      addSubLine(
        calcWilliamsR(candles, settings.williamsPeriod),
        settings.williamsColor
      );
    } else if (oscId === "atr") {
      const atrPts = calcATR(candles, settings.atrPeriod);
      const maxAtr = Math.max(...atrPts.map((p) => Math.abs(p.value)), 0);
      addSubLine(
        atrPts,
        settings.atrColor,
        computePriceFormat(maxAtr > 0 ? maxAtr : 0.01)
      );
    } else if (oscId === "adx") {
      addSubLine(calcADX(candles, settings.adxPeriod), settings.adxColor);
    } else if (oscId === "obv") {
      addSubLine(calcOBV(candles), settings.obvColor);
    }

    subChart.timeScale().fitContent();

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) subChart.applyOptions({ width: w });
      }
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      subChart.remove();
      chartRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oscId, candles, settings, chartColors, showGrid]);

  // Apply height changes smoothly without recreating series
  useEffect(() => {
    chartRef.current?.applyOptions({ height });
  }, [height]);

  // Sync horizontal time scale with main chart
  useEffect(() => {
    if (!visibleRange || !chartRef.current) return;
    try {
      chartRef.current.timeScale().setVisibleLogicalRange(visibleRange);
    } catch {
      // ignore out-of-range during initial mount
    }
  }, [visibleRange]);

  return (
    <div className="overflow-hidden rounded-xl border border-subtle bg-surface">
      <div className="flex items-center justify-between border-b border-subtle px-3 py-1">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
          {oscTitle(oscId, settings)}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onHeightChange(Math.max(95, height - 30))}
            title="Decrease pane height"
            className="rounded px-1.5 py-0.5 text-xs font-bold text-ink-muted transition hover:bg-surface-muted hover:text-ink"
          >
            −
          </button>
          <span className="font-mono text-[10px] text-ink-muted">
            {height}px
          </span>
          <button
            type="button"
            onClick={() => onHeightChange(Math.min(480, height + 30))}
            title="Increase pane height"
            className="rounded px-1.5 py-0.5 text-xs font-bold text-ink-muted transition hover:bg-surface-muted hover:text-ink"
          >
            +
          </button>
          {onOpenSettings && (
            <button
              type="button"
              onClick={() => onOpenSettings(oscId)}
              title="Edit indicator settings"
              className="rounded px-1.5 py-0.5 text-xs text-ink-muted transition hover:bg-surface-muted hover:text-ink"
            >
              ⚙
            </button>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(oscId)}
              title="Remove indicator pane"
              className="rounded px-1.5 py-0.5 text-xs text-ink-muted transition hover:bg-rose-500/15 hover:text-rose-500"
            >
              ✕
            </button>
          )}
        </div>
      </div>
      <div ref={containerRef} style={{ height }} className="w-full" />
      <ResizeHandle
        currentHeight={height}
        minHeight={95}
        maxHeight={480}
        onChangeHeight={onHeightChange}
        onReset={() => onHeightChange(150)}
      />
    </div>
  );
});

/* ───────────────────────── Main TradingChart Component ───────────────────────── */

export function TradingChart({
  symbol,
  timeframe,
  market,
  candles,
  latestTick,
  chartType,
  scaleMode,
  autoScale,
  resetSignal,
  activeOverlays,
  activeOscillators,
  indicatorSettings,
  appearance,
  activeTool,
  defaultDrawingStyle,
  magnetMode,
  drawings,
  hideDrawings,
  lockDrawings,
  selectedDrawingId,
  mainHeight,
  subHeights,
  compareData,
  smcOverlay,
  predictionOverlay,
  jumpToTime,
  onMainHeightChange,
  onSubHeightChange,
  onSelectDrawing,
  onEditDrawing,
  onAddDrawing,
  onUpdateDrawing,
  onDeleteDrawing,
  onToolComplete,
  onRemoveOverlay,
  onRemoveOscillator,
  onOpenIndicatorSettings,
  onClearCompare,
  onLoadMoreHistory,
  onContextMenuPrice,
  onRegisterScreenshot,
  onVisibleRangeChange,
}: TradingChartProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const mainContainerRef = useRef<HTMLDivElement | null>(null);
  const mainChartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const overlaySeriesRef = useRef<Array<ISeriesApi<SeriesType>>>([]);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const predictionLinesRef = useRef<IPriceLine[]>([]);
  const predictionBoundsSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const candleMapRef = useRef<Map<number, OhlcvCandle>>(new Map());

  const [chartWidth, setChartWidth] = useState(800);
  const [renderTick, setRenderTick] = useState(0);
  const lastZoomedPredIdRef = useRef<string | null>(null);
  const predictionOverlayRef = useRef(predictionOverlay);
  predictionOverlayRef.current = predictionOverlay;
  const [hoveredCandle, setHoveredCandle] = useState<OhlcvCandle | null>(null);
  const [syncedRange, setSyncedRange] = useState<LogicalRange | null>(null);
  const [wheelZoomActive, setWheelZoomActive] = useState(false);
  const [countdownText, setCountdownText] = useState("");
  const overlayRafRef = useRef(0);
  const loadMoreRef = useRef(onLoadMoreHistory);
  loadMoreRef.current = onLoadMoreHistory;
  const visibleRangeCbRef = useRef(onVisibleRangeChange);
  visibleRangeCbRef.current = onVisibleRangeChange;

  // Live Countdown to Bar Close
  useEffect(() => {
    const tfSec = timeframeToSeconds(timeframe);
    const update = () => {
      const nowSec = Math.floor(Date.now() / 1000);
      const rem = tfSec - (nowSec % tfSec);
      setCountdownText(formatCountdown(rem));
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [timeframe]);

  const chartColors = useMemo(
    () =>
      isDark
        ? {
            bg: "#0f1623",
            text: "#94a3b8",
            grid: "rgba(30, 41, 59, 0.55)",
            border: "#1e293b",
          }
        : {
            bg: "#ffffff",
            text: "#475569",
            grid: "rgba(222, 228, 236, 0.85)",
            border: "#dee4ec",
          },
    [isDark]
  );

  useEffect(() => {
    const map = new Map<number, OhlcvCandle>();
    for (const c of candles) map.set(c.time, c);
    candleMapRef.current = map;
  }, [candles]);

  // Initialize main Lightweight Chart with full vertical + horizontal scroll & zoom
  useEffect(() => {
    const container = mainContainerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: mainHeight,
      layout: {
        background: { type: ColorType.Solid, color: chartColors.bg },
        textColor: chartColors.text,
      },
      grid: {
        vertLines: { color: appearance.showGrid ? chartColors.grid : "transparent" },
        horzLines: { color: appearance.showGrid ? chartColors.grid : "transparent" },
      },
      crosshair: {
        mode: appearance.crosshairMagnet
          ? CrosshairMode.Magnet
          : CrosshairMode.Normal,
      },
      handleScroll: {
        mouseWheel: false,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
        mouseWheel: false,
        pinch: true,
      },
      rightPriceScale: {
        visible: appearance.priceScalePosition === "right",
        borderColor: chartColors.border,
        autoScale: true,
        mode: PriceScaleMode.Normal,
      },
      leftPriceScale: {
        visible: appearance.priceScalePosition === "left",
        borderColor: chartColors.border,
      },
      localization: {
        timeFormatter: formatLocalCrosshairTime,
      },
      timeScale: {
        borderColor: chartColors.border,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: formatLocalTickMark,
      },
    });

    mainChartRef.current = chart;
    setChartWidth(container.clientWidth);

    let pendingRange: LogicalRange | null = null;
    let rangeRafId = 0;

    const onVisibleChange = (range: LogicalRange | null) => {
      pendingRange = range;
      if (range && range.from < 20) {
        loadMoreRef.current?.();
      }
      if (rangeRafId) return;
      rangeRafId = requestAnimationFrame(() => {
        rangeRafId = 0;
        const r = pendingRange;
        setRenderTick((n) => n + 1);
        setSyncedRange(r);
        visibleRangeCbRef.current?.(r ? { from: r.from, to: r.to } : null);
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onVisibleChange);

    const onCrosshairMove = (param: { time?: unknown }) => {
      if (param.time === undefined || param.time === null) {
        setHoveredCandle((prev) => (prev === null ? prev : null));
        return;
      }
      const t = Number(param.time);
      const found = candleMapRef.current.get(t) ?? null;
      setHoveredCandle((prev) => (prev?.time === found?.time ? prev : found));
    };
    chart.subscribeCrosshairMove(onCrosshairMove);

    onRegisterScreenshot?.(() => {
      try {
        return chart.takeScreenshot().toDataURL("image/png");
      } catch {
        return null;
      }
    });

    const onCtrlWheelZoom = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const range = chart.timeScale().getVisibleLogicalRange();
      if (!range) return;
      const rect = container.getBoundingClientRect();
      const frac = Math.max(
        0,
        Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))
      );
      const span = Math.max(5, range.to - range.from);
      const factor = e.deltaY > 0 ? 1.15 : 0.87;
      const nextSpan = Math.max(10, Math.min(2500, span * factor));
      const anchor = range.from + frac * span;
      const nextFrom = anchor - frac * nextSpan;
      const nextTo = nextFrom + nextSpan;
      try {
        chart.timeScale().setVisibleLogicalRange({ from: nextFrom, to: nextTo });
      } catch {
        // ignore out-of-range
      }
    };
    container.addEventListener("wheel", onCtrlWheelZoom, { passive: false });

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) {
          chart.applyOptions({ width: w });
          setChartWidth(w);
        }
      }
    });
    observer.observe(container);

    return () => {
      if (rangeRafId) cancelAnimationFrame(rangeRafId);
      if (overlayRafRef.current) cancelAnimationFrame(overlayRafRef.current);
      onRegisterScreenshot?.(null);
      container.removeEventListener("wheel", onCtrlWheelZoom);
      observer.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onVisibleChange);
      chart.unsubscribeCrosshairMove(onCrosshairMove);
      chart.remove();
      mainChartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      overlaySeriesRef.current = [];
      priceLinesRef.current = [];
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Toggle native smooth Lightweight Charts mouseWheel zoom when chart is focused/unlocked
  useEffect(() => {
    mainChartRef.current?.applyOptions({
      handleScroll: {
        mouseWheel: wheelZoomActive,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
        mouseWheel: wheelZoomActive,
        pinch: true,
      },
    });
  }, [wheelZoomActive]);

  // Apply resizable main height smoothly
  useEffect(() => {
    mainChartRef.current?.applyOptions({ height: mainHeight });
    setRenderTick((n) => n + 1);
  }, [mainHeight]);

  // Apply theme & chart appearance options dynamically
  useEffect(() => {
    mainChartRef.current?.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: chartColors.bg },
        textColor: chartColors.text,
      },
      grid: {
        vertLines: {
          color: appearance.showGrid ? chartColors.grid : "transparent",
        },
        horzLines: {
          color: appearance.showGrid ? chartColors.grid : "transparent",
        },
      },
      crosshair: {
        mode: appearance.crosshairMagnet
          ? CrosshairMode.Magnet
          : CrosshairMode.Normal,
      },
      rightPriceScale: {
        visible: appearance.priceScalePosition === "right",
        borderColor: chartColors.border,
      },
      leftPriceScale: {
        visible:
          appearance.priceScalePosition === "left" || Boolean(compareData),
        borderColor: chartColors.border,
      },
      timeScale: { borderColor: chartColors.border },
    });
  }, [chartColors, appearance, compareData]);

  // Apply price scale mode (Normal / Log / %) & Auto-Scale
  useEffect(() => {
    const scaleId = appearance.priceScalePosition;
    mainChartRef.current?.priceScale(scaleId).applyOptions({
      mode: toLwPriceScaleMode(scaleMode),
      autoScale,
    });
  }, [scaleMode, autoScale, appearance.priceScalePosition]);

  // Reset View trigger
  useEffect(() => {
    if (resetSignal === 0) return;
    const chart = mainChartRef.current;
    if (!chart) return;
    chart.priceScale(appearance.priceScalePosition).applyOptions({
      autoScale: true,
    });
    chart.timeScale().fitContent();
    setRenderTick((n) => n + 1);
  }, [resetSignal, appearance.priceScalePosition]);

  // Jump to Date (Go to Date modal)
  useEffect(() => {
    if (!jumpToTime || !mainChartRef.current || candles.length === 0) return;
    const idx = candles.findIndex((c) => c.time >= jumpToTime);
    if (idx >= 0) {
      const from = Math.max(0, idx - 40);
      const to = Math.min(candles.length - 1, idx + 40);
      try {
        mainChartRef.current.timeScale().setVisibleLogicalRange({ from, to });
      } catch {
        // ignore out-of-range
      }
    }
  }, [jumpToTime, candles]);

  // Populate main series (9 chart types) + active overlays + optional compare symbol
  useEffect(() => {
    const chart = mainChartRef.current;
    if (!chart) return;

    if (mainSeriesRef.current) {
      for (const line of priceLinesRef.current) {
        try {
          mainSeriesRef.current.removePriceLine(line);
        } catch {
          // ignore
        }
      }
      priceLinesRef.current = [];
      try {
        chart.removeSeries(mainSeriesRef.current);
      } catch {
        // ignore
      }
      mainSeriesRef.current = null;
    }

    for (const s of overlaySeriesRef.current) {
      try {
        chart.removeSeries(s);
      } catch {
        // ignore
      }
    }
    overlaySeriesRef.current = [];

    if (volumeSeriesRef.current) {
      try {
        chart.removeSeries(volumeSeriesRef.current);
      } catch {
        // ignore
      }
      volumeSeriesRef.current = null;
    }

    const displayCandles =
      chartType === "heikin_ashi"
        ? toHeikinAshi(candles)
        : chartType === "renko"
          ? toRenko(candles)
          : chartType === "linebreak"
            ? toLineBreak(candles)
            : candles;
    const priceScaleId = appearance.priceScalePosition;
    const refPrice =
      displayCandles.length > 0
        ? displayCandles[displayCandles.length - 1].close
        : 100;
    const dynamicPriceFormat = computePriceFormat(refPrice);

    let mainSeries: ISeriesApi<SeriesType>;
    if (chartType === "bars") {
      mainSeries = chart.addSeries(BarSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        upColor: appearance.upColor,
        downColor: appearance.downColor,
      });
    } else if (chartType === "line") {
      mainSeries = chart.addSeries(LineSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        color: "#f5a623",
        lineWidth: 2,
      });
    } else if (chartType === "area") {
      mainSeries = chart.addSeries(AreaSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        lineColor: "#f5a623",
        topColor: "rgba(245, 166, 35, 0.32)",
        bottomColor: "rgba(245, 166, 35, 0.02)",
        lineWidth: 2,
      });
    } else if (chartType === "baseline") {
      const basePrice =
        displayCandles.length > 0 ? displayCandles[0].close : 0;
      mainSeries = chart.addSeries(BaselineSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        baseValue: { type: "price", price: basePrice },
        topLineColor: appearance.upColor,
        topFillColor1: "rgba(16, 185, 129, 0.28)",
        topFillColor2: "rgba(16, 185, 129, 0.02)",
        bottomLineColor: appearance.downColor,
        bottomFillColor1: "rgba(239, 68, 68, 0.02)",
        bottomFillColor2: "rgba(239, 68, 68, 0.28)",
      });
    } else if (chartType === "hollow") {
      mainSeries = chart.addSeries(CandlestickSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        upColor: "transparent",
        downColor: appearance.downColor,
        borderUpColor: appearance.upColor,
        borderDownColor: appearance.downColor,
        wickUpColor: appearance.upColor,
        wickDownColor: appearance.downColor,
      });
    } else {
      mainSeries = chart.addSeries(CandlestickSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        upColor: appearance.upColor,
        downColor: appearance.downColor,
        borderUpColor: appearance.upColor,
        borderDownColor: appearance.downColor,
        wickUpColor: appearance.upColor,
        wickDownColor: appearance.downColor,
      });
    }

    mainSeriesRef.current = mainSeries;

    if (displayCandles.length === 0) {
      mainSeries.setData([]);
      return;
    }

    if (
      chartType === "line" ||
      chartType === "area" ||
      chartType === "baseline"
    ) {
      mainSeries.setData(
        displayCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.close,
        }))
      );
    } else {
      mainSeries.setData(
        displayCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        }))
      );
    }

    const addLineOverlay = (
      points: Array<{ time: number; value: number }>,
      color: string,
      lineWidth: 1 | 2 = 1,
      lineStyle: LineStyle = LineStyle.Solid,
      scaleId = priceScaleId
    ) => {
      if (points.length === 0) return;
      const series = chart.addSeries(LineSeries, {
        priceScaleId: scaleId,
        color,
        lineWidth,
        lineStyle,
        priceLineVisible: false,
        lastValueVisible: false,
      });
      series.setData(
        points.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }))
      );
      overlaySeriesRef.current.push(series);
    };

    // Optional Compare Symbol Overlay (normalized % change on left price scale)
    if (compareData && compareData.candles.length > 0) {
      const base = compareData.candles[0].close || 1;
      addLineOverlay(
        compareData.candles.map((c) => ({
          time: c.time,
          value: ((c.close - base) / base) * 100,
        })),
        "#38bdf8",
        2,
        LineStyle.Solid,
        "left"
      );
    }

    if (activeOverlays.includes("volume")) {
      const volSeries = chart.addSeries(HistogramSeries, {
        priceFormat: { type: "volume" },
        priceScaleId: "volume",
        priceLineVisible: false,
        lastValueVisible: false,
      });
      chart.priceScale("volume").applyOptions({
        scaleMargins: { top: 0.82, bottom: 0 },
      });
      volSeries.setData(
        candles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color:
            c.close >= c.open
              ? "rgba(16,185,129,0.28)"
              : "rgba(239,68,68,0.28)",
        }))
      );
      volumeSeriesRef.current = volSeries;
    }

    if (activeOverlays.includes("ema")) {
      addLineOverlay(
        calcEMA(candles, indicatorSettings.emaFast),
        indicatorSettings.emaFastColor,
        2
      );
      addLineOverlay(
        calcEMA(candles, indicatorSettings.emaSlow),
        indicatorSettings.emaSlowColor,
        1
      );
    }

    if (activeOverlays.includes("sma")) {
      addLineOverlay(
        calcSMA(candles, indicatorSettings.smaPeriod),
        indicatorSettings.smaColor,
        2
      );
    }

    if (activeOverlays.includes("bb")) {
      const bb = calcBollingerBands(
        candles,
        indicatorSettings.bbPeriod,
        indicatorSettings.bbMult
      );
      addLineOverlay(bb.upper, indicatorSettings.bbColor, 1, LineStyle.Dashed);
      addLineOverlay(bb.middle, indicatorSettings.bbColor, 1, LineStyle.Dotted);
      addLineOverlay(bb.lower, indicatorSettings.bbColor, 1, LineStyle.Dashed);
    }

    if (activeOverlays.includes("keltner")) {
      const kc = calcKeltnerChannels(
        candles,
        indicatorSettings.kcPeriod,
        indicatorSettings.kcMult
      );
      addLineOverlay(kc.upper, indicatorSettings.kcColor, 1, LineStyle.Dashed);
      addLineOverlay(kc.lower, indicatorSettings.kcColor, 1, LineStyle.Dashed);
    }

    if (activeOverlays.includes("vwap")) {
      addLineOverlay(calcVWAP(candles), indicatorSettings.vwapColor, 2);
    }

    if (activeOverlays.includes("ichimoku")) {
      const ichi = calcIchimoku(
        candles,
        indicatorSettings.ichiTenkan,
        indicatorSettings.ichiKijun
      );
      addLineOverlay(ichi.tenkan, indicatorSettings.ichiTenkanColor, 1);
      addLineOverlay(ichi.kijun, indicatorSettings.ichiKijunColor, 1);
    }

    if (activeOverlays.includes("elliott")) {
      addLineOverlay(
        calcElliottSwings(candles, indicatorSettings.elliottLookback),
        indicatorSettings.elliottColor,
        2
      );
    }

    const levels = calcAutoLevels(candles);
    if (activeOverlays.includes("pivots") && levels.pivot) {
      priceLinesRef.current.push(
        mainSeries.createPriceLine({
          price: levels.pivot.r1,
          color: "#ef4444",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          title: "R1",
        }),
        mainSeries.createPriceLine({
          price: levels.pivot.p,
          color: "#f3a938",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          title: "Pivot",
        }),
        mainSeries.createPriceLine({
          price: levels.pivot.s1,
          color: "#10b981",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          title: "S1",
        })
      );
    }

    if (activeOverlays.includes("fibonacci")) {
      for (const fib of levels.fibs) {
        priceLinesRef.current.push(
          mainSeries.createPriceLine({
            price: fib.price,
            color: fib.label.includes("61.8") ? "#10b981" : "#f3a938",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            title: fib.label,
          })
        );
      }
    }

    if (activeOverlays.includes("smc") && levels.smc) {
      priceLinesRef.current.push(
        mainSeries.createPriceLine({
          price: levels.smc.swingHigh,
          color: "#f43f5e",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          title: "SMC Supply / Swing High",
        }),
        mainSeries.createPriceLine({
          price: levels.smc.swingLow,
          color: "#10b981",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          title: "SMC Demand / Swing Low",
        })
      );
    }

    if (activeOverlays.includes("vpvr")) {
      const vp = calcVolumeProfile(candles.slice(-200), 24);
      if (vp.pocPrice !== null) {
        priceLinesRef.current.push(
          mainSeries.createPriceLine({
            price: vp.pocPrice,
            color: "#f5a623",
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            title: "VPVR POC",
          })
        );
      }
    }

    const activePred = predictionOverlayRef.current;
    if (activePred && activePred.direction !== "no_trade" && candles.length > 0) {
      try {
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, candles.length - 44),
          to: candles.length + 38,
        });
      } catch {
        chart.timeScale().fitContent();
      }
    } else {
      chart.timeScale().fitContent();
    }
    setRenderTick((n) => n + 1);
  }, [
    candles,
    activeOverlays,
    chartType,
    indicatorSettings,
    appearance.upColor,
    appearance.downColor,
    appearance.priceScalePosition,
    compareData,
  ]);

  // Phase 7 (FR-13): Auto-drawn AI Prediction Entry / Stop-Loss / Target price lines
  useEffect(() => {
    const series = mainSeriesRef.current;
    if (!series) return;

    for (const line of predictionLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // ignore if already detached
      }
    }
    predictionLinesRef.current = [];

    const chart = mainChartRef.current;
    if (predictionBoundsSeriesRef.current && chart) {
      try {
        chart.removeSeries(predictionBoundsSeriesRef.current);
      } catch {
        // ignore
      }
      predictionBoundsSeriesRef.current = null;
    }

    if (!predictionOverlay || predictionOverlay.direction === "no_trade") {
      if (chart) {
        try {
          chart.priceScale(appearance.priceScalePosition).applyOptions({
            scaleMargins: { top: 0.1, bottom: 0.2 },
          });
        } catch {
          // ignore
        }
      }
      return;
    }

    // Invisible 2-point bounds series so Lightweight Charts autoScale tightly frames Entry, SL, TP1, TP2 with strong vertical height zoom
    const effectiveTargets = resolveEffectiveTargets(predictionOverlay);
    if (chart && candles.length >= 2) {
      const prices = [
        predictionOverlay.entry,
        ...(predictionOverlay.stopLoss !== null ? [predictionOverlay.stopLoss] : []),
        ...effectiveTargets.map((t) => t.price),
      ];
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      const span = Math.max(maxP - minP, predictionOverlay.entry * 0.015);
      const paddedHigh = maxP + span * 0.1;
      const paddedLow = Math.max(0.000001, minP - span * 0.08);
      const t1 = candles[candles.length - 2].time;
      const t2 = candles[candles.length - 1].time;
      const tfSec = timeframeToSeconds(timeframe);

      const futureWhitespace: Array<
        { time: UTCTimestamp; value: number } | { time: UTCTimestamp }
      > = [
        { time: t1 as UTCTimestamp, value: paddedLow },
        { time: t2 as UTCTimestamp, value: paddedHigh },
      ];
      for (let i = 1; i <= 42; i++) {
        futureWhitespace.push({ time: (t2 + i * tfSec) as UTCTimestamp });
      }

      const boundsSeries = chart.addSeries(LineSeries, {
        color: "rgba(0,0,0,0)",
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceScaleId: appearance.priceScalePosition,
      });
      boundsSeries.setData(futureWhitespace);
      predictionBoundsSeriesRef.current = boundsSeries;
    }

    predictionLinesRef.current.push(
      series.createPriceLine({
        price: predictionOverlay.entry,
        color: "#f5a623",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
        title: "",
      })
    );

    if (predictionOverlay.stopLoss !== null) {
      predictionLinesRef.current.push(
        series.createPriceLine({
          price: predictionOverlay.stopLoss,
          color: "#f43f5e",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "",
        })
      );
    }

    effectiveTargets.forEach((t, idx) => {
      predictionLinesRef.current.push(
        series.createPriceLine({
          price: t.price,
          color: idx === 0 ? "#10b981" : "#34d399",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "",
        })
      );
    });

    // Auto-zoom into the prediction area with generous future whitespace for the animated path & callout column
    if (
      chart &&
      candles.length > 0 &&
      lastZoomedPredIdRef.current !== predictionOverlay.id
    ) {
      lastZoomedPredIdRef.current = predictionOverlay.id;
      const anchorIdx = findPredictionAnchorIndex(
        candles,
        predictionOverlay.createdAt
      );
      const zoomToPrediction = () => {
        try {
          chart.priceScale(appearance.priceScalePosition).applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.06, bottom: 0.09 },
          });
          chart.timeScale().setVisibleLogicalRange({
            from: Math.max(0, anchorIdx - 18),
            to: Math.max(candles.length + 12, anchorIdx + 30),
          });
        } catch {
          // ignore if chart unmounting
        }
        requestAnimationFrame(() => setRenderTick((n) => n + 1));
      };
      zoomToPrediction();
      const timer = window.setTimeout(zoomToPrediction, 120);
      return () => window.clearTimeout(timer);
    }
  }, [predictionOverlay, candles, timeframe, chartType, appearance.priceScalePosition]);

  // Apply live WebSocket candle ticks directly
  useEffect(() => {
    if (!latestTick || !mainSeriesRef.current) return;
    const isNewCandleBar = !candleMapRef.current.has(latestTick.time);
    candleMapRef.current.set(latestTick.time, {
      time: latestTick.time,
      open: latestTick.open,
      high: latestTick.high,
      low: latestTick.low,
      close: latestTick.close,
      volume: latestTick.volume,
    });

    if (
      chartType === "line" ||
      chartType === "area" ||
      chartType === "baseline"
    ) {
      mainSeriesRef.current.update({
        time: latestTick.time as UTCTimestamp,
        value: latestTick.close,
      });
    } else if (
      chartType !== "heikin_ashi" &&
      chartType !== "renko" &&
      chartType !== "linebreak"
    ) {
      mainSeriesRef.current.update({
        time: latestTick.time as UTCTimestamp,
        open: latestTick.open,
        high: latestTick.high,
        low: latestTick.low,
        close: latestTick.close,
      });
    }

    if (volumeSeriesRef.current) {
      volumeSeriesRef.current.update({
        time: latestTick.time as UTCTimestamp,
        value: latestTick.volume,
        color:
          latestTick.close >= latestTick.open
            ? "rgba(16,185,129,0.28)"
            : "rgba(239,68,68,0.28)",
      });
    }

    // Re-sync SVG prediction footprint when a new live bar opens so origin stays pinned
    if (isNewCandleBar && predictionOverlayRef.current) {
      requestAnimationFrame(() => setRenderTick((n) => (n + 1) % 100000));
    }
  }, [latestTick, chartType]);

  const candlesRef = useRef<OhlcvCandle[]>(candles);
  candlesRef.current = candles;
  const timeframeRef = useRef<string>(timeframe);
  timeframeRef.current = timeframe;

  const converter: CoordinateConverter = useMemo(
    () => ({
      toPixel: (point) => {
        const chart = mainChartRef.current;
        const series = mainSeriesRef.current;
        if (!chart || !series) return null;
        const y = series.priceToCoordinate(point.price);
        if (y === null) return null;

        const ts = chart.timeScale();
        const list = candlesRef.current;
        if (list.length === 0) return null;
        const tfSec = timeframeToSeconds(timeframeRef.current);
        const first = list[0];
        const last = list[list.length - 1];

        let logical: number;
        if (point.time <= first.time) {
          logical = (point.time - first.time) / tfSec;
        } else if (point.time >= last.time) {
          logical = list.length - 1 + (point.time - last.time) / tfSec;
        } else {
          // Exact inverse of toPoint: binary search + linear interpolation
          let lo = 0;
          let hi = list.length - 1;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (list[mid].time <= point.time) lo = mid + 1;
            else hi = mid - 1;
          }
          const idx = Math.max(0, Math.min(list.length - 2, hi));
          const span = list[idx + 1].time - list[idx].time || tfSec;
          logical = idx + (point.time - list[idx].time) / span;
        }

        // Lightweight Charts logicalToCoordinate returns 0 for non-integers,
        // so interpolate linearly between the two surrounding integer indices.
        const i0 = Math.floor(logical);
        const i1 = i0 + 1;
        const frac = logical - i0;
        const x0 = ts.logicalToCoordinate(i0 as never);
        const x1 = ts.logicalToCoordinate(i1 as never);
        if (x0 === null || x1 === null) return null;
        const lx = Number(x0) + frac * (Number(x1) - Number(x0));

        const leftOffset =
          appearance.priceScalePosition === "left" || Boolean(compareData)
            ? chart.priceScale("left").width()
            : 0;
        return { x: lx + leftOffset, y: Number(y) };
      },
      toPoint: (rawX, y) => {
        const chart = mainChartRef.current;
        const series = mainSeriesRef.current;
        if (!chart || !series) return null;

        const leftOffset =
          appearance.priceScalePosition === "left" || Boolean(compareData)
            ? chart.priceScale("left").width()
            : 0;
        const x = rawX - leftOffset;

        const price = series.coordinateToPrice(y);
        if (price === null) return null;

        const ts = chart.timeScale();
        const logical = ts.coordinateToLogical(x);
        const list = candlesRef.current;
        if (logical === null || list.length === 0) return null;

        const tfSec = timeframeToSeconds(timeframeRef.current);
        const l = Number(logical);
        let time: number;
        if (l <= 0) {
          time = list[0].time + l * tfSec;
        } else if (l >= list.length - 1) {
          time =
            list[list.length - 1].time + (l - (list.length - 1)) * tfSec;
        } else {
          const idx = Math.floor(l);
          const frac = l - idx;
          const span = list[idx + 1].time - list[idx].time || tfSec;
          time = list[idx].time + frac * span;
        }

        return { time, price: Number(price) };
      },
    }),
    [appearance.priceScalePosition, compareData]
  );

  const legendCandle: OhlcvCandle | null =
    hoveredCandle ??
    (latestTick
      ? {
          time: latestTick.time,
          open: latestTick.open,
          high: latestTick.high,
          low: latestTick.low,
          close: latestTick.close,
          volume: latestTick.volume,
        }
      : candles.length > 0
        ? candles[candles.length - 1]
        : null);

  const legendChange =
    legendCandle && legendCandle.open > 0
      ? ((legendCandle.close - legendCandle.open) / legendCandle.open) * 100
      : null;

  const vpvrProfile = useMemo(() => {
    if (!activeOverlays.includes("vpvr") || candles.length === 0) return null;
    return calcVolumeProfile(candles.slice(-200), 24);
  }, [activeOverlays, candles]);

  return (
    <div className="space-y-1.5">
      <div
        className="relative overflow-hidden rounded-xl border border-subtle bg-surface"
        onMouseDown={() => {
          if (!wheelZoomActive) setWheelZoomActive(true);
        }}
        onMouseLeave={() => {
          if (wheelZoomActive) setWheelZoomActive(false);
        }}
        onMouseMove={(e) => {
          // Only sync SVG overlays during active mouse-button drag (e.g. price-axis drag), throttled to 1 rAF
          if (
            e.buttons !== 0 &&
            (drawings.length > 0 || predictionOverlay || smcOverlay) &&
            !overlayRafRef.current
          ) {
            overlayRafRef.current = requestAnimationFrame(() => {
              overlayRafRef.current = 0;
              setRenderTick((n) => (n + 1) % 100000);
            });
          }
        }}
        onWheel={() => {
          if (
            (drawings.length > 0 || predictionOverlay || smcOverlay) &&
            !overlayRafRef.current
          ) {
            overlayRafRef.current = requestAnimationFrame(() => {
              overlayRafRef.current = 0;
              setRenderTick((n) => (n + 1) % 100000);
            });
          }
        }}
        onContextMenu={(e) => {
          if (!onContextMenuPrice) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const pt = converter.toPoint(
            e.clientX - rect.left,
            e.clientY - rect.top
          );
          onContextMenuPrice({
            x: e.clientX,
            y: e.clientY,
            price: pt?.price ?? null,
          });
        }}
      >
        {/* Live OHLCV Crosshair Legend + Active Indicator Chips (TradingView style) */}
        <div className="pointer-events-none absolute left-3 top-2 z-20 flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md bg-surface/80 px-2.5 py-1 text-[11px] backdrop-blur-sm">
            <span className="font-bold text-ink">
              {symbol} · {timeframe} ·{" "}
              <span className="uppercase text-brand-text">{market}</span>
            </span>
            {countdownText && (
              <span
                title="Countdown to bar close"
                className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-ink-muted"
              >
                ⏱ {countdownText}
              </span>
            )}
            <span
              title={`Chart times automatically matched to your local timezone (${LOCAL_TIMEZONE})`}
              className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-ink-muted"
            >
              {LOCAL_UTC_OFFSET_LABEL}
            </span>
            {legendCandle && (
              <div className="flex flex-wrap items-center gap-x-2.5 font-mono text-[11px]">
                <span className="text-ink-muted">
                  O <span className="text-ink">{formatNum(legendCandle.open)}</span>
                </span>
                <span className="text-ink-muted">
                  H{" "}
                  <span className="text-emerald-500">
                    {formatNum(legendCandle.high)}
                  </span>
                </span>
                <span className="text-ink-muted">
                  L{" "}
                  <span className="text-rose-500">
                    {formatNum(legendCandle.low)}
                  </span>
                </span>
                <span className="text-ink-muted">
                  C{" "}
                  <span
                    className={
                      legendCandle.close >= legendCandle.open
                        ? "text-emerald-500"
                        : "text-rose-500"
                    }
                  >
                    {formatNum(legendCandle.close)}
                  </span>
                </span>
                {legendChange !== null && (
                  <span
                    className={
                      legendChange >= 0 ? "text-emerald-500" : "text-rose-500"
                    }
                  >
                    ({legendChange >= 0 ? "+" : ""}
                    {legendChange.toFixed(2)}%)
                  </span>
                )}
                {legendCandle.volume > 0 && (
                  <span className="hidden text-ink-muted sm:inline">
                    Vol{" "}
                    <span className="text-ink">
                      {formatVol(legendCandle.volume)}
                    </span>
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Active Overlays + Compare Symbol quick-edit chips */}
          {(activeOverlays.length > 0 || compareData) && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-1">
              {activeOverlays.map((id) => {
                const meta = OVERLAY_INDICATORS.find((o) => o.id === id);
                if (!meta) return null;
                return (
                  <span
                    key={id}
                    className="inline-flex items-center gap-1 rounded bg-surface/85 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary backdrop-blur-sm"
                  >
                    <span>{meta.short}</span>
                    {onOpenIndicatorSettings && (
                      <button
                        type="button"
                        onClick={() => onOpenIndicatorSettings(id)}
                        title={`Edit ${meta.label} settings`}
                        className="text-ink-muted hover:text-brand"
                      >
                        ⚙
                      </button>
                    )}
                    {onRemoveOverlay && (
                      <button
                        type="button"
                        onClick={() => onRemoveOverlay(id)}
                        title={`Remove ${meta.label}`}
                        className="text-ink-muted hover:text-rose-500"
                      >
                        ×
                      </button>
                    )}
                  </span>
                );
              })}

              {compareData && (
                <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-400">
                  <span>vs {compareData.symbol} (%)</span>
                  {onClearCompare && (
                    <button
                      type="button"
                      onClick={onClearCompare}
                      title="Remove comparison"
                      className="hover:text-rose-400"
                    >
                      ×
                    </button>
                  )}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Quick Main Chart Height & Wheel-Zoom Indicator Controls */}
        <div className="absolute right-16 top-11 z-20 hidden items-center gap-1 rounded-md border border-subtle/70 bg-surface/85 px-1.5 py-0.5 text-[10px] text-ink-muted backdrop-blur-sm sm:inline-flex">
          <button
            type="button"
            onClick={() => setWheelZoomActive((v) => !v)}
            title={
              wheelZoomActive
                ? "Mouse wheel zooms chart (move cursor off chart or click to scroll page)"
                : "Click chart to enable smooth wheel zoom (or hold Ctrl + Scroll)"
            }
            className={`rounded px-1.5 py-0.5 font-semibold transition ${
              wheelZoomActive
                ? "bg-brand/15 text-brand-text"
                : "hover:bg-surface-muted hover:text-ink"
            }`}
          >
            {wheelZoomActive ? "Zoom: On" : "Scroll Page"}
          </button>
          <span className="text-subtle">|</span>
          <button
            type="button"
            onClick={() => onMainHeightChange(Math.max(240, mainHeight - 50))}
            title="Decrease main chart height"
            className="rounded px-1 font-bold hover:bg-surface-muted hover:text-ink"
          >
            −
          </button>
          <span className="font-mono">{mainHeight}px</span>
          <button
            type="button"
            onClick={() => onMainHeightChange(Math.min(1100, mainHeight + 50))}
            title="Increase main chart height"
            className="rounded px-1 font-bold hover:bg-surface-muted hover:text-ink"
          >
            +
          </button>
        </div>

        {/* Exact-height chart + overlay wrapper (excludes bottom ResizeHandle so pixel coordinates match 1:1) */}
        <div className="relative w-full" style={{ height: mainHeight }}>
          <div
            ref={mainContainerRef}
            style={{ height: mainHeight }}
            className="w-full"
          />
          {/* Volume Profile (VPVR) Histogram Overlay */}
          {vpvrProfile && vpvrProfile.maxVolume > 0 && (
            <svg
              width={chartWidth}
              height={mainHeight}
              className="pointer-events-none absolute left-0 top-0 z-[5] block"
            >
              {vpvrProfile.buckets.map((b, i) => {
                const pTop = mainSeriesRef.current?.priceToCoordinate(b.priceHigh);
                const pBot = mainSeriesRef.current?.priceToCoordinate(b.priceLow);
                if (pTop == null || pBot == null) return null;
                const y = Math.min(Number(pTop), Number(pBot));
                const h = Math.max(2, Math.abs(Number(pBot) - Number(pTop)) - 1);
                const maxBarW = Math.min(130, chartWidth * 0.18);
                const totalW = (b.totalVolume / vpvrProfile.maxVolume) * maxBarW;
                const buyW = (b.buyVolume / (b.totalVolume || 1)) * totalW;
                const sellW = totalW - buyW;
                const rightEdge = Math.max(80, chartWidth - 72);
                return (
                  <g key={i}>
                    <rect
                      x={rightEdge - totalW}
                      y={y}
                      width={buyW}
                      height={h}
                      fill="rgba(16, 185, 129, 0.25)"
                    />
                    <rect
                      x={rightEdge - sellW}
                      y={y}
                      width={sellW}
                      height={h}
                      fill="rgba(239, 68, 68, 0.25)"
                    />
                  </g>
                );
              })}
            </svg>
          )}
          {/* Real Backend SMC Order Blocks & Fair Value Gaps Overlay (Phase 5) */}
          {smcOverlay && (
            <svg
              width={chartWidth}
              height={mainHeight}
              className="pointer-events-none absolute left-0 top-0 z-[6] block"
            >
              {smcOverlay.orderBlocks.map((ob, idx) => {
                const topPx = converter.toPixel({ time: ob.time, price: ob.top });
                const botPx = converter.toPixel({ time: ob.time, price: ob.bottom });
                if (!topPx || !botPx) return null;
                const xStart = Math.max(0, topPx.x);
                const y = Math.min(topPx.y, botPx.y);
                const h = Math.max(4, Math.abs(botPx.y - topPx.y));
                const w = Math.max(24, chartWidth - 68 - xStart);
                const isBull = ob.type === "bullish";
                const color = isBull ? "#10b981" : "#ef4444";
                return (
                  <g key={`ob-${idx}`}>
                    <rect
                      x={xStart}
                      y={y}
                      width={w}
                      height={h}
                      fill={color}
                      fillOpacity={0.14}
                      stroke={color}
                      strokeWidth={1}
                    />
                    <text
                      x={xStart + 4}
                      y={y + 11}
                      fontSize={9}
                      fontWeight={700}
                      fill={color}
                    >
                      {isBull ? "Bull OB" : "Bear OB"}
                    </text>
                  </g>
                );
              })}
              {smcOverlay.fairValueGaps.map((fvg, idx) => {
                const topPx = converter.toPixel({ time: fvg.time, price: fvg.top });
                const botPx = converter.toPixel({ time: fvg.time, price: fvg.bottom });
                if (!topPx || !botPx) return null;
                const xStart = Math.max(0, topPx.x);
                const y = Math.min(topPx.y, botPx.y);
                const h = Math.max(3, Math.abs(botPx.y - topPx.y));
                const w = Math.max(24, chartWidth - 68 - xStart);
                const isBull = fvg.type === "bullish";
                const color = isBull ? "#38bdf8" : "#f59e0b";
                return (
                  <g key={`fvg-${idx}`}>
                    <rect
                      x={xStart}
                      y={y}
                      width={w}
                      height={h}
                      fill={color}
                      fillOpacity={0.14}
                      stroke={color}
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                    <text
                      x={xStart + 4}
                      y={y + 10}
                      fontSize={9}
                      fontWeight={700}
                      fill={color}
                    >
                      {isBull ? "Bull FVG" : "Bear FVG"}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}

          {/* Phase 7 Animated AI Prediction Visual Overlay (Logical-Synced, Anti-Collision) */}
          {predictionOverlay && (
            <AiPredictionOverlay
              overlay={predictionOverlay}
              chart={mainChartRef.current}
              series={mainSeriesRef.current}
              candles={candles}
              candleCount={candles.length}
              chartWidth={chartWidth}
              chartHeight={mainHeight}
              renderTick={renderTick}
            />
          )}

          <DrawingOverlay
            activeTool={activeTool}
            timeframe={timeframe}
            drawings={drawings}
            defaultStyle={defaultDrawingStyle}
            candles={candles}
            magnetMode={magnetMode}
            converter={converter}
            width={chartWidth}
            height={mainHeight}
            hidden={hideDrawings}
            locked={lockDrawings}
            selectedId={selectedDrawingId}
            onSelectDrawing={onSelectDrawing}
            onEditDrawing={onEditDrawing}
            onAddDrawing={onAddDrawing}
            onUpdateDrawing={onUpdateDrawing}
            onDeleteDrawing={onDeleteDrawing}
            onToolComplete={onToolComplete}
          />
        </div>

        {/* Drag handle to resize main chart height */}
        <ResizeHandle
          currentHeight={mainHeight}
          minHeight={240}
          maxHeight={1100}
          onChangeHeight={onMainHeightChange}
          onReset={() => onMainHeightChange(500)}
        />
      </div>

      {/* Multiple Simultaneous Resizable Oscillator Sub-Panes (TradingView Pro!) */}
      {activeOscillators.map((oscId) => (
        <OscillatorSubPane
          key={oscId}
          oscId={oscId}
          candles={candles}
          settings={indicatorSettings}
          height={subHeights[oscId] ?? 150}
          chartColors={chartColors}
          showGrid={appearance.showGrid}
          visibleRange={syncedRange}
          onHeightChange={(h) => onSubHeightChange(oscId, h)}
          onOpenSettings={onOpenIndicatorSettings}
          onRemove={onRemoveOscillator}
        />
      ))}
    </div>
  );
}
