export function ScanStatusBanner({
  label,
  tag = "Loading",
}: {
  label: string;
  tag?: string;
}) {
  return (
    <div className="rounded-xl border border-subtle bg-surface p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2 text-xs">
        <span className="inline-flex min-w-0 items-center gap-2 font-medium text-ink">
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-brand" />
          <span className="truncate">{label}</span>
        </span>
        <span className="shrink-0 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
          {tag}
        </span>
      </div>
      <div className="screener-scan-bar h-1 w-full rounded-full" />
    </div>
  );
}

export function ChartCanvasSkeleton({
  height,
  symbol,
  market,
  timeframe,
}: {
  height: number;
  symbol: string;
  market: string;
  timeframe: string;
}) {
  const barHeights = [34, 48, 42, 60, 52, 74, 65, 58, 70, 82, 68, 55, 62, 78, 72, 64, 50, 66];
  return (
    <div
      style={{ height }}
      className="flex flex-col justify-between overflow-hidden rounded-xl border border-subtle bg-surface p-4"
    >
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-2 font-semibold text-ink">
            <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
            Loading {symbol} ({market.toUpperCase()} · {timeframe}) market
            history...
          </span>
          <span className="font-mono text-[10px] uppercase tracking-wider text-ink-muted">
            Syncing Candles
          </span>
        </div>
        <div className="screener-scan-bar h-1 w-full rounded-full" />
      </div>

      {/* Shimmering candlestick silhouette */}
      <div className="my-4 flex flex-1 items-end justify-between gap-2 px-2 sm:gap-3 sm:px-6">
        {barHeights.map((pct, i) => (
          <div
            key={i}
            className="flex h-full flex-1 flex-col items-center justify-end"
          >
            <div
              style={{ height: `${pct}%` }}
              className="screener-shimmer w-full max-w-[14px] rounded-sm opacity-70"
            />
          </div>
        ))}
      </div>

      {/* Bottom time axis shimmer */}
      <div className="flex items-center justify-between gap-4 border-t border-subtle/60 pt-2.5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="screener-shimmer h-2.5 w-12 rounded" />
        ))}
      </div>
    </div>
  );
}

export function PredictionCardSkeleton({
  symbol,
  timeframe,
}: {
  symbol: string;
  timeframe: string;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-subtle bg-surface-muted/30 p-3.5">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
            <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
            Analyzing {symbol} ({timeframe})...
          </span>
          <span className="font-mono text-[9px] uppercase tracking-wider text-ink-muted">
            5-Agent Pipeline
          </span>
        </div>
        <div className="screener-scan-bar h-1 w-full rounded-full" />
      </div>

      <div className="flex items-center justify-between">
        <div className="screener-shimmer h-5 w-24 rounded-full" />
        <div className="screener-shimmer h-4 w-20 rounded" />
      </div>

      <div className="grid grid-cols-2 gap-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="space-y-1.5 rounded-lg border border-subtle/60 bg-surface p-2.5"
          >
            <div className="screener-shimmer h-2.5 w-14 rounded" />
            <div className="screener-shimmer h-4 w-20 rounded" />
          </div>
        ))}
      </div>

      <div className="space-y-1.5 pt-1">
        <div className="screener-shimmer h-2.5 w-full rounded" />
        <div className="screener-shimmer h-2.5 w-11/12 rounded" />
        <div className="screener-shimmer h-2.5 w-3/4 rounded" />
      </div>
    </div>
  );
}

export function SignalsDrawerSkeleton() {
  return (
    <div className="space-y-3">
      <div className="space-y-2 rounded-xl border border-subtle bg-surface-muted/30 p-3">
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-ink">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />
            Computing technicals &amp; structure...
          </span>
        </div>
        <div className="screener-scan-bar h-1 w-full rounded-full" />
        <div className="screener-shimmer h-2 w-full rounded-full" />
      </div>

      <div className="grid grid-cols-2 gap-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="space-y-1.5 rounded-lg border border-subtle/60 bg-surface-muted/30 p-2.5"
          >
            <div className="screener-shimmer h-2.5 w-10 rounded" />
            <div className="screener-shimmer h-3.5 w-16 rounded" />
          </div>
        ))}
      </div>

      <div className="space-y-2 rounded-xl border border-subtle/60 bg-surface-muted/30 p-3">
        <div className="screener-shimmer h-2.5 w-24 rounded" />
        <div className="screener-shimmer h-3 w-full rounded" />
        <div className="screener-shimmer h-3 w-5/6 rounded" />
      </div>
    </div>
  );
}

