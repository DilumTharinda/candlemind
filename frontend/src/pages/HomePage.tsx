import { Link } from "react-router-dom";

import { CandleMindLogo } from "../components/CandleMindLogo";
import { useAuth } from "../context/AuthContext";

const HERO_CANDLES = [
  { x: 24, bodyTop: 120, bodyH: 30, wickTop: 106, wickBottom: 162, op: 0.25 },
  { x: 64, bodyTop: 132, bodyH: 22, wickTop: 118, wickBottom: 166, op: 0.36 },
  { x: 104, bodyTop: 108, bodyH: 30, wickTop: 94, wickBottom: 150, op: 0.5 },
  { x: 144, bodyTop: 88, bodyH: 34, wickTop: 72, wickBottom: 134, op: 0.68 },
  { x: 184, bodyTop: 96, bodyH: 28, wickTop: 80, wickBottom: 138, op: 0.78 },
  { x: 224, bodyTop: 76, bodyH: 38, wickTop: 58, wickBottom: 128, op: 0.9 },
  { x: 264, bodyTop: 64, bodyH: 42, wickTop: 44, wickBottom: 120, op: 0.95 },
  { x: 304, bodyTop: 78, bodyH: 32, wickTop: 62, wickBottom: 124, op: 0.92 },
  { x: 344, bodyTop: 84, bodyH: 34, wickTop: 68, wickBottom: 132, op: 0.9 },
  { x: 384, bodyTop: 98, bodyH: 30, wickTop: 82, wickBottom: 142, op: 0.88 },
  { x: 424, bodyTop: 112, bodyH: 32, wickTop: 96, wickBottom: 158, op: 0.86 },
  { x: 464, bodyTop: 122, bodyH: 28, wickTop: 106, wickBottom: 164, op: 0.86 },
  { x: 504, bodyTop: 100, bodyH: 38, wickTop: 84, wickBottom: 152, op: 0.92 },
  { x: 544, bodyTop: 96, bodyH: 34, wickTop: 78, wickBottom: 144, op: 0.94 },
  { x: 584, bodyTop: 76, bodyH: 40, wickTop: 58, wickBottom: 132, op: 0.96 },
  { x: 624, bodyTop: 66, bodyH: 42, wickTop: 48, wickBottom: 122, op: 0.94 },
  { x: 664, bodyTop: 78, bodyH: 34, wickTop: 60, wickBottom: 128, op: 0.82 },
  { x: 704, bodyTop: 92, bodyH: 28, wickTop: 76, wickBottom: 136, op: 0.66 },
  { x: 744, bodyTop: 86, bodyH: 32, wickTop: 70, wickBottom: 132, op: 0.48 },
  { x: 784, bodyTop: 110, bodyH: 26, wickTop: 94, wickBottom: 150, op: 0.3 },
];

const TRACE_PATH =
  "M 34 156 C 125 140, 210 92, 300 94 C 385 96, 425 150, 515 142 C 615 134, 695 74, 795 16";

