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
  type Logical,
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
  NewsArticleDto,
  SmcFvgDto,
  SmcOrderBlockDto,
} from "../../../lib/api";
import { PriceScaleGearMenu } from "../../../features/chart-dock/components/PriceScaleGearMenu";
import type { SettingsSection } from "../../../components/Chart/ChartSettingsModal";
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
  type ChartLineStyleKey,
  type ChartType,
  type DrawingStyle,
  type DrawingTool,
  type IndicatorSettings,
  type PerToolDrawingStyles,
  type PriceScaleModeKey,
} from "../../../components/Chart/chartConstants";
import {
  hasExplicitAlpha,
  withColorOpacity,
} from "../../../components/Chart/chartColorUtils";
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
  formatCountdown,
  formatLocalCrosshairTime,
  formatLocalTickMark,
  formatNum,
  formatVol,
  getTimezoneOffsetLabel,
  computePriceFormat,
  timeframeToSeconds,
  toHeikinAshi,
  toLineBreak,
  toLwPriceScaleMode,
  toRenko,
  type CompareSeriesData,
} from "./chartTransforms";
import { OscillatorSubPane, ResizeHandle } from "./OscillatorSubPane";

function toLwLineStyle(style?: ChartLineStyleKey): LineStyle {
  if (style === "solid") return LineStyle.Solid;
  if (style === "dotted") return LineStyle.Dotted;
  return LineStyle.Dashed;
}

function lineStyleDashArray(style?: ChartLineStyleKey): string | undefined {
  if (style === "solid") return undefined;
  if (style === "dotted") return "2 3";
  return "5 4";
}

export interface ChartAlertMarker {
  id: string;
  target_price: number;
  condition: string;
  is_active: boolean;
  note?: string | null;
}

export interface ChartPredictionMarker {
  id: string;
  created_at: string;
  direction: string;
  confidence?: number;
}

export type { CompareSeriesData };

interface TradingChartProps {
  symbol: string;
  symbolName?: string;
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
  symbolAlerts?: ChartAlertMarker[];
  symbolPredictions?: ChartPredictionMarker[];
  symbolNews?: NewsArticleDto[];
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
  onQuickCreateAlert?: (price: number) => void;
  onToggleScaleMode?: (mode: PriceScaleModeKey) => void;
  onToggleAutoScale?: () => void;
  onResetView?: () => void;
  onChangeAppearance?: (next: ChartAppearance) => void;
  onOpenSettingsTab?: (tab: SettingsSection) => void;
  onContextMenuPrice?: (info: { x: number; y: number; price: number | null }) => void;
  onRegisterScreenshot?: (
    fn: (() => Promise<string | null> | string | null) | null
  ) => void;
  onVisibleRangeChange?: (range: { from: number; to: number } | null) => void;
  replayMode?: "off" | "selecting" | "active";
  onSelectReplayBar?: (barIndex: number) => void;
  onCancelReplaySelect?: () => void;
}


