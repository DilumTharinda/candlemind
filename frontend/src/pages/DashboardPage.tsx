import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import { AutoNewsCarousel } from "../components/Dashboard/AutoNewsCarousel";
import { LiveHeroLineChart } from "../components/Dashboard/LiveHeroLineChart";
import { CompactNewsSkeleton } from "../components/LoadingSkeletons";
import { useAuth } from "../context/AuthContext";
import {
  type DashboardConfigDto,
  type DashboardMarketOverviewDto,
  type DashboardSectionKey,
  type MarketCategory,
  type MarketSymbolInfo,
  type NewsArticleDto,
  type PredictionDto,
  type TrackRecordResponseDto,
  fetchDashboardMarketOverview,
  fetchMarketCandles,
  fetchMarketSymbols,
  fetchNewsFeed,
  fetchTrackRecord,
  fetchUserPredictions,
  fetchUserPreferences,
  fetchWatchlist,
  normalizeDashboardSectionOrder,
  readLocalDashboardConfig,
  writeLocalDashboardConfig,
} from "../lib/api";

const DEFAULT_WATCHLIST_SYMBOLS = [
  "ETH/USDT:SPOT",
  "DOGE/USDT:SPOT",
  "SOL/USDT:SPOT",
  "BTC/USDT:SPOT",
];

