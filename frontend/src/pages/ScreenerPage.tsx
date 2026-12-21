import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import { useAuth } from "../context/AuthContext";
import {
  ApiError,
  fetchBestCoinsScreener,
  fetchWhyNotExplanation,
  type MarketCategory,
  type ScreenerCandidateDto,
  type ScreenerResponseDto,
  type WhyNotResponseDto,
} from "../lib/api";

const MARKET_OPTIONS: Array<{ value: MarketCategory; label: string }> = [
  { value: "spot", label: "Crypto Spot" },
  { value: "futures", label: "Crypto Futures" },
  { value: "stocks", label: "Stocks" },
  { value: "commodities", label: "Commodities" },
  { value: "etfs", label: "ETFs" },
  { value: "forex", label: "Forex" },
];

const TIMEFRAME_OPTIONS = ["15m", "1h", "4h", "1d"] as const;
const RR_OPTIONS = [1.5, 2.0, 2.5, 3.0] as const;

function fmtPrice(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return "—";
  if (n >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(2);
  return n.toFixed(4);
}

function symbolToRouteParam(symbol: string): string {
  return encodeURIComponent(symbol.replace(/\//g, "-"));
}

function mtfBadgeClass(level: string | undefined): string {
  if (level === "strong") {
    return "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
  }
  if (level === "moderate") {
    return "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400";
  }
  return "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400";
}

export function ScreenerPage() {
  const { accessToken, user } = useAuth();
  const navigate = useNavigate();

  const [market, setMarket] = useState<MarketCategory>("spot");
  const [timeframe, setTimeframe] = useState<string>("1h");
  const [minRiskReward, setMinRiskReward] = useState<number>(
    user?.default_min_rr ?? 1.5
  );

  const [data, setData] = useState<ScreenerResponseDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // FR-17 "Why Not?" checker state
  const [customSymbol, setCustomSymbol] = useState("");
  const [whyNotOpen, setWhyNotOpen] = useState(false);
  const [whyNotLoading, setWhyNotLoading] = useState(false);
  const [whyNotError, setWhyNotError] = useState<string | null>(null);
  const [whyNotResult, setWhyNotResult] = useState<WhyNotResponseDto | null>(
    null
  );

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
    [accessToken, market, timeframe, minRiskReward]
  );

  useEffect(() => {
    void loadScreener();
  }, [loadScreener]);

  async function openWhyNot(symbol: string, targetMarket: MarketCategory = market) {
    if (!accessToken || !symbol.trim()) return;
    setWhyNotOpen(true);
    setWhyNotLoading(true);
    setWhyNotError(null);
    setWhyNotResult(null);
    try {
      const res = await fetchWhyNotExplanation(accessToken, {
        symbol: symbol.trim().toUpperCase(),
        market: targetMarket,
        timeframe,
        minRiskReward,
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

  function handleCustomWhyNotSubmit(e: FormEvent) {
    e.preventDefault();
    if (!customSymbol.trim()) return;
    void openWhyNot(customSymbol.trim(), market);
  }

  function openInAiChart(cand: Pick<ScreenerCandidateDto, "symbol" | "market" | "timeframe">) {
    const param = symbolToRouteParam(cand.symbol);
    navigate(
      `/chart/${param}?market=${encodeURIComponent(cand.market)}&tf=${encodeURIComponent(cand.timeframe)}&ai=1`
    );
  }

  return (
    <AppShell title="AI Market Screener" fullWidth>
      <div className="space-y-5">
        {/* Header & Filter Bar */}
        <section className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-ink sm:text-2xl">
                  Best Coins to Trade Screener
                </h1>
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                  Synced with AI Engine v2
                </span>
              </div>
              <p className="mt-1 text-xs text-ink-secondary sm:text-sm">
                Zero-token deterministic scan across Technicals, SMC Structure,
                Multi-Timeframe Agreement, Macro Fundamentals &amp; News.
              </p>
            </div>

            <form
              onSubmit={handleCustomWhyNotSubmit}
              className="flex w-full gap-2 lg:w-auto"
            >
              <input
                type="text"
                value={customSymbol}
                onChange={(e) => setCustomSymbol(e.target.value)}
                placeholder='Ask "Why Not?" (e.g. DOGE/USDT)'
                className="w-full rounded-lg border border-subtle bg-surface-muted/60 px-3 py-2 text-xs text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none lg:w-64"
              />
              <button
                type="submit"
                className="shrink-0 rounded-lg border border-brand/50 bg-brand/15 px-3 py-2 text-xs font-semibold text-brand-text transition hover:bg-brand/25"
              >
                Why Not?
              </button>
            </form>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-subtle pt-4">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-ink-muted">
                Market:
              </span>
              {MARKET_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setMarket(opt.value)}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                    market === opt.value
                      ? "border-brand bg-brand text-brand-fg"
                      : "border-subtle bg-surface-muted/50 text-ink-secondary hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-ink-muted">
                TF:
              </span>
              {TIMEFRAME_OPTIONS.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-xs font-semibold transition ${
                    timeframe === tf
                      ? "border-brand bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface-muted/50 text-ink-secondary hover:text-ink"
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-semibold text-ink-muted">
                Min R:R:
              </span>
              {RR_OPTIONS.map((rr) => (
                <button
                  key={rr}
                  type="button"
                  onClick={() => setMinRiskReward(rr)}
                  className={`rounded-lg border px-2 py-1 font-mono text-xs font-semibold transition ${
                    minRiskReward === rr
                      ? "border-brand bg-brand/15 text-brand-text"
                      : "border-subtle bg-surface-muted/50 text-ink-secondary hover:text-ink"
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
              className="ml-auto rounded-lg bg-brand px-3.5 py-1.5 text-xs font-bold text-brand-fg transition hover:bg-brand-hover disabled:opacity-60"
            >
              {loading ? "Scanning..." : "↻ Force Refresh"}
            </button>
          </div>
        </section>

        {/* Macro Backdrop Strip */}
        {data && (
          <section className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-xl border border-subtle bg-surface px-3.5 py-2.5">
              <p className="text-[10px] font-semibold uppercase text-ink-muted">
                Macro Score
              </p>
              <p
                className={`mt-0.5 font-mono text-sm font-bold ${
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
            <div className="rounded-xl border border-subtle bg-surface px-3.5 py-2.5">
              <p className="text-[10px] font-semibold uppercase text-ink-muted">
                War / Geopolitics
              </p>
              <p
                className={`mt-0.5 text-sm font-bold uppercase ${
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
            <div className="rounded-xl border border-subtle bg-surface px-3.5 py-2.5">
              <p className="text-[10px] font-semibold uppercase text-ink-muted">
                Oil Impact
              </p>
              <p className="mt-0.5 text-sm font-bold capitalize text-ink">
                {data.macro_summary.oil_impact}
              </p>
            </div>
            <div className="rounded-xl border border-subtle bg-surface px-3.5 py-2.5">
              <p className="text-[10px] font-semibold uppercase text-ink-muted">
                Fed / Finance
              </p>
              <p className="mt-0.5 text-sm font-bold capitalize text-ink">
                {data.macro_summary.finance_policy_bias}
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-subtle bg-surface px-3.5 py-2.5 sm:col-span-1">
              <p className="text-[10px] font-semibold uppercase text-ink-muted">
                Stocks / Equities
              </p>
              <p className="mt-0.5 text-sm font-bold capitalize text-ink">
                {data.macro_summary.stock_market_bias}
              </p>
            </div>
          </section>
        )}

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-500 dark:text-rose-300">
            {error}
          </div>
        )}

        {loading && !data && (
          <div className="flex items-center justify-center rounded-xl border border-subtle bg-surface py-16 text-sm text-ink-secondary">
            <span className="mr-2.5 inline-block h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
            Screening {market} markets across 5 quantitative pillars...
          </div>
        )}

        {/* Top Trade Candidates */}
        {data && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-ink">
                Top Trade Candidates ({data.top_picks.length})
              </h2>
              <span className="text-[11px] text-ink-muted">
                Scanned {data.scanned_count} assets
                {data.benchmark_symbol ? ` vs ${data.benchmark_symbol}` : ""}
                {data.cached ? " · Cached (3m)" : ""} ·{" "}
                {new Date(data.scanned_at).toLocaleTimeString()}
              </span>
            </div>

            {data.top_picks.length === 0 ? (
              <div className="rounded-xl border border-dashed border-subtle bg-surface p-6 text-center">
                <p className="text-sm font-semibold text-ink">
                  No high-conviction setups cleared the filters right now
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  This is a protective feature — try switching timeframe,
                  lowering Min R:R, or click &ldquo;Ask AI Why Not&rdquo; on any
                  asset below.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.top_picks.map((pick) => {
                  const isLong = pick.direction === "long";
                  return (
                    <article
                      key={pick.symbol}
                      className="flex flex-col rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-brand/50 dark:shadow-none"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <h3 className="text-base font-bold text-ink">
                              {pick.symbol}
                            </h3>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${
                                isLong
                                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                                  : "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              }`}
                            >
                              {pick.direction}
                            </span>
                          </div>
                          <p className="mt-0.5 font-mono text-xs text-ink-muted">
                            ${fmtPrice(pick.price)} · {pick.market_structure}{" "}
                            structure · {pick.wyckoff_phase}
                          </p>
                        </div>

                        <div className="text-right">
                          <p
                            className={`font-mono text-sm font-bold ${
                              pick.composite_score >= 0
                                ? "text-emerald-500"
                                : "text-rose-500"
                            }`}
                          >
                            {pick.composite_score > 0 ? "+" : ""}
                            {pick.composite_score}
                          </p>
                          <p className="text-[10px] text-ink-muted">
                            Conf {pick.confidence}%
                          </p>
                        </div>
                      </div>

                      <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-surface-muted">
                        <div
                          style={{ width: `${pick.confidence}%` }}
                          className={`h-full rounded-full ${
                            isLong ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                        />
                      </div>

                      {pick.mtf_agreement && (
                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${mtfBadgeClass(pick.mtf_agreement.agreementLevel)}`}
                          >
                            MTF {pick.mtf_agreement.agreementLevel} (
                            {pick.mtf_agreement.alignedCount}/
                            {pick.mtf_agreement.totalTimeframes})
                          </span>
                          {pick.mtf_agreement.timeframes.map((tf) => (
                            <span
                              key={tf.timeframe}
                              className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary"
                            >
                              {tf.timeframe}:{tf.bias[0]?.toUpperCase()}
                            </span>
                          ))}
                        </div>
                      )}

                      {/* v2 Accuracy Metrics: Quality, Relative Strength, Volume & Mode */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                        {typeof pick.setup_quality === "number" && (
                          <span className="rounded border border-brand/40 bg-brand/10 px-1.5 py-0.5 font-mono font-bold text-brand-text">
                            Q {pick.setup_quality}/100
                          </span>
                        )}
                        {pick.scoring_mode && (
                          <span className="rounded bg-surface-muted px-1.5 py-0.5 font-semibold uppercase text-ink-secondary">
                            {pick.scoring_mode.replace("_", " ")}
                          </span>
                        )}
                        {typeof pick.relative_strength_pct === "number" && (
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono font-semibold ${
                              pick.relative_strength_pct >= 0
                                ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                : "bg-rose-500/10 text-rose-500"
                            }`}
                          >
                            RS {pick.relative_strength_pct >= 0 ? "+" : ""}
                            {pick.relative_strength_pct}%
                          </span>
                        )}
                        {typeof pick.volume_ratio === "number" && (
                          <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-ink-muted">
                            Vol {pick.volume_ratio}x
                          </span>
                        )}
                        {pick.time_horizon_hours && (
                          <span className="rounded bg-surface-muted px-1.5 py-0.5 font-mono text-ink-muted">
                            ~{pick.time_horizon_hours}h
                          </span>
                        )}
                      </div>

                      {pick.entry_zone && (
                        <p className="mt-2 rounded-md bg-surface-muted/40 px-2 py-1 text-[10px] text-ink-secondary">
                          <span className="font-semibold text-ink">
                            {pick.entry_zone.mode === "wait_for_retest"
                              ? "Wait for Retest:"
                              : "Entry Zone:"}
                          </span>{" "}
                          <span className="font-mono">
                            ${fmtPrice(pick.entry_zone.low)}–$
                            {fmtPrice(pick.entry_zone.high)}
                          </span>
                        </p>
                      )}

                      <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg bg-surface-muted/50 p-2.5 text-[11px]">
                        <div>
                          <p className="text-[9px] font-semibold uppercase text-ink-muted">
                            Entry
                          </p>
                          <p className="font-mono font-bold text-ink">
                            ${fmtPrice(pick.entry_price)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[9px] font-semibold uppercase text-rose-500">
                            Stop-Loss
                          </p>
                          <p className="font-mono font-bold text-rose-500">
                            ${fmtPrice(pick.stop_loss)}
                          </p>
                        </div>
                        <div>
                          <p className="text-[9px] font-semibold uppercase text-emerald-500">
                            TP1 ({pick.risk_reward_1 ?? "—"}R)
                          </p>
                          <p className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            ${fmtPrice(pick.target1)}
                          </p>
                        </div>
                      </div>

                      {pick.risk_warnings[0] && (
                        <p className="mt-2.5 line-clamp-2 text-[11px] leading-snug text-amber-600 dark:text-amber-300">
                          ⚠ {pick.risk_warnings[0]}
                        </p>
                      )}

                      <div className="mt-auto flex items-center gap-2 pt-3">
                        <button
                          type="button"
                          onClick={() => openInAiChart(pick)}
                          className="flex-1 rounded-lg bg-brand px-3 py-2 text-xs font-bold text-brand-fg transition hover:bg-brand-hover"
                        >
                          Open in AI Chart →
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Tier 2: Watchlist / Breakout Pending */}
        {data && data.watchlist && data.watchlist.length > 0 && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-ink">
                Watchlist · Breakout Pending ({data.watchlist.length})
              </h2>
              <span className="text-[11px] text-ink-muted">
                Strong directional score waiting for trigger confirmation
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {data.watchlist.map((item) => (
                <div
                  key={item.symbol}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-amber-500/35 bg-amber-500/5 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-ink">
                          {item.symbol}
                        </span>
                        <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-600 dark:text-amber-300">
                          Watchlist
                        </span>
                        <span className="font-mono text-xs text-ink-muted">
                          ${fmtPrice(item.price)}
                        </span>
                        {typeof item.setup_quality === "number" && (
                          <span className="rounded bg-surface px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand-text">
                            Q {item.setup_quality}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-ink-secondary">
                        Score{" "}
                        <span className="font-mono font-bold text-ink">
                          {item.composite_score > 0 ? "+" : ""}
                          {item.composite_score}/100
                        </span>{" "}
                        · {item.market_structure} · Vol{" "}
                        {item.volume_ratio ?? "—"}x
                        {typeof item.relative_strength_pct === "number"
                          ? ` · RS ${item.relative_strength_pct >= 0 ? "+" : ""}${item.relative_strength_pct}%`
                          : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openWhyNot(item.symbol, item.market)}
                        className="rounded-lg border border-brand/40 bg-surface px-2.5 py-1 text-[11px] font-semibold text-brand-text hover:bg-brand/10"
                      >
                        Why Not?
                      </button>
                      <button
                        type="button"
                        onClick={() => openInAiChart(item)}
                        className="rounded-lg border border-subtle bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                      >
                        Chart →
                      </button>
                    </div>
                  </div>
                  {item.trigger_condition && (
                    <p className="rounded-lg border border-amber-500/30 bg-surface/80 px-2.5 py-1.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      ⚡ Trigger: {item.trigger_condition}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Tier 3: Filtered / Not Selected Assets (FR-17) */}
        {data && data.not_selected.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-base font-bold text-ink">
              Avoid / Filtered ({data.not_selected.length})
            </h2>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {data.not_selected.map((item) => (
                <div
                  key={item.symbol}
                  className="flex flex-col justify-between gap-3 rounded-xl border border-subtle bg-surface p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-ink">
                          {item.symbol}
                        </span>
                        <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-bold uppercase text-amber-600 dark:text-amber-400">
                          No Trade
                        </span>
                        <span className="font-mono text-xs text-ink-muted">
                          ${fmtPrice(item.price)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-ink-secondary">
                        Composite score:{" "}
                        <span className="font-mono font-semibold text-ink">
                          {item.composite_score > 0 ? "+" : ""}
                          {item.composite_score}/100
                        </span>{" "}
                        · {item.market_structure} structure ·{" "}
                        {item.technical_rating.replace("_", " ")}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void openWhyNot(item.symbol, item.market)}
                        className="rounded-lg border border-brand/40 bg-brand/10 px-2.5 py-1 text-[11px] font-semibold text-brand-text transition hover:bg-brand/20"
                      >
                        Ask AI Why Not
                      </button>
                      <button
                        type="button"
                        onClick={() => openInAiChart(item)}
                        className="rounded-lg border border-subtle bg-surface-muted/60 px-2.5 py-1 text-[11px] font-semibold text-ink-secondary hover:text-ink"
                      >
                        Chart →
                      </button>
                    </div>
                  </div>

                  {item.why_not_reasons.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {item.why_not_reasons.map((reason, idx) => (
                        <span
                          key={idx}
                          className="rounded-md border border-subtle bg-surface-muted/50 px-2 py-1 text-[11px] text-ink-secondary"
                        >
                          {reason}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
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
                  Why Not? Breakdown {whyNotResult ? `· ${whyNotResult.symbol}` : ""}
                </h3>
                <p className="text-[11px] text-ink-muted">
                  Detailed rationale based on live market data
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
                <div className="flex items-center justify-center py-10 text-xs text-ink-secondary">
                  <span className="mr-2 inline-block h-4 w-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
                  Evaluating signals, MTF agreement &amp; macro risks...
                </div>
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
                        Key Reasons Filtered Out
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
                      onClick={() => openInAiChart(whyNotResult)}
                      className="rounded-lg bg-brand px-3.5 py-2 text-xs font-bold text-brand-fg hover:bg-brand-hover"
                    >
                      Open in AI Chart →
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
