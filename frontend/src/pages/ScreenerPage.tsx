import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import { SymbolSearchModal } from "../components/Chart/SymbolSearchModal";
import { ModalAnalysisSkeleton } from "../components/LoadingSkeletons";
import { useAuth } from "../context/AuthContext";
import { fmtPrice, symbolToRouteParam } from "../lib/format";
import {
  ApiError,
  addWatchlistSymbol,
  fetchBestCoinsScreener,
  fetchMarketSymbols,
  fetchWatchlist,
  fetchWhyNotExplanation,
  removeWatchlistSymbol,
  type MarketCategory,
  type MarketSymbolInfo,
  type ScreenerCandidateDto,
  type ScreenerResponseDto,
  type WhyNotResponseDto,
} from "../lib/api";

type ScreenerMarketTab = MarketCategory | "watchlist";

const MARKET_OPTIONS: Array<{ value: ScreenerMarketTab; label: string }> = [
  { value: "spot", label: "Crypto Spot" },
  { value: "futures", label: "Crypto Futures" },
  { value: "watchlist", label: "★ My Watchlist" },
  { value: "stocks", label: "Stocks" },
  { value: "etfs", label: "ETFs" },
  { value: "forex", label: "Forex" },
  { value: "indices", label: "Indices" },
  { value: "commodities", label: "Commodities" },
  { value: "bonds", label: "Bonds" },
];

const SCREENER_EXCHANGE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "binance", label: "Binance" },
  { value: "kucoin", label: "KuCoin" },
  { value: "gateio", label: "Gate.io" },
  { value: "mexc", label: "MEXC" },
  { value: "kraken", label: "Kraken" },
];

const TIMEFRAME_OPTIONS = ["15m", "1h", "4h", "1d"] as const;
const RR_OPTIONS = [1.5, 2.0, 2.5, 3.0] as const;

function extractBaseTicker(symbol: string): string {
  return symbol.split("/")[0]?.replace(/[^A-Z0-9]/gi, "").toUpperCase() || symbol.slice(0, 3).toUpperCase();
}