export function HomePage() {
  const { user, isLoading } = useAuth();

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-clip bg-canvas text-ink">
      {/* Subtle grid & ambient warm gold glow */}
      <div
        aria-hidden="true"
        className="cm-hero-grid pointer-events-none absolute inset-0"
      />
      <div
        aria-hidden="true"
        className="cm-hero-orb-center pointer-events-none absolute left-1/2 top-[28%] h-[220px] w-[260px] rounded-full bg-amber-500/[0.04] blur-[80px] dark:bg-amber-500/[0.05] sm:h-[460px] sm:w-[780px] sm:bg-amber-500/[0.11] sm:blur-[120px] sm:dark:bg-amber-500/[0.14]"
      />
      <div
        aria-hidden="true"
        className="cm-hero-orb-left pointer-events-none absolute -left-20 bottom-[6%] hidden h-[360px] w-[360px] rounded-full bg-amber-400/[0.08] blur-[105px] dark:bg-amber-400/[0.11] sm:block"
      />
      <div
        aria-hidden="true"
        className="cm-hero-orb-right pointer-events-none absolute -right-20 top-[10%] hidden h-[380px] w-[380px] rounded-full bg-orange-400/[0.08] blur-[115px] dark:bg-amber-500/[0.10] sm:block"
      />

      {/* Minimal Top Navigation Bar */}
      <header className="relative z-20 border-b border-subtle/80 bg-rail/75 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link to="/" className="shrink-0">
            <CandleMindLogo />
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3.5">
            <Link
              to="/live-chart"
              className="inline-flex items-center gap-1.5 rounded-lg border border-subtle bg-surface/80 px-3 py-1.5 text-xs font-semibold text-ink transition hover:border-brand/60 hover:text-brand-text sm:px-3.5 sm:py-2"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-brand-text"
              >
                <path d="M3 17l6-6 4 4 8-8" />
                <path d="M17 7h4v4" />
              </svg>
              <span>Live Chart</span>
            </Link>

            {!isLoading && user ? (
              <Link
                to="/dashboard"
                className="cm-gold-btn rounded-lg px-3.5 py-1.5 text-xs font-bold sm:px-4 sm:py-2"
              >
                Open Dashboard
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="hidden px-2 py-1.5 text-xs font-semibold text-ink-secondary transition hover:text-ink sm:inline-flex"
                >
                  Log in
                </Link>
                <Link
                  to="/signup"
                  className="cm-gold-btn rounded-lg px-3.5 py-1.5 text-xs font-bold sm:px-4 sm:py-2"
                >
                  Get Started
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      {/* Single-Screen Center Hero */}
      <main className="relative z-10 mx-auto flex w-full max-w-6xl flex-1 flex-col items-center justify-center px-4 py-10 text-center sm:px-6 sm:py-12">
        {/* Animated Golden Candlestick Wave + Glowing Dotted Trajectory */}
        <div className="relative mb-6 w-full max-w-4xl sm:mb-8" aria-hidden="true">
          <svg
            viewBox="0 0 828 190"
            className="h-auto w-full overflow-visible"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="cmCandleBody" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FCD34D" />
                <stop offset="55%" stopColor="#F59E0B" />
                <stop offset="100%" stopColor="#B45309" stopOpacity="0.65" />
              </linearGradient>
              <linearGradient id="cmTraceGrad" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="#F59E0B" stopOpacity="0" />
                <stop offset="18%" stopColor="#FCD34D" stopOpacity="0.7" />
                <stop offset="72%" stopColor="#FBBF24" stopOpacity="0.85" />
                <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
              </linearGradient>
              <filter id="cmCandleGlow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="3.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Glowing Dotted Trajectory Curve */}
            <path
              d={TRACE_PATH}
              stroke="url(#cmTraceGrad)"
              strokeWidth="1.6"
              strokeDasharray="4 6"
              strokeLinecap="round"
              className="cm-trace-dash"
            />

            {/* Golden Candlesticks Wave */}
            {HERO_CANDLES.map((c, idx) => (
              <g
                key={c.x}
                className="cm-candle-float"
                style={{ animationDelay: `${idx * 115}ms` }}
              >
                <g opacity={c.op} filter="url(#cmCandleGlow)">
                  <line
                    x1={c.x + 11}
                    y1={c.wickTop}
                    x2={c.x + 11}
                    y2={c.wickBottom}
                    stroke="#FCD34D"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeOpacity="0.82"
                  />
                  <rect
                    x={c.x}
                    y={c.bodyTop}
                    width="22"
                    height={c.bodyH}
                    rx="4"
                    fill="url(#cmCandleBody)"
                    stroke="#FDE68A"
                    strokeWidth="0.9"
                    strokeOpacity="0.55"
                  />
                </g>
              </g>
            ))}
          </svg>
        </div>

        {/* Centered Headline */}
        <h1 className="tr-fade-up max-w-3xl text-4xl font-extrabold tracking-tight text-ink sm:text-5xl lg:text-[3.4rem] lg:leading-[1.08]">
          <span className="bg-gradient-to-r from-amber-500 via-amber-600 to-orange-500 bg-clip-text text-transparent dark:from-amber-300 dark:via-amber-400 dark:to-orange-400">
            Clarity
          </span>{" "}
          before you trade.
        </h1>

        <p className="tr-fade-up mt-4 max-w-xl text-sm leading-relaxed text-ink-secondary sm:text-base">
          AI-assisted analysis for manual traders who want the full picture —
          live charts, technical signals, news, and fundamentals in one place.
        </p>

        {/* Dual CTA Buttons */}
        <div className="tr-fade-up mt-8 flex flex-wrap items-center justify-center gap-3">
          {!isLoading && user ? (
            <>
              <Link
                to="/dashboard"
                className="cm-gold-btn inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold"
              >
                <span>Go to Dashboard</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                to="/live-chart"
                className="rounded-xl border border-subtle bg-surface/80 px-6 py-3 text-sm font-semibold text-ink backdrop-blur-sm transition hover:border-brand/60 hover:text-brand-text"
              >
                Open Live Chart
              </Link>
            </>
          ) : (
            <>
              <Link
                to="/signup"
                className="cm-gold-btn inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-bold"
              >
                <span>Create free account</span>
                <span aria-hidden="true">→</span>
              </Link>
              <Link
                to="/login"
                className="rounded-xl border border-subtle bg-surface/80 px-6 py-3 text-sm font-semibold text-ink backdrop-blur-sm transition hover:border-brand/60 hover:text-brand-text"
              >
                Log in
              </Link>
            </>
          )}
        </div>

        {/* Bottom 3-Column Feature Cards */}
        <div className="mt-12 grid w-full max-w-4xl grid-cols-1 gap-4 px-1 text-left sm:mt-14 sm:grid-cols-3">
          <div
            className="tr-card-zoom tr-fade-up rounded-2xl border border-subtle bg-surface/70 p-5 backdrop-blur-md"
            style={{ animationDelay: "60ms" }}
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                </svg>
              </span>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                No Auto-Trading
              </p>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary sm:text-[13px]">
              CandleMind analyzes and alerts. You stay in full control of every
              order.
            </p>
          </div>

          <div
            className="tr-card-zoom tr-fade-up rounded-2xl border border-subtle bg-surface/70 p-5 backdrop-blur-md"
            style={{ animationDelay: "140ms" }}
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z" />
                </svg>
              </span>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Evidence First
              </p>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary sm:text-[13px]">
              Every indicator, Fibonacci level, and SMC zone is calculated in
              code, never invented by AI.
            </p>
          </div>

          <div
            className="tr-card-zoom tr-fade-up rounded-2xl border border-subtle bg-surface/70 p-5 backdrop-blur-md"
            style={{ animationDelay: "220ms" }}
          >
            <div className="flex items-center gap-2">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-amber-500/35 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                <svg
                  width="13"
                  height="13"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="9" />
                  <circle cx="12" cy="12" r="5" />
                  <circle cx="12" cy="12" r="1.5" fill="currentColor" />
                </svg>
              </span>
              <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                Clear Market Insights
              </p>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-ink-secondary sm:text-[13px]">
              Structured explanations, live track record, and risk warnings
              built for everyday traders.
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
