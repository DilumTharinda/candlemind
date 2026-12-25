import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { OhlcvCandle } from "./Chart/indicators";
import { fmtPrice } from "../lib/format";
import {
  type LiquidationHeatmapDto,
  type MarketCandleDto,
  type MarketCategory,
  fetchMarketCandles,
} from "../lib/api";

interface Props {
  symbol: string;
  market: MarketCategory;
  timeframe: string;
  candles?: OhlcvCandle[];
  subscribeVisibleRange?: (
    listener: (range: { from: number; to: number } | null) => void
  ) => () => void;
  heatmap: LiquidationHeatmapDto | null;
}

const ROWS = 128;
const CANVAS_HEIGHT = 440;
const PAD_LEFT = 12;
const PAD_RIGHT = 96; // price axis + right-edge liquidity profile
const PAD_TOP = 16;
const PAD_BOTTOM = 28;
const PROFILE_W = 46;
const MIN_VISIBLE_BARS = 14;

function fmtUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "—";
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function fmtTime(sec: number, tf: string, compact = false): string {
  const d = new Date(sec * 1000);
  if (tf.endsWith("d") || tf.endsWith("w") || tf.endsWith("M")) {
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  if (compact) {
    return d.toLocaleTimeString(undefined, {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Coinglass-style Viridis/Thermal colormap: 0 -> deep indigo, 0.3 -> blue, 0.55 -> cyan, 0.8 -> emerald, 1.0 -> bright yellow */
function thermalRgb(t: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, t));
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [13, 11, 30]],
    [0.18, [27, 20, 68]],
    [0.36, [29, 78, 137]],
    [0.56, [14, 159, 176]],
    [0.78, [74, 222, 128]],
    [1.0, [253, 224, 71]],
  ];

  for (let i = 0; i < stops.length - 1; i++) {
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    if (v >= t0 && v <= t1) {
      const f = (v - t0) / (t1 - t0 || 1);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * f),
        Math.round(c0[1] + (c1[1] - c0[1]) * f),
        Math.round(c0[2] + (c1[2] - c0[2]) * f),
      ];
    }
  }
  return [253, 224, 71];
}

interface ParsedCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface HeatmapMatrix {
  candles: ParsedCandle[];
  minPrice: number;
  maxPrice: number;
  /** matrix[col][row] where row 0 = minPrice, row ROWS-1 = maxPrice */
  grid: Float32Array[];
  /** Right-edge active liquidation depth per row */
  activeProfile: Float32Array;
  maxCellUsd: number;
  maxProfileUsd: number;
  peakShort: { price: number; usd: number } | null;
  peakLong: { price: number; usd: number } | null;
}

interface HeatmapViewport {
  startCol: number;
  endCol: number;
  minPrice: number;
  maxPrice: number;
}