export function NewsFeedSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-3">
      <ScanStatusBanner
        label="Aggregating live market & financial headlines across active sources..."
        tag="Fetching News"
      />
      <div className="divide-y divide-subtle/70 overflow-hidden rounded-xl border border-subtle bg-surface">
        {Array.from({ length: count }).map((_, i) => (
          <div key={i} className="space-y-2.5 p-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="screener-shimmer h-4 w-16 rounded" />
                <div className="screener-shimmer h-4 w-14 rounded-full" />
              </div>
              <div className="screener-shimmer h-3 w-16 rounded" />
            </div>
            <div className="screener-shimmer h-4 w-11/12 rounded" />
            <div className="screener-shimmer h-3 w-3/4 rounded" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CompactNewsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-2.5">
      <div className="screener-scan-bar h-1 w-full rounded-full" />
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="space-y-1.5 rounded-lg border border-subtle/60 bg-surface-muted/30 p-3"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="screener-shimmer h-3 w-16 rounded" />
            <div className="screener-shimmer h-3 w-12 rounded" />
          </div>
          <div className="screener-shimmer h-3.5 w-11/12 rounded" />
        </div>
      ))}
    </div>
  );
}

export function TrackRecordSkeleton() {
  return (
    <div className="space-y-3">
      <ScanStatusBanner
        label="Loading verified prediction outcomes & performance metrics..."
        tag="Syncing"
      />
      <div className="space-y-2.5">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="space-y-3 rounded-xl border border-subtle bg-surface p-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="screener-shimmer h-4 w-24 rounded" />
                <div className="screener-shimmer h-4 w-16 rounded-full" />
                <div className="screener-shimmer h-4 w-16 rounded-full" />
              </div>
              <div className="screener-shimmer h-7 w-28 rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {Array.from({ length: 4 }).map((_, j) => (
                <div
                  key={j}
                  className="screener-shimmer h-10 rounded-lg"
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function BacktestLabSkeleton({
  symbol,
  timeframe,
}: {
  symbol: string;
  timeframe: string;
}) {
  return (
    <div className="space-y-3 pt-2">
      <ScanStatusBanner
        label={`Replaying historical ${symbol} (${timeframe}) candles without look-ahead...`}
        tag="Backtesting"
      />
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div
            key={i}
            className="space-y-1.5 rounded-xl border border-subtle bg-surface-muted/30 p-3"
          >
            <div className="screener-shimmer h-2.5 w-16 rounded" />
            <div className="screener-shimmer h-5 w-20 rounded" />
          </div>
        ))}
      </div>
      <div className="screener-shimmer h-28 w-full rounded-xl" />
    </div>
  );
}

export function ModalAnalysisSkeleton({
  label = "Evaluating signals, multi-timeframe alignment & macro risk...",
}: {
  label?: string;
}) {
  return (
    <div className="space-y-3 py-2">
      <ScanStatusBanner label={label} tag="Analyzing" />
      <div className="rounded-xl border border-subtle bg-surface-muted/30 p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <div className="screener-shimmer h-4 w-28 rounded" />
          <div className="screener-shimmer h-5 w-20 rounded-full" />
        </div>
        <div className="screener-shimmer h-3 w-44 rounded" />
      </div>
      <div className="space-y-2 rounded-xl border border-subtle bg-surface p-3.5">
        <div className="screener-shimmer h-3 w-full rounded" />
        <div className="screener-shimmer h-3 w-11/12 rounded" />
        <div className="screener-shimmer h-3 w-4/5 rounded" />
      </div>
    </div>
  );
}

const BRAND_LETTERS = "CANDLEMIND".split("");

export function FullScreenSessionSkeleton({
  label = "Restoring your workspace session...",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-canvas px-4"
    >
      <div className="inline-flex select-none items-center gap-3.5 sm:gap-4">
        <svg
          width="34"
          height="38"
          viewBox="0 0 20 22"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
          className="cm-splash-icon shrink-0"
        >
          <path d="M4 2H16L10 20L4 2Z" fill="rgb(var(--accent))" />
          <rect
            x="9"
            y="0"
            width="2"
            height="3"
            rx="1"
            fill="rgb(var(--accent))"
            opacity="0.7"
          />
        </svg>

        <span className="inline-flex items-center text-2xl font-extrabold tracking-[0.18em] text-ink sm:text-3xl">
          {BRAND_LETTERS.map((ch, idx) => (
            <span
              key={`${ch}-${idx}`}
              className="cm-splash-letter"
              style={{
                animationDelay: `${35 + idx * 18}ms, ${480 + idx * 55}ms`,
              }}
            >
              {ch}
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}

export function RouteLoadingSkeleton({
  label = "Loading...",
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-label={label}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-canvas px-4"
    >
      <div className="inline-flex select-none items-baseline gap-1 text-base font-semibold tracking-[0.08em] text-ink-secondary sm:text-lg">
        <span>Loading</span>
        <span className="inline-flex items-center gap-0.5 text-brand-text" aria-hidden="true">
          <span className="cm-dot-pulse" style={{ animationDelay: "0ms" }}>.</span>
          <span className="cm-dot-pulse" style={{ animationDelay: "160ms" }}>.</span>
          <span className="cm-dot-pulse" style={{ animationDelay: "320ms" }}>.</span>
        </span>
      </div>
    </div>
  );
}
