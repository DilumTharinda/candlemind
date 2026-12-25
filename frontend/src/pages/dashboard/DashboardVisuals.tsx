/* eslint-disable react-refresh/only-export-components */
import { useId } from "react";

export const DEFAULT_WATCHLIST_SYMBOLS = [
  "ETH/USDT:SPOT",
  "DOGE/USDT:SPOT",
  "SOL/USDT:SPOT",
  "BTC/USDT:SPOT",
];

export const COIN_AVATAR_COLORS: Record<string, string> = {
  BTC: "bg-amber-500/20 text-amber-500 border-amber-500/40",
  ETH: "bg-indigo-500/20 text-indigo-500 border-indigo-500/40 dark:text-indigo-400",
  SOL: "bg-teal-500/20 text-teal-600 border-teal-500/40 dark:text-teal-400",
  XRP: "bg-amber-400/20 text-amber-600 border-amber-400/40 dark:text-amber-300",
  BNB: "bg-yellow-500/20 text-yellow-600 border-yellow-500/40 dark:text-yellow-400",
  DOGE: "bg-amber-500/20 text-amber-600 border-amber-500/40 dark:text-amber-300",
  ADA: "bg-sky-500/20 text-sky-600 border-sky-500/40 dark:text-sky-400",
  LTC: "bg-blue-500/20 text-blue-600 border-blue-500/40 dark:text-blue-400",
  NEAR: "bg-emerald-500/20 text-emerald-600 border-emerald-500/40 dark:text-emerald-400",
  SUI: "bg-cyan-500/20 text-cyan-600 border-cyan-500/40 dark:text-cyan-400",
};

export function CoinAvatar({ symbol }: { symbol: string }) {
  const base =
    symbol.split("/")[0]?.replace(/[^A-Z0-9]/gi, "").toUpperCase() ||
    symbol.slice(0, 3).toUpperCase();
  const colorCls =
    COIN_AVATAR_COLORS[base] ??
    "bg-brand/15 text-brand-text border-brand/35";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border font-mono text-[10px] font-extrabold tracking-tight ${colorCls}`}
    >
      {base.slice(0, 3)}
    </span>
  );
}

export function MiniSparkline({
  points,
  tone,
  referenceValue,
  width = 88,
  height = 32,
  showEndpoint = false,
  loading = false,
}: {
  points: number[] | undefined;
  tone: "bull" | "bear" | "gold";
  referenceValue?: number | null;
  width?: number;
  height?: number;
  showEndpoint?: boolean;
  loading?: boolean;
}) {
  const gradId = useId();

  if (loading) {
    return (
      <div
        style={{ width, height }}
        className="screener-shimmer shrink-0 rounded-md"
      />
    );
  }

  const valid = (points ?? []).filter((n) => Number.isFinite(n));
  if (valid.length < 2) {
    return (
      <div
        style={{ width, height }}
        className="flex shrink-0 items-center justify-center"
      >
        <div className="h-[1px] w-full border-t border-dashed border-subtle" />
      </div>
    );
  }

  const strokeColor =
    tone === "bull" ? "#10b981" : tone === "bear" ? "#f43f5e" : "#f59e0b";

  const padX = 2;
  const padY = 4;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const allVals =
    referenceValue !== undefined &&
    referenceValue !== null &&
    Number.isFinite(referenceValue)
      ? [...valid, referenceValue]
      : valid;
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const span = maxVal - minVal || Math.abs(maxVal) * 0.01 || 1;

  const coords = valid.map((val, idx) => {
    const x = padX + (idx / (valid.length - 1)) * innerW;
    const y = padY + (1 - (val - minVal) / span) * innerH;
    return { x, y };
  });

  const lineD = coords
    .map((pt, i) => `${i === 0 ? "M" : "L"}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(" ");
  const last = coords[coords.length - 1];
  const first = coords[0];
  const areaD = `${lineD} L${last.x.toFixed(1)},${height} L${first.x.toFixed(1)},${height} Z`;

  const refY =
    referenceValue !== undefined &&
    referenceValue !== null &&
    Number.isFinite(referenceValue)
      ? padY + (1 - (referenceValue - minVal) / span) * innerH
      : null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>

      {refY !== null && (
        <line
          x1={padX}
          y1={refY}
          x2={width - padX}
          y2={refY}
          stroke={strokeColor}
          strokeOpacity="0.35"
          strokeWidth="1"
          strokeDasharray="2 2"
        />
      )}

      <path
        d={areaD}
        fill={`url(#${gradId})`}
        className="sparkline-area-animate"
      />
      <path
        d={lineD}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        pathLength={100}
        className="sparkline-path-animate"
      />

      {showEndpoint && (
        <>
          <circle
            cx={last.x}
            cy={last.y}
            r="4.5"
            fill={strokeColor}
            fillOpacity="0.24"
            className="animate-pulse"
          />
          <circle cx={last.x} cy={last.y} r="2.2" fill={strokeColor} />
        </>
      )}
    </svg>
  );
}

export function HitRateRing({ percent }: { percent: number | null }) {
  const value = percent === null ? 0 : Math.max(0, Math.min(100, percent));
  const color =
    percent === null
      ? "#64748b"
      : value >= 55
        ? "#f59e0b"
        : value >= 40
          ? "#f59e0b"
          : "#f43f5e";

  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 36 36"
      className="shrink-0 -rotate-90"
      aria-hidden="true"
    >
      <circle
        cx="18"
        cy="18"
        r="14"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        className="text-surface-muted"
      />
      <circle
        cx="18"
        cy="18"
        r="14"
        fill="none"
        stroke={color}
        strokeWidth="3.5"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray={`${value} 100`}
        style={{ transition: "stroke-dasharray 700ms ease" }}
      />
    </svg>
  );
}

