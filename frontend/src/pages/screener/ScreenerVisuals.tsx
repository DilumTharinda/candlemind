/* eslint-disable react-refresh/only-export-components */
export function extractBaseTicker(symbol: string): string {
  return symbol.split("/")[0]?.replace(/[^A-Z0-9]/gi, "").toUpperCase() || symbol.slice(0, 3).toUpperCase();
}

export const COIN_AVATAR_COLORS: Record<string, string> = {
  BTC: "bg-amber-500/20 text-amber-400 border-amber-500/40",
  ETH: "bg-indigo-500/20 text-indigo-400 border-indigo-500/40",
  SOL: "bg-teal-500/20 text-teal-400 border-teal-500/40",
  XRP: "bg-amber-400/20 text-amber-300 border-amber-400/40",
  BNB: "bg-yellow-500/20 text-yellow-400 border-yellow-500/40",
  SUI: "bg-sky-500/20 text-sky-400 border-sky-500/40",
  NEAR: "bg-emerald-500/20 text-emerald-400 border-emerald-500/40",
  LTC: "bg-blue-500/20 text-blue-400 border-blue-500/40",
  ADA: "bg-cyan-500/20 text-cyan-400 border-cyan-500/40",
  DOGE: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  AVAX: "bg-rose-500/20 text-rose-400 border-rose-500/40",
  LINK: "bg-blue-600/20 text-blue-400 border-blue-500/40",
};

