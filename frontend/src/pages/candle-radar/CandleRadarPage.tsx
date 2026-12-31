import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { AppShell } from "../../components/AppShell";
import { SymbolSearchModal } from "../../components/Chart/SymbolSearchModal";
import { ModalAnalysisSkeleton } from "../../components/LoadingSkeletons";
import { useAuth } from "../../context/AuthContext";
import { fmtPrice, symbolToRouteParam } from "../../lib/format";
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
} from "../../lib/api";


import {
  MARKET_OPTIONS,
  RR_OPTIONS,
  SCREENER_EXCHANGE_OPTIONS,
  ScreenerDropdown,
  TIMEFRAME_OPTIONS,
  type ScreenerMarketTab,
} from "./CandleRadarDropdown";
import {
  CoinAvatar,
  MacroGaugeSvg,
  MtfSignalStrip,
  ScreenerLoadingSkeleton,
  TrendSparkSvg,
  formatScoringModeLabel,
} from "./CandleRadarVisuals";

export function CandleRadarPage() {
  const { accessToken, user } = useAuth();
  const navigate = useNavigate();

  const [market, setMarket] = useState<ScreenerMarketTab>("spot");
  const [exchange, setExchange] = useState<string>("auto");
  const [timeframe, setTimeframe] = useState<string>("1h");
  const [minRiskReward, setMinRiskReward] = useState<number>(
    user?.default_min_rr ?? 1.5
  );
  const [directionFilter, setDirectionFilter] = useState<"all" | "long" | "short">("all");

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
    market === "all" ||
    market === "spot" ||
    market === "futures" ||
    market === "margin";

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
    targetMarket: MarketCategory =
      market === "watchlist" || market === "all" ? "spot" : market,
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
      market === "watchlist" || market === "all"
        ? raw.includes("/")
          ? "spot"
          : "stocks"
        : market;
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
    <AppShell title="CandleRadar" fullWidth>
      <div className="flex min-h-[calc(100dvh-5.5rem)] flex-col gap-5">
        {/* Header & Filter Bar */}
        <section className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-ink sm:text-xl">
                CandleRadar
              </h1>
              <p className="mt-1 text-xs text-ink-secondary">
                Real-time quantitative screening across Technicals, Market
                Structure, Multi-Timeframe Alignment, Macro Fundamentals &amp;
                News.
              </p>
            </div>

            <form
              onSubmit={handleCustomWhyNotSubmit}
              className="flex w-full flex-col gap-2 sm:flex-row sm:flex-wrap lg:w-auto"
            >
              <button
                type="button"
                onClick={() => setSearchModalOpen(true)}
                className="inline-flex h-9 w-full shrink-0 items-center justify-center gap-1.5 rounded-lg border border-brand/40 bg-brand/10 px-3 text-xs font-semibold text-brand-text transition hover:bg-brand/20 sm:w-auto sm:justify-start"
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
              <div className="flex w-full min-w-0 gap-2 sm:w-auto sm:flex-1 lg:flex-none">
                <input
                  type="text"
                  value={customSymbol}
                  onChange={(e) => setCustomSymbol(e.target.value)}
                  placeholder="Inspect symbol (BTC/USD, AAPL)"
                  className="h-9 min-w-0 flex-1 rounded-lg border border-subtle bg-surface-muted/60 px-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none lg:w-64 lg:flex-none"
                />
                <button
                  type="submit"
                  className="h-9 shrink-0 rounded-lg border border-subtle bg-surface-muted/80 px-3.5 text-xs font-semibold text-ink transition hover:border-brand/50 hover:text-brand-text"
                >
                  Inspect
                </button>
              </div>
            </form>
          </div>

          {/* Unified Custom Dropdown Filter Bar (Mobile & Desktop) */}
          <div className="mt-3.5 border-t border-subtle/80 pt-3.5">
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end sm:gap-2.5">
              <ScreenerDropdown
                label="Market"
                value={market}
                options={MARKET_OPTIONS}
                onChange={setMarket}
                className={isCryptoTab ? "sm:w-44" : "col-span-2 sm:col-span-1 sm:w-44"}
              />

              {isCryptoTab && (
                <ScreenerDropdown
                  label="Exchange"
                  value={exchange}
                  options={SCREENER_EXCHANGE_OPTIONS}
                  onChange={setExchange}
                  className="sm:w-44"
                />
              )}

              <ScreenerDropdown
                label="Timeframe"
                value={timeframe}
                options={TIMEFRAME_OPTIONS.map((tf) => ({
                  value: tf,
                  label: tf,
                }))}
                onChange={setTimeframe}
                mono
                className="sm:w-28"
              />

              <ScreenerDropdown
                label="Min R:R"
                value={minRiskReward}
                options={RR_OPTIONS.map((rr) => ({
                  value: rr,
                  label: `${rr}:1`,
                }))}
                onChange={setMinRiskReward}
                mono
                className="sm:w-28"
              />

              <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Direction
                </span>
                <div className="grid h-9 w-full grid-cols-3 items-center rounded-lg border border-subtle bg-surface-muted/60 p-0.5 text-[11px] font-semibold sm:inline-flex sm:w-auto">
                  {(["all", "long", "short"] as const).map((dir) => (
                    <button
                      key={dir}
                      type="button"
                      onClick={() => setDirectionFilter(dir)}
                      className={`h-full rounded-md px-2.5 capitalize transition ${
                        directionFilter === dir
                          ? dir === "long"
                            ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400"
                            : dir === "short"
                              ? "bg-rose-500/20 text-rose-600 dark:text-rose-400"
                              : "bg-surface text-ink shadow-sm"
                          : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {dir === "all" ? "All" : `${dir}s`}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void loadScreener(true)}
                className="col-span-2 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-subtle bg-surface-muted/70 px-3.5 text-xs font-semibold text-ink transition hover:border-brand/50 hover:text-brand-text disabled:opacity-60 sm:ml-auto sm:w-auto"
              >
                <span className={loading ? "animate-spin" : ""}>↻</span>
                {loading ? "Scanning..." : "Refresh Scan"}
              </button>
            </div>
          </div>

          {/* Slim indeterminate scan indicator when refreshing existing results */}
          {loading && data && (
            <div className="screener-scan-bar mt-3 h-1 w-full rounded-full" />
          )}
        </section>

        {/* Macro Backdrop Strip (5 Visual KPI Cards) */}
        {data && (
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2.5 sm:px-4 sm:py-3">
              <div className="min-w-0">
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

            <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2.5 sm:px-4 sm:py-3">
              <div className="min-w-0">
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

            <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2.5 sm:px-4 sm:py-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Oil Impact
                </p>
                <p
                  className={`mt-1 truncate text-sm font-bold capitalize ${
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

            <div className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2.5 sm:px-4 sm:py-3">
              <div className="min-w-0">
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

            <div className="col-span-2 flex min-w-0 items-center justify-between gap-2 rounded-xl border border-subtle bg-surface px-3 py-2.5 sm:col-span-1 sm:px-4 sm:py-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                  Stocks / Equities
                </p>
                <p
                  className={`mt-1 truncate text-sm font-bold capitalize ${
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
        {data && (() => {
          const visibleTopPicks = data.top_picks.filter((p) =>
            directionFilter === "all" ? true : p.direction === directionFilter
          );
          return (
          <section className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-ink sm:text-base">
                Qualified Trade Setups ({visibleTopPicks.length}
                {directionFilter !== "all" ? ` of ${data.top_picks.length}` : ""})
              </h2>
              <span className="text-[11px] text-ink-muted">
                Evaluated {data.scanned_count} instruments
                {data.benchmark_symbol ? ` vs ${data.benchmark_symbol}` : ""}
                {data.cached ? " · Cached (3m)" : ""} ·{" "}
                {new Date(data.scanned_at).toLocaleTimeString()}
              </span>
            </div>

            {visibleTopPicks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-subtle bg-surface p-6 text-center">
                <p className="text-sm font-semibold text-ink">
                  {directionFilter !== "all" && data.top_picks.length > 0
                    ? `No ${directionFilter.toUpperCase()} setups match the current filter`
                    : "No setups currently meet the active conviction and risk/reward criteria"}
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  {directionFilter !== "all" && data.top_picks.length > 0
                    ? "Switch Direction to All to view all qualified setups."
                    : "Adjust the timeframe or minimum R:R ratio, or inspect excluded assets below."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {visibleTopPicks.map((pick, index) => {
                  const isLong = pick.direction === "long";
                  const isSpotShort = !isLong && pick.market === "spot";
                  const isHero = index === 0;
                  const scoreSign = pick.composite_score > 0 ? "+" : "";

                  if (isHero) {
                    return (
                      <div key={pick.symbol} className="top-pick-hero-shell tr-card-zoom-shell">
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

                          <div className="grid grid-cols-1 gap-3.5 p-4 md:grid-cols-2 xl:grid-cols-[minmax(175px,1.2fr)_88px_minmax(155px,1.05fr)_minmax(145px,1fr)_minmax(210px,1.4fr)_148px] xl:items-center">
                            {/* Col 1: Coin & Price */}
                            <div className="flex items-center gap-3">
                              <CoinAvatar symbol={pick.symbol} size="lg" />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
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
                                  {isSpotShort && (
                                    <span className="rounded border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 text-[9px] font-semibold text-amber-600 dark:text-amber-300">
                                      Futures / Margin
                                    </span>
                                  )}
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
                            <div className="space-y-1.5 rounded-lg border border-subtle/60 bg-surface-muted/30 p-2.5 xl:border-0 xl:bg-transparent xl:p-0">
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
                                <div className="min-w-0">
                                  <p className="text-[9px] font-semibold uppercase text-ink-muted">
                                    Entry
                                  </p>
                                  <p className="truncate font-mono font-bold text-amber-500 dark:text-amber-400">
                                    ${fmtPrice(pick.entry_price)}
                                  </p>
                                </div>
                                <div className="min-w-0">
                                  <p className="text-[9px] font-semibold uppercase text-ink-muted">
                                    Stop-Loss
                                  </p>
                                  <p className="truncate font-mono font-bold text-rose-500 dark:text-rose-400">
                                    ${fmtPrice(pick.stop_loss)}
                                  </p>
                                </div>
                                <div className="min-w-0">
                                  <p className="text-[9px] font-semibold uppercase text-ink-muted">
                                    TP1 ({pick.risk_reward_1 ?? "—"}R)
                                  </p>
                                  <p className="truncate font-mono font-bold text-emerald-600 dark:text-emerald-400">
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
                            <div className="flex w-full flex-col gap-1.5 md:col-span-2 xl:col-span-1 xl:w-[148px] xl:justify-self-end">
                              <button
                                type="button"
                                onClick={() => openInAiChart(pick)}
                                className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg shadow-sm transition hover:bg-brand-hover"
                              >
                                Analyze on Chart →
                              </button>
                              {isSpotShort && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openInAiChart({ ...pick, market: "futures" })
                                  }
                                  className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-lg border border-subtle bg-surface-muted/45 px-3.5 py-1.5 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:bg-brand/10 hover:text-brand-text"
                                >
                                  Open in Futures →
                                </button>
                              )}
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
                      className="tr-card-zoom grid grid-cols-1 gap-3.5 rounded-xl border border-subtle bg-surface px-4 py-3.5 md:grid-cols-2 xl:grid-cols-[minmax(175px,1.2fr)_88px_minmax(155px,1.05fr)_minmax(145px,1fr)_minmax(210px,1.4fr)_148px] xl:items-center"
                    >
                      {/* Col 1: Coin & Price */}
                      <div className="flex items-center gap-3">
                        <CoinAvatar symbol={pick.symbol} size="md" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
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
                            {isSpotShort && (
                              <span className="rounded border border-amber-500/35 bg-amber-500/12 px-1.5 py-0.5 text-[8.5px] font-semibold text-amber-600 dark:text-amber-300">
                                Futures / Margin
                              </span>
                            )}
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
                      <div className="space-y-1 rounded-lg border border-subtle/60 bg-surface-muted/30 p-2.5 xl:border-0 xl:bg-transparent xl:p-0">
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
                            className="min-w-0 truncate text-amber-500 dark:text-amber-400"
                          >
                            ${fmtPrice(pick.entry_price)}
                          </span>
                          <span
                            title="Stop-Loss"
                            className="min-w-0 truncate text-rose-500 dark:text-rose-400"
                          >
                            ${fmtPrice(pick.stop_loss)}
                          </span>
                          <span
                            title="Take-Profit 1"
                            className="min-w-0 truncate text-emerald-600 dark:text-emerald-400"
                          >
                            ${fmtPrice(pick.target1)}
                          </span>
                        </div>
                      </div>

                      {/* Col 6: Action */}
                      <div className="flex w-full flex-col gap-1.5 md:col-span-2 xl:col-span-1 xl:w-[148px] xl:justify-self-end">
                        <button
                          type="button"
                          onClick={() => openInAiChart(pick)}
                          className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-lg border border-subtle bg-surface-muted/60 px-3.5 py-2 text-xs font-semibold text-ink transition hover:border-brand/60 hover:bg-brand hover:text-brand-fg"
                        >
                          Analyze on Chart →
                        </button>
                        {isSpotShort && (
                          <button
                            type="button"
                            onClick={() =>
                              openInAiChart({ ...pick, market: "futures" })
                            }
                            className="inline-flex w-full items-center justify-center whitespace-nowrap rounded-lg border border-subtle bg-surface-muted/45 px-3.5 py-1.5 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:bg-brand/10 hover:text-brand-text"
                          >
                            Open in Futures →
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
          );
        })()}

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
            <div className="space-y-2.5">
              {data.watchlist.map((item) => {
                const scoreSign = item.composite_score > 0 ? "+" : "";
                return (
                  <div
                    key={item.symbol}
                    className="tr-card-zoom flex flex-col gap-2.5 rounded-xl border border-subtle bg-surface px-4 py-3 hover:bg-surface-muted/20 xl:flex-row xl:items-center xl:gap-4"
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
                    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center sm:gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openWhyNot(item.symbol, item.market)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 text-center text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink sm:py-1"
                      >
                        Inspect
                      </button>
                      <button
                        type="button"
                        onClick={() => openInAiChart(item)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 text-center text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink sm:py-1"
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
            <div className="space-y-2.5">
              {data.not_selected.map((item) => {
                const scoreSign = item.composite_score > 0 ? "+" : "";
                return (
                  <div
                    key={item.symbol}
                    className="tr-card-zoom flex flex-col gap-2.5 rounded-xl border border-subtle bg-surface px-4 py-3 hover:bg-surface-muted/20 xl:flex-row xl:items-center xl:gap-4"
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
                    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center sm:gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openWhyNot(item.symbol, item.market)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 text-center text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-brand-text sm:py-1"
                      >
                        Exclusion Rationale
                      </button>
                      <button
                        type="button"
                        onClick={() => openInAiChart(item)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1.5 text-center text-[11px] font-semibold text-ink-secondary transition hover:border-brand/50 hover:text-ink sm:py-1"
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
        <p className="mt-auto rounded-lg border border-subtle bg-surface-muted/30 px-4 py-2.5 text-center text-[11px] text-ink-muted">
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
        activeSymbol={customSymbol || "BTC/USD"}
        activeMarket={
          market === "watchlist" || market === "all" ? "spot" : market
        }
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
