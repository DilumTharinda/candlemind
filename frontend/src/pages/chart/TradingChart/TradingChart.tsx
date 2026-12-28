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
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type LogicalRange,
  type SeriesType,
  type UTCTimestamp,
  createChart,
} from "lightweight-charts";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useTheme } from "../../../context/ThemeContext";

import type {
  MarketCategory,
  SmcFvgDto,
  SmcOrderBlockDto,
} from "../../../lib/api";
import type { LiveCandleTick } from "../../../lib/exchangeWs";
import { VectorOverlay as AiPredictionOverlay } from "../../../features/vector-engine/overlay/VectorOverlay";
import {
  findPredictionAnchorIndex,
  resolveEffectiveTargets,
  type PredictionOverlayData,
} from "../../../components/Chart/predictionOverlayUtils";
import {
  type ChartDrawing,
  type CoordinateConverter,
  DrawingOverlay,
} from "../drawing/DrawingOverlay";
import {
  DEFAULT_INDICATOR_SETTINGS,
  resolveDrawingStyle,
  type ChartAppearance,
  type ChartType,
  type DrawingStyle,
  type DrawingTool,
  type IndicatorSettings,
  type PerToolDrawingStyles,
  type PriceScaleModeKey,
} from "../../../components/Chart/chartConstants";
import {
  OVERLAY_INDICATORS,
  type OhlcvCandle,
  type OscillatorIndicatorId,
  type OverlayIndicatorId,
  calcAutoLevels,
  calcBollingerBands,
  calcDonchianChannels,
  calcEMA,
  calcElliottSwings,
  calcIchimoku,
  calcKeltnerChannels,
  calcParabolicSAR,
  calcSMA,
  calcSupertrend,
  calcVWAP,
  calcVolumeProfile,
  calcWMA,
  computeDerivedDom,
  computeInChartLiquidityZones,
  computeKagi,
  computePointAndFigure,
  computeRangeBars,
  computeTickBars,
  computeTpoProfile,
} from "../../../components/Chart/indicators";


import {
  LOCAL_TIMEZONE,
  LOCAL_UTC_OFFSET_LABEL,
  computePriceFormat,
  formatCountdown,
  formatLocalCrosshairTime,
  formatLocalTickMark,
  formatNum,
  formatVol,
  timeframeToSeconds,
  toHeikinAshi,
  toLineBreak,
  toLwPriceScaleMode,
  toRenko,
  type CompareSeriesData,
} from "./chartTransforms";
import { OscillatorSubPane, ResizeHandle } from "./OscillatorSubPane";

export type { CompareSeriesData };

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
  perToolStyles?: PerToolDrawingStyles;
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


