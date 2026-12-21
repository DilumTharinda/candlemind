import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import { useAuth } from "../context/AuthContext";
import {
  type MarketSymbolInfo,
  type NewsArticleDto,
  type PredictionDto,
  fetchMarketSymbols,
  fetchNewsFeed,
  fetchUserPredictions,
  fetchWatchlist,
} from "../lib/api";

const DEFAULT_WATCHLIST_SYMBOLS = ["BTC/USDT", "ETH/USDT", "SOL/USDT"];

export function DashboardPage() {
  const { user, accessToken } = useAuth();
  const [symbols, setSymbols] = useState<MarketSymbolInfo[]>([]);
  const [watchlistSymbols, setWatchlistSymbols] = useState<string[]>([]);
  const [recentNews, setRecentNews] = useState<NewsArticleDto[]>([]);
  const [recentPredictions, setRecentPredictions] = useState<PredictionDto[]>(
    []
  );

  useEffect(() => {
    fetchMarketSymbols()
      .then((res) => setSymbols(res.symbols))
      .catch(() => {});
    fetchNewsFeed({ limit: 4 })
      .then((res) => setRecentNews(res.articles))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!accessToken) return;
    fetchWatchlist(accessToken)
      .then((res) => setWatchlistSymbols(res.items.map((i) => i.symbol)))
      .catch(() => {});
    fetchUserPredictions(accessToken, 5)
      .then((res) => setRecentPredictions(res.predictions))
      .catch(() => {});
  }, [accessToken]);

  const activeWatchlist =
    watchlistSymbols.length > 0 ? watchlistSymbols : DEFAULT_WATCHLIST_SYMBOLS;

  const symbolMap = new Map(
    symbols.map((s) => [`${s.symbol.toUpperCase()}:${s.market.toUpperCase()}`, s])
  );
  const symbolFallbackMap = new Map(
    symbols.map((s) => [s.symbol.toUpperCase(), s])
  );

  return (
    <AppShell title="Dashboard">
      {/* Top 4 KPI Cards (2x2 compact on mobile) */}
      <section className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
            AI Predictions
          </p>
          <p className="mt-1.5 text-xl font-bold text-ink sm:mt-2 sm:text-2xl">
            {recentPredictions.length}
          </p>
          <p className="mt-1 truncate text-[11px] text-ink-muted sm:text-xs">
            {recentPredictions.length > 0
              ? `Latest: ${recentPredictions[0].symbol} (${recentPredictions[0].direction.toUpperCase()})`
              : "Run ✦ AI Mode on any chart"}
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
            30D Hit Rate
          </p>
          <p className="mt-1.5 text-xl font-bold text-emerald-600 sm:mt-2 sm:text-2xl dark:text-emerald-400">
            —
          </p>
          <p className="mt-1 truncate text-[11px] text-ink-muted sm:text-xs">
            View full history in Track Record
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
            Account Security
          </p>
          <p
            className={`mt-1.5 text-lg font-bold sm:mt-2 sm:text-xl ${
              user?.two_factor_enabled
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-brand-text"
            }`}
          >
            {user?.two_factor_enabled ? "2FA Active" : "2FA Off"}
          </p>
          <p className="mt-1 truncate text-[11px] text-ink-muted sm:text-xs">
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

        <div className="rounded-xl border border-subtle bg-surface p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:p-5 dark:shadow-none">
          <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-ink-muted sm:text-[11px]">
            Linked Exchanges
          </p>
          <p className="mt-1.5 text-lg font-bold text-ink sm:mt-2 sm:text-xl">
            None yet
          </p>
          <p className="mt-1 truncate text-[11px] text-ink-muted sm:text-xs">
            Coming soon · Read-only linking
          </p>
        </div>
      </section>

      {/* Main 2-Column Workspace Grid */}
      <section className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Best Coins to Trade */}
        <div className="flex flex-col justify-between rounded-xl border border-subtle bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7 dark:shadow-none">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Recent AI Predictions
                </h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Grounded in live technicals, SMC structure, and news sentiment
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  to="/track-record"
                  className="shrink-0 rounded-full border border-subtle bg-surface-muted px-3 py-1 text-[11px] font-semibold text-ink-secondary transition hover:border-brand/40 hover:text-ink"
                >
                  Track Record →
                </Link>
                <Link
                  to="/chart/BTC-USDT?mode=ai"
                  className="shrink-0 rounded-full border border-brand/40 bg-brand/10 px-3 py-1 text-[11px] font-semibold text-brand-text transition hover:bg-brand/20"
                >
                  ✦ Open AI Mode →
                </Link>
              </div>
            </div>

            {recentPredictions.length > 0 ? (
              <div className="mt-4 space-y-2.5">
                {recentPredictions.map((p) => (
                  <Link
                    key={p.id}
                    to={`/chart/${encodeURIComponent(p.symbol.replace("/", "-"))}?market=${p.market}&tf=${encodeURIComponent(p.timeframe)}&ai=1&predictionId=${encodeURIComponent(p.id)}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-subtle bg-surface-muted/30 px-4 py-3 transition hover:border-brand/50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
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
                        {p.status === "active" && p.direction !== "no_trade" && (
                          <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-600 dark:text-sky-400">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-xs text-ink-secondary">
                        {p.headline}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        p.direction === "long"
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                          : p.direction === "short"
                            ? "bg-rose-500/15 text-rose-500"
                            : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {p.direction.replace("_", " ")}
                    </span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className="mt-6 rounded-lg border border-dashed border-subtle bg-surface-muted/40 px-5 py-9 text-center">
                <p className="text-sm font-medium text-ink">
                  No AI predictions generated yet
                </p>
                <p className="mt-1 text-xs text-ink-secondary">
                  Open any live chart and click ✦ AI Predict to generate a
                  grounded setup with Entry, Stop-Loss, and Targets.
                </p>
                <Link
                  to="/chart/BTC-USDT"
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

        {/* Right: Live Watchlist + Recent News */}
        <div className="flex flex-col gap-5 lg:col-span-5">
          <div className="rounded-xl border border-subtle bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">Watchlist</h2>
              <Link
                to="/chart/BTC-USDT"
                className="text-xs font-semibold text-brand-text hover:underline"
              >
                Open Charts →
              </Link>
            </div>

            <div className="mt-3 divide-y divide-subtle">
              {activeWatchlist.map((rawEntry) => {
                const [baseSym, rawMkt] = rawEntry.split(":");
                const mkt = (
                  rawMkt
                    ? rawMkt.toLowerCase()
                    : baseSym.includes("/")
                      ? "spot"
                      : "stocks"
                ) as MarketSymbolInfo["market"];
                const info =
                  symbolMap.get(`${baseSym.toUpperCase()}:${mkt.toUpperCase()}`) ??
                  symbolFallbackMap.get(baseSym.toUpperCase());
                const priceNum = info?.price ? Number(info.price) : null;
                const changeNum = info?.change_24h_percent
                  ? Number(info.change_24h_percent)
                  : null;
                const positive = changeNum !== null && changeNum >= 0;

                return (
                  <Link
                    key={rawEntry}
                    to={`/chart/${encodeURIComponent(baseSym.replace("/", "-"))}?market=${mkt}`}
                    className="flex items-center justify-between py-3 transition hover:opacity-80"
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-semibold text-ink">
                          {baseSym}
                        </p>
                        <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[9px] font-bold uppercase text-ink-muted">
                          {mkt === "stocks" ? "shares" : mkt}
                        </span>
                      </div>
                      <p className="text-[11px] text-ink-muted">
                        {info?.name ?? "Tracked Asset"}
                      </p>
                    </div>
                    <div className="text-right font-mono">
                      <p className="text-sm font-semibold text-ink">
                        {priceNum !== null
                          ? priceNum.toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 4,
                            })
                          : "—"}
                      </p>
                      <p
                        className={`text-xs font-medium ${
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

          <div className="rounded-xl border border-subtle bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-ink">Recent News</h2>
              <Link
                to="/news"
                className="text-xs font-medium text-brand-text hover:underline"
              >
                View all →
              </Link>
            </div>
            {recentNews.length === 0 ? (
              <p className="mt-4 text-xs text-ink-secondary">
                Loading live sentiment-scored market headlines...
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                {recentNews.map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 transition hover:bg-surface-muted/60"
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
                      <p className="line-clamp-2 text-xs font-medium text-ink">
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
          </div>
        </div>
      </section>

      {/* Bottom: Monitored Open Trades */}
      <section className="mt-5 rounded-xl border border-subtle bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">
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

        <div className="mt-5 rounded-lg border border-dashed border-subtle bg-surface-muted/40 px-5 py-7 text-center">
          <p className="text-xs text-ink-secondary">
            No exchange accounts linked yet. Signed in as{" "}
            <span className="font-semibold text-ink">{user?.email}</span> (
            {user?.auth_provider}).
          </p>
        </div>
      </section>
    </AppShell>
  );
}