const COIN_AVATAR_COLORS: Record<string, string> = {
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

function CoinAvatar({ symbol }: { symbol: string }) {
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

function MiniSparkline({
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

function HitRateRing({ percent }: { percent: number | null }) {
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

export function DashboardPage() {
  const { user, accessToken } = useAuth();
  const [symbols, setSymbols] = useState<MarketSymbolInfo[]>([]);
  const [watchlistSymbols, setWatchlistSymbols] = useState<string[]>([]);
  const [recentNews, setRecentNews] = useState<NewsArticleDto[]>([]);
  const [recentPredictions, setRecentPredictions] = useState<PredictionDto[]>(
    []
  );
  const [trackRecord, setTrackRecord] = useState<TrackRecordResponseDto | null>(
    null
  );
  const [predictionsLoading, setPredictionsLoading] = useState(true);
  const [sparklines, setSparklines] = useState<Record<string, number[]>>({});
  const [sparklinesLoading, setSparklinesLoading] = useState(false);

  // Live Dashboard Market Overview + User Dashboard Layout Config
  const [overview, setOverview] = useState<DashboardMarketOverviewDto | null>(
    null
  );
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [dashConfig, setDashConfig] = useState<DashboardConfigDto>(() =>
    readLocalDashboardConfig()
  );

  useEffect(() => {
    const refreshLiveData = (initial = false) => {
      if (!initial && document.visibilityState !== "visible") return;
      fetchMarketSymbols()
        .then((res) => setSymbols(res.symbols))
        .catch(() => {});
      fetchDashboardMarketOverview()
        .then((res) => setOverview(res))
        .catch(() => {})
        .finally(() => {
          if (initial) setOverviewLoading(false);
        });
    };

    setOverviewLoading(true);
    refreshLiveData(true);
    fetchNewsFeed({ limit: 8 })
      .then((res) => setRecentNews(res.articles))
      .catch(() => {});

    // Auto-refresh top category lists & watchlist quotes every 30s while tab is visible
    const intervalId = window.setInterval(() => refreshLiveData(false), 30_000);
    return () => window.clearInterval(intervalId);
  }, []);

  useEffect(() => {
    if (!accessToken) {
      setPredictionsLoading(false);
      return;
    }
    setPredictionsLoading(true);
    fetchWatchlist(accessToken)
      .then((res) => setWatchlistSymbols(res.items.map((i) => i.symbol)))
      .catch(() => {});
    fetchUserPreferences(accessToken)
      .then((res) => {
        if (res.preferences.dashboard_config) {
          const merged = {
            ...readLocalDashboardConfig(),
            ...res.preferences.dashboard_config,
          };
          setDashConfig(merged);
          writeLocalDashboardConfig(merged);
        }
      })
      .catch(() => {});
    Promise.all([
      fetchUserPredictions(accessToken, 5).catch(() => null),
      fetchTrackRecord(accessToken, { limit: 30 }).catch(() => null),
    ])
      .then(([predsRes, trackRes]) => {
        if (predsRes) setRecentPredictions(predsRes.predictions);
        if (trackRes) setTrackRecord(trackRes);
      })
      .finally(() => setPredictionsLoading(false));
  }, [accessToken]);

  const activeWatchlist = useMemo(
    () =>
      watchlistSymbols.length > 0
        ? watchlistSymbols
        : DEFAULT_WATCHLIST_SYMBOLS,
    [watchlistSymbols]
  );

  // Fetch real live candle sparklines for every visible prediction + watchlist asset (deduplicated)
  useEffect(() => {
    const targets = new Map<
      string,
      { symbol: string; market: MarketCategory; timeframe: string }
    >();

    for (const p of recentPredictions) {
      const key = `${p.symbol.toUpperCase()}:${p.market.toUpperCase()}:${p.timeframe}`;
      if (!targets.has(key)) {
        targets.set(key, {
          symbol: p.symbol,
          market: p.market,
          timeframe: p.timeframe || "1h",
        });
      }
    }

    for (const rawEntry of activeWatchlist) {
      const [baseSym, rawMkt] = rawEntry.split(":");
      const mkt = (
        rawMkt
          ? rawMkt.toLowerCase()
          : baseSym.includes("/")
            ? "spot"
            : "stocks"
      ) as MarketCategory;
      const key = `${baseSym.toUpperCase()}:${mkt.toUpperCase()}:1h`;
      if (!targets.has(key)) {
        targets.set(key, { symbol: baseSym, market: mkt, timeframe: "1h" });
      }
    }

    if (targets.size === 0) return;

    let cancelled = false;
    setSparklinesLoading(true);

    Promise.allSettled(
      Array.from(targets.entries()).map(async ([key, t]) => {
        const res = await fetchMarketCandles(t.symbol, t.timeframe, 28, t.market);
        const closes = res.candles
          .map((c) => Number(c.close))
          .filter((n) => Number.isFinite(n));
        return [key, closes] as const;
      })
    )
      .then((results) => {
        if (cancelled) return;
        const next: Record<string, number[]> = {};
        for (const r of results) {
          if (r.status === "fulfilled" && r.value[1].length >= 2) {
            next[r.value[0]] = r.value[1];
          }
        }
        setSparklines((prev) => ({ ...prev, ...next }));
      })
      .finally(() => {
        if (!cancelled) setSparklinesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [recentPredictions, activeWatchlist]);

  const symbolMap = useMemo(
    () =>
      new Map(
        symbols.map((s) => [
          `${s.symbol.toUpperCase()}:${s.market.toUpperCase()}`,
          s,
        ])
      ),
    [symbols]
  );
  const symbolFallbackMap = useMemo(
    () => new Map(symbols.map((s) => [s.symbol.toUpperCase(), s])),
    [symbols]
  );

  // Real KPI sparkline 1: chronological confidence curve from user's predictions
  const predictionActivityCurve = useMemo(() => {
    const source = trackRecord?.entries?.length
      ? trackRecord.entries.slice(0, 12).reverse()
      : [...recentPredictions].reverse();
    const pts = source.map((p) => p.confidence).filter((n) => Number.isFinite(n));
    return pts.length >= 2 ? pts : undefined;
  }, [trackRecord, recentPredictions]);

  // Real KPI sparkline 2: cumulative realized R curve from decided Track Record outcomes
  const hitRateTrendCurve = useMemo(() => {
    if (!trackRecord?.entries) return undefined;
    const decided = trackRecord.entries
      .filter((e) => e.outcome && e.outcome.realized_r !== null)
      .reverse();
    if (decided.length < 2) return undefined;
    let running = 0;
    const curve = [0];
    for (const e of decided) {
      running += Number(e.outcome?.realized_r ?? 0);
      curve.push(Number(running.toFixed(2)));
    }
    return curve;
  }, [trackRecord]);

  const totalPredictionsCount =
    trackRecord?.stats.total_predictions ?? recentPredictions.length;
  const decidedCount =
    (trackRecord?.stats.wins ?? 0) + (trackRecord?.stats.losses ?? 0);
  const hitRatePercent =
    trackRecord && decidedCount > 0 ? trackRecord.stats.win_rate_percent : null;

  const orderedSections = useMemo(
    () => normalizeDashboardSectionOrder(dashConfig.section_order),
    [dashConfig.section_order]
  );

  const kpiCardsNode = dashConfig.show_kpi_cards ? (
    <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        {/* KPI 1: AI Predictions */}
        <div className="relative overflow-hidden rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-brand/40 sm:p-5 dark:shadow-none">
          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
            AI Predictions
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <p className="font-mono text-2xl font-bold text-ink sm:text-3xl">
                {totalPredictionsCount}
              </p>
              {totalPredictionsCount > 0 && (
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
              )}
            </div>
            <div className="hidden sm:block">
              <MiniSparkline
                points={predictionActivityCurve}
                tone="gold"
                width={74}
                height={28}
                showEndpoint
                loading={predictionsLoading}
              />
            </div>
          </div>
          <p className="mt-2 flex items-center gap-1.5 truncate text-[11px] text-ink-muted sm:text-xs">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
            <span className="truncate">
              {recentPredictions.length > 0
                ? `Latest: ${recentPredictions[0].symbol} (${recentPredictions[0].direction.toUpperCase()})`
                : "Run AI Mode on any chart"}
            </span>
          </p>
        </div>

        {/* KPI 2: 30D Hit Rate */}
        <Link
          to="/track-record"
          className="group relative overflow-hidden rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-brand/40 sm:p-5 dark:shadow-none"
        >
          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
            30D Hit Rate
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <HitRateRing percent={hitRatePercent} />
              <p className="font-mono text-xl font-bold text-amber-500 sm:text-2xl dark:text-amber-400">
                {hitRatePercent !== null ? `${hitRatePercent}%` : "—"}
              </p>
            </div>
            <div className="hidden sm:block">
              <MiniSparkline
                points={hitRateTrendCurve}
                tone="gold"
                width={68}
                height={28}
                showEndpoint
                loading={predictionsLoading}
              />
            </div>
          </div>
          <p className="mt-2 truncate text-[11px] text-ink-muted transition group-hover:text-brand-text sm:text-xs">
            {decidedCount > 0
              ? `${trackRecord?.stats.wins ?? 0}W / ${trackRecord?.stats.losses ?? 0}L · View Track Record`
              : "View full history in Track Record"}
          </p>
        </Link>

        {/* KPI 3: Account Security */}
        <div className="relative overflow-hidden rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-brand/40 sm:p-5 dark:shadow-none">
          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
            Account Security
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p
              className={`text-xl font-bold sm:text-2xl ${
                user?.two_factor_enabled
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
            >
              {user?.two_factor_enabled ? "2FA Active" : "2FA Off"}
            </p>
            <span
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
                user?.two_factor_enabled
                  ? "border-emerald-500/35 bg-emerald-500/12 text-emerald-500"
                  : "border-amber-500/35 bg-amber-500/12 text-amber-500"
              }`}
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                {user?.two_factor_enabled ? (
                  <path d="m9 12 2 2 4-4" />
                ) : (
                  <path d="M12 8v4m0 4h.01" />
                )}
              </svg>
            </span>
          </div>
          <p className="mt-2 truncate text-[11px] text-ink-muted sm:text-xs">
            <Link
              to="/settings"
              className="font-medium text-brand-text hover:underline"
            >
              {user?.two_factor_enabled
                ? `${user.two_factor_method === "totp" ? "Authenticator App" : "Email OTP"} · Manage →`
                : "Enable 2FA in Settings →"}
            </Link>
          </p>
        </div>

        {/* KPI 4: Linked Exchanges */}
        <div className="relative overflow-hidden rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-brand/40 sm:p-5 dark:shadow-none">
          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
            Linked Exchanges
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-xl font-bold text-ink sm:text-2xl">None yet</p>
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-subtle bg-surface-muted/70 text-ink-muted">
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
                <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
              </svg>
            </span>
          </div>
          <p className="mt-2 truncate text-[11px] text-ink-muted sm:text-xs">
            Coming soon · Read-only linking
          </p>
        </div>
      </section>
  ) : null;

  const predictionsWatchlistNode =
    dashConfig.show_recent_predictions || dashConfig.show_watchlist ? (
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Recent AI Predictions with Real Animated Sparklines */}
        {dashConfig.show_recent_predictions && (
        <div className={`flex flex-col justify-between rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 dark:shadow-none ${dashConfig.show_watchlist ? "lg:col-span-7" : "lg:col-span-12"}`}>
          <div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-ink">
                  Recent AI Predictions
                </h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Grounded in live technicals, SMC structure, and news sentiment
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to="/track-record"
                  className="shrink-0 rounded-lg border border-subtle bg-surface-muted/70 px-3 py-1.5 text-xs font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink"
                >
                  Track Record →
                </Link>
                <Link
                  to="/chart/BTC-USDT?mode=ai"
                  className="shrink-0 rounded-lg bg-brand px-3.5 py-1.5 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover"
                >
                  ✦ Open AI Mode →
                </Link>
              </div>
            </div>

            {predictionsLoading ? (
              <div className="mt-4 space-y-2.5">
                <div className="screener-scan-bar h-1 w-full rounded-full" />
                {Array.from({ length: 4 }).map((_, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between gap-3 rounded-xl border border-subtle/70 bg-surface-muted/25 px-4 py-3.5"
                  >
                    <div className="flex-1 space-y-2">
                      <div className="screener-shimmer h-3.5 w-40 rounded" />
                      <div className="screener-shimmer h-3 w-3/4 rounded" />
                    </div>
                    <div className="screener-shimmer h-8 w-20 rounded-md" />
                  </div>
                ))}
              </div>
            ) : recentPredictions.length > 0 ? (
              <div className="mt-4 space-y-2.5">
                {recentPredictions.map((p) => {
                  const sparkKey = `${p.symbol.toUpperCase()}:${p.market.toUpperCase()}:${p.timeframe || "1h"}`;
                  const pts = sparklines[sparkKey];
                  const sparkTone =
                    p.direction === "long"
                      ? "bull"
                      : p.direction === "short"
                        ? "bear"
                        : "gold";

                  return (
                    <Link
                      key={p.id}
                      to={`/chart/${encodeURIComponent(p.symbol.replace("/", "-"))}?market=${p.market}&tf=${encodeURIComponent(p.timeframe)}&ai=1&predictionId=${encodeURIComponent(p.id)}`}
                      className="group flex items-center justify-between gap-3 rounded-xl border border-subtle bg-surface-muted/25 px-3.5 py-3 transition hover:border-brand/50 hover:bg-surface-muted/45 sm:px-4"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-bold text-ink">
                            {p.symbol}
                          </span>
                          <span className="text-[11px] text-ink-muted">
                            {p.timeframe} · {p.confidence}% conf.
                          </span>
                          {p.status === "hit_tp" && (
                            <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                              HIT TP
                            </span>
                          )}
                          {p.status === "hit_sl" && (
                            <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-rose-500">
                              HIT SL
                            </span>
                          )}
                          {p.status === "active" &&
                            p.direction !== "no_trade" && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-600 dark:text-emerald-400">
                                ACTIVE
                              </span>
                            )}
                        </div>
                        <p className="mt-1 truncate text-xs text-ink-secondary">
                          {p.headline}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5 sm:gap-3.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            p.direction === "long"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                              : p.direction === "short"
                                ? "bg-rose-500/15 text-rose-500 dark:text-rose-400"
                                : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          {p.direction.replace("_", " ")}
                        </span>
                        <div className="hidden sm:block">
                          <MiniSparkline
                            points={pts}
                            tone={sparkTone}
                            referenceValue={p.entry_price}
                            width={84}
                            height={30}
                            loading={sparklinesLoading && !pts}
                          />
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="mt-6 rounded-xl border border-dashed border-subtle bg-surface-muted/40 px-5 py-9 text-center">
                <p className="text-sm font-medium text-ink">
                  No AI predictions generated yet
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  Open any live chart and run AI Analysis to generate a grounded
                  setup with Entry, Stop-Loss, and Targets.
                </p>
                <Link
                  to="/chart/BTC-USDT?mode=ai"
                  className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-fg transition hover:bg-brand-hover"
                >
                  Open Live Chart →
                </Link>
              </div>
            )}
          </div>

          <p className="mt-5 text-[11px] text-ink-muted">
            Not financial advice — decision support only
          </p>
        </div>
        )}

        {/* Right: Live Watchlist (stretches to match Recent AI Predictions height — no empty gap) */}
        {dashConfig.show_watchlist && (
        <div className={`flex flex-col ${dashConfig.show_recent_predictions ? "lg:col-span-5" : "lg:col-span-12"}`}>
          <div className="flex h-full flex-col justify-between rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 dark:shadow-none">
            <div>
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-ink">Watchlist</h2>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    Live prices auto-refresh every 30s
                  </p>
                </div>
                <Link
                  to="/chart/BTC-USDT"
                  className="text-xs font-semibold text-brand-text hover:underline"
                >
                  Open Charts →
                </Link>
              </div>

            <div className="mt-3 divide-y divide-subtle/70">
              {activeWatchlist.map((rawEntry) => {
                const [baseSym, rawMkt] = rawEntry.split(":");
                const mkt = (
                  rawMkt
                    ? rawMkt.toLowerCase()
                    : baseSym.includes("/")
                      ? "spot"
                      : "stocks"
                ) as MarketCategory;
                const info =
                  symbolMap.get(
                    `${baseSym.toUpperCase()}:${mkt.toUpperCase()}`
                  ) ?? symbolFallbackMap.get(baseSym.toUpperCase());
                const priceNum = info?.price ? Number(info.price) : null;
                const changeNum = info?.change_24h_percent
                  ? Number(info.change_24h_percent)
                  : null;
                const positive = changeNum !== null && changeNum >= 0;
                const sparkKey = `${baseSym.toUpperCase()}:${mkt.toUpperCase()}:1h`;
                const pts = sparklines[sparkKey];
                const sparkTone =
                  changeNum === null
                    ? pts && pts.length >= 2 && pts[pts.length - 1] >= pts[0]
                      ? "bull"
                      : "bear"
                    : positive
                      ? "bull"
                      : "bear";

                return (
                  <Link
                    key={rawEntry}
                    to={`/chart/${encodeURIComponent(baseSym.replace("/", "-"))}?market=${mkt}`}
                    className="flex items-center justify-between gap-2 py-3 transition hover:opacity-85"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <CoinAvatar symbol={baseSym} />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm font-bold text-ink">
                            {baseSym}
                          </p>
                          <span className="text-[11px] font-medium capitalize text-ink-muted">
                            ({mkt === "stocks" ? "Shares" : mkt})
                          </span>
                        </div>
                        <p className="truncate text-[11px] text-ink-muted">
                          {info?.name ?? "Tracked Asset"}
                        </p>
                      </div>
                    </div>

                    <div className="hidden sm:block">
                      <MiniSparkline
                        points={pts}
                        tone={sparkTone}
                        width={68}
                        height={26}
                        loading={sparklinesLoading && !pts}
                      />
                    </div>

                    <div className="shrink-0 text-right font-mono">
                      <p className="text-sm font-bold text-ink">
                        {priceNum !== null
                          ? priceNum.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: priceNum < 1 ? 4 : 2,
                            })
                          : "—"}
                      </p>
                      <p
                        className={`text-xs font-semibold ${
                          changeNum === null
                            ? "text-ink-muted"
                            : positive
                              ? "text-emerald-600 dark:text-emerald-400"
                              : "text-rose-500"
                        }`}
                      >
                        {changeNum !== null
                          ? `${positive ? "+" : ""}${changeNum.toFixed(2)}%`
                          : "Live"}
                      </p>
                    </div>
                  </Link>
                );
              })}
            </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-subtle/60 pt-3 text-[11px] text-ink-muted">
              <span>{activeWatchlist.length} tracked assets</span>
              <Link
                to="/screener"
                className="font-semibold text-brand-text hover:underline"
              >
                Screen Watchlist →
              </Link>
            </div>
          </div>
        </div>
        )}
      </section>
    ) : null;

  const newsSectionNode = dashConfig.show_news_carousel ? (
    <div className="space-y-4">
      <AutoNewsCarousel
        articles={recentNews}
        autoRotate={dashConfig.news_auto_rotate}
        rotateSeconds={dashConfig.news_rotate_seconds}
      />

      {/* Recent News directly under the News Carousel */}
      <section className="rounded-2xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-ink sm:text-base">
            Recent News
          </h2>
          <Link
            to="/news"
            className="text-xs font-semibold text-brand-text hover:underline"
          >
            View all →
          </Link>
        </div>
        {recentNews.length === 0 ? (
          <div className="mt-4">
            <CompactNewsSkeleton count={4} />
          </div>
        ) : (
          <div className="mt-3.5 grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {recentNews.slice(0, 6).map((item) => (
              <a
                key={item.id}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="flex items-start gap-2.5 rounded-xl border border-subtle/60 bg-surface-muted/20 p-2.5 transition hover:border-brand/40 hover:bg-surface-muted/50"
              >
                <span
                  className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                    item.sentiment_label === "bullish"
                      ? "bg-emerald-500"
                      : item.sentiment_label === "bearish"
                        ? "bg-rose-500"
                        : "bg-amber-400"
                  }`}
                />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-xs font-semibold text-ink">
                    {item.title}
                  </p>
                  <p className="mt-0.5 text-[10px] text-ink-muted">
                    {item.publisher}
                  </p>
                </div>
              </a>
            ))}
          </div>
        )}
      </section>
    </div>
  ) : null;

  const sectionRenderers: Record<DashboardSectionKey, ReactNode> = {
    kpi_cards: kpiCardsNode,
    predictions_watchlist: predictionsWatchlistNode,
    top_coins: dashConfig.show_top_coins ? (
      <LiveHeroLineChart
        title="Top Coins"
        badge="Crypto Spot"
        items={overview?.categories.crypto ?? []}
        loadingItems={overviewLoading}
        showChart={dashConfig.show_live_hero_chart}
      />
    ) : null,
    top_shares: dashConfig.show_top_shares ? (
      <LiveHeroLineChart
        title="Top Shares"
        badge="US Equities"
        items={overview?.categories.stocks ?? []}
        loadingItems={overviewLoading}
        showChart={dashConfig.show_live_hero_chart}
      />
    ) : null,
    news_section: newsSectionNode,
    oil_commodities: dashConfig.show_oil_commodities ? (
      <LiveHeroLineChart
        title="Oil & Commodities"
        badge="Energy & Metals"
        items={overview?.categories.oil ?? []}
        loadingItems={overviewLoading}
        showChart={dashConfig.show_live_hero_chart}
      />
    ) : null,
    forex_indices: dashConfig.show_forex_indices ? (
      <LiveHeroLineChart
        title="Forex & Indices"
        badge="Global Macro"
        items={overview?.categories.forex_indices ?? []}
        loadingItems={overviewLoading}
        showChart={dashConfig.show_live_hero_chart}
      />
    ) : null,
  };

  return (
    <AppShell title="Dashboard" fullWidth>
      <div className="w-full space-y-5">
        {orderedSections.map((secKey) => {
          const node = sectionRenderers[secKey];
          if (!node) return null;
          return <div key={secKey}>{node}</div>;
        })}

        {/* Bottom: Monitored Open Trades */}
        <section className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-6 dark:shadow-none">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-ink">
                Monitored Open Trades
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                From your linked, read-only exchange accounts — alerts only, no
                auto-trading
              </p>
            </div>
            <span className="rounded-full border border-subtle bg-surface-muted px-2.5 py-1 text-[11px] font-medium text-ink-secondary">
              Coming Soon
            </span>
          </div>

          <div className="mt-4 rounded-xl border border-dashed border-subtle bg-surface-muted/40 px-5 py-6 text-center">
            <p className="text-xs text-ink-secondary">
              No exchange accounts linked yet. Signed in as{" "}
              <span className="font-semibold text-ink">{user?.email}</span> (
              {user?.auth_provider}).
            </p>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