function buildHeatmapMatrix(
  rawCandles: Array<MarketCandleDto | OhlcvCandle>,
  openInterestUsd: number | null,
  fundingRate: number | null
): HeatmapMatrix | null {
  if (rawCandles.length < 5) return null;

  const candles: ParsedCandle[] = rawCandles
    .map((c) => ({
      time: c.time,
      open: Number(c.open),
      high: Number(c.high),
      low: Number(c.low),
      close: Number(c.close),
      volume: Number(c.volume) || 1,
    }))
    .filter(
      (c) =>
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close)
    );

  if (candles.length < 5) return null;

  let lo = Infinity;
  let hi = -Infinity;
  let avgVol = 0;
  for (const c of candles) {
    if (c.low < lo) lo = c.low;
    if (c.high > hi) hi = c.high;
    avgVol += c.volume;
  }
  avgVol = avgVol / candles.length || 1;

  const lastClose = candles[candles.length - 1].close;
  const span = Math.max(hi - lo, lastClose * 0.04);
  const pad = span * 0.22;
  const minPrice = Math.max(0.000001, lo - pad);
  const maxPrice = hi + pad;
  const priceStep = (maxPrice - minPrice) / ROWS;

  const priceToRow = (p: number) => Math.floor((p - minPrice) / priceStep);

  const basePoolUsd =
    openInterestUsd && openInterestUsd > 0
      ? openInterestUsd
      : Math.max(2_000_000, avgVol * lastClose * 8);

  const longBias =
    fundingRate !== null ? Math.max(0.75, Math.min(1.25, 1 + fundingRate * 8)) : 1;
  const shortBias = 2 - longBias;

  const tiers = [
    { dist: 0.009, weight: 0.14 }, // 100x
    { dist: 0.019, weight: 0.24 }, // 50x
    { dist: 0.038, weight: 0.34 }, // 25x
    { dist: 0.075, weight: 0.28 }, // 10x
  ];

  const accum = new Float32Array(ROWS);
  const grid: Float32Array[] = [];
  let maxCellUsd = 1;

  for (let col = 0; col < candles.length; col++) {
    const c = candles[col];
    const volFactor = Math.max(0.4, Math.min(2.6, c.volume / avgVol));
    const perBarPool = (basePoolUsd / candles.length) * volFactor * 1.45;

    for (let r = 0; r < ROWS; r++) {
      accum[r] *= 0.988;
    }

    const loRow = Math.max(0, Math.min(ROWS - 1, priceToRow(c.low)));
    const hiRow = Math.max(0, Math.min(ROWS - 1, priceToRow(c.high)));
    for (let r = loRow; r <= hiRow; r++) {
      accum[r] *= 0.12;
    }

    const mid = (c.open + c.close) / 2;
    for (const tier of tiers) {
      const shortLiqPrice = mid * (1 + tier.dist);
      const longLiqPrice = mid * (1 - tier.dist);

      const sRow = priceToRow(shortLiqPrice);
      const lRow = priceToRow(longLiqPrice);

      const sAdd = perBarPool * tier.weight * shortBias;
      const lAdd = perBarPool * tier.weight * longBias;

      for (const [offset, w] of [
        [-1, 0.22],
        [0, 0.56],
        [1, 0.22],
      ] as const) {
        if (sRow + offset >= 0 && sRow + offset < ROWS) {
          accum[sRow + offset] += sAdd * w;
        }
        if (lRow + offset >= 0 && lRow + offset < ROWS) {
          accum[lRow + offset] += lAdd * w;
        }
      }
    }

    const snap = new Float32Array(ROWS);
    for (let r = 0; r < ROWS; r++) {
      snap[r] = accum[r];
      if (accum[r] > maxCellUsd) maxCellUsd = accum[r];
    }
    grid.push(snap);
  }

  const activeProfile = grid[grid.length - 1];
  let maxProfileUsd = 1;
  let peakShort: { price: number; usd: number } | null = null;
  let peakLong: { price: number; usd: number } | null = null;

  for (let r = 0; r < ROWS; r++) {
    const val = activeProfile[r];
    if (val > maxProfileUsd) maxProfileUsd = val;
    const rowPrice = minPrice + (r + 0.5) * priceStep;
    if (rowPrice > lastClose) {
      if (!peakShort || val > peakShort.usd) {
        peakShort = { price: rowPrice, usd: val };
      }
    } else if (rowPrice < lastClose) {
      if (!peakLong || val > peakLong.usd) {
        peakLong = { price: rowPrice, usd: val };
      }
    }
  }

  return {
    candles,
    minPrice,
    maxPrice,
    grid,
    activeProfile,
    maxCellUsd,
    maxProfileUsd,
    peakShort,
    peakLong,
  };
}

function computePriceBoundsForCols(
  candles: ParsedCandle[],
  startCol: number,
  endCol: number,
  fallbackMin: number,
  fallbackMax: number
): { minPrice: number; maxPrice: number } {
  const first = Math.max(0, Math.floor(startCol));
  const last = Math.min(candles.length - 1, Math.ceil(endCol));
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = first; i <= last; i++) {
    const c = candles[i];
    if (!c) continue;
    if (c.low < lo) lo = c.low;
    if (c.high > hi) hi = c.high;
  }
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) {
    return { minPrice: fallbackMin, maxPrice: fallbackMax };
  }
  const span = Math.max(hi - lo, hi * 0.03);
  const pad = span * 0.22;
  return {
    minPrice: Math.max(0.000001, lo - pad),
    maxPrice: hi + pad,
  };
}