export function CoinAvatar({
  symbol,
  size = "md",
}: {
  symbol: string;
  size?: "sm" | "md" | "lg";
}) {
  const base = extractBaseTicker(symbol);
  const colorCls =
    COIN_AVATAR_COLORS[base] ??
    "bg-brand/15 text-brand-text border-brand/35";
  const dim =
    size === "lg"
      ? "h-10 w-10 text-xs"
      : size === "sm"
        ? "h-6 w-6 text-[9px]"
        : "h-8 w-8 text-[10px]";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-full border font-mono font-extrabold tracking-tight ${dim} ${colorCls}`}
    >
      {base.slice(0, 3)}
    </span>
  );
}

export function MacroGaugeSvg({ score }: { score: number }) {
  const clamped = Math.max(-100, Math.min(100, score));
  const pct = ((clamped + 100) / 200) * 100;
  const angleDeg = -90 + (pct / 100) * 180;
  const activeColor =
    clamped > 15 ? "#10b981" : clamped < -15 ? "#f43f5e" : "#f59e0b";
  const regimeLabel =
    clamped > 15 ? "Risk-On" : clamped < -15 ? "Risk-Off" : "Neutral";

  return (
    <svg
      width="52"
      height="30"
      viewBox="0 0 52 30"
      className="shrink-0"
      role="img"
      aria-label={`Macro score ${clamped} out of 100 (${regimeLabel})`}
    >
      <title>
        Macro Regime: {regimeLabel} ({clamped > 0 ? "+" : ""}
        {clamped}/100)
      </title>
      {/* Background neutral semi-circle track */}
      <path
        d="M 6 26 A 20 20 0 0 1 46 26"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        strokeLinecap="round"
        className="text-surface-muted"
      />
      {/* Dynamic filled arc scaled to real score (-100..+100) */}
      <path
        d="M 6 26 A 20 20 0 0 1 46 26"
        fill="none"
        stroke={activeColor}
        strokeWidth="3.5"
        strokeLinecap="round"
        pathLength={100}
        strokeDasharray={`${Math.max(4, pct)} 100`}
        style={{ transition: "stroke-dasharray 500ms ease, stroke 300ms ease" }}
      />
      {/* Smoothly rotating needle */}
      <g
        style={{
          transform: `rotate(${angleDeg}deg)`,
          transformOrigin: "26px 26px",
          transition: "transform 500ms cubic-bezier(0.22, 1, 0.36, 1)",
        }}
      >
        <line
          x1="26"
          y1="26"
          x2="26"
          y2="10"
          stroke={activeColor}
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="26" cy="10" r="1.8" fill={activeColor} />
      </g>
      <circle cx="26" cy="26" r="2.5" className="fill-ink" />
    </svg>
  );
}

export function TrendSparkSvg({ bias }: { bias: string }) {
  const b = bias.toLowerCase();
  if (b.includes("bull")) {
    return (
      <svg width="34" height="20" viewBox="0 0 34 20" className="shrink-0 text-emerald-500">
        <polyline
          points="2,16 11,11 18,13 30,4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points="24,4 30,4 30,10"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  if (b.includes("bear")) {
    return (
      <svg width="34" height="20" viewBox="0 0 34 20" className="shrink-0 text-rose-500">
        <polyline
          points="2,4 11,9 18,7 30,16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <polyline
          points="24,16 30,16 30,10"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  return (
    <svg width="34" height="20" viewBox="0 0 34 20" className="shrink-0 text-ink-muted">
      <line
        x1="4"
        y1="10"
        x2="30"
        y2="10"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray="3 3"
      />
    </svg>
  );
}

export function MtfSignalStrip({
  timeframes,
}: {
  timeframes: Array<{ timeframe: string; bias: string }>;
}) {
  return (
    <div className="mt-1.5 inline-flex max-w-full flex-wrap items-center divide-x divide-subtle/60 rounded-md bg-surface-muted/55 px-1 py-0.5">
      {timeframes.map((tf) => {
        const b = tf.bias.toLowerCase();
        const isBull = b === "bullish";
        const isBear = b === "bearish";
        const arrowColor = isBull
          ? "text-emerald-500"
          : isBear
            ? "text-rose-500"
            : "text-ink-muted";
        const symbol = isBull ? "▲" : isBear ? "▼" : "•";
        return (
          <span
            key={tf.timeframe}
            title={`${tf.timeframe}: ${tf.bias}`}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 font-mono text-[10px]"
          >
            <span className="text-ink-muted">{tf.timeframe}</span>
            <span className={`text-[8px] font-bold ${arrowColor}`}>{symbol}</span>
          </span>
        );
      })}
    </div>
  );
}

export function ScreenerLoadingSkeleton({ market }: { market: string }) {
  return (
    <div className="space-y-4">
      {/* Live Scanning Progress Header */}
      <div className="rounded-xl border border-subtle bg-surface p-3.5">
        <div className="mb-2 flex items-center justify-between text-xs">
          <span className="inline-flex items-center gap-2 font-medium text-ink">
            <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
            Evaluating live {market} market structure, liquidity &amp; macro regime...
          </span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
            Scanning
          </span>
        </div>
        <div className="screener-scan-bar h-1 w-full rounded-full" />
      </div>

      {/* 5 Macro Skeleton Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
        {Array.from({ length: 5 }).map((_, i) => (
          <div
            key={i}
            className="flex items-center justify-between rounded-xl border border-subtle bg-surface px-4 py-3"
          >
            <div className="space-y-2">
              <div className="screener-shimmer h-2.5 w-16 rounded" />
              <div className="screener-shimmer h-4 w-14 rounded" />
            </div>
            <div className="screener-shimmer h-6 w-10 rounded-full" />
          </div>
        ))}
      </div>

      {/* #1 Featured Hero Skeleton */}
      <div className="overflow-hidden rounded-xl border border-amber-500/30 bg-surface">
        <div className="border-b border-subtle/60 bg-amber-500/5 px-4 py-2">
          <div className="screener-shimmer h-3 w-56 rounded" />
        </div>
        <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-[1.2fr_90px_1.1fr_1fr_1.4fr_130px] lg:items-center">
          <div className="flex items-center gap-3">
            <div className="screener-shimmer h-10 w-10 rounded-full" />
            <div className="space-y-1.5">
              <div className="screener-shimmer h-4 w-24 rounded" />
              <div className="screener-shimmer h-3 w-32 rounded" />
            </div>
          </div>
          <div className="screener-shimmer h-8 w-16 rounded" />
          <div className="screener-shimmer h-7 w-36 rounded" />
          <div className="space-y-1.5">
            <div className="screener-shimmer h-3 w-24 rounded" />
            <div className="screener-shimmer h-3 w-28 rounded" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="screener-shimmer h-8 rounded" />
            <div className="screener-shimmer h-8 rounded" />
            <div className="screener-shimmer h-8 rounded" />
          </div>
          <div className="screener-shimmer h-9 w-full rounded-lg" />
        </div>
      </div>

      {/* Horizontal Candidate Row Skeletons */}
      <div className="space-y-2.5">
        {Array.from({ length: 3 }).map((_, i) => (
          <div
            key={i}
            className="grid grid-cols-1 gap-3 rounded-xl border border-subtle bg-surface px-4 py-3.5 lg:grid-cols-[1.2fr_90px_1.1fr_1fr_1.4fr_130px] lg:items-center"
          >
            <div className="flex items-center gap-3">
              <div className="screener-shimmer h-8 w-8 rounded-full" />
              <div className="space-y-1.5">
                <div className="screener-shimmer h-3.5 w-20 rounded" />
                <div className="screener-shimmer h-2.5 w-32 rounded" />
              </div>
            </div>
            <div className="screener-shimmer h-6 w-14 rounded" />
            <div className="screener-shimmer h-6 w-32 rounded" />
            <div className="screener-shimmer h-6 w-28 rounded" />
            <div className="screener-shimmer h-7 w-full rounded" />
            <div className="screener-shimmer h-8 w-full rounded-lg" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function formatScoringModeLabel(mode?: string): string {
  if (!mode) return "Balanced";
  if (mode === "trend_following") return "Trend Following";
  if (mode === "mean_reversion") return "Mean Reversion";
  if (mode === "volatility_squeeze") return "Volatility Squeeze";
  return mode.replace(/_/g, " ");
}

