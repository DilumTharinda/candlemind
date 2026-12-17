export default function App() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col items-center justify-center px-6 text-center">
      <span className="mb-4 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300">
        Phase 0 — Project Skeleton
      </span>
      <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl">
        CandleMind
      </h1>
      <p className="mt-4 max-w-xl text-base text-slate-300">
        AI-assisted trading analysis and education platform. All market
        analysis is for decision support only and is not financial advice.
      </p>
      <div className="mt-8 grid w-full max-w-lg grid-cols-1 gap-4 text-left sm:grid-cols-2">
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Frontend
          </p>
          <p className="mt-1 text-sm font-semibold text-emerald-400">
            React (Vite) Running
          </p>
        </div>
        <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            Backend Health
          </p>
          <p className="mt-1 text-sm font-semibold text-slate-200">
            <a
              href="/api/v1/health"
              className="underline decoration-slate-600 underline-offset-4 hover:text-emerald-300"
            >
              /api/v1/health
            </a>
          </p>
        </div>
      </div>
    </main>
  );
}

