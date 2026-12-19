import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { AppShell } from "../components/AppShell";
import { useAuth } from "../context/AuthContext";
import {
  type MarketSymbolInfo,
  type NewsArticleDto,
  fetchMarketSymbols,
  fetchNewsFeed,
  fetchWatchlist,
} from "../lib/api";

const DEFAULT_WATCHLIST_SYMBOLS = ["BTC/USDT", "ETH/USDT", "SOL/USDT"];

export function DashboardPage() {
  const { user, accessToken } = useAuth();
  const [symbols, setSymbols] = useState<MarketSymbolInfo[]>([]);
  const [watchlistSymbols, setWatchlistSymbols] = useState<string[]>([]);
  const [recentNews, setRecentNews] = useState<NewsArticleDto[]>([]);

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
  }, [accessToken]);

  const activeWatchlist =
    watchlistSymbols.length > 0 ? watchlistSymbols : DEFAULT_WATCHLIST_SYMBOLS;

  const symbolMap = new Map(symbols.map((s) => [s.symbol, s]));

  return (
    <AppShell title="Dashboard">
      {/* Top 4 KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Open Predictions
          </p>
          <p className="mt-2 text-2xl font-bold text-ink">0</p>
          <p className="mt-1 text-xs text-ink-muted">
            AI predictions launch in Phase 7
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            30D Hit Rate
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
            —
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Track record launches in Phase 9
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Account Security
          </p>
          <p
            className={`mt-2 text-xl font-bold ${
              user?.two_factor_enabled
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-brand-text"
            }`}
          >
            {user?.two_factor_enabled ? "2FA Active" : "2FA Off"}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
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

        <div className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
            Linked Exchanges
          </p>
          <p className="mt-2 text-xl font-bold text-ink">None yet</p>
          <p className="mt-1 text-xs text-ink-muted">
            Read-only linking in Phase 10
          </p>
        </div>
      </section>

      {/* Main 2-Column Workspace Grid */}
      <section className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left: Best Coins to Trade */}
        <div className="flex flex-col justify-between rounded-xl border border-subtle bg-surface p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] lg:col-span-7 dark:shadow-none">
          <div>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-semibold text-ink">
                  Best Coins to Trade
                </h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Screened across technicals, fundamentals, and news sentiment
                </p>
              </div>
              <span className="rounded-full border border-subtle bg-surface-muted px-2.5 py-1 text-[11px] font-medium text-ink-secondary">
                Phase 8
              </span>
            </div>

            <div className="mt-6 rounded-lg border border-dashed border-subtle bg-surface-muted/40 px-5 py-9 text-center">
              <p className="text-sm font-medium text-ink">
                AI market screener launches in Phase 8
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                Manual charting with live WebSocket candles, indicators, and
                drawing tools is ready now.
              </p>
              <Link
                to="/chart/BTC-USDT"
                className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-fg transition hover:bg-brand-hover"
              >
                Open Live Chart →
              </Link>
            </div>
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
              {activeWatchlist.map((sym) => {
                const info = symbolMap.get(sym);
                const priceNum = info?.price ? Number(info.price) : null;
                const changeNum = info?.change_24h_percent
                  ? Number(info.change_24h_percent)
                  : null;
                const positive = changeNum !== null && changeNum >= 0;

                return (
                  <Link
                    key={sym}
                    to={`/chart/${sym.replace("/", "-")}`}
                    className="flex items-center justify-between py-3 transition hover:opacity-80"
                  >
                    <div>
                      <p className="text-sm font-semibold text-ink">{sym}</p>
                      <p className="text-[11px] text-ink-muted">
                        {info?.name ?? "Crypto Pair"}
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
            Phase 10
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
