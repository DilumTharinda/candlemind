import { Link } from "react-router-dom";

import { useAuth } from "../context/AuthContext";

export function HomePage() {
  const { user, isLoading } = useAuth();

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 text-center">
      <span className="mb-4 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
        Phase 1 — Authentication Ready
      </span>
      <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
        CandleMind
      </h1>
      <p className="mt-4 max-w-xl text-base text-slate-300">
        AI-assisted trading analysis and education platform. All market
        analysis is for decision support only and is not financial advice.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        {!isLoading && user ? (
          <Link
            to="/dashboard"
            className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
          >
            Go to Dashboard
          </Link>
        ) : (
          <>
            <Link
              to="/signup"
              className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-emerald-400"
            >
              Create Account
            </Link>
            <Link
              to="/login"
              className="rounded-lg border border-slate-700 bg-slate-900 px-5 py-2.5 text-sm font-semibold text-slate-100 transition hover:border-slate-500"
            >
              Sign In
            </Link>
          </>
        )}
      </div>

      <p className="mt-8 text-xs text-slate-500">
        API status:{" "}
        <a
          href="/api/v1/health"
          className="underline decoration-slate-700 underline-offset-4 hover:text-emerald-300"
        >
          /api/v1/health
        </a>
      </p>
    </main>
  );
}
