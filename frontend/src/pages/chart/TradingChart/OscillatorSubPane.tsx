import {
  ColorType,
  HistogramSeries,
  LineSeries,
  LineStyle,
  type IChartApi,
  type LogicalRange,
  type UTCTimestamp,
  createChart,
} from "lightweight-charts";
import { memo, useEffect, useRef, type MouseEvent as ReactMouseEvent } from "react";

import {
  DEFAULT_INDICATOR_SETTINGS,
  type ChartLineStyleKey,
  type IndicatorSettings,
} from "../../../components/Chart/chartConstants";
import {
  type OhlcvCandle,
  type OscillatorIndicatorId,
  calcADLine,
  calcADX,
  calcATR,
  calcCCI,
  calcCMF,
  calcMACD,
  calcMFI,
  calcMomentum,
  calcOBV,
  calcROC,
  calcRSI,
  calcStdDev,
  calcStochRSI,
  calcStochastic,
  calcTSI,
  calcWilliamsR,
} from "../../../components/Chart/indicators";
import {
  computePriceFormat,
  formatLocalCrosshairTime,
  formatLocalTickMark,
  oscTitle,
  padSeriesWithLeadingWhitespace,
} from "./chartTransforms";

export function ResizeHandle({
  currentHeight,
  minHeight,
  maxHeight,
  onChangeHeight,
  onReset,
  separatorColor,
}: {
  currentHeight: number;
  minHeight: number;
  maxHeight: number;
  onChangeHeight: (nextHeight: number) => void;
  onReset: () => void;
  separatorColor?: string;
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
      style={separatorColor ? { borderTopColor: separatorColor } : undefined}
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
  showVertGrid?: boolean;
  showHorzGrid?: boolean;
  vertGridColor?: string;
  vertGridStyle?: ChartLineStyleKey;
  horzGridColor?: string;
  horzGridStyle?: ChartLineStyleKey;
  scaleTextColor?: string;
  scaleFontSize?: number;
  scaleLinesColor?: string;
  separatorColor?: string;
  timezone?: string;
  visibleRange: LogicalRange | null;
  onHeightChange: (nextH: number) => void;
  onOpenSettings?: (focusId?: string) => void;
  onRemove?: (id: OscillatorIndicatorId) => void;
}


export const OscillatorSubPane = memo(function OscillatorSubPane({
  oscId,
  candles,
  settings,
  height,
  chartColors,
  showGrid,
  showVertGrid,
  showHorzGrid,
  vertGridColor,
  vertGridStyle,
  horzGridColor,
  horzGridStyle,
  scaleTextColor,
  scaleFontSize,
  scaleLinesColor,
  separatorColor,
  timezone,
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

    const vertOn = showVertGrid ?? showGrid;
    const horzOn = showHorzGrid ?? showGrid;
    const toGridStyle = (s?: ChartLineStyleKey) =>
      s === "dashed"
        ? LineStyle.Dashed
        : s === "dotted"
          ? LineStyle.Dotted
          : LineStyle.Solid;
    const subChart = createChart(container, {
      width: container.clientWidth,
      height,
      layout: {
        background: { type: ColorType.Solid, color: chartColors.bg },
        textColor: scaleTextColor || chartColors.text,
        ...(scaleFontSize ? { fontSize: scaleFontSize } : {}),
      },
      grid: {
        vertLines: {
          color: vertOn ? vertGridColor || chartColors.grid : "transparent",
          style: toGridStyle(vertGridStyle),
        },
        horzLines: {
          color: horzOn ? horzGridColor || chartColors.grid : "transparent",
          style: toGridStyle(horzGridStyle),
        },
      },
      rightPriceScale: { borderColor: scaleLinesColor || chartColors.border },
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
        timeFormatter: (time: Parameters<typeof formatLocalCrosshairTime>[0]) =>
          formatLocalCrosshairTime(time, timezone),
      },
      timeScale: {
        borderColor: scaleLinesColor || chartColors.border,
        timeVisible: true,
        secondsVisible: false,
        tickMarkFormatter: (
          time: Parameters<typeof formatLocalTickMark>[0],
          tickMarkType: Parameters<typeof formatLocalTickMark>[1],
          locale: string
        ) => formatLocalTickMark(time, tickMarkType, locale, timezone),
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
    } else if (oscId === "stoch_rsi") {
      const p = settings.stochRsiPeriod ?? DEFAULT_INDICATOR_SETTINGS.stochRsiPeriod;
      const sr = calcStochRSI(candles, p, p);
      const kLine = addSubLine(sr.k, settings.stochRsiColor ?? DEFAULT_INDICATOR_SETTINGS.stochRsiColor);
      addSubLine(sr.d, "#f59e0b");
      kLine.createPriceLine({
        price: 80,
        color: "#ef4444",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: "80",
      });
      kLine.createPriceLine({
        price: 20,
        color: "#10b981",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: "20",
      });
    } else if (oscId === "cci") {
      addSubLine(calcCCI(candles, settings.cciPeriod), settings.cciColor);
    } else if (oscId === "williams") {
      addSubLine(
        calcWilliamsR(candles, settings.williamsPeriod),
        settings.williamsColor
      );
    } else if (oscId === "roc") {
      const s = addSubLine(
        calcROC(candles, settings.rocPeriod ?? DEFAULT_INDICATOR_SETTINGS.rocPeriod),
        settings.rocColor ?? DEFAULT_INDICATOR_SETTINGS.rocColor
      );
      s.createPriceLine({
        price: 0,
        color: "#64748b",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: "0",
      });
    } else if (oscId === "mom") {
      const momPts = calcMomentum(
        candles,
        settings.momentumPeriod ?? DEFAULT_INDICATOR_SETTINGS.momentumPeriod
      );
      const maxM = Math.max(...momPts.map((p) => Math.abs(p.value)), 0);
      const s = addSubLine(
        momPts,
        settings.momentumColor ?? DEFAULT_INDICATOR_SETTINGS.momentumColor,
        computePriceFormat(maxM > 0 ? maxM : 0.01)
      );
      s.createPriceLine({
        price: 0,
        color: "#64748b",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: "0",
      });
    } else if (oscId === "tsi") {
      const t = calcTSI(
        candles,
        settings.tsiLong ?? DEFAULT_INDICATOR_SETTINGS.tsiLong,
        settings.tsiShort ?? DEFAULT_INDICATOR_SETTINGS.tsiShort
      );
      const s = addSubLine(
        t.tsi,
        settings.tsiColor ?? DEFAULT_INDICATOR_SETTINGS.tsiColor
      );
      addSubLine(t.signal, "#f59e0b");
      s.createPriceLine({
        price: 0,
        color: "#64748b",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: "0",
      });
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
    } else if (oscId === "mfi") {
      const s = addSubLine(
        calcMFI(candles, settings.mfiPeriod ?? DEFAULT_INDICATOR_SETTINGS.mfiPeriod),
        settings.mfiColor ?? DEFAULT_INDICATOR_SETTINGS.mfiColor
      );
      s.createPriceLine({
        price: 80,
        color: "#ef4444",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: "80",
      });
      s.createPriceLine({
        price: 20,
        color: "#10b981",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: "20",
      });
    } else if (oscId === "cmf") {
      const s = addSubLine(
        calcCMF(candles, settings.cmfPeriod ?? DEFAULT_INDICATOR_SETTINGS.cmfPeriod),
        settings.cmfColor ?? DEFAULT_INDICATOR_SETTINGS.cmfColor,
        {
          type: "price",
          precision: 3,
          minMove: 0.001,
        }
      );
      s.createPriceLine({
        price: 0,
        color: "#64748b",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        title: "0",
      });
    } else if (oscId === "ad_line") {
      addSubLine(
        calcADLine(candles),
        settings.adLineColor ?? DEFAULT_INDICATOR_SETTINGS.adLineColor
      );
    } else if (oscId === "stddev") {
      const sdPts = calcStdDev(
        candles,
        settings.stdDevPeriod ?? DEFAULT_INDICATOR_SETTINGS.stdDevPeriod
      );
      const maxSd = Math.max(...sdPts.map((p) => Math.abs(p.value)), 0);
      addSubLine(
        sdPts,
        settings.stdDevColor ?? DEFAULT_INDICATOR_SETTINGS.stdDevColor,
        computePriceFormat(maxSd > 0 ? maxSd : 0.01)
      );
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
  }, [
    oscId,
    candles,
    settings,
    chartColors,
    showGrid,
    showVertGrid,
    showHorzGrid,
    vertGridColor,
    vertGridStyle,
    horzGridColor,
    horzGridStyle,
    scaleTextColor,
    scaleFontSize,
    scaleLinesColor,
    timezone,
  ]);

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
    <div
      style={separatorColor ? { borderColor: separatorColor } : undefined}
      className="overflow-hidden rounded-xl border border-subtle bg-surface"
    >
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
        minHeight={85}
        maxHeight={480}
        onChangeHeight={onHeightChange}
        onReset={() => onHeightChange(115)}
        separatorColor={separatorColor}
      />
    </div>
  );
});

/* ───────────────────────── Main TradingChart Component ───────────────────────── */

