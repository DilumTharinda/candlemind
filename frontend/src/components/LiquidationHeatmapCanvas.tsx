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

type LeverageFilter = "all" | "high" | "swing";

const ROWS = 180;
const CANVAS_HEIGHT = 450;
const PAD_LEFT = 58; // CoinGlass-style left vertical intensity colorbar + labels
const PAD_RIGHT = 98; // right price axis + profile histogram
const PAD_TOP = 16;
const PAD_BOTTOM = 30;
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
  const datePart = d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
  const timePart = d.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return `${datePart} ${timePart}`;
}

/** Exact CoinGlass Viridis colormap: deep purple (#440154) -> indigo -> blue -> teal -> emerald -> lime -> yellow */
function thermalRgb(t: number): [number, number, number] {
  const v = Math.max(0, Math.min(1, t));
  const stops: Array<[number, [number, number, number]]> = [
    [0.0, [68, 1, 84]], // #440154
    [0.16, [72, 36, 117]], // #482475
    [0.34, [59, 82, 139]], // #3b528b
    [0.54, [33, 145, 140]], // #21918c
    [0.74, [94, 201, 98]], // #5ec962
    [0.9, [181, 222, 43]], // #b5de2b
    [1.0, [253, 231, 37]], // #fde725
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
  return [253, 231, 37];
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
  grid: Float32Array[];
  activeProfile: Float32Array;
  maxCellUsd: number;
  scaleRefUsd: number;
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
  opts: {
    openInterestUsd: number | null;
    fundingRate: number | null;
    cmcVolume24hUsd: number | null;
    liquidations24hTotalUsd: number | null;
    liquidations24hLongUsd: number | null;
    liquidations24hShortUsd: number | null;
    clusters: LiquidationHeatmapDto["clusters"];
    leverageFilter: LeverageFilter;
  }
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

  const sortedCloses = candles.map((c) => c.close).sort((a, b) => a - b);
  const medianClose = sortedCloses[Math.floor(sortedCloses.length / 2)] || 1;
  const maxAllowedLow = medianClose * 0.55;
  const maxAllowedHigh = medianClose * 1.45;

  let lo = Infinity;
  let hi = -Infinity;
  let avgVol = 0;
  for (const c of candles) {
    // Clamp extreme single-wick anomalies to within 45% of median close for matrix bounds
    const clampedLow = Math.max(c.low, maxAllowedLow);
    const clampedHigh = Math.min(c.high, maxAllowedHigh);
    if (clampedLow < lo) lo = clampedLow;
    if (clampedHigh > hi) hi = clampedHigh;
    avgVol += c.volume;
  }
  avgVol = avgVol / candles.length || 1;

  const lastClose = candles[candles.length - 1].close;
  const span = Math.max(hi - lo, lastClose * 0.04);
  const pad = span * 0.14;
  const minPrice = Math.max(0.000001, lo - pad);
  const maxPrice = hi + pad;
  const priceStep = (maxPrice - minPrice) / ROWS;

  const priceToRow = (p: number) => Math.floor((p - minPrice) / priceStep);

  // Calibrate base pool using real OI, CMC 24h volume, and CMC 24h liquidation volume
  const cmcEstimatedOi =
    opts.cmcVolume24hUsd && opts.cmcVolume24hUsd > 0
      ? opts.cmcVolume24hUsd * 0.18
      : null;
  const liqBoostedPool =
    opts.liquidations24hTotalUsd && opts.liquidations24hTotalUsd > 0
      ? opts.liquidations24hTotalUsd * 12
      : null;
  const basePoolUsd =
    opts.openInterestUsd && opts.openInterestUsd > 0
      ? liqBoostedPool
        ? opts.openInterestUsd * 0.72 + liqBoostedPool * 0.28
        : opts.openInterestUsd
      : cmcEstimatedOi ??
        liqBoostedPool ??
        Math.max(2_000_000, avgVol * lastClose * 8);

  // Blend funding bias with real CMC 24h Long/Short liquidation ratio when available
  let longBias =
    opts.fundingRate !== null
      ? Math.max(0.75, Math.min(1.25, 1 + opts.fundingRate * 8))
      : 1;
  const lqL = opts.liquidations24hLongUsd ?? 0;
  const lqS = opts.liquidations24hShortUsd ?? 0;
  if (lqL + lqS > 0) {
    const cmcLongShare = lqL / (lqL + lqS);
    const cmcBias = Math.max(0.7, Math.min(1.3, 0.5 + cmcLongShare));
    longBias = longBias * 0.55 + cmcBias * 0.45;
  }
  const shortBias = 2 - longBias;

  const tiers =
    opts.leverageFilter === "high"
      ? [
          { dist: 0.009, weight: 0.44 }, // 100x
          { dist: 0.019, weight: 0.56 }, // 50x
        ]
      : opts.leverageFilter === "swing"
        ? [
            { dist: 0.038, weight: 0.54 }, // 25x
            { dist: 0.09, weight: 0.46 }, // 10x
          ]
        : [
            { dist: 0.009, weight: 0.16 }, // 100x
            { dist: 0.019, weight: 0.24 }, // 50x
            { dist: 0.038, weight: 0.34 }, // 25x
            { dist: 0.09, weight: 0.26 }, // 10x
          ];

  const accum = new Float32Array(ROWS);
  const grid: Float32Array[] = [];
  let maxCellUsd = 1;

  // Tight 3-row CoinGlass kernel so real pools appear as clear 5–8px bands with bright cores
  const depositBand = (centerRow: number, amount: number) => {
    for (const [offset, w] of [
      [-1, 0.24],
      [0, 0.52],
      [1, 0.24],
    ] as const) {
      const r = centerRow + offset;
      if (r >= 0 && r < ROWS) {
        accum[r] += amount * w;
      }
    }
  };

  // Seed initial real backend liquidation clusters (from live OI, order book, funding & CMC)
  const matchingClusters = opts.clusters.filter((cl) => {
    if (opts.leverageFilter === "all") return true;
    const levNum = parseFloat(cl.leverage);
    if (!Number.isFinite(levNum)) return true;
    return opts.leverageFilter === "high" ? levNum >= 50 : levNum <= 25;
  });

  if (matchingClusters.length > 0) {
    for (const cl of matchingClusters) {
      const cRow = priceToRow(cl.price);
      if (cRow >= 0 && cRow < ROWS) {
        depositBand(cRow, Math.max(0, cl.estimatedVolumeUsd) * 0.35);
      }
    }
  }

  for (let col = 0; col < candles.length; col++) {
    const c = candles[col];
    const volFactor = Math.max(0.4, Math.min(2.6, c.volume / avgVol));
    const perBarPool = (basePoolUsd / candles.length) * volFactor * 1.5;

    // Detect local swing high / low for real stop-liquidity bands
    const isSwingHigh =
      col >= 2 &&
      col <= candles.length - 3 &&
      c.high >= candles[col - 1].high &&
      c.high >= candles[col - 2].high &&
      c.high >= candles[col + 1].high &&
      c.high >= candles[col + 2].high;
    const isSwingLow =
      col >= 2 &&
      col <= candles.length - 3 &&
      c.low <= candles[col - 1].low &&
      c.low <= candles[col - 2].low &&
      c.low <= candles[col + 1].low &&
      c.low <= candles[col + 2].low;

    // Slow decay so untouched real levels persist cleanly to the right edge
    for (let r = 0; r < ROWS; r++) {
      accum[r] *= 0.994;
    }

    // Hard-wipe swept rows to carve a sharp #440154 channel around candlesticks and wicks
    const loRow = Math.max(0, Math.min(ROWS - 1, priceToRow(c.low)));
    const hiRow = Math.max(0, Math.min(ROWS - 1, priceToRow(c.high)));
    for (let r = loRow; r <= hiRow; r++) {
      accum[r] = 0;
    }

    // Deposit real leverage-tier pools derived from live candle volume & price
    const mid = (c.open + c.close) / 2;
    for (const tier of tiers) {
      const sRow = priceToRow(mid * (1 + tier.dist));
      const lRow = priceToRow(mid * (1 - tier.dist));

      depositBand(sRow, perBarPool * tier.weight * shortBias * (isSwingHigh ? 1.85 : 1));
      depositBand(lRow, perBarPool * tier.weight * longBias * (isSwingLow ? 1.85 : 1));
    }

    // Extra stop-hunt cluster bands just above swing highs / below swing lows
    if (isSwingHigh) {
      depositBand(priceToRow(c.high * 1.005), perBarPool * 1.55 * shortBias);
    }
    if (isSwingLow) {
      depositBand(priceToRow(c.low * 0.995), perBarPool * 1.55 * longBias);
    }

    // Anchor live backend clusters into the rightmost bar (cleared if already swept by price)
    if (col === candles.length - 1 && matchingClusters.length > 0) {
      for (const cl of matchingClusters) {
        const cRow = priceToRow(cl.price);
        if (cRow < 0 || cRow >= ROWS) continue;
        if (cl.side === "short_liquidations" && cl.price > c.high) {
          depositBand(cRow, Math.max(0, cl.estimatedVolumeUsd) * 0.45);
        } else if (cl.side === "long_liquidations" && cl.price < c.low) {
          depositBand(cRow, Math.max(0, cl.estimatedVolumeUsd) * 0.45);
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

  // Compute 98th percentile of non-zero cell values so single outliers cannot crush contrast
  const nonZeroSample: number[] = [];
  const sampleStride = Math.max(1, Math.floor((candles.length * ROWS) / 16000));
  let seen = 0;
  for (let col = 0; col < candles.length; col++) {
    const snap = grid[col];
    for (let r = 0; r < ROWS; r++) {
      const v = snap[r];
      if (v > 0) {
        if (seen % sampleStride === 0) nonZeroSample.push(v);
        seen++;
      }
    }
  }
  let scaleRefUsd = maxCellUsd;
  if (nonZeroSample.length >= 10) {
    nonZeroSample.sort((a, b) => a - b);
    const p98Idx = Math.min(
      nonZeroSample.length - 1,
      Math.floor(nonZeroSample.length * 0.98)
    );
    scaleRefUsd = Math.max(nonZeroSample[p98Idx], maxCellUsd * 0.15);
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
    scaleRefUsd,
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
  const [overPriceAxis, setOverPriceAxis] = useState(false);
  const [leverageFilter, setLeverageFilter] = useState<LeverageFilter>("all");
  const [thresholdPct, setThresholdPct] = useState(0);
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
    mode: "pan" | "y_zoom";
    startX: number;
    startY: number;
    origView: HeatmapViewport;
  } | null>(null);
  const [canvasWidth, setCanvasWidth] = useState(960);

  useEffect(() => {
    if (!subscribeVisibleRange) return;
    return subscribeVisibleRange((range) => {
      setSyncedRange(range);
    });
  }, [subscribeVisibleRange]);

  const hasExternalCandles = Boolean(externalCandles && externalCandles.length > 0);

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

  // Dynamic buffered window over effectiveCandles so panning left & zooming out never freeze
  const [sliceWindow, setSliceWindow] = useState<{ start: number; end: number }>({
    start: 0,
    end: 0,
  });

  useEffect(() => {
    const len = effectiveCandles.length;
    if (len === 0) {
      setSliceWindow((prev) =>
        prev.start === 0 && prev.end === 0 ? prev : { start: 0, end: 0 }
      );
      return;
    }

    const computeDesiredWindow = (
      from: number,
      to: number
    ): { start: number; end: number } => {
      let start = Math.max(0, Math.floor(from) - 120);
      let end = Math.min(len, Math.ceil(to) + 80);
      const minWin = Math.min(len, 320);
      if (end - start < minWin) {
        const extra = minWin - (end - start);
        const addLeft = Math.min(start, Math.ceil(extra / 2));
        start -= addLeft;
        end = Math.min(len, end + (extra - addLeft));
        if (end - start < minWin) {
          start = Math.max(0, end - minWin);
        }
      }
      if (end - start > 1200) {
        const center = (from + to) / 2;
        start = Math.max(0, Math.floor(center - 600));
        end = Math.min(len, start + 1200);
        start = Math.max(0, end - 1200);
      }
      return { start, end };
    };

    setSliceWindow((prev) => {
      if (prev.end === 0 || prev.end > len || prev.start >= len) {
        const next =
          syncedRange &&
          Number.isFinite(syncedRange.from) &&
          Number.isFinite(syncedRange.to)
            ? computeDesiredWindow(syncedRange.from, syncedRange.to)
            : { start: Math.max(0, len - 420), end: len };
        return next.start === prev.start && next.end === prev.end ? prev : next;
      }

      if (
        !syncedRange ||
        !Number.isFinite(syncedRange.from) ||
        !Number.isFinite(syncedRange.to)
      ) {
        // Keep trailing live bar visible when unsynced
        if (prev.end < len && len - prev.end <= 5) {
          const next = { start: Math.max(0, len - 420), end: len };
          return next.start === prev.start && next.end === prev.end ? prev : next;
        }
        return prev;
      }

      const nearLeftEdge = prev.start > 0 && syncedRange.from < prev.start + 30;
      const nearRightEdge = prev.end < len && syncedRange.to > prev.end - 10;
      if (!nearLeftEdge && !nearRightEdge) {
        return prev;
      }
      const next = computeDesiredWindow(syncedRange.from, syncedRange.to);
      return next.start === prev.start && next.end === prev.end ? prev : next;
    });
  }, [effectiveCandles.length, syncedRange]);

  const resolvedSlice = useMemo(() => {
    const len = effectiveCandles.length;
    if (len === 0) return { start: 0, end: 0 };
    if (sliceWindow.end === 0 || sliceWindow.end > len || sliceWindow.start >= len) {
      return { start: Math.max(0, len - 420), end: len };
    }
    return sliceWindow;
  }, [effectiveCandles.length, sliceWindow]);

  const slicedCandles = useMemo(
    () => effectiveCandles.slice(resolvedSlice.start, resolvedSlice.end),
    [effectiveCandles, resolvedSlice.start, resolvedSlice.end]
  );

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
      buildHeatmapMatrix(slicedCandles, {
        openInterestUsd: heatmap?.openInterestUsd ?? null,
        fundingRate: heatmap?.fundingRatePercent ?? null,
        cmcVolume24hUsd: heatmap?.cmcVolume24hUsd ?? null,
        liquidations24hTotalUsd: heatmap?.liquidations24hTotalUsd ?? null,
        liquidations24hLongUsd: heatmap?.liquidations24hLongUsd ?? null,
        liquidations24hShortUsd: heatmap?.liquidations24hShortUsd ?? null,
        clusters: heatmap?.clusters ?? [],
        leverageFilter,
      }),
    [
      slicedCandles,
      heatmap?.openInterestUsd,
      heatmap?.fundingRatePercent,
      heatmap?.cmcVolume24hUsd,
      heatmap?.liquidations24hTotalUsd,
      heatmap?.liquidations24hLongUsd,
      heatmap?.liquidations24hShortUsd,
      heatmap?.clusters,
      leverageFilter,
    ]
  );

  // Offscreen thermal bitmap using 98th-percentile contrast normalization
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
    const invScale = 1 / ((matrix.scaleRefUsd || matrix.maxCellUsd || 1) * 1.15);
    const cutoff = thresholdPct / 100;

    for (let col = 0; col < cols; col++) {
      const colData = matrix.grid[col];
      for (let r = 0; r < ROWS; r++) {
        const yRow = ROWS - 1 - r;
        const clamped = Math.max(0, Math.min(1, colData[r] * invScale));
        const rawNorm = Math.pow(clamped, 0.88);
        const norm =
          cutoff > 0
            ? Math.max(0, (rawNorm - cutoff) / Math.max(0.01, 1 - cutoff))
            : rawNorm;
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
  }, [matrix, thresholdPct]);

  const buildSyncedViewport = useCallback(
    (range: { from: number; to: number } | null | undefined): HeatmapViewport | null => {
      if (!matrix) return null;
      const total = matrix.candles.length;
      let startCol: number;
      let endCol: number;
      if (range && Number.isFinite(range.from) && Number.isFinite(range.to)) {
        const rFrom = range.from - resolvedSlice.start;
        const rTo = range.to - resolvedSlice.start;
        const rawSpan = Math.max(MIN_VISIBLE_BARS, rTo - rFrom);
        const minStart = -Math.max(10, rawSpan * 0.25);
        const maxEnd = total + Math.max(20, rawSpan * 0.45);
        startCol = Math.max(minStart, Math.min(maxEnd - MIN_VISIBLE_BARS, rFrom));
        endCol = Math.max(startCol + MIN_VISIBLE_BARS, Math.min(maxEnd, rTo));
      } else {
        const defaultSpan = Math.min(total, 110);
        startCol = Math.max(0, total - defaultSpan);
        endCol = total;
      }
      const { minPrice, maxPrice } = computePriceBoundsForCols(
        matrix.candles,
        Math.max(0, startCol),
        Math.min(total - 1, endCol),
        matrix.minPrice,
        matrix.maxPrice
      );
      return { startCol, endCol, minPrice, maxPrice };
    },
    [matrix, resolvedSlice.start]
  );

  const defaultView = useMemo<HeatmapViewport | null>(
    () => buildSyncedViewport(syncedRange),
    [buildSyncedViewport, syncedRange]
  );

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
      const requestedSpan = Math.max(MIN_VISIBLE_BARS, next.endCol - next.startCol);
      const maxSpanCols = Math.max(total * 1.45, MIN_VISIBLE_BARS);
      const span = Math.min(maxSpanCols, requestedSpan);
      const minStart = -Math.max(10, span * 0.25);
      const maxEnd = total + Math.max(20, span * 0.45);
      let startCol = next.startCol;
      let endCol = startCol + span;
      if (startCol < minStart) {
        startCol = minStart;
        endCol = startCol + span;
      }
      if (endCol > maxEnd) {
        endCol = maxEnd;
        startCol = Math.max(minStart, maxEnd - span);
      }

      const lastClose = matrix.candles[matrix.candles.length - 1]?.close ?? 1;
      const fullPriceSpan = Math.max(matrix.maxPrice - matrix.minPrice, lastClose * 0.02);
      // Tighter vertical zoom floor (0.6% of price or 1.5% of full range) so clusters zoom cleanly
      const minSpan = Math.max(lastClose * 0.006, fullPriceSpan * 0.015);
      const maxSpan = fullPriceSpan * 3.0;
      const curSpan = Math.max(minSpan, Math.min(maxSpan, next.maxPrice - next.minPrice));
      const midPrice = (next.minPrice + next.maxPrice) / 2;
      const clampedMid = Math.max(
        Math.max(0.000001, matrix.minPrice - fullPriceSpan * 0.6),
        Math.min(matrix.maxPrice + fullPriceSpan * 0.6, midPrice)
      );
      const minPrice = Math.max(0.000001, clampedMid - curSpan / 2);
      const maxPrice = minPrice + curSpan;

      return { startCol, endCol, minPrice, maxPrice };
    },
    [matrix]
  );

  const zoomBy = useCallback(
    (
      factor: number,
      anchorFracX = 0.5,
      anchorFracY = 0.5,
      mode: "x" | "y" | "both" = "x"
    ) => {
      if (!matrix || !activeView) return;
      setIsIndependent(true);
      setView((prev) => {
        const cur = prev ?? activeView;
        let next = cur;
        if (mode === "y" || mode === "both") {
          const curSpan = cur.maxPrice - cur.minPrice;
          const nextSpan = curSpan * factor;
          const anchorPrice = cur.maxPrice - anchorFracY * curSpan;
          const nextMax = anchorPrice + anchorFracY * nextSpan;
          const nextMin = nextMax - nextSpan;
          next = { ...next, minPrice: nextMin, maxPrice: nextMax };
        }
        if (mode === "x" || mode === "both") {
          const curCols = cur.endCol - cur.startCol;
          const nextCols = curCols * factor;
          const anchorCol = cur.startCol + anchorFracX * curCols;
          const nextStart = anchorCol - anchorFracX * nextCols;
          const nextEnd = nextStart + nextCols;
          next = { ...next, startCol: nextStart, endCol: nextEnd };
        }
        return clampViewport(next);
      });
    },
    [matrix, activeView, clampViewport]
  );

  const resetAutoY = useCallback(() => {
    if (!matrix || !activeView) return;
    const { minPrice, maxPrice } = computePriceBoundsForCols(
      matrix.candles,
      activeView.startCol,
      activeView.endCol,
      matrix.minPrice,
      matrix.maxPrice
    );
    setView({ ...activeView, minPrice, maxPrice });
  }, [matrix, activeView]);

  // Wheel listener: over price axis OR Shift+Scroll ALWAYS zooms vertically; Ctrl/Alt/clicked zooms plot
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !matrix) return;
    const onWheel = (e: WheelEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
      const plotH = CANVAS_HEIGHT - PAD_TOP - PAD_BOTTOM;
      const isOverAxis = x >= PAD_LEFT + plotW;

      if (
        !isOverAxis &&
        !wheelZoomActive &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        !e.altKey
      ) {
        return;
      }
      e.preventDefault();
      const anchorFracX = Math.max(0, Math.min(1, (x - PAD_LEFT) / plotW));
      const anchorFracY = Math.max(0, Math.min(1, (y - PAD_TOP) / plotH));
      const factor = e.deltaY > 0 ? 1.14 : 0.87;

      const mode: "x" | "y" | "both" = e.altKey
        ? "both"
        : isOverAxis || e.shiftKey
          ? "y"
          : "x";
      zoomBy(factor, anchorFracX, anchorFracY, mode);
    };

    canvas.addEventListener("wheel", onWheel, { passive: false });
    return () => canvas.removeEventListener("wheel", onWheel);
  }, [matrix, canvasWidth, zoomBy, wheelZoomActive]);

  // Mouse down: dragging right price axis performs smooth vertical Y-scale zoom; dragging plot pans X & Y
  const handleMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!activeView || e.button !== 0 || !canvasRef.current) return;
    e.preventDefault();
    if (!wheelZoomActive) setWheelZoomActive(true);
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
    const isAxisDrag = x >= PAD_LEFT + plotW;

    dragRef.current = {
      mode: isAxisDrag ? "y_zoom" : "pan",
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
        const priceSpan = d.origView.maxPrice - d.origView.minPrice;

        if (d.mode === "y_zoom") {
          // Dragging down expands price range (zoom out Y); dragging up compresses (zoom in Y)
          const factor = Math.exp(latestDy * 0.006);
          const mid = (d.origView.minPrice + d.origView.maxPrice) / 2;
          const nextSpan = priceSpan * factor;
          setView(
            clampViewport({
              ...d.origView,
              minPrice: mid - nextSpan / 2,
              maxPrice: mid + nextSpan / 2,
            })
          );
          return;
        }

        const colSpan = d.origView.endCol - d.origView.startCol;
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

  // Render CoinGlass-style thermal canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !matrix || !activeView) return;

    const dpr = window.devicePixelRatio || 1;
    const targetW = Math.round(canvasWidth * dpr);
    const targetH = Math.round(CANVAS_HEIGHT * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvasWidth, CANVAS_HEIGHT);

    // Clean dark slate outer axis gutters
    ctx.fillStyle = "#131722";
    ctx.fillRect(0, 0, canvasWidth, CANVAS_HEIGHT);

    const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
    const plotH = CANVAS_HEIGHT - PAD_TOP - PAD_BOTTOM;

    // Deep Viridis purple plot backdrop
    ctx.fillStyle = "#440154";
    ctx.fillRect(PAD_LEFT, PAD_TOP, plotW, plotH);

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

    // Left-edge vertical CoinGlass Viridis colorbar scale
    const barX = 12;
    const barW = 10;
    const grad = ctx.createLinearGradient(0, PAD_TOP, 0, PAD_TOP + plotH);
    grad.addColorStop(0.0, "#fde725");
    grad.addColorStop(0.1, "#b5de2b");
    grad.addColorStop(0.26, "#5ec962");
    grad.addColorStop(0.46, "#21918c");
    grad.addColorStop(0.66, "#3b528b");
    grad.addColorStop(0.84, "#482475");
    grad.addColorStop(1.0, "#440154");
    ctx.fillStyle = grad;
    ctx.fillRect(barX, PAD_TOP, barW, plotH);
    ctx.strokeStyle = "rgba(255,255,255,0.16)";
    ctx.strokeRect(barX, PAD_TOP, barW, plotH);

    ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "rgba(203, 213, 225, 0.78)";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(fmtUsd(matrix.scaleRefUsd * 1.15).replace("$", ""), barX + barW + 4, PAD_TOP);
    ctx.textBaseline = "middle";
    ctx.fillText(
      fmtUsd(matrix.scaleRefUsd * 0.575).replace("$", ""),
      barX + barW + 4,
      PAD_TOP + plotH * 0.5
    );
    ctx.textBaseline = "bottom";
    ctx.fillText("0", barX + barW + 4, PAD_TOP + plotH);

    // Clip thermal cells & candles to plot area
    ctx.save();
    ctx.beginPath();
    ctx.rect(PAD_LEFT, PAD_TOP, plotW, plotH);
    ctx.clip();

    if (thermalBitmap) {
      const totalCols = matrix.candles.length;
      const sx = Math.max(0, activeView.startCol);
      const ex = Math.min(totalCols, activeView.endCol);
      if (ex > sx) {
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

        // Razor-sharp horizontal CoinGlass bands (no vertical blurring)
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(thermalBitmap, sx, sy, sw, sh, dx, dy, dw, dh);
      }
    }

    const ticks = 6;

    // Candlesticks on top of Viridis matrix (pixel-snapped CoinGlass palette)
    const candleW = Math.max(2, Math.min(14, Math.round(colW * 0.72)));
    for (let col = firstCol; col <= lastCol; col++) {
      const c = matrix.candles[col];
      const cx = Math.round(colToX(col + 0.5)) + 0.5;
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const yHigh = Math.round(priceToY(c.high));
      const yLow = Math.round(priceToY(c.low));
      const up = c.close >= c.open;

      ctx.strokeStyle = up ? "#16c784" : "#ea3943";
      ctx.fillStyle = up ? "#16c784" : "#ea3943";
      ctx.lineWidth = 1;

      ctx.beginPath();
      ctx.moveTo(cx, yHigh);
      ctx.lineTo(cx, yLow);
      ctx.stroke();

      const bodyTop = Math.round(Math.min(yOpen, yClose));
      const bodyH = Math.max(1.5, Math.round(Math.abs(yClose - yOpen)));
      const bodyLeft = Math.round(cx - candleW / 2);
      ctx.fillRect(bodyLeft, bodyTop, candleW, bodyH);
    }

    // Subtle translucent white current price dashed line
    const lastPrice = matrix.candles[matrix.candles.length - 1].close;
    const lastY = priceToY(lastPrice);
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = "rgba(226, 232, 240, 0.5)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD_LEFT, lastY);
    ctx.lineTo(PAD_LEFT + plotW, lastY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Hover crosshair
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

    // Highlighted right price-axis background on hover
    if (overPriceAxis) {
      ctx.fillStyle = "rgba(148, 163, 184, 0.08)";
      ctx.fillRect(PAD_LEFT + plotW, PAD_TOP, PAD_RIGHT + PROFILE_W, plotH);
    }

    // Right-side price axis labels
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= ticks; i++) {
      const frac = i / ticks;
      const priceVal = activeView.minPrice + frac * viewPriceSpan;
      const y = PAD_TOP + (1 - frac) * plotH;
      ctx.fillStyle = "rgba(203, 213, 225, 0.82)";
      ctx.fillText(fmtPrice(priceVal), PAD_LEFT + plotW + PROFILE_W + 8, y);
    }

    // Right-edge active Liquidity Depth Histogram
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
          ? `rgba(244, 63, 94, ${0.25 + norm * 0.72})`
          : `rgba(52, 211, 153, ${0.25 + norm * 0.72})`;
      ctx.fillRect(profX, yTop, barW, Math.max(1, yBot - yTop - 0.5));
    }
    ctx.restore();

    // Current price pill on right axis
    if (lastY >= PAD_TOP && lastY <= PAD_TOP + plotH) {
      ctx.fillStyle = "#f5a623";
      ctx.fillRect(PAD_LEFT + plotW + PROFILE_W + 4, lastY - 9, 88, 18);
      ctx.fillStyle = "#0b0f17";
      ctx.font = "bold 11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(fmtPrice(lastPrice), PAD_LEFT + plotW + PROFILE_W + 8, lastY);
    }

    // Hover price pill on right axis
    if (hover && !dragging) {
      ctx.fillStyle = "#334155";
      ctx.fillRect(PAD_LEFT + plotW + PROFILE_W + 4, hover.y - 8, 88, 16);
      ctx.fillStyle = "#f8fafc";
      ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(fmtPrice(hover.price), PAD_LEFT + plotW + PROFILE_W + 8, hover.y);
    }

    // Bottom time axis labels (non-overlapping spacing)
    ctx.font = "10.5px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "rgba(148, 163, 184, 0.86)";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const compactTime = plotW < 460;
    const minSpacing = compactTime ? 86 : 128;
    const maxTicks = Math.max(2, Math.floor(plotW / minSpacing));
    const timeStep = Math.max(1, Math.ceil(visCols / maxTicks));
    let lastLabelX = -Infinity;
    for (let col = firstCol; col <= lastCol; col += timeStep) {
      const cx = colToX(col + 0.5);
      if (cx < PAD_LEFT + 36 || cx > PAD_LEFT + plotW - 36) continue;
      if (cx - lastLabelX < minSpacing) continue;
      ctx.fillText(
        fmtTime(matrix.candles[col].time, timeframe, compactTime),
        cx,
        CANVAS_HEIGHT - PAD_BOTTOM + 9
      );
      lastLabelX = cx;
    }
  }, [
    matrix,
    thermalBitmap,
    activeView,
    canvasWidth,
    timeframe,
    hover,
    dragging,
    overPriceAxis,
  ]);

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

      const isAxis = x >= PAD_LEFT + plotW && y >= PAD_TOP && y <= PAD_TOP + plotH;
      setOverPriceAxis((prev) => (prev === isAxis ? prev : isAxis));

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

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
    if (x >= PAD_LEFT + plotW) {
      resetAutoY();
    } else {
      setView(defaultView);
      setIsIndependent(false);
    }
  };

  const currentPrice =
    matrix?.candles[matrix.candles.length - 1]?.close ??
    heatmap?.currentPrice ??
    null;

  const hasCmcData = Boolean(
    heatmap?.liquidationSource === "coinmarketcap" ||
      heatmap?.cmcVolume24hUsd ||
      heatmap?.cmcMarketCapUsd
  );

  return (
    <div className="space-y-3">
      {/* CoinGlass-Style Stats & Controls Toolbar */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
          {hasCmcData && (
            <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-brand-text">
              CMC Calibrated
            </span>
          )}
          <span>
            Price:{" "}
            <strong className="font-mono text-ink">
              {currentPrice ? `$${fmtPrice(currentPrice)}` : "—"}
            </strong>
          </span>
          {heatmap?.openInterestUsd ? (
            <span>
              · OI:{" "}
              <strong className="font-mono text-ink">
                {fmtUsd(heatmap.openInterestUsd)}
              </strong>
            </span>
          ) : null}
          {matrix?.peakShort ? (
            <span>
              · Short Pool:{" "}
              <strong className="font-mono text-rose-400">
                ${fmtPrice(matrix.peakShort.price)} ({fmtUsd(matrix.peakShort.usd)})
              </strong>
            </span>
          ) : null}
          {matrix?.peakLong ? (
            <span>
              · Long Pool:{" "}
              <strong className="font-mono text-emerald-400">
                ${fmtPrice(matrix.peakLong.price)} ({fmtUsd(matrix.peakLong.usd)})
              </strong>
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {/* Leverage Filter Pills */}
          <div className="inline-flex rounded-lg border border-subtle bg-surface-muted/50 p-0.5 text-[10px] font-semibold">
            {(
              [
                { id: "all", label: "All Lev" },
                { id: "high", label: "50x–100x" },
                { id: "swing", label: "10x–25x" },
              ] as Array<{ id: LeverageFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLeverageFilter(opt.id)}
                className={`rounded-md px-2 py-0.5 transition ${
                  leverageFilter === opt.id
                    ? "bg-surface text-ink shadow-sm"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Intensity Cutoff Slider */}
          <label className="hidden items-center gap-1.5 text-[10px] text-ink-muted sm:inline-flex">
            <span>Threshold</span>
            <input
              type="range"
              min={0}
              max={60}
              step={5}
              value={thresholdPct}
              onChange={(e) => setThresholdPct(Number(e.target.value))}
              className="w-16 accent-amber-400"
            />
          </label>

          {/* X & Y Zoom Controls */}
          <div className="flex items-center gap-1">
            <span
              className={`hidden rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold xl:inline-block ${
                isIndependent
                  ? "bg-amber-500/15 text-amber-500"
                  : "bg-emerald-500/12 text-emerald-500"
              }`}
            >
              {isIndependent ? "Independent" : "Synced"}
            </span>
            <button
              type="button"
              onClick={() => zoomBy(0.8, 0.5, 0.5, "x")}
              title="Zoom in horizontally (time)"
              className="rounded border border-subtle bg-surface-muted/60 px-2 py-0.5 font-mono font-bold text-ink-secondary hover:border-brand/50 hover:text-ink"
            >
              +
            </button>
            <button
              type="button"
              onClick={() => zoomBy(1.25, 0.5, 0.5, "x")}
              title="Zoom out horizontally (time)"
              className="rounded border border-subtle bg-surface-muted/60 px-2 py-0.5 font-mono font-bold text-ink-secondary hover:border-brand/50 hover:text-ink"
            >
              −
            </button>
            <button
              type="button"
              onClick={() => zoomBy(0.78, 0.5, 0.5, "y")}
              title="Zoom in vertically (price axis)"
              className="rounded border border-subtle bg-surface-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-secondary hover:border-brand/50 hover:text-ink"
            >
              Y+
            </button>
            <button
              type="button"
              onClick={() => zoomBy(1.28, 0.5, 0.5, "y")}
              title="Zoom out vertically (price axis)"
              className="rounded border border-subtle bg-surface-muted/60 px-1.5 py-0.5 font-mono text-[10px] font-bold text-ink-secondary hover:border-brand/50 hover:text-ink"
            >
              Y−
            </button>
            <button
              type="button"
              onClick={resetAutoY}
              title="Auto-fit vertical price scale"
              className="rounded border border-subtle bg-surface-muted/60 px-1.5 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink"
            >
              Auto Y
            </button>
            <button
              type="button"
              disabled={!isZoomedOrPanned && !isIndependent}
              onClick={() => {
                setView(defaultView);
                setIsIndependent(false);
              }}
              title="Re-sync with main chart (or double-click heatmap)"
              className="rounded border border-subtle bg-surface-muted/60 px-2 py-0.5 text-[10px] font-semibold text-ink-secondary hover:border-brand/50 hover:text-ink disabled:opacity-40"
            >
              Sync
            </button>
          </div>
        </div>
      </div>

      {/* Interactive Thermal Canvas */}
      <div
        ref={containerRef}
        className="relative w-full overflow-hidden rounded-lg border border-subtle bg-[#131722]"
      >
        {loading ? (
          <div className="flex h-[450px] flex-col items-center justify-center gap-3 px-6">
            <span className="text-xs font-medium text-slate-300">
              Rendering CoinGlass-style liquidation heatmap for {symbol} ({timeframe})...
            </span>
            <div className="screener-scan-bar h-1 w-56 rounded-full" />
          </div>
        ) : error || !matrix ? (
          <div className="flex h-[450px] items-center justify-center px-4 text-center text-sm text-slate-400">
            {error || `No candle data available for ${symbol}.`}
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              style={{ width: canvasWidth, height: CANVAS_HEIGHT }}
              className={`block select-none ${
                dragging
                  ? dragRef.current?.mode === "y_zoom"
                    ? "cursor-ns-resize"
                    : "cursor-grabbing"
                  : overPriceAxis
                    ? "cursor-ns-resize"
                    : "cursor-grab"
              }`}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseLeave={() => {
                setHover(null);
                setOverPriceAxis(false);
                if (wheelZoomActive) setWheelZoomActive(false);
              }}
              onDoubleClick={handleDoubleClick}
            />

            {/* Floating CoinGlass-style bottom-center zoom pill */}
            <div
              className="pointer-events-auto absolute z-10 inline-flex -translate-x-1/2 items-center gap-0.5 rounded-md border border-white/10 bg-slate-950/65 px-1 py-0.5 text-xs text-slate-200 shadow-lg backdrop-blur-sm"
              style={{
                left:
                  PAD_LEFT +
                  Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W) / 2,
                bottom: PAD_BOTTOM + 8,
              }}
            >
              <button
                type="button"
                onClick={() => zoomBy(0.8, 0.5, 0.5, "x")}
                title="Zoom in"
                className="rounded px-2 py-0.5 font-mono text-sm leading-none transition hover:bg-white/10 hover:text-white"
              >
                +
              </button>
              <button
                type="button"
                onClick={() => zoomBy(1.25, 0.5, 0.5, "x")}
                title="Zoom out"
                className="rounded px-2 py-0.5 font-mono text-sm leading-none transition hover:bg-white/10 hover:text-white"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => {
                  setView(defaultView);
                  setIsIndependent(false);
                }}
                title="Fit / Sync chart"
                className="rounded px-1.5 py-0.5 transition hover:bg-white/10 hover:text-white"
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
                  <path d="M8 3H5a2 2 0 0 0-2 2v3" />
                  <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
                  <path d="M3 16v3a2 2 0 0 0 2 2h3" />
                  <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
                </svg>
              </button>
            </div>

            {hover && !dragging && (
              <div
                className="pointer-events-none absolute z-20 w-56 rounded-lg border border-slate-700 bg-slate-950/95 p-3 text-xs text-slate-200 shadow-xl backdrop-blur"
                style={{
                  left: Math.min(
                    Math.max(PAD_LEFT + 8, hover.x + 14),
                    Math.max(PAD_LEFT + 8, canvasWidth - 240)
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

      {/* Footer Hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-ink-muted">
        <span>
          Drag/Scroll right price axis (or Shift+Scroll / Y+ Y−) for vertical zoom ·
          Double-click axis for Auto Y · Double-click chart to Sync.
        </span>
        <span>
          {hasCmcData
            ? "Calibrated with CoinMarketCap 24h volume & liquidation totals."
            : "Estimated leverage clusters — decision support only."}
        </span>
      </div>
    </div>
  );
}