export const TradingChart = memo(function TradingChart({
  symbol,
  symbolName,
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
  symbolAlerts,
  symbolPredictions,
  symbolNews,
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
  onQuickCreateAlert,
  onToggleScaleMode,
  onToggleAutoScale,
  onResetView,
  onChangeAppearance,
  onOpenSettingsTab,
  onContextMenuPrice,
  onRegisterScreenshot,
  onVisibleRangeChange,
  replayMode = "off",
  onSelectReplayBar,
  onCancelReplaySelect,
}: TradingChartProps) {
  const { theme } = useTheme();
  const isDark = theme === "dark";

  const mainContainerRef = useRef<HTMLDivElement | null>(null);
  const mainChartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const overlaySeriesRef = useRef<Array<ISeriesApi<SeriesType>>>([]);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const extraPriceLinesRef = useRef<IPriceLine[]>([]);
  const predictionLinesRef = useRef<IPriceLine[]>([]);
  const predictionBoundsSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const candleMapRef = useRef<Map<number, OhlcvCandle>>(new Map());

  const [chartWidth, setChartWidth] = useState(800);
  const [renderTick, setRenderTick] = useState(0);
  const [hoverPriceInfo, setHoverPriceInfo] = useState<{
    y: number;
    price: number;
  } | null>(null);
  const [activeNewsMarker, setActiveNewsMarker] = useState<NewsArticleDto | null>(null);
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
  const replayModeRef = useRef(replayMode);
  replayModeRef.current = replayMode;
  const prevReplayModeRef = useRef(replayMode);
  const pendingReplayRangeRef = useRef<{ from: number; to: number } | null>(null);
  const replayRangeRafRef = useRef<number>(0);
  const mainSeriesSigRef = useRef<string>("");
  const prevMarginRightRef = useRef<number | null>(null);
  const lastAppliedJumpRef = useRef<number | null>(null);
  const [replayHoverX, setReplayHoverX] = useState<number | null>(null);
  const [replayHoverIdx, setReplayHoverIdx] = useState<number | null>(null);

  useEffect(() => {
    if (replayMode !== "selecting") {
      setReplayHoverX(null);
      setReplayHoverIdx(null);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onCancelReplaySelect?.();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [replayMode, onCancelReplaySelect]);

  useEffect(() => {
    if (replayMode !== "off") {
      prevReplayModeRef.current = replayMode;
    }
    mainChartRef.current?.applyOptions({
      timeScale: {
        shiftVisibleRangeOnNewBar: replayMode === "off",
      },
    });
  }, [replayMode]);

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

    onRegisterScreenshot?.(async () => {
      try {
        const baseCanvas = chart.takeScreenshot();
        const outCanvas = document.createElement("canvas");
        outCanvas.width = baseCanvas.width;
        outCanvas.height = baseCanvas.height;
        const ctx = outCanvas.getContext("2d");
        if (!ctx) return baseCanvas.toDataURL("image/png");
        ctx.drawImage(baseCanvas, 0, 0);

        const wrapper = container.parentElement;
        if (!wrapper) return outCanvas.toDataURL("image/png");

        const baseRect = container.getBoundingClientRect();
        const scaleX = baseCanvas.width / Math.max(1, baseRect.width);
        const scaleY = baseCanvas.height / Math.max(1, baseRect.height);

        const serializer = new XMLSerializer();
        const svgs = Array.from(wrapper.querySelectorAll("svg"));

        for (const svg of svgs) {
          // Skip icon/toolbar SVGs and buttons
          if (svg.closest("button")) continue;
          const rect = svg.getBoundingClientRect();
          if (rect.width < 80 || rect.height < 80) continue;

          try {
            const clone = svg.cloneNode(true) as SVGSVGElement;
            clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
            clone.setAttribute("width", String(rect.width));
            clone.setAttribute("height", String(rect.height));

            const computed = window.getComputedStyle(svg);
            if (computed.fontFamily) {
              clone.style.fontFamily = computed.fontFamily;
            }
            if (computed.color) {
              clone.style.color = computed.color;
            }

            const svgMarkup = serializer.serializeToString(clone);
            const blob = new Blob([svgMarkup], {
              type: "image/svg+xml;charset=utf-8",
            });
            const url = URL.createObjectURL(blob);
            try {
              const img = await new Promise<HTMLImageElement>(
                (resolve, reject) => {
                  const el = new Image();
                  el.onload = () => resolve(el);
                  el.onerror = (err) => reject(err);
                  el.src = url;
                }
              );
              const dx = (rect.left - baseRect.left) * scaleX;
              const dy = (rect.top - baseRect.top) * scaleY;
              const dw = rect.width * scaleX;
              const dh = rect.height * scaleY;
              ctx.drawImage(img, dx, dy, dw, dh);
            } finally {
              URL.revokeObjectURL(url);
            }
          } catch {
            // Skip any individual overlay that fails to serialize/render
          }
        }

        return outCanvas.toDataURL("image/png");
      } catch {
        try {
          return chart.takeScreenshot().toDataURL("image/png");
        } catch {
          return null;
        }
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
      if (replayRangeRafRef.current) {
        cancelAnimationFrame(replayRangeRafRef.current);
        replayRangeRafRef.current = 0;
      }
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
      mainSeriesSigRef.current = "";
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
    const vertVisible = appearance.showVertGrid ?? appearance.showGrid;
    const horzVisible = appearance.showHorzGrid ?? appearance.showGrid;
    const background =
      appearance.backgroundType === "gradient"
        ? {
            type: ColorType.VerticalGradient as const,
            topColor: appearance.backgroundColor || chartColors.bg,
            bottomColor: appearance.backgroundColor2 || chartColors.bg,
          }
        : appearance.backgroundType === "solid"
          ? {
              type: ColorType.Solid as const,
              color: appearance.backgroundColor || chartColors.bg,
            }
          : {
              type: ColorType.Solid as const,
              color: chartColors.bg,
            };
    const chStyle = toLwLineStyle(appearance.crosshairStyle);
    const chColor = appearance.crosshairColor || undefined;
    const scaleBorder = appearance.scaleLinesColor || chartColors.border;
    const nextRightOffset = Math.max(
      0,
      Math.min(50, appearance.marginRight ?? 6)
    );
    const marginRightChanged = prevMarginRightRef.current !== nextRightOffset;
    prevMarginRightRef.current = nextRightOffset;

    mainChartRef.current?.applyOptions({
      layout: {
        background,
        textColor: appearance.scaleTextColor || chartColors.text,
        fontSize: appearance.scaleFontSize || 12,
      },
      grid: {
        vertLines: {
          color: vertVisible
            ? appearance.vertGridColor || chartColors.grid
            : "transparent",
          style: toLwLineStyle(appearance.vertGridStyle),
        },
        horzLines: {
          color: horzVisible
            ? appearance.horzGridColor || chartColors.grid
            : "transparent",
          style: toLwLineStyle(appearance.horzGridStyle),
        },
      },
      crosshair: {
        mode: appearance.crosshairMagnet
          ? CrosshairMode.Magnet
          : CrosshairMode.Normal,
        vertLine: {
          style: chStyle,
          ...(chColor ? { color: chColor } : {}),
        },
        horzLine: {
          style: chStyle,
          ...(chColor ? { color: chColor } : {}),
        },
      },
      rightPriceScale: {
        visible: appearance.priceScalePosition === "right",
        borderColor: scaleBorder,
        alignLabels: appearance.noOverlappingLabels,
        scaleMargins: {
          top: Math.max(0, Math.min(0.4, (appearance.marginTop ?? 10) / 100)),
          bottom: Math.max(
            0,
            Math.min(0.4, (appearance.marginBottom ?? 8) / 100)
          ),
        },
      },
      leftPriceScale: {
        visible:
          appearance.priceScalePosition === "left" || Boolean(compareData),
        borderColor: scaleBorder,
        alignLabels: appearance.noOverlappingLabels,
        scaleMargins: {
          top: Math.max(0, Math.min(0.4, (appearance.marginTop ?? 10) / 100)),
          bottom: Math.max(
            0,
            Math.min(0.4, (appearance.marginBottom ?? 8) / 100)
          ),
        },
      },
      localization: {
        timeFormatter: (time: Parameters<typeof formatLocalCrosshairTime>[0]) =>
          formatLocalCrosshairTime(time, appearance.timezone),
      },
      timeScale: {
        borderColor: scaleBorder,
        ...(marginRightChanged && replayModeRef.current === "off"
          ? { rightOffset: nextRightOffset }
          : {}),
        tickMarkFormatter: (
          time: Parameters<typeof formatLocalTickMark>[0],
          tickMarkType: Parameters<typeof formatLocalTickMark>[1],
          locale: string
        ) =>
          formatLocalTickMark(time, tickMarkType, locale, appearance.timezone),
      },
    });
  }, [chartColors, appearance, compareData]);

  // Apply price scale mode (Normal / Log / % / Indexed100), Auto-Scale & Invert Scale
  useEffect(() => {
    const scaleId = appearance.priceScalePosition;
    mainChartRef.current?.priceScale(scaleId).applyOptions({
      mode: toLwPriceScaleMode(scaleMode),
      autoScale,
      invertScale: Boolean(appearance.invertScale),
    });
  }, [scaleMode, autoScale, appearance.priceScalePosition, appearance.invertScale]);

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
    if (!jumpToTime) {
      lastAppliedJumpRef.current = null;
      return;
    }
    if (
      lastAppliedJumpRef.current === jumpToTime ||
      !mainChartRef.current ||
      candles.length === 0
    ) {
      return;
    }
    const idx = candles.findIndex((c) => c.time >= jumpToTime);
    if (idx >= 0) {
      lastAppliedJumpRef.current = jumpToTime;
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
    const dynamicPriceFormat = computePriceFormat(refPrice, appearance.precision);
    const symLastValueVisible =
      appearance.symbolLineMode === "value_line" ||
      appearance.symbolLineMode === "value";
    const symPriceLineVisible =
      appearance.symbolLineMode === "value_line" ||
      appearance.symbolLineMode === "line";
    const symPriceLineColor = appearance.symbolLineColor || undefined;
    const symPriceLineStyle = toLwLineStyle(appearance.symbolLineStyle);
    const baseSeriesLineOpts = {
      lastValueVisible: symLastValueVisible,
      priceLineVisible: symPriceLineVisible,
      priceLineStyle: symPriceLineStyle,
      ...(symPriceLineColor ? { priceLineColor: symPriceLineColor } : {}),
    };

    const upBody = appearance.showBody ? appearance.upColor : "transparent";
    const downBody = appearance.showBody ? appearance.downColor : "transparent";
    const borderUp = appearance.borderUpColor || appearance.upColor;
    const borderDown = appearance.borderDownColor || appearance.downColor;
    const wickUp = appearance.wickUpColor || appearance.upColor;
    const wickDown = appearance.wickDownColor || appearance.downColor;

    const seriesSig = [
      chartType,
      priceScaleId,
      appearance.upColor,
      appearance.downColor,
      appearance.showBody ? "1" : "0",
      appearance.showBorders ? "1" : "0",
      borderUp,
      borderDown,
      appearance.showWick ? "1" : "0",
      wickUp,
      wickDown,
      appearance.precision,
      appearance.symbolLineMode,
      symPriceLineColor ?? "",
      appearance.symbolLineStyle,
    ].join("|");

    const canReuseMainSeries =
      Boolean(mainSeriesRef.current) &&
      isSameScope &&
      mainSeriesSigRef.current === seriesSig &&
      chartType !== "baseline" &&
      displayCandles.length > 0;

    let mainSeries: ISeriesApi<SeriesType>;
    if (canReuseMainSeries) {
      mainSeries = mainSeriesRef.current!;
      for (const line of priceLinesRef.current) {
        try {
          mainSeries.removePriceLine(line);
        } catch {
          // ignore
        }
      }
      priceLinesRef.current = [];
    } else {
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

      if (chartType === "bars" || chartType === "high_low") {
      mainSeries = chart.addSeries(BarSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        upColor: appearance.upColor,
        downColor: appearance.downColor,
        openVisible: chartType !== "high_low",
        thinBars: chartType === "high_low",
        ...baseSeriesLineOpts,
      });
    } else if (chartType === "line") {
      mainSeries = chart.addSeries(LineSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        color: symPriceLineColor || "#f5a623",
        lineWidth: 2,
        ...baseSeriesLineOpts,
      });
    } else if (chartType === "area") {
      mainSeries = chart.addSeries(AreaSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        lineColor: symPriceLineColor || "#f5a623",
        topColor: "rgba(245, 166, 35, 0.32)",
        bottomColor: "rgba(245, 166, 35, 0.02)",
        lineWidth: 2,
        ...baseSeriesLineOpts,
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
        ...baseSeriesLineOpts,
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
            : downBody,
        borderVisible: appearance.showBorders,
        borderUpColor: borderUp,
        borderDownColor: borderDown,
        wickVisible: chartType !== "point_figure" && appearance.showWick,
        wickUpColor: chartType === "point_figure" ? "transparent" : wickUp,
        wickDownColor: chartType === "point_figure" ? "transparent" : wickDown,
        ...baseSeriesLineOpts,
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
        ...baseSeriesLineOpts,
      });
    } else {
      mainSeries = chart.addSeries(CandlestickSeries, {
        priceScaleId,
        priceFormat: dynamicPriceFormat,
        upColor: upBody,
        downColor: downBody,
        borderVisible: appearance.showBorders,
        borderUpColor: borderUp,
        borderDownColor: borderDown,
        wickVisible: appearance.showWick,
        wickUpColor: wickUp,
        wickDownColor: wickDown,
        ...baseSeriesLineOpts,
      });
    }
    mainSeriesSigRef.current = seriesSig;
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
    } else if (appearance.colorBarsByPrevClose && chartType !== "kagi" && chartType !== "point_figure") {
      mainSeries.setData(
        displayCandles.map((c, idx) => {
          const prevClose = idx > 0 ? displayCandles[idx - 1].close : c.open;
          const isUp = c.close >= prevClose;
          return {
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
            color:
              chartType === "hollow" && isUp
                ? "transparent"
                : isUp
                  ? upBody
                  : downBody,
            borderColor: isUp ? borderUp : borderDown,
            wickColor: isUp ? wickUp : wickDown,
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
        lastValueVisible: scaleId !== "left" && appearance.showIndicatorScaleValues,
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
              ? withColorOpacity(
                  indicatorSettings.volumeUpColor ??
                    DEFAULT_INDICATOR_SETTINGS.volumeUpColor,
                  0.28
                )
              : withColorOpacity(
                  indicatorSettings.volumeDownColor ??
                    DEFAULT_INDICATOR_SETTINGS.volumeDownColor,
                  0.28
                ),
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
      // Preserve current zoom scale & visible time period when switching chart types/overlays or using Replay
      try {
        const isReplayTransition =
          replayModeRef.current !== "off" || prevReplayModeRef.current !== "off";
        const replayTargetRange = isReplayTransition
          ? (pendingReplayRangeRef.current ?? savedLogicalRange)
          : null;
        pendingReplayRangeRef.current = null;

        if (replayTargetRange) {
          const savedSpan = Math.max(8, replayTargetRange.to - replayTargetRange.from);
          const lastIdx = displayCandles.length - 1;
          const isAdvancing = displayCandles.length > prevCount;
          let finalRange: { from: number; to: number };
          if (
            replayModeRef.current === "selecting" ||
            replayModeRef.current === "off"
          ) {
            // Clicking "Select bar" or exiting Replay restores full history: stay at exact current position & zoom
            finalRange = { from: replayTargetRange.from, to: replayTargetRange.to };
          } else if (lastIdx < replayTargetRange.from || lastIdx > replayTargetRange.to + 5) {
            // Jumped outside the visible window (First Bar / Jump to Date / Random Bar): center cut bar with exact zoom span
            const nextTo = lastIdx + savedSpan * 0.5;
            finalRange = { from: nextTo - savedSpan, to: nextTo };
          } else if (isAdvancing && lastIdx > replayTargetRange.to - 2) {
            // Continuous playback/stepping reached the right edge: pan gently so the new bar stays visible
            const shift = lastIdx + 4 - replayTargetRange.to;
            finalRange = {
              from: replayTargetRange.from + shift,
              to: replayTargetRange.to + shift,
            };
          } else {
            // Cut bar / playing bar is within the user's chosen viewport: keep exact horizontal position and zoom
            finalRange = { from: replayTargetRange.from, to: replayTargetRange.to };
          }
          if (replayRangeRafRef.current) {
            cancelAnimationFrame(replayRangeRafRef.current);
            replayRangeRafRef.current = 0;
          }
          chart.timeScale().setVisibleLogicalRange(finalRange);
          replayRangeRafRef.current = requestAnimationFrame(() => {
            replayRangeRafRef.current = 0;
            try {
              chart.timeScale().setVisibleLogicalRange(finalRange);
            } catch {
              // ignore if chart unmounted
            }
          });
        } else if (savedLogicalRange && displayCandles.length === prevCount) {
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
    prevReplayModeRef.current = replayModeRef.current;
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
    appearance.showBody,
    appearance.showBorders,
    appearance.borderUpColor,
    appearance.borderDownColor,
    appearance.showWick,
    appearance.wickUpColor,
    appearance.wickDownColor,
    appearance.colorBarsByPrevClose,
    appearance.precision,
    appearance.symbolLineMode,
    appearance.symbolLineColor,
    appearance.symbolLineStyle,
    appearance.showIndicatorScaleValues,
    appearance.priceScalePosition,
    compareData,
  ]);

  // Dynamic optional price lines: Previous Day Close, Visible High/Low, Bid/Ask, Alert Lines
  useEffect(() => {
    const series = mainSeriesRef.current;
    if (!series) return;

    for (const line of extraPriceLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // ignore detached
      }
    }
    extraPriceLinesRef.current = [];

    if (candles.length === 0) return;
    const latest = candles[candles.length - 1];

    // Previous day close
    if (appearance.prevDayCloseMode !== "hidden") {
      const latestDay = Math.floor(latest.time / 86400);
      let prevClose: number | null = null;
      for (let i = candles.length - 1; i >= 0; i--) {
        if (Math.floor(candles[i].time / 86400) < latestDay) {
          prevClose = candles[i].close;
          break;
        }
      }
      if (prevClose === null && candles.length > 1) {
        prevClose = candles[candles.length - 2].close;
      }
      if (prevClose !== null && Number.isFinite(prevClose)) {
        extraPriceLinesRef.current.push(
          series.createPriceLine({
            price: prevClose,
            color: appearance.prevDayCloseColor || "#64748b",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: appearance.prevDayCloseMode === "value_line",
            title: "Prev Close",
          })
        );
      }
    }

    // High and low across loaded recent candles
    if (appearance.highLowMode !== "hidden") {
      const slice = candles.slice(-200);
      let hi = -Infinity;
      let lo = Infinity;
      for (const c of slice) {
        if (c.high > hi) hi = c.high;
        if (c.low < lo) lo = c.low;
      }
      if (Number.isFinite(hi)) {
        extraPriceLinesRef.current.push(
          series.createPriceLine({
            price: hi,
            color: appearance.highLineColor || "#10b981",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: appearance.highLowMode === "value_line",
            title: "High",
          })
        );
      }
      if (Number.isFinite(lo)) {
        extraPriceLinesRef.current.push(
          series.createPriceLine({
            price: lo,
            color: appearance.lowLineColor || "#ef4444",
            lineWidth: 1,
            lineStyle: LineStyle.Dotted,
            axisLabelVisible: appearance.highLowMode === "value_line",
            title: "Low",
          })
        );
      }
    }

    // Indicative Bid / Ask lines around latest price (0.01% half-spread)
    if (appearance.bidAskMode !== "hidden") {
      const ref = latestTick?.close ?? latest.close;
      const halfSpread = ref * 0.0001;
      extraPriceLinesRef.current.push(
        series.createPriceLine({
          price: ref + halfSpread,
          color: appearance.askColor || "#ef4444",
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          axisLabelVisible: appearance.bidAskMode === "value_line",
          title: "Ask",
        }),
        series.createPriceLine({
          price: Math.max(0.00000001, ref - halfSpread),
          color: appearance.bidColor || "#3b82f6",
          lineWidth: 1,
          lineStyle: LineStyle.SparseDotted,
          axisLabelVisible: appearance.bidAskMode === "value_line",
          title: "Bid",
        })
      );
    }

    // User Alert Lines
    if (appearance.showAlertLines && symbolAlerts && symbolAlerts.length > 0) {
      const filtered = appearance.onlyActiveAlerts
        ? symbolAlerts.filter((a) => a.is_active)
        : symbolAlerts;
      for (const al of filtered.slice(0, 20)) {
        if (!Number.isFinite(al.target_price)) continue;
        extraPriceLinesRef.current.push(
          series.createPriceLine({
            price: al.target_price,
            color: appearance.alertLineColor || "#f59e0b",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: `Alert ${
              al.condition.includes("above")
                ? "↑"
                : al.condition.includes("below")
                  ? "↓"
                  : "●"
            }`,
          })
        );
      }
    }
  }, [
    candles,
    latestTick?.close,
    symbolAlerts,
    appearance.prevDayCloseMode,
    appearance.prevDayCloseColor,
    appearance.highLowMode,
    appearance.highLineColor,
    appearance.lowLineColor,
    appearance.bidAskMode,
    appearance.bidColor,
    appearance.askColor,
    appearance.showAlertLines,
    appearance.onlyActiveAlerts,
    appearance.alertLineColor,
    chartType,
    symbol,
    timeframe,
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
      replayModeRef.current === "off" &&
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

  // Apply live WebSocket candle ticks directly (preserving real OHLC/volume on existing bars)
  useEffect(() => {
    if (!latestTick || !mainSeriesRef.current) return;
    const existing = candleMapRef.current.get(latestTick.time);
    const isNewCandleBar = !existing;
    const lastKnownTime =
      candlesRef.current.length > 0
        ? candlesRef.current[candlesRef.current.length - 1].time
        : 0;
    // Ignore stale out-of-order ticks older than the latest candle bar
    if (isNewCandleBar && lastKnownTime > 0 && latestTick.time < lastKnownTime) {
      return;
    }

    const mergedBar: OhlcvCandle = existing
      ? {
          time: latestTick.time,
          open: existing.open,
          high: Math.max(existing.high, latestTick.high, latestTick.close),
          low: Math.min(existing.low, latestTick.low, latestTick.close),
          close: latestTick.close,
          volume: Math.max(existing.volume, latestTick.volume),
        }
      : {
          time: latestTick.time,
          open: latestTick.open,
          high: latestTick.high,
          low: latestTick.low,
          close: latestTick.close,
          volume: latestTick.volume,
        };
    candleMapRef.current.set(latestTick.time, mergedBar);

    if (
      chartType === "line" ||
      chartType === "area" ||
      chartType === "baseline"
    ) {
      mainSeriesRef.current.update({
        time: mergedBar.time as UTCTimestamp,
        value: mergedBar.close,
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
        time: mergedBar.time as UTCTimestamp,
        open: mergedBar.open,
        high: mergedBar.high,
        low: mergedBar.low,
        close: mergedBar.close,
      });
    }

    if (volumeSeriesRef.current) {
      volumeSeriesRef.current.update({
        time: mergedBar.time as UTCTimestamp,
        value: mergedBar.volume,
        color:
          mergedBar.close >= mergedBar.open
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

  const lastDayChangePct = useMemo(() => {
    if (candles.length < 2) return null;
    const latest = candles[candles.length - 1];
    const latestDay = Math.floor(latest.time / 86400);
    let prevClose: number | null = null;
    for (let i = candles.length - 1; i >= 0; i--) {
      if (Math.floor(candles[i].time / 86400) < latestDay) {
        prevClose = candles[i].close;
        break;
      }
    }
    if (!prevClose || prevClose <= 0) return null;
    return ((latest.close - prevClose) / prevClose) * 100;
  }, [candles]);

  const sessionBreakTimes = useMemo(() => {
    if (!appearance.showSessionBreaks || candles.length < 2) return [];
    const tfSec = timeframeToSeconds(timeframe);
    if (tfSec >= 86400) return [];
    const out: number[] = [];
    let prevDay = Math.floor(candles[0].time / 86400);
    for (let i = 1; i < candles.length; i++) {
      const day = Math.floor(candles[i].time / 86400);
      if (day > prevDay) {
        out.push(candles[i].time);
        prevDay = day;
      }
    }
    return out;
  }, [appearance.showSessionBreaks, candles, timeframe]);

  const tzOffsetLabel = useMemo(
    () => getTimezoneOffsetLabel(appearance.timezone),
    [appearance.timezone]
  );

  const statusTitleText = useMemo(() => {
    if (appearance.statusTitleMode === "name" && symbolName) return symbolName;
    if (appearance.statusTitleMode === "description") {
      return symbolName
        ? `${symbolName} (${symbol})`
        : `${symbol} · ${market.toUpperCase()}`;
    }
    return symbol;
  }, [appearance.statusTitleMode, symbolName, symbol, market]);

  const statusBgStyle = appearance.statusShowBackground
    ? {
        backgroundColor: isDark
          ? `rgba(15, 22, 35, ${(appearance.statusBackgroundOpacity ?? 80) / 100})`
          : `rgba(255, 255, 255, ${(appearance.statusBackgroundOpacity ?? 80) / 100})`,
      }
    : undefined;

  const paneButtonsCls =
    appearance.paneButtonsVisibility === "hidden"
      ? "hidden"
      : appearance.paneButtonsVisibility === "always"
        ? "hidden sm:inline-flex"
        : "hidden sm:inline-flex sm:opacity-0 sm:transition-opacity sm:group-hover/chart:opacity-100";

  const navButtonsCls =
    appearance.navigationButtonsVisibility === "hidden"
      ? "hidden"
      : appearance.navigationButtonsVisibility === "always"
        ? "inline-flex"
        : "inline-flex sm:opacity-0 sm:transition-opacity sm:group-hover/chart:opacity-100";

  const scaleModeButtonsCls =
    appearance.scaleModesVisibility === "hidden"
      ? "hidden"
      : appearance.scaleModesVisibility === "always"
        ? "inline-flex"
        : "inline-flex sm:opacity-0 sm:transition-opacity sm:group-hover/chart:opacity-100";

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
        className="group/chart relative overflow-hidden rounded-xl border border-subtle bg-surface"
        style={
          appearance.paneSeparatorColor
            ? { borderColor: appearance.paneSeparatorColor }
            : undefined
        }
        onMouseDown={() => {
          if (!wheelZoomActive) setWheelZoomActive(true);
        }}
        onMouseLeave={() => {
          if (wheelZoomActive) setWheelZoomActive(false);
          setHoverPriceInfo(null);
        }}
        onMouseMove={(e) => {
          if (appearance.showPlusButton && onQuickCreateAlert) {
            const rect = e.currentTarget.getBoundingClientRect();
            const relY = e.clientY - rect.top;
            const series = mainSeriesRef.current;
            if (series && relY > 24 && relY < mainHeight - 24) {
              const p = series.coordinateToPrice(relY);
              if (p !== null && Number.isFinite(p)) {
                setHoverPriceInfo({ y: relY, price: Number(p) });
              }
            } else {
              setHoverPriceInfo(null);
            }
          }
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
          <div
            style={statusBgStyle}
            className={`flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-2.5 py-1 text-[11px] ${
              appearance.statusShowBackground ? "backdrop-blur-sm" : ""
            }`}
          >
            {appearance.statusShowLogo && (
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-brand/20 text-[9px] font-black text-brand-text">
                {symbol.slice(0, 1)}
              </span>
            )}
            {appearance.statusShowTitle && (
              <span className="font-bold text-ink">
                {statusTitleText} · {timeframe} ·{" "}
                <span className="uppercase text-brand-text">{market}</span>
              </span>
            )}
            {appearance.statusShowOpenMarket && (
              <span
                title="Live market feed active"
                className="h-2 w-2 rounded-full bg-emerald-500"
              />
            )}
            {appearance.showCountdown && countdownText && (
              <span
                title="Countdown to bar close"
                className="hidden rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline-block"
              >
                ⏱ {countdownText}
              </span>
            )}
            <span
              title={`Chart timezone (${appearance.timezone === "local" ? "browser local" : appearance.timezone})`}
              className="hidden rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline"
            >
              {tzOffsetLabel}
            </span>
            {legendCandle && (
              <div className="flex flex-wrap items-center gap-x-2.5 font-mono text-[11px]">
                {appearance.statusShowOhlc && (
                  <>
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
                  </>
                )}
                {appearance.statusShowBarChange && legendChange !== null && (
                  <span
                    className={
                      legendChange >= 0 ? "text-emerald-500" : "text-rose-500"
                    }
                  >
                    ({legendChange >= 0 ? "+" : ""}
                    {legendChange.toFixed(2)}%)
                  </span>
                )}
                {appearance.statusShowVolume && legendCandle.volume > 0 && (
                  <span className="hidden text-ink-muted sm:inline">
                    Vol{" "}
                    <span className="text-ink">
                      {formatVol(legendCandle.volume)}
                    </span>
                  </span>
                )}
                {appearance.statusShowLastDayChange && lastDayChangePct !== null && (
                  <span
                    title="Change vs previous day close"
                    className={`hidden sm:inline ${
                      lastDayChangePct >= 0 ? "text-emerald-500" : "text-rose-500"
                    }`}
                  >
                    Day {lastDayChangePct >= 0 ? "+" : ""}
                    {lastDayChangePct.toFixed(2)}%
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Active Overlays + Compare Symbol quick-edit chips */}
          {((appearance.statusShowIndicatorTitles && activeOverlays.length > 0) ||
            compareData) && (
            <div className="pointer-events-auto flex flex-wrap items-center gap-1">
              {appearance.statusShowIndicatorTitles &&
                activeOverlays.map((id) => {
                  const meta = OVERLAY_INDICATORS.find((o) => o.id === id);
                  if (!meta) return null;
                  const inputSuffix =
                    appearance.statusShowIndicatorInputs && id === "ema"
                      ? ` (${indicatorSettings.emaFast},${indicatorSettings.emaSlow})`
                      : appearance.statusShowIndicatorInputs && id === "sma"
                        ? ` (${indicatorSettings.smaPeriod})`
                        : appearance.statusShowIndicatorInputs && id === "bb"
                          ? ` (${indicatorSettings.bbPeriod},${indicatorSettings.bbMult})`
                          : "";
                  return (
                    <span
                      key={id}
                      className="inline-flex items-center gap-1 rounded bg-surface/85 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary backdrop-blur-sm"
                    >
                      <span>
                        {meta.short}
                        {inputSuffix}
                      </span>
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
        <div
          className={`absolute right-16 top-11 z-20 items-center gap-1 rounded-md border border-subtle/70 bg-surface/85 px-1.5 py-0.5 text-[10px] text-ink-muted backdrop-blur-sm ${paneButtonsCls}`}
        >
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

        {/* Quick Scale Modes (A / L / %) & Navigation Controls */}
        {(onToggleAutoScale || onToggleScaleMode || onResetView) && (
          <div className="pointer-events-none absolute bottom-10 right-16 z-20 hidden items-center gap-1 sm:flex">
            {onResetView && (
              <button
                type="button"
                onClick={onResetView}
                title="Reset chart view"
                className={`pointer-events-auto rounded border border-subtle/80 bg-surface/90 px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted hover:text-ink ${navButtonsCls}`}
              >
                ↺
              </button>
            )}
            {(onToggleAutoScale || onToggleScaleMode) && (
              <div
                className={`pointer-events-auto items-center gap-0.5 rounded border border-subtle/80 bg-surface/90 p-0.5 text-[10px] font-bold backdrop-blur-sm ${scaleModeButtonsCls}`}
              >
                {onToggleAutoScale && (
                  <button
                    type="button"
                    onClick={onToggleAutoScale}
                    title="Auto scale"
                    className={`rounded px-1.5 py-0.5 ${
                      autoScale
                        ? "bg-brand/20 text-brand-text"
                        : "text-ink-muted hover:text-ink"
                    }`}
                  >
                    A
                  </button>
                )}
                {onToggleScaleMode && (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleScaleMode(scaleMode === "log" ? "normal" : "log")
                      }
                      title="Logarithmic scale"
                      className={`rounded px-1.5 py-0.5 ${
                        scaleMode === "log"
                          ? "bg-brand/20 text-brand-text"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      L
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onToggleScaleMode(
                          scaleMode === "percent" ? "normal" : "percent"
                        )
                      }
                      title="Percentage scale"
                      className={`rounded px-1.5 py-0.5 ${
                        scaleMode === "percent"
                          ? "bg-brand/20 text-brand-text"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      %
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {/* Hover + Alert Button on Price Axis */}
        {appearance.showPlusButton && onQuickCreateAlert && hoverPriceInfo && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onQuickCreateAlert(hoverPriceInfo.price);
            }}
            style={{ top: Math.max(12, Math.min(mainHeight - 28, hoverPriceInfo.y - 10)) }}
            title={`Create alert at ${formatNum(hoverPriceInfo.price)}`}
            className={`absolute z-30 flex h-5 w-5 items-center justify-center rounded border border-brand/60 bg-surface text-xs font-bold text-brand-text shadow-md transition hover:bg-brand hover:text-canvas ${
              appearance.priceScalePosition === "left" ? "left-[68px]" : "right-[68px]"
            }`}
          >
            +
          </button>
        )}

        {/* Exact-height chart + overlay wrapper (excludes bottom ResizeHandle so pixel coordinates match 1:1) */}
        <div className="relative w-full" style={{ height: mainHeight }}>
          {/* Optional Chart Watermark */}
          {appearance.watermarkMode !== "hidden" && (
            <div className="pointer-events-none absolute inset-0 z-[1] flex select-none items-center justify-center overflow-hidden">
              <div
                style={{
                  color: appearance.watermarkColor || "#94a3b8",
                  opacity: hasExplicitAlpha(appearance.watermarkColor) ? 1 : 0.12,
                }}
                className="text-center font-black tracking-tight"
              >
                <div className="text-3xl sm:text-5xl">{symbol}</div>
                {appearance.watermarkMode === "symbol_tf" && (
                  <div className="mt-1 text-lg uppercase sm:text-2xl">
                    {timeframe}
                  </div>
                )}
              </div>
            </div>
          )}

          <div
            ref={mainContainerRef}
            style={{ height: mainHeight }}
            className="relative z-[2] w-full touch-pan-y"
          />

          {/* Session Break Vertical Lines (Intraday UTC Day Boundaries) */}
          {sessionBreakTimes.length > 0 && (
            <svg
              width={chartWidth}
              height={mainHeight}
              className="pointer-events-none absolute left-0 top-0 z-[3] block"
            >
              {sessionBreakTimes.map((t) => {
                const px = converter.toPixel({ time: t, price: legendCandle?.close ?? 0 });
                if (!px || px.x < 0 || px.x > chartWidth) return null;
                return (
                  <line
                    key={`sb-${t}`}
                    x1={px.x}
                    y1={0}
                    x2={px.x}
                    y2={mainHeight - 24}
                    stroke={appearance.sessionBreakColor || "#3b82f6"}
                    strokeWidth={1}
                    strokeOpacity={0.45}
                    strokeDasharray={lineStyleDashArray(appearance.sessionBreakStyle)}
                  />
                );
              })}
            </svg>
          )}

          {/* Saved Predictions / Ideas Bottom Axis Markers */}
          {appearance.showPredictionsOnChart &&
            symbolPredictions &&
            symbolPredictions.length > 0 && (
              <div className="pointer-events-none absolute bottom-7 left-0 right-16 z-[7] h-6 overflow-hidden">
                {symbolPredictions
                  .filter((p) =>
                    appearance.predictionsFilter === "directional"
                      ? p.direction === "bullish" || p.direction === "bearish"
                      : true
                  )
                  .slice(0, 18)
                  .map((p) => {
                    const sec = Math.floor(new Date(p.created_at).getTime() / 1000);
                    if (!Number.isFinite(sec)) return null;
                    const px = converter.toPixel({
                      time: sec,
                      price: legendCandle?.close ?? 0,
                    });
                    if (!px || px.x < 8 || px.x > chartWidth - 80) return null;
                    const isBull = p.direction === "bullish";
                    const isBear = p.direction === "bearish";
                    return (
                      <div
                        key={`pred-m-${p.id}`}
                        style={{ left: px.x - 9 }}
                        title={`${p.direction.toUpperCase()} idea (${new Date(p.created_at).toLocaleString()})`}
                        className={`absolute bottom-0 flex h-[18px] w-[18px] items-center justify-center rounded-full border text-[9px] font-bold shadow ${
                          isBull
                            ? "border-emerald-500/60 bg-emerald-500/25 text-emerald-400"
                            : isBear
                              ? "border-rose-500/60 bg-rose-500/25 text-rose-400"
                              : "border-amber-500/60 bg-amber-500/25 text-amber-300"
                        }`}
                      >
                        {isBull ? "↑" : isBear ? "↓" : "•"}
                      </div>
                    );
                  })}
              </div>
            )}

          {/* On-Chart Latest News Lightning Markers (TradingView style) */}
          {appearance.showLatestNews &&
            symbolNews &&
            symbolNews.length > 0 && (
              <div className="pointer-events-none absolute bottom-7 left-0 right-16 z-[8] h-6">
                {symbolNews.slice(0, 12).map((article) => {
                  const sec = Math.floor(
                    new Date(article.published_at).getTime() / 1000
                  );
                  if (!Number.isFinite(sec)) return null;
                  const px = converter.toPixel({
                    time: sec,
                    price: legendCandle?.close ?? 0,
                  });
                  if (!px || px.x < 12 || px.x > chartWidth - 84) return null;
                  return (
                    <button
                      key={`news-m-${article.id}`}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveNewsMarker((prev) =>
                          prev?.id === article.id ? null : article
                        );
                      }}
                      style={{ left: px.x - 10 }}
                      title={article.title}
                      className="pointer-events-auto absolute bottom-0 flex h-5 w-5 items-center justify-center rounded-full border border-fuchsia-400/80 bg-fuchsia-950/90 text-fuchsia-300 shadow-md transition hover:scale-110"
                    >
                      <svg
                        width="11"
                        height="11"
                        viewBox="0 0 24 24"
                        fill="currentColor"
                      >
                        <path d="M13 2L4 14h6l-1 8 9-12h-6l1-8z" />
                      </svg>
                    </button>
                  );
                })}
              </div>
            )}

          {/* News Marker Popover Card */}
          {activeNewsMarker && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-14 right-20 z-30 w-72 max-w-[85%] rounded-xl border border-fuchsia-500/40 bg-surface/95 p-3 text-xs shadow-2xl backdrop-blur"
            >
              <div className="flex items-start justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded bg-fuchsia-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-fuchsia-300">
                  ⚡ {activeNewsMarker.publisher}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveNewsMarker(null)}
                  className="text-ink-muted hover:text-ink"
                >
                  ✕
                </button>
              </div>
              <p className="mt-1.5 font-semibold leading-snug text-ink">
                {activeNewsMarker.title}
              </p>
              {activeNewsMarker.summary && (
                <p className="mt-1 line-clamp-3 text-[11px] text-ink-secondary">
                  {activeNewsMarker.summary}
                </p>
              )}
              <div className="mt-2 flex items-center justify-between text-[10px]">
                <span
                  className={`rounded px-1.5 py-0.5 font-semibold capitalize ${
                    activeNewsMarker.sentiment_label === "bullish"
                      ? "bg-emerald-500/15 text-emerald-400"
                      : activeNewsMarker.sentiment_label === "bearish"
                        ? "bg-rose-500/15 text-rose-400"
                        : "bg-surface-muted text-ink-muted"
                  }`}
                >
                  {activeNewsMarker.sentiment_label}
                </span>
                <a
                  href={activeNewsMarker.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-brand-text hover:underline"
                >
                  Read article ↗
                </a>
              </div>
            </div>
          )}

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
          {predictionOverlay && appearance.showAiOverlayLevels !== false && (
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

          {/* Centered TradingView-style Replay Watermark */}
          {replayMode === "active" && (
            <div className="pointer-events-none absolute inset-0 z-[3] flex select-none items-center justify-center gap-3 overflow-hidden">
              <svg
                className="h-10 w-10 text-ink/[0.08] sm:h-12 sm:w-12 dark:text-white/[0.08]"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              >
                <polygon points="11 19 2 12 11 5 11 19" />
                <polygon points="22 19 13 12 22 5 22 19" />
              </svg>
              <span className="text-4xl font-bold tracking-tight text-ink/[0.08] sm:text-5xl dark:text-white/[0.08]">
                Replay
              </span>
            </div>
          )}

          {/* Interactive Replay Bar Cut-Point Selector (Blue vertical line + scissors + dimmed future mask) */}
          {replayMode === "selecting" && (
            <div
              className="absolute inset-0 z-[25] cursor-crosshair select-none"
              onMouseMove={(e) => {
                const chart = mainChartRef.current;
                if (!chart || candles.length === 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const x = e.clientX - rect.left;
                const logical = chart.timeScale().coordinateToLogical(x);
                const rawIdx =
                  logical !== null && Number.isFinite(logical)
                    ? Math.round(logical)
                    : Math.floor((x / Math.max(1, rect.width)) * candles.length);
                const minIdx = Math.min(10, Math.max(0, candles.length - 1));
                const idx = Math.max(minIdx, Math.min(candles.length - 1, rawIdx));
                const snapped = chart
                  .timeScale()
                  .logicalToCoordinate(idx as Logical);
                setReplayHoverIdx(idx);
                setReplayHoverX(
                  snapped !== null && Number.isFinite(snapped) ? snapped : x
                );
              }}
              onMouseLeave={() => {
                setReplayHoverX(null);
                setReplayHoverIdx(null);
              }}
              onClick={() => {
                if (replayHoverIdx === null) return;
                const lr = mainChartRef.current?.timeScale().getVisibleLogicalRange();
                if (lr && Number.isFinite(lr.from) && Number.isFinite(lr.to)) {
                  pendingReplayRangeRef.current = { from: lr.from, to: lr.to };
                }
                const minBarCount = Math.min(10, candles.length);
                onSelectReplayBar?.(Math.max(minBarCount, replayHoverIdx + 1));
              }}
            >
              {replayHoverX !== null && (
                <>
                  {/* Dimmed future bars to the right of the cut line */}
                  <div
                    style={{ left: replayHoverX }}
                    className="pointer-events-none absolute inset-y-0 right-0 bg-[#0b101d]/55"
                  />
                  {/* Crisp blue vertical cut line */}
                  <div
                    style={{ left: replayHoverX }}
                    className="pointer-events-none absolute inset-y-0 w-[2px] -translate-x-1/2 bg-[#2962ff]"
                  />
                  {/* Scissors badge centered on the cut line */}
                  <div
                    style={{ left: replayHoverX, top: "42%" }}
                    className="pointer-events-none absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#2962ff]/60 bg-surface text-[#2962ff] shadow-lg dark:bg-[#0f1623] dark:text-[#60a5fa]"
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
                      <circle cx="6" cy="6" r="3" />
                      <circle cx="6" cy="18" r="3" />
                      <line x1="20" y1="4" x2="8.12" y2="15.88" />
                      <line x1="14.47" y1="14.48" x2="20" y2="20" />
                      <line x1="8.12" y1="8.12" x2="12" y2="12" />
                    </svg>
                  </div>
                </>
              )}

              {/* Top floating hint pill (keeps bottom clear for floating Replay overlay) */}
              <div className="pointer-events-none absolute left-1/2 top-3 -translate-x-1/2 rounded-lg border border-subtle bg-surface/95 px-3 py-1.5 text-[11px] font-medium text-ink shadow-xl backdrop-blur">
                Click any bar to start Replay · Press{" "}
                <kbd className="rounded border border-subtle bg-surface-muted px-1 py-px font-mono text-[10px]">
                  Esc
                </kbd>{" "}
                to cancel
              </div>
            </div>
          )}
        </div>

        {/* Bottom-Right Price Scale Gear Menu + Live Timezone Clock */}
        {onChangeAppearance && onToggleScaleMode && onToggleAutoScale && onResetView && onOpenSettingsTab && (
          <PriceScaleGearMenu
            appearance={appearance}
            scaleMode={scaleMode}
            autoScale={autoScale}
            onChangeAppearance={onChangeAppearance}
            onChangeScaleMode={onToggleScaleMode}
            onToggleAutoScale={onToggleAutoScale}
            onResetScale={onResetView}
            onOpenMoreSettings={() => onOpenSettingsTab("scales")}
          />
        )}

        {/* Drag handle to resize main chart height */}
        <ResizeHandle
          currentHeight={mainHeight}
          minHeight={240}
          maxHeight={1100}
          onChangeHeight={onMainHeightChange}
          onReset={() => onMainHeightChange(560)}
          separatorColor={appearance.paneSeparatorColor || undefined}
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
          showVertGrid={appearance.showVertGrid}
          showHorzGrid={appearance.showHorzGrid}
          vertGridColor={appearance.vertGridColor}
          vertGridStyle={appearance.vertGridStyle}
          horzGridColor={appearance.horzGridColor}
          horzGridStyle={appearance.horzGridStyle}
          scaleTextColor={appearance.scaleTextColor}
          scaleFontSize={appearance.scaleFontSize}
          scaleLinesColor={appearance.scaleLinesColor}
          separatorColor={appearance.paneSeparatorColor}
          timezone={appearance.timezone}
          visibleRange={syncedRange}
          onHeightChange={(h) => onSubHeightChange(oscId, h)}
          onOpenSettings={onOpenIndicatorSettings}
          onRemove={onRemoveOscillator}
        />
      ))}
    </div>
  );
});