export const TradingChart = memo(function TradingChart({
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
  perToolStyles,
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
  const lastScopeKeyRef = useRef<string>("");
  const lastDisplayCountRef = useRef<number>(0);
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
    let overlayRafId = 0;
    let settleRafId = 0;

    // Coalesce all pan/zoom/price-scale events into at most 1 overlay sync per animation frame
    // plus an optional post-paint settle frame so Y-axis auto-scale stays pixel-locked.
    const scheduleOverlaySync = (includeSettleFrame = false) => {
      if (!overlayRafId) {
        overlayRafId = requestAnimationFrame(() => {
          overlayRafId = 0;
          setRenderTick((n) => n + 1);
          if (includeSettleFrame && !settleRafId) {
            settleRafId = requestAnimationFrame(() => {
              settleRafId = 0;
              setRenderTick((n) => n + 1);
            });
          }
        });
      }
    };

    const onVisibleChange = (range: LogicalRange | null) => {
      pendingRange = range;
      scheduleOverlaySync(false);
      if (range && range.from < 20) {
        loadMoreRef.current?.();
      }
      if (rangeRafId) return;
      rangeRafId = requestAnimationFrame(() => {
        rangeRafId = 0;
        const r = pendingRange;
        setSyncedRange(r);
        visibleRangeCbRef.current?.(r ? { from: r.from, to: r.to } : null);
      });
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(onVisibleChange);
    const onTimeScaleSizeChange = () => scheduleOverlaySync(true);
    chart.timeScale().subscribeSizeChange(onTimeScaleSizeChange);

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

    // Coalesced passive listeners for Y-axis price-scale drags/wheels so overlays stay locked vertically at 60fps
    let isPointerDragging = false;
    const onPointerDownSync = () => {
      isPointerDragging = true;
    };
    const onPointerUpSync = () => {
      if (isPointerDragging) {
        isPointerDragging = false;
        scheduleOverlaySync(true);
      }
    };
    const onPointerMoveSync = () => {
      if (isPointerDragging) {
        scheduleOverlaySync(false);
      }
    };
    const onWheelSync = () => {
      scheduleOverlaySync(true);
    };
    container.addEventListener("pointerdown", onPointerDownSync, { passive: true });
    window.addEventListener("pointerup", onPointerUpSync, { passive: true });
    window.addEventListener("pointercancel", onPointerUpSync, { passive: true });
    container.addEventListener("pointermove", onPointerMoveSync, { passive: true });
    container.addEventListener("wheel", onWheelSync, { passive: true });

    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) {
          chart.applyOptions({ width: w });
          setChartWidth(w);
          scheduleOverlaySync(true);
        }
      }
    });
    observer.observe(container);

    return () => {
      if (rangeRafId) cancelAnimationFrame(rangeRafId);
      if (overlayRafId) cancelAnimationFrame(overlayRafId);
      if (settleRafId) cancelAnimationFrame(settleRafId);
      if (overlayRafRef.current) cancelAnimationFrame(overlayRafRef.current);
      onRegisterScreenshot?.(null);
      container.removeEventListener("wheel", onCtrlWheelZoom);
      container.removeEventListener("pointerdown", onPointerDownSync);
      window.removeEventListener("pointerup", onPointerUpSync);
      window.removeEventListener("pointercancel", onPointerUpSync);
      container.removeEventListener("pointermove", onPointerMoveSync);
      container.removeEventListener("wheel", onWheelSync);
      observer.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onVisibleChange);
      chart.timeScale().unsubscribeSizeChange(onTimeScaleSizeChange);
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

  // Prevent mobile browser from hijacking 2-finger pinch zoom inside chart canvas
  useEffect(() => {
    const el = mainContainerRef.current;
    if (!el) return;
    const onPinchMove = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
      }
    };
    el.addEventListener("touchmove", onPinchMove, { passive: false });
    return () => {
      el.removeEventListener("touchmove", onPinchMove);
    };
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

  // Populate main series (20 chart types) + active overlays + optional compare symbol
  useEffect(() => {
    const chart = mainChartRef.current;
    if (!chart) return;

    const scopeKey = `${symbol}|${market}|${timeframe}`;
    const prevCount = lastDisplayCountRef.current;
    const isSameScope =
      lastScopeKeyRef.current === scopeKey && prevCount > 0;

    // Snapshot user's current zoom & visible time period before rebuilding series
    let savedLogicalRange: { from: number; to: number } | null = null;
    let savedTimeRange: { from: number; to: number } | null = null;
    if (isSameScope) {
      try {
        const lr = chart.timeScale().getVisibleLogicalRange();
        if (lr && Number.isFinite(lr.from) && Number.isFinite(lr.to)) {
          savedLogicalRange = { from: lr.from, to: lr.to };
        }
      } catch {
        // ignore
      }
      try {
        const tr = chart.timeScale().getVisibleRange();
        if (
          tr &&
          typeof tr.from === "number" &&
          typeof tr.to === "number" &&
          Number.isFinite(tr.from) &&
          Number.isFinite(tr.to)
        ) {
          savedTimeRange = { from: tr.from, to: tr.to };
        }
      } catch {
        // ignore
      }
    }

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

    const pnfData =
      chartType === "point_figure" ? computePointAndFigure(candles, 3) : null;

    const displayCandles =
      chartType === "heikin_ashi"
        ? toHeikinAshi(candles)
        : chartType === "renko"
          ? toRenko(candles)
          : chartType === "linebreak"
            ? toLineBreak(candles)
            : chartType === "kagi"
              ? computeKagi(candles)
              : chartType === "point_figure" && pnfData
                ? pnfData
                : chartType === "range_bars"
                  ? computeRangeBars(candles)
                  : chartType === "tick"
                    ? computeTickBars(candles)
                    : candles;
    const priceScaleId = appearance.priceScalePosition;
    const refPrice =
      displayCandles.length > 0
        ? displayCandles[displayCandles.length - 1].close
        : 100;
    const dynamicPriceFormat = computePriceFormat(refPrice);

    let mainSeries: ISeriesApi<SeriesType>;
    if (chartType === "bars" || chartType === "high_low") {
      mainSeries = chart.addSeries(BarSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        upColor: appearance.upColor,
        downColor: appearance.downColor,
        openVisible: chartType !== "high_low",
        thinBars: chartType === "high_low",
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
    } else if (chartType === "hollow" || chartType === "point_figure") {
      mainSeries = chart.addSeries(CandlestickSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        upColor:
          chartType === "point_figure"
            ? "rgba(16, 185, 129, 0.14)"
            : "transparent",
        downColor:
          chartType === "point_figure"
            ? "rgba(239, 68, 68, 0.14)"
            : appearance.downColor,
        borderUpColor: appearance.upColor,
        borderDownColor: appearance.downColor,
        wickUpColor: chartType === "point_figure" ? "transparent" : appearance.upColor,
        wickDownColor: chartType === "point_figure" ? "transparent" : appearance.downColor,
      });
    } else if (chartType === "kagi") {
      mainSeries = chart.addSeries(CandlestickSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        upColor: "#10b981",
        downColor: "rgba(244, 63, 94, 0.55)",
        borderUpColor: "#34d399",
        borderDownColor: "#f43f5e",
        wickUpColor: "#10b981",
        wickDownColor: "#f43f5e",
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
    } else if (chartType === "volume_candles") {
      const avgVol =
        displayCandles.reduce((s, c) => s + Math.max(0, c.volume || 0), 0) /
        Math.max(1, displayCandles.length);
      mainSeries.setData(
        displayCandles.map((c) => {
          const isUp = c.close >= c.open;
          const ratio = avgVol > 0 ? (c.volume || 0) / avgVol : 1;
          const highVol = ratio >= 1.5;
          const alpha = Math.min(1, Math.max(0.28, ratio * 0.6));
          const col = isUp
            ? `rgba(16, 185, 129, ${alpha.toFixed(2)})`
            : `rgba(239, 68, 68, ${alpha.toFixed(2)})`;
          const bCol = highVol
            ? isUp
              ? "#34d399"
              : "#fb7185"
            : isUp
              ? appearance.upColor
              : appearance.downColor;
          return {
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            color: col,
            borderColor: bCol,
            wickColor: bCol,
          };
        })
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
        // Keep distant overlay lines (e.g. cumulative VWAP/MA) from stretching the main Y-axis
        ...(scaleId !== "left" ? { autoscaleInfoProvider: () => null } : {}),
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
              ? `${indicatorSettings.volumeUpColor ?? DEFAULT_INDICATOR_SETTINGS.volumeUpColor}48`
              : `${indicatorSettings.volumeDownColor ?? DEFAULT_INDICATOR_SETTINGS.volumeDownColor}48`,
        }))
      );
      volumeSeriesRef.current = volSeries;
    }

    if (activeOverlays.includes("ma")) {
      addLineOverlay(
        calcWMA(candles, indicatorSettings.wmaPeriod ?? DEFAULT_INDICATOR_SETTINGS.wmaPeriod),
        indicatorSettings.wmaColor ?? DEFAULT_INDICATOR_SETTINGS.wmaColor,
        2
      );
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

    if (activeOverlays.includes("supertrend")) {
      const st = calcSupertrend(
        candles,
        indicatorSettings.supertrendPeriod ?? DEFAULT_INDICATOR_SETTINGS.supertrendPeriod,
        indicatorSettings.supertrendMult ?? DEFAULT_INDICATOR_SETTINGS.supertrendMult
      );
      addLineOverlay(
        st.up,
        indicatorSettings.supertrendUpColor ?? DEFAULT_INDICATOR_SETTINGS.supertrendUpColor,
        2
      );
      addLineOverlay(
        st.down,
        indicatorSettings.supertrendDownColor ?? DEFAULT_INDICATOR_SETTINGS.supertrendDownColor,
        2
      );
    }

    if (activeOverlays.includes("psar")) {
      addLineOverlay(
        calcParabolicSAR(
          candles,
          indicatorSettings.sarStep ?? DEFAULT_INDICATOR_SETTINGS.sarStep,
          indicatorSettings.sarMax ?? DEFAULT_INDICATOR_SETTINGS.sarMax
        ),
        indicatorSettings.sarColor ?? DEFAULT_INDICATOR_SETTINGS.sarColor,
        2,
        LineStyle.Dotted
      );
    }

    if (activeOverlays.includes("donchian")) {
      const dc = calcDonchianChannels(
        candles,
        indicatorSettings.donchianPeriod ?? DEFAULT_INDICATOR_SETTINGS.donchianPeriod
      );
      const dcColor = indicatorSettings.donchianColor ?? DEFAULT_INDICATOR_SETTINGS.donchianColor;
      addLineOverlay(dc.upper, dcColor, 1);
      addLineOverlay(dc.middle, "#94a3b8", 1, LineStyle.Dashed);
      addLineOverlay(dc.lower, dcColor, 1);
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
          color: indicatorSettings.pivotColor ?? DEFAULT_INDICATOR_SETTINGS.pivotColor,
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
      const fibLook = Math.max(
        20,
        indicatorSettings.autoFibLookback ?? DEFAULT_INDICATOR_SETTINGS.autoFibLookback
      );
      const fibLevels = calcAutoLevels(candles.slice(-fibLook)).fibs;
      const fibColor = indicatorSettings.autoFibColor ?? DEFAULT_INDICATOR_SETTINGS.autoFibColor;
      for (const fib of fibLevels) {
        priceLinesRef.current.push(
          mainSeries.createPriceLine({
            price: fib.price,
            color: fib.label.includes("61.8") ? "#10b981" : fibColor,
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
      const vpRows = Math.max(
        8,
        Math.min(60, indicatorSettings.vpvrRows ?? DEFAULT_INDICATOR_SETTINGS.vpvrRows)
      );
      const vp = calcVolumeProfile(candles.slice(-200), vpRows);
      if (vp.pocPrice !== null) {
        priceLinesRef.current.push(
          mainSeries.createPriceLine({
            price: vp.pocPrice,
            color: indicatorSettings.vpvrPocColor ?? DEFAULT_INDICATOR_SETTINGS.vpvrPocColor,
            lineWidth: 2,
            lineStyle: LineStyle.Solid,
            title: "VPVR POC",
          })
        );
      }
    }

    lastDisplayCountRef.current = displayCandles.length;
    if (displayCandles.length > 0) {
      lastScopeKeyRef.current = scopeKey;
    }

    if (isSameScope && displayCandles.length > 0) {
      // Preserve current zoom scale & visible time period when switching chart types/overlays
      try {
        if (savedLogicalRange && displayCandles.length === prevCount) {
          chart.timeScale().setVisibleLogicalRange(savedLogicalRange);
        } else if (savedTimeRange) {
          let fromIdx = displayCandles.findIndex(
            (c) => c.time >= savedTimeRange!.from
          );
          if (fromIdx < 0) fromIdx = 0;
          let toIdx = displayCandles.length - 1;
          for (let i = displayCandles.length - 1; i >= 0; i--) {
            if (displayCandles[i].time <= savedTimeRange.to) {
              toIdx = i;
              break;
            }
          }
          if (toIdx - fromIdx < 8) {
            fromIdx = Math.max(0, toIdx - 24);
          }
          chart.timeScale().setVisibleLogicalRange({
            from: fromIdx,
            to: Math.max(fromIdx + 8, toIdx + 2),
          });
        } else if (savedLogicalRange) {
          chart.timeScale().setVisibleLogicalRange(savedLogicalRange);
        }
      } catch {
        // ignore if range cannot be applied
      }
    } else {
      const activePred = predictionOverlayRef.current;
      if (
        activePred &&
        activePred.direction !== "no_trade" &&
        candles.length > 0
      ) {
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
    }
    setRenderTick((n) => n + 1);
  }, [
    symbol,
    market,
    timeframe,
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
      lastZoomedPredIdRef.current = null;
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

    // Anchor index & canonical entry computed once so BOTH vertical bounds AND horizontal zoom target the exact prediction footprint
    const anchorIdx =
      candles.length > 0
        ? findPredictionAnchorIndex(candles, predictionOverlay.createdAt)
        : 0;
    const effectiveTargets = resolveEffectiveTargets(predictionOverlay);
    const ecPlan = predictionOverlay.executionPlan?.entryConfirmation;
    const isBreakFirstLine =
      ecPlan?.setupStyle === "trendline_break" ||
      ecPlan?.setupStyle === "break_and_retest";
    const canonicalEntryPrice =
      ecPlan?.postConfirmationEntryPrice ??
      (ecPlan
        ? isBreakFirstLine
          ? ecPlan.retestLevel
          : ecPlan.confirmationPrice
        : predictionOverlay.entry);

    // Invisible 2-point bounds series anchored at anchorIdx so Lightweight Charts autoScale tightly frames Entry, Retest, SL, TP1, TP2 & Entry Zone for BOTH live and historical predictions
    if (chart && candles.length >= 2) {
      const anchorCandle = candles[Math.max(0, Math.min(candles.length - 1, anchorIdx))];
      const prices = [
        predictionOverlay.entry,
        canonicalEntryPrice,
        ...(typeof ecPlan?.retestLevel === "number" ? [ecPlan.retestLevel] : []),
        ...(predictionOverlay.stopLoss !== null ? [predictionOverlay.stopLoss] : []),
        ...(predictionOverlay.entryZone
          ? [predictionOverlay.entryZone.low, predictionOverlay.entryZone.high]
          : []),
        ...(anchorCandle ? [anchorCandle.high, anchorCandle.low] : []),
        ...effectiveTargets.map((t) => t.price),
      ].filter((p) => Number.isFinite(p) && p > 0);
      const minP = Math.min(...prices);
      const maxP = Math.max(...prices);
      const span = Math.max(maxP - minP, canonicalEntryPrice * 0.015);
      const paddedHigh = maxP + span * 0.14;
      const paddedLow = Math.max(0.000001, minP - span * 0.12);
      const i1 = Math.max(0, Math.min(candles.length - 2, anchorIdx - 1));
      const i2 = Math.max(i1 + 1, Math.min(candles.length - 1, i1 + 1));
      const tLow = candles[i1].time;
      const tHigh = candles[i2].time;
      const lastTime = candles[candles.length - 1].time;
      const tfSec = timeframeToSeconds(timeframe);

      const boundsPoints: Array<
        { time: UTCTimestamp; value: number } | { time: UTCTimestamp }
      > = [
        { time: tLow as UTCTimestamp, value: paddedLow },
        { time: tHigh as UTCTimestamp, value: paddedHigh },
      ];
      // Append future whitespace strictly after lastTime for projected path & callout column
      for (let i = 1; i <= 64; i++) {
        const ft = lastTime + i * tfSec;
        if (ft > tHigh) {
          boundsPoints.push({ time: ft as UTCTimestamp });
        }
      }

      const boundsSeries = chart.addSeries(LineSeries, {
        color: "rgba(0,0,0,0)",
        lineWidth: 1,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        priceScaleId: appearance.priceScalePosition,
      });
      boundsSeries.setData(boundsPoints);
      predictionBoundsSeriesRef.current = boundsSeries;
    }

    predictionLinesRef.current.push(
      series.createPriceLine({
        price: canonicalEntryPrice,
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

    // Key auto-zoom by prediction + symbol/market/timeframe + loaded candle range so switching symbols always re-zooms accurately once candles arrive
    const zoomKey = `${predictionOverlay.id}|${symbol}|${market}|${timeframe}|${candles[0]?.time ?? 0}|${candles.length}`;
    if (
      chart &&
      candles.length > 0 &&
      lastZoomedPredIdRef.current !== zoomKey
    ) {
      lastZoomedPredIdRef.current = zoomKey;
      const tfHours = Math.max(0.05, timeframeToSeconds(timeframe) / 3600);
      const horizonBars = Math.max(
        14,
        Math.min(
          28,
          Math.round((predictionOverlay.timeHorizonHours ?? tfHours * 18) / tfHours)
        )
      );
      const zoomToPrediction = () => {
        try {
          const rawPaneW =
            typeof chart.timeScale().width === "function"
              ? chart.timeScale().width()
              : 0;
          const paneW = Math.max(320, rawPaneW || window.innerWidth);
          const isMobile = paneW < 640;
          // Reserve exact pixel bands for the left Entry Confirmation HUD and right callout badges
          const leftHudPx = isMobile ? 12 : 300;
          const rightCalloutPx = isMobile ? 140 : 180;
          const freePx = Math.max(160, paneW - leftHudPx - rightCalloutPx);
          const toolBackBars = isMobile ? 10 : 22;
          const drawingBars = toolBackBars + horizonBars;
          const barPx = freePx / Math.max(16, drawingBars);
          const leftExtraBars = Math.ceil(leftHudPx / barPx);
          const rightExtraBars = Math.ceil(rightCalloutPx / barPx);
          const from = Math.max(0, anchorIdx - toolBackBars - leftExtraBars);
          const to = anchorIdx + horizonBars + rightExtraBars;
          chart.priceScale(appearance.priceScalePosition).applyOptions({
            autoScale: true,
            scaleMargins: { top: 0.1, bottom: 0.14 },
          });
          chart.timeScale().setVisibleLogicalRange({ from, to });
        } catch {
          // ignore if chart unmounting
        }
        requestAnimationFrame(() => setRenderTick((n) => n + 1));
      };
      zoomToPrediction();
      const timer1 = window.setTimeout(zoomToPrediction, 120);
      const timer2 = window.setTimeout(zoomToPrediction, 300);
      return () => {
        window.clearTimeout(timer1);
        window.clearTimeout(timer2);
      };
    }
  }, [predictionOverlay, candles, symbol, market, timeframe, chartType, appearance.priceScalePosition]);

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
      chartType !== "linebreak" &&
      chartType !== "kagi" &&
      chartType !== "point_figure" &&
      chartType !== "range_bars" &&
      chartType !== "tick"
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
    if (
      (!activeOverlays.includes("vpvr") && chartType !== "volume_profile") ||
      candles.length === 0
    ) {
      return null;
    }
    return calcVolumeProfile(candles.slice(-200), 24);
  }, [activeOverlays, chartType, candles]);

  const tpoProfile = useMemo(() => {
    if (chartType !== "market_profile" || candles.length === 0) return null;
    return computeTpoProfile(candles.slice(-200), 28);
  }, [chartType, candles]);

  const domLadder = useMemo(() => {
    if (chartType !== "dom" || candles.length < 5) return null;
    return computeDerivedDom(candles, 10);
  }, [chartType, candles]);

  const liquidityZones = useMemo(() => {
    if (chartType !== "liquidity_heatmap" || candles.length < 5) return [];
    return computeInChartLiquidityZones(candles, 26);
  }, [chartType, candles]);

  const pnfOverlayCols = useMemo(() => {
    if (chartType !== "point_figure" || candles.length < 2) return [];
    return computePointAndFigure(candles, 3);
  }, [chartType, candles]);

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
                className="hidden rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline-block"
              >
                ⏱ {countdownText}
              </span>
            )}
            <span
              title={`Chart times automatically matched to your local timezone (${LOCAL_TIMEZONE})`}
              className="hidden rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline"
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
            className="w-full touch-pan-y"
          />

          {/* Mobile-only compact 1-thumb zoom controls (hidden on desktop sm+) */}
          <div className="absolute bottom-8 right-16 z-20 inline-flex items-center gap-0.5 rounded-lg border border-subtle/80 bg-surface/90 p-0.5 text-xs shadow-md backdrop-blur-sm sm:hidden">
            <button
              type="button"
              aria-label="Zoom out chart"
              onClick={() => {
                const c = mainChartRef.current;
                if (!c) return;
                const lr = c.timeScale().getVisibleLogicalRange();
                if (!lr) return;
                const span = lr.to - lr.from;
                const delta = Math.max(4, span * 0.25);
                c.timeScale().setVisibleLogicalRange({
                  from: lr.from - delta,
                  to: lr.to + delta * 0.3,
                });
              }}
              className="flex h-7 w-7 items-center justify-center rounded-md font-bold text-ink active:bg-surface-muted"
            >
              −
            </button>
            <button
              type="button"
              aria-label="Fit chart"
              onClick={() => mainChartRef.current?.timeScale().fitContent()}
              className="flex h-7 items-center justify-center rounded-md px-1.5 text-[10px] font-semibold text-ink-secondary active:bg-surface-muted"
            >
              Fit
            </button>
            <button
              type="button"
              aria-label="Zoom in chart"
              onClick={() => {
                const c = mainChartRef.current;
                if (!c) return;
                const lr = c.timeScale().getVisibleLogicalRange();
                if (!lr) return;
                const span = lr.to - lr.from;
                if (span <= 10) return;
                const delta = Math.min((span - 10) * 0.45, span * 0.22);
                c.timeScale().setVisibleLogicalRange({
                  from: lr.from + delta,
                  to: lr.to - delta * 0.3,
                });
              }}
              className="flex h-7 w-7 items-center justify-center rounded-md font-bold text-ink active:bg-surface-muted"
            >
              +
            </button>
          </div>
          {/* Liquidity Heatmap In-Chart Bands */}
          {chartType === "liquidity_heatmap" && liquidityZones.length > 0 && (
            <svg
              width={chartWidth}
              height={mainHeight}
              className="pointer-events-none absolute left-0 top-0 z-[4] block"
            >
              {liquidityZones.map((z, i) => {
                const pTop = mainSeriesRef.current?.priceToCoordinate(z.priceHigh);
                const pBot = mainSeriesRef.current?.priceToCoordinate(z.priceLow);
                if (pTop == null || pBot == null) return null;
                const y = Math.min(Number(pTop), Number(pBot));
                const h = Math.max(3, Math.abs(Number(pBot) - Number(pTop)));
                const alpha = Math.min(0.42, 0.08 + z.intensity * 0.34);
                const fill =
                  z.side === "sell"
                    ? `rgba(245, 158, 11, ${alpha.toFixed(2)})`
                    : `rgba(6, 182, 212, ${alpha.toFixed(2)})`;
                return (
                  <rect
                    key={i}
                    x={0}
                    y={y}
                    width={Math.max(0, chartWidth - 68)}
                    height={h}
                    fill={fill}
                  />
                );
              })}
              <text
                x={10}
                y={mainHeight - 10}
                fontSize={10}
                fontWeight={700}
                fill="#f59e0b"
              >
                LIQUIDITY HEATMAP (DERIVED FROM OHLCV VOLUME CLUSTERS)
              </text>
            </svg>
          )}

          {/* Point & Figure X / O Column Overlay */}
          {chartType === "point_figure" && pnfOverlayCols.length > 0 && (
            <svg
              width={chartWidth}
              height={mainHeight}
              className="pointer-events-none absolute left-0 top-0 z-[5] block"
            >
              {pnfOverlayCols.slice(-45).map((col, idx) => {
                const pxTop = converter.toPixel({ time: col.time, price: col.high });
                const pxBot = converter.toPixel({ time: col.time, price: col.low });
                if (!pxTop || !pxBot) return null;
                const stepY =
                  Math.abs(pxBot.y - pxTop.y) / Math.max(1, col.boxes);
                if (stepY < 7) return null;
                const count = Math.min(18, col.boxes);
                return Array.from({ length: count }).map((_, bIdx) => {
                  const cy = Math.min(pxTop.y, pxBot.y) + stepY * (bIdx + 0.5);
                  return (
                    <text
                      key={`${idx}-${bIdx}`}
                      x={pxTop.x}
                      y={cy + 3.5}
                      textAnchor="middle"
                      fontSize={Math.min(12, Math.max(8, stepY * 0.85))}
                      fontWeight={800}
                      fill={col.isX ? "#10b981" : "#f43f5e"}
                    >
                      {col.isX ? "X" : "O"}
                    </text>
                  );
                });
              })}
            </svg>
          )}

          {/* Footprint Buy/Sell Delta Badges Overlay */}
          {chartType === "footprint" && candles.length > 0 && (
            <svg
              width={chartWidth}
              height={mainHeight}
              className="pointer-events-none absolute left-0 top-0 z-[6] block"
            >
              {candles.slice(-26).map((c) => {
                const pxHigh = converter.toPixel({ time: c.time, price: c.high });
                const pxLow = converter.toPixel({ time: c.time, price: c.low });
                if (!pxHigh || !pxLow) return null;
                if (pxHigh.x < 16 || pxHigh.x > chartWidth - 84) return null;
                const rng = Math.max(1e-9, c.high - c.low);
                const buyFrac = Math.min(0.95, Math.max(0.05, (c.close - c.low) / rng));
                const vol = Math.max(1, c.volume || 1);
                const delta = Math.round(vol * (buyFrac - (1 - buyFrac)));
                const isPos = delta >= 0;
                const label = `${isPos ? "+" : ""}${Math.abs(delta) >= 1000 ? `${(delta / 1000).toFixed(1)}K` : delta}`;
                return (
                  <g key={c.time}>
                    <rect
                      x={pxHigh.x - 18}
                      y={isPos ? pxLow.y + 4 : Math.max(4, pxHigh.y - 18)}
                      width={36}
                      height={14}
                      rx={3}
                      fill={isPos ? "rgba(16,185,129,0.22)" : "rgba(239,68,68,0.22)"}
                      stroke={isPos ? "#10b981" : "#ef4444"}
                      strokeWidth={0.7}
                    />
                    <text
                      x={pxHigh.x}
                      y={isPos ? pxLow.y + 14 : Math.max(14, pxHigh.y - 8)}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={700}
                      fill={isPos ? "#34d399" : "#f87171"}
                    >
                      {label}
                    </text>
                  </g>
                );
              })}
              <text
                x={10}
                y={mainHeight - 10}
                fontSize={10}
                fontWeight={700}
                fill="#94a3b8"
              >
                FOOTPRINT DELTA (MODELED FROM OHLCV BUY/SELL PRESSURE)
              </text>
            </svg>
          )}

          {/* Market Profile (TPO) Histogram Overlay */}
          {tpoProfile && tpoProfile.maxCount > 0 && (
            <svg
              width={chartWidth}
              height={mainHeight}
              className="pointer-events-none absolute left-0 top-0 z-[5] block"
            >
              {tpoProfile.buckets.map((b, i) => {
                const pTop = mainSeriesRef.current?.priceToCoordinate(b.priceHigh);
                const pBot = mainSeriesRef.current?.priceToCoordinate(b.priceLow);
                if (pTop == null || pBot == null) return null;
                const y = Math.min(Number(pTop), Number(pBot));
                const h = Math.max(2, Math.abs(Number(pBot) - Number(pTop)) - 1);
                const maxBarW = Math.min(140, chartWidth * 0.2);
                const totalW = (b.count / tpoProfile.maxCount) * maxBarW;
                const rightEdge = Math.max(80, chartWidth - 72);
                const fill = b.isPoc
                  ? "rgba(245, 166, 35, 0.7)"
                  : b.inValueArea
                    ? "rgba(56, 189, 248, 0.38)"
                    : "rgba(148, 163, 184, 0.22)";
                return (
                  <rect
                    key={i}
                    x={rightEdge - totalW}
                    y={y}
                    width={totalW}
                    height={h}
                    rx={1.5}
                    fill={fill}
                  />
                );
              })}
              {tpoProfile.pocPrice !== null && (() => {
                const pocY = mainSeriesRef.current?.priceToCoordinate(tpoProfile.pocPrice);
                if (pocY == null) return null;
                return (
                  <g>
                    <line
                      x1={0}
                      y1={Number(pocY)}
                      x2={Math.max(0, chartWidth - 72)}
                      y2={Number(pocY)}
                      stroke="#f5a623"
                      strokeWidth={1.3}
                      strokeDasharray="4 3"
                    />
                    <text
                      x={10}
                      y={Number(pocY) - 4}
                      fontSize={9.5}
                      fontWeight={700}
                      fill="#f5a623"
                    >
                      TPO POC {tpoProfile.pocPrice.toFixed(tpoProfile.pocPrice < 1 ? 4 : 2)}
                    </text>
                  </g>
                );
              })()}
            </svg>
          )}

          {/* Depth of Market (DOM) Ladder Card */}
          {chartType === "dom" && domLadder && (
            <div className="absolute right-[72px] top-12 z-[15] w-48 rounded-xl border border-subtle bg-surface/95 p-2 text-[10px] shadow-2xl backdrop-blur-sm">
              <div className="mb-1 flex items-center justify-between border-b border-subtle pb-1">
                <span className="font-bold uppercase tracking-wider text-ink">
                  DOM Ladder
                </span>
                <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold text-amber-400">
                  Modeled
                </span>
              </div>
              <div className="grid grid-cols-2 px-1 text-[9px] font-semibold uppercase text-ink-muted">
                <span>Price</span>
                <span className="text-right">Size</span>
              </div>
              <div className="mt-0.5 space-y-px font-mono">
                {domLadder.asks.slice(-7).map((lvl, idx) => (
                  <div
                    key={`a-${idx}`}
                    className="relative flex items-center justify-between overflow-hidden rounded px-1 py-0.5"
                  >
                    <div
                      className="absolute inset-y-0 right-0 bg-rose-500/18"
                      style={{ width: `${(lvl.total / domLadder.maxTotal) * 100}%` }}
                    />
                    <span className="relative text-rose-400">
                      {lvl.price.toFixed(lvl.price < 1 ? 4 : 2)}
                    </span>
                    <span className="relative text-ink-secondary">
                      {lvl.size >= 1000
                        ? `${(lvl.size / 1000).toFixed(1)}K`
                        : lvl.size.toFixed(1)}
                    </span>
                  </div>
                ))}
                <div className="my-1 flex items-center justify-between rounded border border-subtle/80 bg-surface-muted/80 px-1.5 py-0.5 font-bold text-ink">
                  <span>{domLadder.mid.toFixed(domLadder.mid < 1 ? 4 : 2)}</span>
                  <span className="text-[9px] font-normal text-ink-muted">
                    Sprd {domLadder.spread.toFixed(domLadder.mid < 1 ? 4 : 2)}
                  </span>
                </div>
                {domLadder.bids.slice(0, 7).map((lvl, idx) => (
                  <div
                    key={`b-${idx}`}
                    className="relative flex items-center justify-between overflow-hidden rounded px-1 py-0.5"
                  >
                    <div
                      className="absolute inset-y-0 right-0 bg-emerald-500/18"
                      style={{ width: `${(lvl.total / domLadder.maxTotal) * 100}%` }}
                    />
                    <span className="relative text-emerald-400">
                      {lvl.price.toFixed(lvl.price < 1 ? 4 : 2)}
                    </span>
                    <span className="relative text-ink-secondary">
                      {lvl.size >= 1000
                        ? `${(lvl.size / 1000).toFixed(1)}K`
                        : lvl.size.toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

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
            defaultStyle={resolveDrawingStyle(
              activeTool,
              defaultDrawingStyle,
              perToolStyles
            )}
            candles={candles}
            magnetMode={magnetMode}
            converter={converter}
            width={chartWidth}
            height={mainHeight}
            renderTick={renderTick}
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
          onReset={() => onMainHeightChange(560)}
        />
      </div>

      {/* Multiple Simultaneous Resizable Oscillator Sub-Panes (TradingView Pro!) */}
      {activeOscillators.map((oscId) => (
        <OscillatorSubPane
          key={oscId}
          oscId={oscId}
          candles={candles}
          settings={indicatorSettings}
          height={subHeights[oscId] ?? 115}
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
});