const COIN_AVATAR_COLORS: Record<string, string> = {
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

function CoinAvatar({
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

function MacroGaugeSvg({ score }: { score: number }) {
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

function TrendSparkSvg({ bias }: { bias: string }) {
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

function MtfSignalStrip({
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

function ScreenerLoadingSkeleton({ market }: { market: string }) {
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

function formatScoringModeLabel(mode?: string): string {
  if (!mode) return "Balanced";
  if (mode === "trend_following") return "Trend Following";
  if (mode === "mean_reversion") return "Mean Reversion";
  if (mode === "volatility_squeeze") return "Volatility Squeeze";
  return mode.replace(/_/g, " ");
}

export function ScreenerPage() {
  const { accessToken, user } = useAuth();
  const navigate = useNavigate();

  const [market, setMarket] = useState<ScreenerMarketTab>("spot");
  const [exchange, setExchange] = useState<string>("auto");
  const [timeframe, setTimeframe] = useState<string>("1h");
  const [minRiskReward, setMinRiskReward] = useState<number>(
    user?.default_min_rr ?? 1.5
  );

  const [data, setData] = useState<ScreenerResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Universal Search modal state for inspecting ANY asset across all markets/exchanges
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [catalogSymbols, setCatalogSymbols] = useState<MarketSymbolInfo[]>([]);
  const [favoriteSymbols, setFavoriteSymbols] = useState<string[]>([]);

  // FR-17 "Why Not?" checker state
  const [customSymbol, setCustomSymbol] = useState("");
  const [whyNotOpen, setWhyNotOpen] = useState(false);
  const [whyNotLoading, setWhyNotLoading] = useState(false);
  const [whyNotError, setWhyNotError] = useState<string | null>(null);
  const [whyNotResult, setWhyNotResult] = useState<WhyNotResponseDto | null>(
    null
  );
  const [whyNotExchange, setWhyNotExchange] = useState<string | undefined>(
    undefined
  );

  useEffect(() => {
    fetchMarketSymbols("all")
      .then((res) => setCatalogSymbols(res.symbols ?? []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    fetchWatchlist(accessToken)
      .then((res) => setFavoriteSymbols(res.items.map((i) => i.symbol)))
      .catch(() => {});
  }, [accessToken]);

  const isCryptoTab =
    market === "spot" || market === "futures" || market === "margin";

  const loadScreener = useCallback(
    async (forceRefresh = false) => {
      if (!accessToken) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetchBestCoinsScreener(accessToken, {
          market,
          timeframe,
          minRiskReward,
          exchange: isCryptoTab && exchange !== "auto" ? exchange : undefined,
          forceRefresh,
        });
        setData(res);
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : "Unable to screen markets right now. Please try again."
        );
      } finally {
        setLoading(false);
      }
    },
    [accessToken, market, timeframe, minRiskReward, exchange, isCryptoTab]
  );

  useEffect(() => {
    void loadScreener();
  }, [loadScreener]);

  useEffect(() => {
    if (!whyNotOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWhyNotOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [whyNotOpen]);

  async function openWhyNot(
    symbol: string,
    targetMarket: MarketCategory = market === "watchlist" ? "spot" : market,
    targetExchange?: string
  ) {
    if (!accessToken || !symbol.trim()) return;
    const effectiveExch =
      targetExchange ?? (isCryptoTab && exchange !== "auto" ? exchange : undefined);
    setWhyNotOpen(true);
    setWhyNotLoading(true);
    setWhyNotError(null);
    setWhyNotResult(null);
    setWhyNotExchange(effectiveExch);
    try {
      const res = await fetchWhyNotExplanation(accessToken, {
        symbol: symbol.trim().toUpperCase(),
        market: targetMarket,
        timeframe,
        minRiskReward,
        exchange: effectiveExch,
      });
      setWhyNotResult(res);
    } catch (err) {
      setWhyNotError(
        err instanceof ApiError
          ? err.message
          : "Unable to evaluate this symbol right now."
      );
    } finally {
      setWhyNotLoading(false);
    }
  }

  async function handleToggleFavorite(
    sym: string,
    mkt: MarketCategory,
    exch?: string
  ) {
    if (!accessToken) return;
    const symUpper = sym.toUpperCase();
    const mktUpper = mkt.toUpperCase();
    const isCrypto = mkt === "spot" || mkt === "futures" || mkt === "margin";
    const exUpper =
      isCrypto && exch
        ? exch.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "")
        : "";
    const scopedKey = exUpper
      ? `${symUpper}:${mktUpper}:${exUpper}`
      : `${symUpper}:${mktUpper}`;
    const legacyTwoPart = `${symUpper}:${mktUpper}`;

    const matchingStored = favoriteSymbols.find((s) => {
      const up = s.toUpperCase();
      if (up === scopedKey) return true;
      if ((!exUpper || exUpper === "KUCOIN") && up === legacyTwoPart) return true;
      return false;
    });

    try {
      if (matchingStored) {
        await removeWatchlistSymbol(accessToken, matchingStored);
        setFavoriteSymbols((prev) =>
          prev.filter((s) => s.toUpperCase() !== matchingStored.toUpperCase())
        );
      } else {
        await addWatchlistSymbol(accessToken, scopedKey);
        setFavoriteSymbols((prev) => [...prev, scopedKey]);
      }
    } catch {
      // ignore toggle error
    }
  }

  function handleCustomWhyNotSubmit(e: FormEvent) {
    e.preventDefault();
    if (!customSymbol.trim()) return;
    const raw = customSymbol.trim().toUpperCase();
    const inferredMarket: MarketCategory =
      market === "watchlist" ? (raw.includes("/") ? "spot" : "stocks") : market;
    void openWhyNot(raw, inferredMarket);
  }

  function openInAiChart(
    cand: Pick<ScreenerCandidateDto, "symbol" | "market" | "timeframe">,
    targetExchange?: string
  ) {
    const param = symbolToRouteParam(cand.symbol);
    const ex =
      targetExchange ??
      (isCryptoTab && exchange !== "auto" ? exchange : undefined);
    const exParam = ex ? `&exchange=${encodeURIComponent(ex)}` : "";
    navigate(
      `/chart/${param}?market=${encodeURIComponent(cand.market)}&tf=${encodeURIComponent(cand.timeframe)}&rr=${encodeURIComponent(String(minRiskReward))}${exParam}&ai=1`
    );
  }

  return (
    <AppShell title="AI Market Screener" fullWidth>
      <div className="space-y-5">
        {/* Header & Filter Bar */}
        <section className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">
                Market Opportunity Screener
              </h1>
              <p className="mt-1 text-xs text-ink-secondary">
                Real-time quantitative screening across Technicals, Market
                Structure, Multi-Timeframe Alignment, Macro Fundamentals &amp;
                News.
              </p>
            </div>

            <form
              onSubmit={handleCustomWhyNotSubmit}
              className="flex w-full flex-wrap gap-2 lg:w-auto"
            >
              <button
                type="button"
                onClick={() => setSearchModalOpen(true)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand/40 bg-brand/10 px-3 py-1.5 text-xs font-semibold text-brand-text transition hover:bg-brand/20"
              >
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                Search All Markets
              </button>
              <input
                type="text"
                value={customSymbol}
                onChange={(e) => setCustomSymbol(e.target.value)}
                placeholder="Quick inspect (e.g. ATOM/USDT, AAPL)"
                className="min-w-0 flex-1 rounded-lg border border-subtle bg-surface-muted/60 px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none lg:w-56 lg:flex-none"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg border border-subtle bg-surface-muted/80 px-3.5 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/50 hover:text-brand-text"
              >
                Inspect
              </button>
            </form>
          </div>

          <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-subtle/80 pt-3.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-medium text-ink-muted">
                Market:
              </span>
              {MARKET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setMarket(opt.value)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                    market === opt.value
                      ? "border-brand/70 bg-surface-muted text-ink shadow-sm ring-1 ring-brand/30"
                      : "border-subtle/80 bg-surface-muted/30 text-ink-secondary hover:border-subtle hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {isCryptoTab && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-ink-muted">
                  Exchange:
                </span>
                {SCREENER_EXCHANGE_OPTIONS.map((ex) => (
                  <button
                    key={ex.value}
                    type="button"
                    onClick={() => setExchange(ex.value)}
                    className={`rounded-lg border px-2 py-1 text-xs font-medium transition ${
                      exchange === ex.value
                        ? "border-brand/70 bg-brand/15 text-brand-text"
                        : "border-subtle/80 bg-surface-muted/30 text-ink-secondary hover:text-ink"
                    }`}
                  >
                    {ex.label}
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-ink-muted">
                TF:
              </span>
              {TIMEFRAME_OPTIONS.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-medium transition ${
                    timeframe === tf
                      ? "border-brand/70 bg-brand/15 text-brand-text"
                      : "border-subtle/80 bg-surface-muted/30 text-ink-secondary hover:text-ink"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-ink-muted">
                Min R:R:
              </span>
              {RR_OPTIONS.map((rr) => (
                <button
                  key={rr}
                  type="button"
                  onClick={() => setMinRiskReward(rr)}
                  className={`rounded-lg border px-2 py-1 font-mono text-xs font-medium transition ${
                    minRiskReward === rr
                      ? "border-brand/70 bg-brand/15 text-brand-text"
                      : "border-subtle/80 bg-surface-muted/30 text-ink-secondary hover:text-ink"
                  }`}
                >
                  {rr}:1
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={() => void loadScreener(true)}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface-muted/70 px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/50 hover:text-brand-text disabled:opacity-60"
            >
              <span className={loading ? "animate-spin" : ""}>↻</span>
              {loading ? "Scanning..." : "Refresh Scan"}
            </button>
          </div>

          {/* Slim indeterminate scan indicator when refreshing existing results */}
          {loading && data && (
            <div className="screener-scan-bar mt-3 h-1 w-full rounded-full" />
          )}
        </section>

        {/* Macro Backdrop Strip (5 Visual KPI Cards) */}
        {data && (
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Macro Score
                </p>
                <p
                  className={`mt-1 font-mono text-base font-bold ${
                    data.macro_summary.score >= 15
                      ? "text-emerald-500"
                      : data.macro_summary.score <= -15
                        ? "text-rose-500"
                        : "text-ink"
                  }`}
                >
                  {data.macro_summary.score > 0 ? "+" : ""}
                  {data.macro_summary.score}/100
                </p>
              </div>
              <MacroGaugeSvg score={data.macro_summary.score} />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  War / Geopolitics
                </p>
                <p
                  className={`mt-1 text-sm font-bold uppercase ${
                    data.macro_summary.war_geopolitical_risk === "high"
                      ? "text-rose-500"
                      : data.macro_summary.war_geopolitical_risk === "moderate"
                        ? "text-amber-500"
                        : "text-emerald-500"
                  }`}
                >
                  {data.macro_summary.war_geopolitical_risk}
                </p>
              </div>
              <span
                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                  data.macro_summary.war_geopolitical_risk === "high"
                    ? "border-rose-500/40 bg-rose-500/15 text-rose-500 dark:text-rose-400"
                    : data.macro_summary.war_geopolitical_risk === "moderate"
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-600 dark:text-amber-400"
                      : "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                }`}
              >
                {data.macro_summary.war_geopolitical_risk === "high"
                  ? "Risk"
                  : data.macro_summary.war_geopolitical_risk === "moderate"
                    ? "Watch"
                    : "Calm"}
              </span>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Oil Impact
                </p>
                <p
                  className={`mt-1 text-sm font-bold capitalize ${
                    data.macro_summary.oil_impact.toLowerCase().includes("bear")
                      ? "text-rose-500 dark:text-rose-400"
                      : data.macro_summary.oil_impact.toLowerCase().includes("bull")
                        ? "text-emerald-500 dark:text-emerald-400"
                        : "text-ink"
                  }`}
                >
                  {data.macro_summary.oil_impact}
                </p>
              </div>
              <TrendSparkSvg bias={data.macro_summary.oil_impact} />
            </div>

            <div className="flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-4 py-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Fed / Finance
                </p>
                <p className="mt-1 text-sm font-bold capitalize text-ink">
                  {data.macro_summary.finance_policy_bias}
                </p>
              </div>
              <span
                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold capitalize ${
                  data.macro_summary.finance_policy_bias.toLowerCase().includes("bull")
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                    : data.macro_summary.finance_policy_bias.toLowerCase().includes("bear")
                      ? "border-rose-500/40 bg-rose-500/15 text-rose-500 dark:text-rose-400"
                      : "border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                }`}
              >
                {data.macro_summary.finance_policy_bias}
              </span>
            </div>

            <div className="col-span-2 flex items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-4 py-3 sm:col-span-1">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Stocks / Equities
                </p>
                <p
                  className={`mt-1 text-sm font-bold capitalize ${
                    data.macro_summary.stock_market_bias.toLowerCase().includes("bull")
                      ? "text-emerald-500 dark:text-emerald-400"
                      : data.macro_summary.stock_market_bias.toLowerCase().includes("bear")
                        ? "text-rose-500 dark:text-rose-400"
                        : "text-ink"
                  }`}
                >
                  {data.macro_summary.stock_market_bias}
                </p>
              </div>
              <TrendSparkSvg bias={data.macro_summary.stock_market_bias} />
            </div>
          </section>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-500 dark:text-rose-300">
            {error}
          </div>
        )}

        {loading && !data && <ScreenerLoadingSkeleton market={market} />}

        {/* Qualified Trade Setups — Animated #1 Featured Hero + Sleek Horizontal Rows */}
        {data && (
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink sm:text-base">
                Qualified Trade Setups ({data.top_picks.length})
              </h2>
              <span className="text-[11px] text-ink-muted">
                Evaluated {data.scanned_count} instruments
                {data.benchmark_symbol ? ` vs ${data.benchmark_symbol}` : ""}
                {data.cached ? " · Cached (3m)" : ""} ·{" "}
                {new Date(data.scanned_at).toLocaleTimeString()}
              </span>
            </div>

            {data.top_picks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-subtle bg-surface p-6 text-center">
                <p className="text-sm font-semibold text-ink">
                  No setups currently meet the active conviction and risk/reward
                  criteria
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  Adjust the timeframe or minimum R:R ratio, or inspect excluded
                  assets below.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {data.top_picks.map((pick, index) => {
                  const isLong = pick.direction === "long";
                  const isHero = index === 0;
                  const scoreSign = pick.composite_score > 0 ? "+" : "";

                  if (isHero) {
                    return (
                      <div key={pick.symbol} className="top-pick-hero-shell">
                        <article className="overflow-hidden rounded-[0.75rem] bg-surface bg-gradient-to-r from-amber-500/[0.11] via-surface to-surface">
                          {/* Featured #1 Animated Shimmer Ribbon */}
                          <div className="top-pick-ribbon-sheen flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/25 bg-amber-500/12 px-4 py-1.5">
                            <span className="text-[11px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-300">
                              ★ Top-Ranked Setup · Highest Conviction (Score{" "}
                              {scoreSign}
                              {pick.composite_score} · Confidence{" "}
                              {pick.confidence}%)
                            </span>
                            {pick.time_horizon_hours && (
                              <span className="font-mono text-[10px] font-semibold text-amber-700/80 dark:text-amber-300/80">
                                Horizon ~{pick.time_horizon_hours}h
                              </span>
                            )}
                          </div>

                          <div className="grid grid-cols-1 gap-4 p-4 lg:grid-cols-[minmax(195px,1.25fr)_100px_minmax(175px,1.15fr)_minmax(160px,1fr)_minmax(240px,1.5fr)_auto] lg:items-center">
                            {/* Col 1: Coin & Price */}
                            <div className="flex items-center gap-3">
                              <CoinAvatar symbol={pick.symbol} size="lg" />
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <h3 className="truncate text-base font-extrabold text-ink">
                                    {pick.symbol}
                                  </h3>
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                      isLong
                                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                        : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                    }`}
                                  >
                                    {pick.direction}
                                  </span>
                                </div>
                                <p className="font-mono text-lg font-extrabold leading-tight text-ink">
                                  ${fmtPrice(pick.price)}
                                </p>
                                <p className="mt-0.5 truncate text-[11px] capitalize text-ink-muted">
                                  {pick.market_structure} Structure ·{" "}
                                  {pick.wyckoff_phase}
                                </p>
                              </div>
                            </div>

                            {/* Col 2: Score & Confidence */}
                            <div className="flex items-center justify-between gap-3 rounded-lg bg-surface-muted/40 px-3 py-2 lg:block lg:bg-transparent lg:p-0 lg:text-center">
                              <p
                                className={`font-mono text-lg font-extrabold ${
                                  pick.composite_score >= 0
                                    ? "text-emerald-500"
                                    : "text-rose-500"
                                }`}
                              >
                                {scoreSign}
                                {pick.composite_score}
                              </p>
                              <div className="w-24 lg:mx-auto lg:mt-1 lg:w-16">
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                                  <div
                                    style={{ width: `${pick.confidence}%` }}
                                    className="h-full rounded-full bg-amber-400"
                                  />
                                </div>
                                <p className="mt-1 text-[10px] font-medium text-ink-muted">
                                  {pick.confidence}% Conf.
                                </p>
                              </div>
                            </div>

                            {/* Col 3: Unified MTF Alignment Strip */}
                            <div>
                              {pick.mtf_agreement && (
                                <>
                                  <p className="text-[11px] text-ink-muted">
                                    MTF:{" "}
                                    <span className="font-bold capitalize text-ink">
                                      {pick.mtf_agreement.agreementLevel} (
                                      {pick.mtf_agreement.alignedCount}/
                                      {pick.mtf_agreement.totalTimeframes})
                                    </span>
                                  </p>
                                  <MtfSignalStrip
                                    timeframes={pick.mtf_agreement.timeframes}
                                  />
                                </>
                              )}
                            </div>

                            {/* Col 4: Quality, Regime, RS & Volume */}
                            <div className="space-y-1 text-[11px]">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-ink-muted">Quality:</span>
                                <span className="font-mono font-bold text-ink">
                                  {pick.setup_quality ?? "—"}/100
                                </span>
                                {typeof pick.expected_r === "number" && (
                                  <span
                                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                      pick.expected_r >= 0.35
                                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                        : "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                                    }`}
                                    title="Estimated Net Expectancy after fees & slippage"
                                  >
                                    {pick.expected_r >= 0 ? "+" : ""}
                                    {pick.expected_r}R
                                  </span>
                                )}
                              </div>
                              <p className="text-ink-muted">
                                Regime:{" "}
                                <span className="font-semibold text-ink">
                                  {formatScoringModeLabel(pick.scoring_mode)}
                                </span>
                              </p>
                              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px]">
                                {typeof pick.relative_strength_pct === "number" && (
                                  <span
                                    className={
                                      pick.relative_strength_pct >= 0
                                        ? "font-semibold text-emerald-500"
                                        : "font-semibold text-rose-500"
                                    }
                                  >
                                    RS: {pick.relative_strength_pct >= 0 ? "+" : ""}
                                    {pick.relative_strength_pct}%
                                  </span>
                                )}
                                {typeof pick.volume_ratio === "number" && (
                                  <span className="text-ink-secondary">
                                    Vol:{" "}
                                    <strong className="text-ink">
                                      {pick.volume_ratio}x
                                    </strong>
                                  </span>
                                )}
                                {pick.time_horizon_hours && (
                                  <span className="text-ink-muted">
                                    ~{pick.time_horizon_hours}h
                                  </span>
                                )}
                                {pick.correlation_with_leader && (
                                  <span
                                    className={
                                      pick.correlation_with_leader
                                        .is_high_correlation_clone
                                        ? "text-amber-600 dark:text-amber-400"
                                        : "text-emerald-600 dark:text-emerald-400"
                                    }
                                  >
                                    Corr {pick.correlation_with_leader.correlation} w/{" "}
                                    {pick.correlation_with_leader.symbol.split("/")[0]}
                                  </span>
                                )}
                              </div>
                            </div>

                            {/* Col 5: Retest Zone, Entry/SL/TP1 & Warning */}
                            <div className="space-y-1.5">
                              {pick.entry_zone && (
                                <p className="text-[11px] text-ink-muted">
                                  {pick.entry_zone.mode === "wait_for_retest"
                                    ? "Retest Zone:"
                                    : "Entry Zone:"}{" "}
                                  <span className="font-mono font-semibold text-ink">
                                    ${fmtPrice(pick.entry_zone.low)} – $
                                    {fmtPrice(pick.entry_zone.high)}
                                  </span>
                                </p>
                              )}
                              <div className="grid grid-cols-3 gap-2 text-[11px]">
                                <div>
                                  <p className="text-[9px] font-semibold uppercase text-ink-muted">
                                    Entry
                                  </p>
                                  <p className="font-mono font-bold text-amber-500 dark:text-amber-400">
                                    ${fmtPrice(pick.entry_price)}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[9px] font-semibold uppercase text-ink-muted">
                                    Stop-Loss
                                  </p>
                                  <p className="font-mono font-bold text-rose-500 dark:text-rose-400">
                                    ${fmtPrice(pick.stop_loss)}
                                  </p>
                                </div>
                                <div>
                                  <p className="text-[9px] font-semibold uppercase text-ink-muted">
                                    TP1 ({pick.risk_reward_1 ?? "—"}R)
                                  </p>
                                  <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                                    ${fmtPrice(pick.target1)}
                                  </p>
                                </div>
                              </div>
                              {pick.risk_warnings[0] && (
                                <p className="line-clamp-1 text-[10px] text-amber-600 dark:text-amber-300">
                                  ⚠ {pick.risk_warnings[0]}
                                </p>
                              )}
                            </div>

                            {/* Col 6: Primary CTA */}
                            <div className="lg:justify-self-end">
                              <button
                                type="button"
                                onClick={() => openInAiChart(pick)}
                                className="w-full whitespace-nowrap rounded-lg bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover lg:w-auto"
                              >
                                Analyze on Chart →
                              </button>
                            </div>
                          </div>
                        </article>
                      </div>
                    );
                  }

                  /* #2..N Sleek Horizontal Candidate Rows */
                  return (
                    <article
                      key={pick.symbol}
                      className="grid grid-cols-1 gap-3 rounded-xl border border-subtle bg-surface px-4 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition hover:border-brand/45 lg:grid-cols-[minmax(195px,1.25fr)_100px_minmax(175px,1.15fr)_minmax(160px,1fr)_minmax(240px,1.5fr)_auto] lg:items-center dark:shadow-none"
                    >
                      {/* Col 1: Coin & Price */}
                      <div className="flex items-center gap-3">
                        <CoinAvatar symbol={pick.symbol} size="md" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <h3 className="truncate text-sm font-bold text-ink">
                              {pick.symbol}
                            </h3>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                isLong
                                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                  : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {pick.direction}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11px] text-ink-muted">
                            <span className="font-mono font-semibold text-ink-secondary">
                              ${fmtPrice(pick.price)}
                            </span>{" "}
                            ·{" "}
                            <span className="capitalize">
                              {pick.market_structure} Structure ·{" "}
                              {pick.wyckoff_phase}
                            </span>
                          </p>
                        </div>
                      </div>

                      {/* Col 2: Score & Conf */}
                      <div className="flex items-center justify-between rounded-lg bg-surface-muted/30 px-3 py-1.5 lg:block lg:bg-transparent lg:p-0 lg:text-center">
                        <p
                          className={`font-mono text-sm font-bold ${
                            pick.composite_score >= 0
                              ? "text-emerald-500"
                              : "text-rose-500"
                          }`}
                        >
                          {scoreSign}
                          {pick.composite_score}
                        </p>
                        <p className="text-[10px] text-ink-muted">
                          {pick.confidence}% Conf.
                        </p>
                      </div>

                      {/* Col 3: Unified MTF Alignment Strip */}
                      <div>
                        {pick.mtf_agreement && (
                          <>
                            <p className="text-[11px] text-ink-muted">
                              MTF:{" "}
                              <span className="font-semibold capitalize text-ink">
                                {pick.mtf_agreement.agreementLevel} (
                                {pick.mtf_agreement.alignedCount}/
                                {pick.mtf_agreement.totalTimeframes})
                              </span>
                            </p>
                            <MtfSignalStrip
                              timeframes={pick.mtf_agreement.timeframes}
                            />
                          </>
                        )}
                      </div>

                      {/* Col 4: Quality, Expectancy, RS, Vol & Correlation */}
                      <div className="space-y-1 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-ink-muted">Quality:</span>
                          <span className="font-mono font-bold text-ink">
                            {pick.setup_quality ?? "—"}/100
                          </span>
                          {typeof pick.expected_r === "number" && (
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                pick.expected_r >= 0.35
                                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                  : "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                              }`}
                              title="Estimated Net Expectancy after fees & slippage"
                            >
                              {pick.expected_r >= 0 ? "+" : ""}
                              {pick.expected_r}R
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px]">
                          {typeof pick.relative_strength_pct === "number" && (
                            <span
                              className={
                                pick.relative_strength_pct >= 0
                                  ? "font-semibold text-emerald-500"
                                  : "font-semibold text-rose-500"
                              }
                            >
                              RS: {pick.relative_strength_pct >= 0 ? "+" : ""}
                              {pick.relative_strength_pct}%
                            </span>
                          )}
                          {typeof pick.volume_ratio === "number" && (
                            <span className="text-ink-secondary">
                              Vol:{" "}
                              <strong className="text-ink">
                                {pick.volume_ratio}x
                              </strong>
                            </span>
                          )}
                          {pick.correlation_with_leader ? (
                            <span
                              className={
                                pick.correlation_with_leader
                                  .is_high_correlation_clone
                                  ? "font-semibold text-amber-600 dark:text-amber-400"
                                  : "text-emerald-600 dark:text-emerald-400"
                              }
                              title={`30-bar Pearson return correlation with ${pick.correlation_with_leader.symbol}`}
                            >
                              Corr {pick.correlation_with_leader.correlation} w/{" "}
                              {pick.correlation_with_leader.symbol.split("/")[0]}
                            </span>
                          ) : (
                            pick.time_horizon_hours && (
                              <span className="text-ink-muted">
                                ~{pick.time_horizon_hours}h
                              </span>
                            )
                          )}
                        </div>
                      </div>

                      {/* Col 5: Retest + Entry / SL / TP1 */}
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-ink-muted">
                          <span>
                            {pick.entry_zone ? (
                              <>
                                {pick.entry_zone.mode === "wait_for_retest"
                                  ? "Retest:"
                                  : "Zone:"}{" "}
                                <span className="font-mono font-medium text-ink">
                                  ${fmtPrice(pick.entry_zone.low)}–$
                                  {fmtPrice(pick.entry_zone.high)}
                                </span>
                              </>
                            ) : (
                              "Market Entry"
                            )}
                          </span>
                          <span className="font-mono">
                            TP1 ({pick.risk_reward_1 ?? "—"}R)
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 font-mono text-xs font-bold">
                          <span
                            title="Entry Price"
                            className="text-amber-500 dark:text-amber-400"
                          >
                            ${fmtPrice(pick.entry_price)}
                          </span>
                          <span
                            title="Stop-Loss"
                            className="text-rose-500 dark:text-rose-400"
                          >
                            ${fmtPrice(pick.stop_loss)}
                          </span>
                          <span
                            title="Take-Profit 1"
                            className="text-emerald-600 dark:text-emerald-400"
                          >
                            ${fmtPrice(pick.target1)}
                          </span>
                        </div>
                      </div>

                      {/* Col 6: Action */}
                      <div className="lg:justify-self-end">
                        <button
                          type="button"
                          onClick={() => openInAiChart(pick)}
                          className="w-full whitespace-nowrap rounded-lg border border-subtle bg-surface-muted/60 px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/60 hover:bg-brand hover:text-brand-fg lg:w-auto"
                        >
                          Analyze on Chart →
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Tier 2: Watchlist / Awaiting Confirmation — Sleek Compact Horizontal Rows */}
        {data && data.watchlist && data.watchlist.length > 0 && (
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink sm:text-base">
                Watchlist · Awaiting Confirmation ({data.watchlist.length})
              </h2>
              <span className="text-[11px] text-ink-muted">
                Directional bias established; awaiting technical trigger
                confirmation
              </span>
            </div>
            <div className="divide-y divide-subtle/70 overflow-hidden rounded-xl border border-subtle bg-surface">
              {data.watchlist.map((item) => {
                const scoreSign = item.composite_score > 0 ? "+" : "";
                return (
                  <div
                    key={item.symbol}
                    className="flex flex-col gap-2.5 px-4 py-3 transition hover:bg-surface-muted/30 xl:flex-row xl:items-center xl:gap-4"
                  >
                    {/* Left: Coin + Watchlist Badge + Metrics */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 xl:shrink-0">
                      <div className="flex items-center gap-2">
                        <CoinAvatar symbol={item.symbol} size="sm" />
                        <span className="font-mono text-xs font-bold text-ink">
                          {item.symbol}
                        </span>
                        <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-ink-secondary">
                          Watchlist
                        </span>
                      </div>

                      <span className="font-mono text-xs font-semibold text-ink">
                        ${fmtPrice(item.price)}
                      </span>

                      <span className="text-[11px] text-ink-muted">
                        Score:{" "}
                        <span
                          className={`font-mono font-bold ${
                            item.composite_score >= 0
                              ? "text-emerald-500"
                              : "text-rose-500"
                          }`}
                        >
                          {scoreSign}
                          {item.composite_score}/100
                        </span>{" "}
                        ·{" "}
                        <span className="capitalize text-ink-secondary">
                          {item.market_structure}
                        </span>
                      </span>

                      {typeof item.setup_quality === "number" && (
                        <span className="font-mono text-[11px] font-bold text-amber-500 dark:text-amber-400">
                          Q {item.setup_quality}
                        </span>
                      )}

                      <span className="font-mono text-[11px] text-ink-secondary">
                        Vol:{" "}
                        <strong className="text-ink">
                          {item.volume_ratio ?? "—"}x
                        </strong>
                      </span>

                      {typeof item.relative_strength_pct === "number" && (
                        <span
                          className={`font-mono text-[11px] font-semibold ${
                            item.relative_strength_pct >= 0
                              ? "text-emerald-500"
                              : "text-rose-500"
                          }`}
                        >
                          RS: {item.relative_strength_pct >= 0 ? "+" : ""}
                          {item.relative_strength_pct}%
                        </span>
                      )}
                    </div>

                    {/* Middle: Trigger Condition */}
                    <div className="min-w-0 flex-1">
                      {item.trigger_condition && (
                        <p className="text-[11px] font-medium text-amber-600 dark:text-amber-300">
                          ⚡ Trigger: {item.trigger_condition}
                        </p>
                      )}
                    </div>

                    {/* Right: Actions */}
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openWhyNot(item.symbol, item.market)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => openInAiChart(item)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                      >
                        Open Chart →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Tier 3: Excluded Setups — Sleek Compact Horizontal Rows */}
        {data && data.not_selected.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-bold text-ink sm:text-base">
              Excluded Setups ({data.not_selected.length})
            </h2>
            <div className="divide-y divide-subtle/70 overflow-hidden rounded-xl border border-subtle bg-surface">
              {data.not_selected.map((item) => {
                const scoreSign = item.composite_score > 0 ? "+" : "";
                return (
                  <div
                    key={item.symbol}
                    className="flex flex-col gap-2.5 px-4 py-3 transition hover:bg-surface-muted/30 xl:flex-row xl:items-center xl:gap-4"
                  >
                    {/* Left: Coin + Excluded Badge + Score */}
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 xl:shrink-0">
                      <div className="flex items-center gap-2">
                        <CoinAvatar symbol={item.symbol} size="sm" />
                        <span className="font-mono text-xs font-bold text-ink">
                          {item.symbol}
                        </span>
                        <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-ink-muted">
                          No Trade
                        </span>
                      </div>

                      <span className="font-mono text-xs font-semibold text-ink">
                        ${fmtPrice(item.price)}
                      </span>

                      <span className="text-[11px] text-ink-muted">
                        Score:{" "}
                        <span
                          className={`font-mono font-bold ${
                            item.composite_score >= 0
                              ? "text-emerald-500"
                              : "text-rose-500"
                          }`}
                        >
                          {scoreSign}
                          {item.composite_score}/100
                        </span>{" "}
                        ·{" "}
                        <span className="capitalize text-ink-secondary">
                          {item.market_structure} Structure ·{" "}
                          {item.technical_rating.replace("_", " ")}
                        </span>
                      </span>
                    </div>

                    {/* Middle: Reason Pills */}
                    <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                      {item.why_not_reasons.map((reason, idx) => (
                        <span
                          key={idx}
                          className="rounded bg-surface-muted/60 px-2 py-0.5 text-[10px] text-ink-secondary"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>

                    {/* Right: Actions */}
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openWhyNot(item.symbol, item.market)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-brand-text"
                      >
                        Exclusion Rationale
                      </button>
                      <button
                        type="button"
                        onClick={() => openInAiChart(item)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink"
                      >
                        Open Chart →
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Mandatory NFR-7 Disclaimer */}
        <p className="rounded-lg border border-subtle bg-surface-muted/30 px-4 py-2.5 text-center text-[11px] text-ink-muted">
          Decision support only — not financial advice. CandleMind never places
          trades automatically.
        </p>
      </div>

      {/* FR-17 "Why Not?" Modal */}
      {whyNotOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Setup qualification review"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setWhyNotOpen(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-subtle bg-surface shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-subtle px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-ink">
                  Setup Qualification Review{" "}
                  {whyNotResult ? `· ${whyNotResult.symbol}` : ""}
                </h3>
                <p className="text-[11px] text-ink-muted">
                  Structured quantitative evaluation from live market data
                </p>
              </div>
              <button
                type="button"
                onClick={() => setWhyNotOpen(false)}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-subtle text-xs text-ink-muted hover:text-ink"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {whyNotLoading && (
                <ModalAnalysisSkeleton label="Evaluating signals, multi-timeframe alignment & macro risk..." />
              )}

              {whyNotError && (
                <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-500">
                  {whyNotError}
                </div>
              )}

              {whyNotResult && (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-subtle bg-surface-muted/40 p-3">
                    <div>
                      <p className="text-sm font-bold text-ink">
                        {whyNotResult.symbol} · ${fmtPrice(whyNotResult.price)}
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        Score {whyNotResult.composite_score > 0 ? "+" : ""}
                        {whyNotResult.composite_score}/100 · Model:{" "}
                        {whyNotResult.model_used}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        whyNotResult.selected
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-500"
                          : "border-amber-500/40 bg-amber-500/15 text-amber-500"
                      }`}
                    >
                      {whyNotResult.selected
                        ? `Selected (${whyNotResult.direction})`
                        : "Not Selected"}
                    </span>
                  </div>

                  <div className="rounded-xl border border-subtle bg-surface p-3.5 text-xs leading-relaxed text-ink-secondary">
                    {whyNotResult.plain_english_summary}
                  </div>

                  {whyNotResult.why_not_reasons.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                        Primary Exclusion Factors
                      </p>
                      {whyNotResult.why_not_reasons.map((r, i) => (
                        <div
                          key={i}
                          className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-300"
                        >
                          • {r}
                        </div>
                      ))}
                    </div>
                  )}

                  {whyNotResult.agent_steps.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                        Specialist Agent Notes
                      </p>
                      {whyNotResult.agent_steps.map((step) => (
                        <div
                          key={step.agent}
                          className="rounded-lg border border-subtle bg-surface-muted/30 p-2.5 text-[11px]"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-ink">
                              {step.agent}
                            </span>
                            <span className="rounded bg-surface px-1.5 py-0.5 text-[9px] font-bold uppercase text-ink-muted">
                              {step.verdict}
                            </span>
                          </div>
                          <p className="mt-1 text-ink-secondary">{step.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => openInAiChart(whyNotResult, whyNotExchange)}
                      className="rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg hover:bg-brand-hover"
                    >
                      Analyze on Chart →
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Universal Multi-Exchange & Multi-Asset Search Modal for Screener Inspection */}
      <SymbolSearchModal
        open={searchModalOpen}
        symbols={catalogSymbols}
        activeSymbol={customSymbol || "BTC/USDT"}
        activeMarket={market === "watchlist" ? "spot" : market}
        activeExchange={exchange !== "auto" ? exchange : undefined}
        favoriteSymbols={favoriteSymbols}
        onToggleFavorite={(sym, mkt, exch) => {
          void handleToggleFavorite(sym, mkt, exch);
        }}
        onClose={() => setSearchModalOpen(false)}
        onSelect={(sym, mkt, exch) => {
          setCustomSymbol(sym);
          void openWhyNot(sym, mkt, exch);
        }}
      />
    </AppShell>
  );
}
