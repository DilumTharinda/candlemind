import { Link } from "react-router-dom";

import { CandleMindLogo } from "../components/CandleMindLogo";
import { CandlestickGraphic } from "../components/CandlestickGraphic";
import { useAuth } from "../context/AuthContext";

export function HomePage() {
  const { user, isLoading } = useAuth();

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <header className="border-b border-subtle bg-rail/80 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link to="/">
            <CandleMindLogo />
          </Link>
          <div className="flex items-center gap-3">
            {!isLoading && user ? (
              <Link
                to="/dashboard"
                className="rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-fg transition hover:bg-brand-hover"
              >
                Open Dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-lg border border-subtle bg-surface px-4 py-2 text-xs font-semibold text-ink transition hover:border-brand/60"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="rounded-lg bg-brand px-4 py-2 text-xs font-semibold text-brand-fg transition hover:bg-brand-hover"
                >
                  Create account
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-6 py-14 text-center">
        <div className="mb-8 w-full max-w-3xl">
          <CandlestickGraphic compact />
        </div>

        <span className="mb-4 inline-flex items-center gap-2 rounded-full border border-brand/30 bg-brand/10 px-3.5 py-1 text-xs font-semibold text-brand-text">
          Manual Charting + Transparent AI Decision Support
        </span>

        <h1 className="max-w-2xl text-4xl font-bold tracking-tight text-ink sm:text-5xl">
          Clarity before you trade.
        </h1>

        <p className="mt-4 max-w-xl text-base leading-relaxed text-ink-secondary">
          AI-assisted analysis for manual traders who want the full picture —
          charts, technical signals, news, and fundamentals in one place. You
          stay in control of every trade.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          {!isLoading && user ? (
            <Link
              to="/dashboard"
              className="rounded-lg bg-brand px-6 py-3 text-sm font-semibold text-brand-fg transition hover:bg-brand-hover"
            >
              Go to Dashboard
            </Link>
          ) : (
            <>
              <Link
                to="/signup"
                className="rounded-lg bg-brand px-6 py-3 text-sm font-semibold text-brand-fg transition hover:bg-brand-hover"
              >
                Create free account
              </Link>
              <Link
                to="/login"
                className="rounded-lg border border-subtle bg-surface px-6 py-3 text-sm font-semibold text-ink transition hover:border-brand/60"
              >
                Log in
              </Link>
            </>
          )}
        </div>

        <div className="mt-12 grid w-full max-w-3xl grid-cols-1 gap-4 text-left sm:grid-cols-3">
          <div className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-text">
              No Auto-Trading
            </p>
            <p className="mt-1.5 text-sm text-ink-secondary">
              CandleMind analyzes and alerts — it never places, modifies, or
              cancels orders on your behalf.
            </p>
          </div>
          <div className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
            <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              Evidence First
            </p>
            <p className="mt-1.5 text-sm text-ink-secondary">
              Every indicator, Fibonacci level, and SMC zone is calculated in
              code, never invented by AI.
            </p>
          </div>
          <div className="rounded-xl border border-subtle bg-surface p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] dark:shadow-none">
            <p className="text-xs font-semibold uppercase tracking-wider text-sky-600 dark:text-sky-400">
              Clear Market Insights
            </p>
            <p className="mt-1.5 text-sm text-ink-secondary">
              Clear explanations and built-in lessons designed for everyday
              traders, not just quants.
            </p>
          </div>
        </div>
      </main>

      <footer className="border-t border-subtle py-5 text-center text-xs text-ink-muted">
        Not financial advice — decision support only ·{" "}
        <a
          href="/api/v1/health"
          className="underline decoration-subtle underline-offset-4 hover:text-brand"
        >
          API Health
        </a>
      </footer>
    </div>
  );
}
