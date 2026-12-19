import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";

import {
  type LiquidationHeatmapDto,
  type MarketCandleDto,
  type MarketCategory,
  fetchMarketCandles,
} from "../lib/api";

interface Props {
  symbol: string;
  market: MarketCategory;
  heatmap: LiquidationHeatmapDto | null;
}

type HeatmapTimeframe = "15m" | "1h" | "4h" | "1d";

const ROWS = 64;

function fmtUsd(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return "—";
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) return `$${(val / 1_000).toFixed(1)}K`;
  return `$${val.toFixed(0)}`;
}

function fmtPrice(p: number): string {
  if (!Number.isFinite(p)) return "—";
  if (p >= 1000) return p.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (p >= 1) return p.toFixed(2);
  return p.toFixed(4);
}

function fmtTime(sec: number, tf: HeatmapTimeframe): string {
  const d = new Date(sec * 1000);
  if (tf === "1d") {
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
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

function buildHeatmapMatrix(
  rawCandles: MarketCandleDto[],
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

  const priceToRow = (p: number) =>
    Math.floor((p - minPrice) / priceStep);

  // Base liquidity pool: use live Open Interest if available, otherwise estimate from candle dollar volume
  const basePoolUsd =
    openInterestUsd && openInterestUsd > 0
      ? openInterestUsd
      : Math.max(2_000_000, avgVol * lastClose * 8);

  const longBias =
    fundingRate !== null ? Math.max(0.75, Math.min(1.25, 1 + fundingRate * 8)) : 1;
  const shortBias = 2 - longBias;

  // Leverage liquidation offsets (approximate distance from entry)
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

    // 1. Decay slightly over time
    for (let r = 0; r < ROWS; r++) {
      accum[r] *= 0.988;
    }

    // 2. Sweep / liquidate buckets touched by current candle's [low, high]
    const loRow = Math.max(0, Math.min(ROWS - 1, priceToRow(c.low)));
    const hiRow = Math.max(0, Math.min(ROWS - 1, priceToRow(c.high)));
    for (let r = loRow; r <= hiRow; r++) {
      accum[r] *= 0.12;
    }

    // 3. Add newly opened leveraged positions' liquidation levels above & below candle
    const mid = (c.open + c.close) / 2;
    for (const tier of tiers) {
      const shortLiqPrice = mid * (1 + tier.dist);
      const longLiqPrice = mid * (1 - tier.dist);

      const sRow = priceToRow(shortLiqPrice);
      const lRow = priceToRow(longLiqPrice);

      const sAdd = perBarPool * tier.weight * shortBias;
      const lAdd = perBarPool * tier.weight * longBias;

      // Distribute across 3 adjacent buckets for realistic thermal bands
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

    // Snapshot this column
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

export function LiquidationHeatmapCanvas({ symbol, market, heatmap }: Props) {
  const [timeframe, setTimeframe] = useState<HeatmapTimeframe>("1h");
  const [candles, setCandles] = useState<MarketCandleDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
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
  const [canvasWidth, setCanvasWidth] = useState(960);

  // Fetch live candles for any symbol & market category
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchMarketCandles(symbol, timeframe, 96, market)
      .then((res) => {
        if (!cancelled) setCandles(res.candles);
      })
      .catch(() => {
        if (!cancelled) {
          setCandles([]);
          setError(`Unable to load live price history for ${symbol}.`);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [symbol, market, timeframe]);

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
        candles,
        heatmap?.openInterestUsd ?? null,
        heatmap?.fundingRatePercent ?? null
      ),
    [candles, heatmap?.openInterestUsd, heatmap?.fundingRatePercent]
  );

  const CANVAS_HEIGHT = 440;
  const PAD_LEFT = 12;
  const PAD_RIGHT = 96; // price axis + right-edge liquidity profile
  const PAD_TOP = 16;
  const PAD_BOTTOM = 28;
  const PROFILE_W = 46;

  // Draw thermal heatmap + candlestick overlay + axes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !matrix) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = canvasWidth * dpr;
    canvas.height = CANVAS_HEIGHT * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, canvasWidth, CANVAS_HEIGHT);

    // Thermal backdrop
    ctx.fillStyle = "#0d0b1e";
    ctx.fillRect(0, 0, canvasWidth, CANVAS_HEIGHT);

    const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
    const plotH = CANVAS_HEIGHT - PAD_TOP - PAD_BOTTOM;
    const cols = matrix.candles.length;
    const colW = plotW / cols;
    const rowH = plotH / ROWS;

    // 1. Render 2D thermal cells
    for (let col = 0; col < cols; col++) {
      const colData = matrix.grid[col];
      const x = PAD_LEFT + col * colW;
      for (let r = 0; r < ROWS; r++) {
        // Gamma-boost lower intensities slightly so clusters glow cleanly
        const norm = Math.pow(colData[r] / matrix.maxCellUsd, 0.72);
        const [red, green, blue] = thermalRgb(norm);
        ctx.fillStyle = `rgb(${red},${green},${blue})`;
        const y = PAD_TOP + (ROWS - 1 - r) * rowH;
        ctx.fillRect(x, y, Math.ceil(colW) + 0.5, Math.ceil(rowH) + 0.5);
      }
    }

    // 2. Subtle grid lines & right-side price axis labels
    const priceSpan = matrix.maxPrice - matrix.minPrice;
    const priceToY = (p: number) =>
      PAD_TOP + (1 - (p - matrix.minPrice) / priceSpan) * plotH;

    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";

    const ticks = 6;
    for (let i = 0; i <= ticks; i++) {
      const frac = i / ticks;
      const priceVal = matrix.minPrice + frac * priceSpan;
      const y = PAD_TOP + (1 - frac) * plotH;

      ctx.strokeStyle = "rgba(255,255,255,0.06)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(PAD_LEFT, y);
      ctx.lineTo(PAD_LEFT + plotW + PROFILE_W, y);
      ctx.stroke();

      ctx.fillStyle = "rgba(203, 213, 225, 0.75)";
      ctx.fillText(fmtPrice(priceVal), PAD_LEFT + plotW + PROFILE_W + 8, y);
    }

    // 3. Draw Candlesticks on top of thermal matrix
    const candleW = Math.max(2, Math.min(8, colW * 0.65));
    for (let col = 0; col < cols; col++) {
      const c = matrix.candles[col];
      const cx = PAD_LEFT + (col + 0.5) * colW;
      const yOpen = priceToY(c.open);
      const yClose = priceToY(c.close);
      const yHigh = priceToY(c.high);
      const yLow = priceToY(c.low);
      const up = c.close >= c.open;

      ctx.strokeStyle = up ? "#22c55e" : "#f43f5e";
      ctx.fillStyle = up ? "#22c55e" : "#f43f5e";
      ctx.lineWidth = 1.2;

      // Wick
      ctx.beginPath();
      ctx.moveTo(cx, yHigh);
      ctx.lineTo(cx, yLow);
      ctx.stroke();

      // Body
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1.5, Math.abs(yClose - yOpen));
      ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);
    }

    // 4. Current price dashed line & badge
    const lastPrice = matrix.candles[cols - 1].close;
    const lastY = priceToY(lastPrice);
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = "#f5a623";
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(PAD_LEFT, lastY);
    ctx.lineTo(PAD_LEFT + plotW + PROFILE_W, lastY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Current price pill on right axis
    ctx.fillStyle = "#f5a623";
    ctx.fillRect(PAD_LEFT + plotW + PROFILE_W + 4, lastY - 9, 86, 18);
    ctx.fillStyle = "#0b0f17";
    ctx.font = "bold 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillText(fmtPrice(lastPrice), PAD_LEFT + plotW + PROFILE_W + 8, lastY);

    // 5. Right-edge active Liquidity Depth Histogram
    const profX = PAD_LEFT + plotW + 2;
    for (let r = 0; r < ROWS; r++) {
      const val = matrix.activeProfile[r];
      const norm = val / matrix.maxProfileUsd;
      const barW = Math.max(1, norm * (PROFILE_W - 6));
      const y = PAD_TOP + (ROWS - 1 - r) * rowH;
      const rowPrice = matrix.minPrice + ((r + 0.5) / ROWS) * priceSpan;
      ctx.fillStyle =
        rowPrice >= lastPrice
          ? `rgba(244, 63, 94, ${0.25 + norm * 0.7})`
          : `rgba(52, 211, 153, ${0.25 + norm * 0.7})`;
      ctx.fillRect(profX, y, barW, Math.max(1, rowH - 0.5));
    }

    // 6. Bottom time axis labels
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.fillStyle = "rgba(148, 163, 184, 0.85)";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    const timeStep = Math.max(1, Math.floor(cols / 6));
    for (let col = 0; col < cols; col += timeStep) {
      const cx = PAD_LEFT + (col + 0.5) * colW;
      ctx.fillText(
        fmtTime(matrix.candles[col].time, timeframe),
        cx,
        CANVAS_HEIGHT - PAD_BOTTOM + 8
      );
    }

    // 7. Interactive hover crosshair
    if (hover) {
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
  }, [matrix, canvasWidth, timeframe, hover]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!matrix || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const plotW = Math.max(100, canvasWidth - PAD_LEFT - PAD_RIGHT - PROFILE_W);
    const plotH = CANVAS_HEIGHT - PAD_TOP - PAD_BOTTOM;

    if (
      x < PAD_LEFT ||
      x > PAD_LEFT + plotW ||
      y < PAD_TOP ||
      y > PAD_TOP + plotH
    ) {
      setHover(null);
      return;
    }

    const col = Math.min(
      matrix.candles.length - 1,
      Math.max(0, Math.floor(((x - PAD_LEFT) / plotW) * matrix.candles.length))
    );
    const rowFromTop = Math.min(
      ROWS - 1,
      Math.max(0, Math.floor(((y - PAD_TOP) / plotH) * ROWS))
    );
    const row = ROWS - 1 - rowFromTop;
    const priceSpan = matrix.maxPrice - matrix.minPrice;
    const price = matrix.minPrice + ((row + 0.5) / ROWS) * priceSpan;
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
  };

  const chartPath = `/chart/${encodeURIComponent(symbol.replace("/", "-"))}?market=${market}`;
  const currentPrice =
    matrix?.candles[matrix.candles.length - 1]?.close ??
    heatmap?.currentPrice ??
    null;

  return (
    <div className="rounded-xl border border-subtle bg-surface p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
      {/* Header row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-ink">
              2D Liquidation Heat Map — {symbol}
            </h2>
            <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-secondary">
              {market}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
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
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Timeframe selector */}
          <div className="flex items-center gap-1 rounded-full border border-subtle bg-surface-muted p-0.5">
            {(["15m", "1h", "4h", "1d"] as const).map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setTimeframe(tf)}
                className={`rounded-full px-2.5 py-1 text-xs font-semibold transition ${
                  timeframe === tf
                    ? "bg-brand/20 text-brand-text"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          <Link
            to={chartPath}
            className="rounded-lg border border-brand/50 bg-brand/15 px-3 py-1.5 text-xs font-semibold text-brand-text transition hover:bg-brand/25"
          >
            Open Chart →
          </Link>
        </div>
      </div>

      {/* Thermal Canvas */}
      <div
        ref={containerRef}
        className="relative w-full overflow-hidden rounded-lg border border-subtle bg-[#0d0b1e]"
      >
        {loading ? (
          <div className="flex h-[440px] items-center justify-center text-sm text-slate-400">
            Rendering 2D thermal liquidation heatmap for {symbol}...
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
              className="block cursor-crosshair"
              onMouseMove={handleMouseMove}
              onMouseLeave={() => setHover(null)}
            />

            {/* Floating hover tooltip */}
            {hover && (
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
                  <div className="flex justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-800">
                    <span>O {fmtPrice(hover.candle.open)}</span>
                    <span>C {fmtPrice(hover.candle.close)}</span>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Colorbar Legend & Disclaimer */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="flex items-center gap-2.5 text-[11px] text-ink-muted">
          <span className="font-medium text-ink-secondary">Liquidity Intensity:</span>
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
          2D thermal liquidity &amp; leveraged liquidation density modeled from live
          OHLCV, open interest, and funding rate — decision support only.
        </p>
      </div>
    </div>
  );
}