export function LiquidationHeatmapCanvas({
  symbol,
  market,
  timeframe,
  candles: externalCandles,
  subscribeVisibleRange,
  heatmap,
}: Props) {
  const [fallbackCandles, setFallbackCandles] = useState<MarketCandleDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncedRange, setSyncedRange] = useState<{
    from: number;
    to: number;
  } | null>(null);
  const [view, setView] = useState<HeatmapViewport | null>(null);
  const [isIndependent, setIsIndependent] = useState(false);
  const [wheelZoomActive, setWheelZoomActive] = useState(false);
  const [dragging, setDragging] = useState(false);
  const hoverRafRef = useRef(0);
  const dragRafRef = useRef(0);
  const [hover, setHover] = useState<{
    x: number;
    y: number;
    col: number;
    row: number;
    price: number;
    usd: number;
    candle: ParsedCandle;
  } | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{
    startX: number;
    startY: number;
    origView: HeatmapViewport;
  } | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(960);

  // Subscribe directly to main chart visible range (zero ChartPage re-renders)
  useEffect(() => {
    if (!subscribeVisibleRange) return;
    return subscribeVisibleRange((range) => {
      setSyncedRange(range);
    });
  }, [subscribeVisibleRange]);

  const hasExternalCandles = Boolean(externalCandles && externalCandles.length > 0);

  // Only fetch standalone candles if parent did not pass deep-history chart candles
  useEffect(() => {
    if (hasExternalCandles) {
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchMarketCandles(symbol, timeframe, 500, market)
      .then((res) => {
        if (!cancelled) setFallbackCandles(res.candles);
      })
      .catch(() => {
        if (!cancelled) {
          setFallbackCandles([]);
          setError(`Unable to load live price history for ${symbol}.`);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hasExternalCandles, symbol, market, timeframe]);

  const effectiveCandles = useMemo<Array<MarketCandleDto | OhlcvCandle>>(
    () => (hasExternalCandles ? externalCandles! : fallbackCandles),
    [hasExternalCandles, externalCandles, fallbackCandles]
  );

  // Responsive container observer
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const obs = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 200) setCanvasWidth(Math.floor(w));
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  const matrix = useMemo(
    () =>
      buildHeatmapMatrix(
        effectiveCandles,
        heatmap?.openInterestUsd ?? null,
        heatmap?.fundingRatePercent ?? null
      ),
    [effectiveCandles, heatmap?.openInterestUsd, heatmap?.fundingRatePercent]
  );

  // Pre-render the ENTIRE 2D thermal matrix ONCE onto a compact offscreen bitmap (cols × ROWS)
  // so panning/zooming/hovering renders via a single GPU drawImage() (< 0.2ms) instead of 40,000+ fillRect() calls!
  const thermalBitmap = useMemo<HTMLCanvasElement | null>(() => {
    if (!matrix || typeof document === "undefined") return null;
    const cols = matrix.candles.length;
    if (cols === 0) return null;
    const off = document.createElement("canvas");
    off.width = cols;
    off.height = ROWS;
    const offCtx = off.getContext("2d");
    if (!offCtx) return null;
    const img = offCtx.createImageData(cols, ROWS);
    const data = img.data;
    const invMax = 1 / (matrix.maxCellUsd || 1);

    for (let col = 0; col < cols; col++) {
      const colData = matrix.grid[col];
      for (let r = 0; r < ROWS; r++) {
        const yRow = ROWS - 1 - r;
        const norm = Math.pow(colData[r] * invMax, 0.72);
        const [red, green, blue] = thermalRgb(norm);
        const idx = (yRow * cols + col) * 4;
        data[idx] = red;
        data[idx + 1] = green;
        data[idx + 2] = blue;
        data[idx + 3] = 255;
      }
    }
    offCtx.putImageData(img, 0, 0);
    return off;
  }, [matrix]);

  const buildSyncedViewport = useCallback(
    (range: { from: number; to: number } | null | undefined): HeatmapViewport | null => {
      if (!matrix) return null;
      const total = matrix.candles.length;
      let startCol: number;
      let endCol: number;
      if (range && Number.isFinite(range.from) && Number.isFinite(range.to)) {
        startCol = Math.max(0, Math.min(total - MIN_VISIBLE_BARS, range.from));
        endCol = Math.max(startCol + MIN_VISIBLE_BARS, Math.min(total, range.to));
      } else {
        const defaultSpan = Math.min(total, 240);
        startCol = Math.max(0, total - defaultSpan);
        endCol = total;
      }
      const { minPrice, maxPrice } = computePriceBoundsForCols(
        matrix.candles,
        startCol,
        endCol,
        matrix.minPrice,
        matrix.maxPrice
      );
      return { startCol, endCol, minPrice, maxPrice };
    },
    [matrix]
  );

  const defaultView = useMemo<HeatmapViewport | null>(
    () => buildSyncedViewport(syncedRange),
    [buildSyncedViewport, syncedRange]
  );

  // Auto-sync heatmap viewport whenever the main chart moves or zooms (like RSI/MACD)
  useEffect(() => {
    if (!defaultView) return;
    setView(defaultView);
    setIsIndependent(false);
    setHover(null);
  }, [defaultView]);

  const activeView = view ?? defaultView;

  const isZoomedOrPanned = useMemo(() => {
    if (!activeView || !defaultView) return false;
    return (
      Math.abs(activeView.startCol - defaultView.startCol) > 0.5 ||
      Math.abs(activeView.endCol - defaultView.endCol) > 0.5 ||
      Math.abs(activeView.minPrice - defaultView.minPrice) >
        (defaultView.maxPrice - defaultView.minPrice) * 0.01 ||
      Math.abs(activeView.maxPrice - defaultView.maxPrice) >
        (defaultView.maxPrice - defaultView.minPrice) * 0.01
    );
  }, [activeView, defaultView]);

  const clampViewport = useCallback(
    (next: HeatmapViewport): HeatmapViewport => {
      if (!matrix) return next;
      const total = matrix.candles.length;
      const span = Math.max(
        MIN_VISIBLE_BARS,
        Math.min(total, next.endCol - next.startCol)
      );
      let startCol = next.startCol;
      let endCol = startCol + span;
      if (startCol < 0) {
        startCol = 0;
        endCol = span;
      }
      if (endCol > total) {
        endCol = total;
        startCol = Math.max(0, total - span);
      }

      const fullPriceSpan = matrix.maxPrice - matrix.minPrice;
      const minSpan = fullPriceSpan * 0.15;
      const maxSpan = fullPriceSpan * 2.2;
      const curSpan = Math.max(minSpan, Math.min(maxSpan, next.maxPrice - next.minPrice));
      const midPrice = (next.minPrice + next.maxPrice) / 2;
      const clampedMid = Math.max(
        matrix.minPrice - fullPriceSpan * 0.3,
        Math.min(matrix.maxPrice + fullPriceSpan * 0.3, midPrice)
      );
      const minPrice = Math.max(0.000001, clampedMid - curSpan / 2);
      const maxPrice = minPrice + curSpan;

      return { startCol, endCol, minPrice, maxPrice };
    },
    [matrix]
  );

  const zoomBy = useCallback(
    (factor: number, anchorFracX = 0.5, anchorFracY = 0.5, scalePrice = false) => {
      if (!matrix || !activeView) return;
      setIsIndependent(true);
      setView((prev) => {
        const cur = prev ?? activeView;
        if (scalePrice) {
          const curSpan = cur.maxPrice - cur.minPrice;
          const nextSpan = curSpan * factor;
          const anchorPrice = cur.maxPrice - anchorFracY * curSpan;
          const nextMax = anchorPrice + anchorFracY * nextSpan;
          const nextMin = nextMax - nextSpan;
          return clampViewport({ ...cur, minPrice: nextMin, maxPrice: nextMax });
        }
        const curCols = cur.endCol - cur.startCol;
        const nextCols = curCols * factor;
        const anchorCol = cur.startCol + anchorFracX * curCols;
        const nextStart = anchorCol - anchorFracX * nextCols;
        const nextEnd = nextStart + nextCols;
        return clampViewport({ ...cur, startCol: nextStart, endCol: nextEnd });
      });
    },
    [matrix, activeView, clampViewport]
  );

  // Non-passive wheel listener: smooth wheel zoom when clicked/focused OR when holding Ctrl/Cmd/Shift; otherwise scrolls page smoothly
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !matrix) return;
    const onWheel = (e: WheelEvent) => {
      if (!wheelZoomActive && !e.ctrlKey && !e.metaKey && !e.shiftKey) return;
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
      const plotH = CANVAS_HEIGHT - PAD_TOP - PAD_BOTTOM;

      const overPriceAxis = x > PAD_LEFT + plotW;
      const anchorFracX = Math.max(0, Math.min(1, (x - PAD_LEFT) / plotW));
      const anchorFracY = Math.max(0, Math.min(1, (y - PAD_TOP) / plotH));
      const factor = e.deltaY > 0 ? 1.12 : 0.89;

      zoomBy(factor, anchorFracX, anchorFracY, e.shiftKey || overPriceAxis);
    };

    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [matrix, canvasWidth, zoomBy, wheelZoomActive]);

  // Drag-to-pan handlers (horizontal time + vertical price, rAF-throttled for 60 FPS)
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!activeView || e.button !== 0) return;
    e.preventDefault();
    if (!wheelZoomActive) setWheelZoomActive(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origView: activeView,
    };
    setIsIndependent(true);
    setDragging(true);
    setHover(null);
  };

  useEffect(() => {
    if (!dragging) return;
    const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
    const plotH = CANVAS_HEIGHT - PAD_TOP - PAD_BOTTOM;
    let latestDx = 0;
    let latestDy = 0;

    const onMove = (e: MouseEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      latestDx = e.clientX - drag.startX;
      latestDy = e.clientY - drag.startY;
      if (dragRafRef.current) return;
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = 0;
        const d = dragRef.current;
        if (!d) return;
        const colSpan = d.origView.endCol - d.origView.startCol;
        const priceSpan = d.origView.maxPrice - d.origView.minPrice;

        const colShift = -(latestDx / plotW) * colSpan;
        const priceShift = (latestDy / plotH) * priceSpan;

        setView(
          clampViewport({
            startCol: d.origView.startCol + colShift,
            endCol: d.origView.endCol + colShift,
            minPrice: d.origView.minPrice + priceShift,
            maxPrice: d.origView.maxPrice + priceShift,
          })
        );
      });
    };
    const onUp = () => {
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
      dragRef.current = null;
      setDragging(false);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    return () => {
      if (dragRafRef.current) {
        cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = 0;
      }
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
  }, [dragging, canvasWidth, clampViewport]);

  // Draw thermal heatmap + candlestick overlay + axes using active zoom/pan viewport
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !matrix || !activeView) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(canvasWidth * dpr);
    const targetH = Math.round(CANVAS_HEIGHT * dpr);
    // Only reallocate GPU backing buffer when dimensions actually change (avoids 60fps stutter!)
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasWidth, CANVAS_HEIGHT);

    // Thermal backdrop
    ctx.fillStyle = "#0d0b1e";
    ctx.fillRect(0, 0, canvasWidth, CANVAS_HEIGHT);

    const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
    const plotH = CANVAS_HEIGHT - PAD_TOP - PAD_BOTTOM;

    const visCols = Math.max(1, activeView.endCol - activeView.startCol);
    const colW = plotW / visCols;
    const viewPriceSpan = activeView.maxPrice - activeView.minPrice;
    const matrixPriceSpan = matrix.maxPrice - matrix.minPrice;
    const matrixRowPriceStep = matrixPriceSpan / ROWS;

    const colToX = (colIdx: number) =>
      PAD_LEFT + (colIdx - activeView.startCol) * colW;
    const priceToY = (p: number) =>
      PAD_TOP + (1 - (p - activeView.minPrice) / viewPriceSpan) * plotH;

    const firstCol = Math.max(0, Math.floor(activeView.startCol));
    const lastCol = Math.min(matrix.candles.length - 1, Math.ceil(activeView.endCol));

    // Clip thermal cells & candles to plot area so zoomed/panned edges stay razor-clean
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_LEFT, PAD_TOP, plotW, plotH);
    ctx.clip();

    // 1. Render 2D thermal matrix in a SINGLE GPU-accelerated drawImage() call!
    if (thermalBitmap) {
      const totalCols = matrix.candles.length;
      const sx = Math.max(0, activeView.startCol);
      const ex = Math.min(totalCols, activeView.endCol);
      const sw = Math.max(0.01, ex - sx);

      const topRowFrac =
        (matrix.maxPrice - activeView.maxPrice) / matrixPriceSpan;
      const botRowFrac =
        (matrix.maxPrice - activeView.minPrice) / matrixPriceSpan;
      const sy = Math.max(0, topRowFrac * ROWS);
      const ey = Math.min(ROWS, botRowFrac * ROWS);
      const sh = Math.max(0.01, ey - sy);

      const dx = colToX(sx);
      const dw = colToX(ex) - dx;
      const clampedTopPrice = matrix.maxPrice - (sy / ROWS) * matrixPriceSpan;
      const clampedBotPrice = matrix.maxPrice - (ey / ROWS) * matrixPriceSpan;
      const dy = priceToY(clampedTopPrice);
      const dh = priceToY(clampedBotPrice) - dy;

      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(thermalBitmap, sx, sy, sw, sh, dx, dy, dw, dh);
      ctx.imageSmoothingEnabled = true;
    }

    // 2. Subtle horizontal grid lines inside plot
    const ticks = 6;
    for (let i = 0; i <= ticks; i++) {
      const frac = i / ticks;
      const y = PAD_TOP + (1 - frac) * plotH;
      ctx.strokeStyle = "rgba(255,255,255,0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD_LEFT, y);
      ctx.lineTo(PAD_LEFT + plotW, y);
      ctx.stroke();
    }

    // 3. Draw Candlesticks on top of thermal matrix
    const candleW = Math.max(2, Math.min(12, colW * 0.66));
    for (let col = firstCol; col <= lastCol; col++) {
      const c = matrix.candles[col];
      const cx = colToX(col + 0.5);
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const up = c.close >= c.open;

      ctx.strokeStyle = up ? "#22c55e" : "#f43f5e";
      ctx.fillStyle = up ? "#22c55e" : "#f43f5e";
      ctx.lineWidth = 1.25;

      ctx.beginPath();
      ctx.moveTo(cx, yHigh);
      ctx.lineTo(cx, yLow);
      ctx.stroke();

      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);
    }

    // Current price dashed line inside plot
    const lastPrice = matrix.candles[matrix.candles.length - 1].close;
    const lastY = priceToY(lastPrice);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "#f5a623";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(PAD_LEFT, lastY);
    ctx.lineTo(PAD_LEFT + plotW, lastY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Interactive hover crosshair
    if (hover && !dragging) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(hover.x, PAD_TOP);
      ctx.lineTo(hover.x, PAD_TOP + plotH);
      ctx.moveTo(PAD_LEFT, hover.y);
      ctx.lineTo(PAD_LEFT + plotW, hover.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.restore();

    // 4. Right-side price axis labels
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= ticks; i++) {
      const frac = i / ticks;
      const priceVal = activeView.minPrice + frac * viewPriceSpan;
      const y = PAD_TOP + (1 - frac) * plotH;
      ctx.fillStyle = "rgba(203, 213, 225, 0.78)";
      ctx.fillText(fmtPrice(priceVal), PAD_LEFT + plotW + PROFILE_W + 8, y);
    }

    // 5. Right-edge active Liquidity Depth Histogram (clipped vertically to plotH)
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_LEFT + plotW, PAD_TOP, PROFILE_W, plotH);
    ctx.clip();
    const profX = PAD_LEFT + plotW + 2;
    for (let r = 0; r < ROWS; r++) {
      const rowBotPrice = matrix.minPrice + r * matrixRowPriceStep;
      const rowTopPrice = rowBotPrice + matrixRowPriceStep;
      if (rowTopPrice < activeView.minPrice || rowBotPrice > activeView.maxPrice) {
        continue;
      }
      const val = matrix.activeProfile[r];
      const norm = val / matrix.maxProfileUsd;
      const barW = Math.max(1, norm * (PROFILE_W - 6));
      const yTop = priceToY(rowTopPrice);
      const yBot = priceToY(rowBotPrice);
      const rowPrice = rowBotPrice + matrixRowPriceStep * 0.5;
      ctx.fillStyle =
        rowPrice >= lastPrice
          ? `rgba(244, 63, 94, ${0.25 + norm * 0.7})`
          : `rgba(52, 211, 153, ${0.25 + norm * 0.7})`;
      ctx.fillRect(profX, yTop, barW, Math.max(1, yBot - yTop - 0.5));
    }
    ctx.restore();

    // Current price pill on right axis (if within visible vertical bounds)
    if (lastY >= PAD_TOP && lastY <= PAD_TOP + plotH) {
      ctx.fillStyle = "#f5a623";
      ctx.fillRect(PAD_LEFT + plotW + PROFILE_W + 4, lastY - 9, 86, 18);
      ctx.fillStyle = "#0b0f17";
      ctx.font = "bold 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(fmtPrice(lastPrice), PAD_LEFT + plotW + PROFILE_W + 8, lastY);
    }

    // 6. Bottom time axis labels
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "rgba(148, 163, 184, 0.85)";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const compactTime = plotW < 440;
    const minSpacing = compactTime ? 72 : 96;
    const maxTicks = Math.max(2, Math.floor(plotW / Math.max(86, minSpacing)));
    const timeStep = Math.max(1, Math.ceil(visCols / maxTicks));
    let lastLabelX = -Infinity;
    for (let col = firstCol; col <= lastCol; col += timeStep) {
      const cx = colToX(col + 0.5);
      if (cx < PAD_LEFT + 28 || cx > PAD_LEFT + plotW - 28) continue;
      if (cx - lastLabelX < minSpacing) continue;
      ctx.fillText(
        fmtTime(matrix.candles[col].time, timeframe, compactTime),
        cx,
        CANVAS_HEIGHT - PAD_BOTTOM + 8
      );
      lastLabelX = cx;
    }
  }, [matrix, thermalBitmap, activeView, canvasWidth, timeframe, hover, dragging]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (dragging || !matrix || !activeView || !canvasRef.current) return;
    const clientX = e.clientX;
    const clientY = e.clientY;
    if (hoverRafRef.current) return;
    hoverRafRef.current = requestAnimationFrame(() => {
      hoverRafRef.current = 0;
      const canvas = canvasRef.current;
      if (!canvas || !matrix || !activeView) return;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;
      const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
      const plotH = CANVAS_HEIGHT - PAD_TOP - PAD_BOTTOM;

      if (
        x < PAD_LEFT ||
        x > PAD_LEFT + plotW ||
        y < PAD_TOP ||
        y > PAD_TOP + plotH
      ) {
        setHover((prev) => (prev === null ? prev : null));
        return;
      }

      const visCols = Math.max(1, activeView.endCol - activeView.startCol);
      const col = Math.min(
        matrix.candles.length - 1,
        Math.max(
          0,
          Math.floor(activeView.startCol + ((x - PAD_LEFT) / plotW) * visCols)
        )
      );
      const viewPriceSpan = activeView.maxPrice - activeView.minPrice;
      const price =
        activeView.maxPrice - ((y - PAD_TOP) / plotH) * viewPriceSpan;
      const matrixPriceSpan = matrix.maxPrice - matrix.minPrice;
      const row = Math.min(
        ROWS - 1,
        Math.max(0, Math.floor(((price - matrix.minPrice) / matrixPriceSpan) * ROWS))
      );
      const usd = matrix.grid[col][row];

      setHover({
        x,
        y,
        col,
        row,
        price,
        usd,
        candle: matrix.candles[col],
      });
    });
  };

  const currentPrice =
    matrix?.candles[matrix.candles.length - 1]?.close ??
    heatmap?.currentPrice ??
    null;

  return (
    <div className="space-y-3">
      {/* Compact Stats & Zoom Controls Header (synced automatically to main chart timeframe) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-muted">
          Current Price:{" "}
          <span className="font-mono font-semibold text-ink">
            {currentPrice ? `$${fmtPrice(currentPrice)}` : "—"}
          </span>
          {heatmap?.openInterestUsd ? (
            <>
              {" "}
              · Open Interest:{" "}
              <span className="font-mono font-semibold text-ink">
                {fmtUsd(heatmap.openInterestUsd)}
              </span>
            </>
          ) : null}
          {matrix?.peakShort ? (
            <>
              {" "}
              · Top Short Cluster:{" "}
              <span className="font-mono font-semibold text-rose-500 dark:text-rose-400">
                ${fmtPrice(matrix.peakShort.price)} ({fmtUsd(matrix.peakShort.usd)})
              </span>
            </>
          ) : null}
          {matrix?.peakLong ? (
            <>
              {" "}
              · Top Long Cluster:{" "}
              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                ${fmtPrice(matrix.peakLong.price)} ({fmtUsd(matrix.peakLong.usd)})
              </span>
            </>
          ) : null}
        </p>

        <div className="flex items-center gap-1.5 text-[11px]">
          <span
            className={`hidden rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold sm:inline-block ${
              isIndependent
                ? "bg-amber-500/15 text-amber-500"
                : "bg-emerald-500/12 text-emerald-500"
            }`}
          >
            {isIndependent ? "Independent" : "Synced"}
          </span>
          <button
            type="button"
            onClick={() => zoomBy(0.8)}
            title="Zoom in"
            className="rounded border border-subtle bg-surface-muted/60 px-2 py-0.5 font-mono font-bold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            title="Zoom out"
            className="rounded border border-subtle bg-surface-muted/60 px-2 py-0.5 font-mono font-bold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
          >
            −
          </button>
          <button
            type="button"
            disabled={!isZoomedOrPanned && !isIndependent}
            onClick={() => {
              setView(defaultView);
              setIsIndependent(false);
            }}
            title="Re-sync with main chart (or double-click heatmap)"
            className="rounded border border-subtle bg-surface-muted/60 px-2 py-0.5 font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink disabled:opacity-40"
          >
            Sync
          </button>
        </div>
      </div>

      {/* Interactive Thermal Canvas */}
      <div
        ref={containerRef}
        className="relative w-full overflow-hidden rounded-lg border border-subtle bg-[#0d0b1e]"
      >
        {loading ? (
          <div className="flex h-[440px] flex-col items-center justify-center gap-3 px-6">
            <span className="text-xs font-medium text-slate-300">
              Rendering 2D thermal liquidation heatmap for {symbol} ({timeframe})...
            </span>
            <div className="screener-scan-bar h-1 w-56 rounded-full" />
          </div>
        ) : error || !matrix ? (
          <div className="flex h-[440px] items-center justify-center px-4 text-center text-sm text-slate-400">
            {error || `No candle data available for ${symbol}.`}
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              style={{ width: canvasWidth, height: CANVAS_HEIGHT }}
              className={`block select-none ${
                dragging ? "cursor-grabbing" : "cursor-grab"
              }`}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseLeave={() => {
                setHover(null);
                if (wheelZoomActive) setWheelZoomActive(false);
              }}
              onDoubleClick={() => {
                setView(defaultView);
                setIsIndependent(false);
              }}
            />

            {/* Floating hover tooltip */}
            {hover && !dragging && (
              <div
                className="pointer-events-none absolute z-20 w-56 rounded-lg border border-slate-700 bg-slate-950/95 p-3 text-xs text-slate-200 shadow-xl backdrop-blur"
                style={{
                  left: Math.min(
                    Math.max(12, hover.x + 14),
                    Math.max(12, canvasWidth - 240)
                  ),
                  top: Math.max(12, Math.min(hover.y - 40, CANVAS_HEIGHT - 135)),
                }}
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                  <span className="font-mono font-semibold text-amber-400">
                    ${fmtPrice(hover.price)}
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {fmtTime(hover.candle.time, timeframe)}
                  </span>
                </div>
                <div className="mt-2 space-y-1">
                  <div className="flex justify-between">
                    <span className="text-slate-400">Est. Liquidity</span>
                    <span className="font-mono font-semibold text-yellow-300">
                      {fmtUsd(hover.usd)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Zone Side</span>
                    <span
                      className={
                        hover.price >= hover.candle.close
                          ? "font-medium text-rose-400"
                          : "font-medium text-emerald-400"
                      }
                    >
                      {hover.price >= hover.candle.close
                        ? "Short Liquidations"
                        : "Long Liquidations"}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-800 pt-1 text-[11px] text-slate-400">
                    <span>O {fmtPrice(hover.candle.open)}</span>
                    <span>C {fmtPrice(hover.candle.close)}</span>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Colorbar Legend & Interaction Hint */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-0.5">
        <div className="flex items-center gap-2.5 text-[11px] text-ink-muted">
          <span className="font-medium text-ink-secondary">
            Liquidity Intensity:
          </span>
          <span>Low</span>
          <div
            className="h-2.5 w-36 rounded-full border border-subtle"
            style={{
              background:
                "linear-gradient(90deg, #0d0b1e 0%, #1b1444 20%, #1d4e89 40%, #0e9fb0 60%, #4ade80 80%, #fde047 100%)",
            }}
          />
          <span className="font-mono text-ink">
            {matrix ? fmtUsd(matrix.maxCellUsd) : "High"}
          </span>
        </div>

        <p className="text-[11px] text-ink-muted">
          Click chart + Scroll (or Ctrl+Scroll) to zoom · Drag to pan ·
          Double-click to sync · Decision support only.
        </p>
      </div>
    </div>
  );
}
