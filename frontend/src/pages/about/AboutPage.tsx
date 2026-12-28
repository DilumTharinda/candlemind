import { AppShell } from "../../components/AppShell";

interface RoadmapStep {
  step: string;
  name: string;
  role: string;
  paragraphs: string[];
}

const ROADMAP_STEPS: RoadmapStep[] = [
  {
    step: "01",
    name: "CandleRadar",
    role: "All-Markets Opportunity Finder",
    paragraphs: [
      "CandleRadar helps you answer the very first question every trader faces: which market is actually worth looking at right now? Instead of opening dozens of random charts and hoping to spot a good setup, CandleRadar scans Crypto Spot, Crypto Futures, Stocks, ETFs, Forex, Commodities, and Indices for you at the same time.",
      "For every coin or asset it checks, it looks at the simple basics that matter most—is there enough trading activity to enter and exit smoothly, is the price moving with real strength instead of drifting sideways, and do multiple timeframes point in the same direction? Flat, noisy, or weak markets are filtered out early so your attention stays focused on the clearest charts.",
      "When it finishes scanning, CandleRadar ranks the strongest opportunities into clear lists and also explains why other markets were skipped. That clean shortlist is handed off to TrendFollower so deeper review only runs on the most promising setups.",
    ],
  },
  {
    step: "02",
    name: "TrendFollower",
    role: "Chart Reading & Market Mood",
    paragraphs: [
      "Once a market is chosen, TrendFollower reads the chart carefully and turns raw price candles into clear, reliable facts. To avoid signals that flip back and forth while a candle is still moving, it only looks at candles that have completely closed. That gives you a steady, honest picture of what price has actually done.",
      "It checks three layers of the chart at once: the overall trend across different timeframes, key price zones where big buyers and sellers stepped in before (like supply and demand zones, price gaps, and breakout levels), and the current mood of the market—whether it is trending smoothly, stuck in a range, or coiling up for a big move. It also notices when live buying and selling pressure disagrees with what traders are saying in market sentiment.",
      "TrendFollower does all of this chart reading once and packs everything it finds into one clean summary. It passes that summary straight to Vector Engine so your trade plan is built on real, measured price action instead of guesswork.",
    ],
  },
  {
    step: "03",
    name: "Vector Engine",
    role: "AI Trade Plan Builder",
    paragraphs: [
      "Vector Engine is the part of CandleMind that puts the whole story together into a clear trading plan. Think of it as an analyst who reads three separate folders before speaking: TrendFollower's chart summary, the bigger economic and market backdrop, and the latest breaking news affecting that asset.",
      "Because TrendFollower already read the chart and FlameGuard handles the strict safety checks next, Vector Engine focuses strictly on understanding the story and writing a clear plan. It weighs whether the news supports or fights the chart trend, checks whether the broader market is helping or hurting, and decides whether a buy, sell, or wait stance makes the most sense.",
      "At the end, it delivers a complete, easy-to-read trade plan with a clear reason behind the idea, a sensible entry zone, a stop-loss level where the idea is proven wrong, and two realistic profit targets (TP1 and TP2). That draft plan then moves directly to FlameGuard for a strict safety check.",
    ],
  },
  {
    step: "04",
    name: "FlameGuard",
    role: "Risk & Safety Check",
    paragraphs: [
      "FlameGuard acts like a calm, strict risk manager protecting your account from bad trades. Even a good-looking chart idea can be a terrible trade if you have to risk too much money just to make a small profit, or if a major news event has already pushed the price too far. FlameGuard checks every plan from Vector Engine before you ever act on it.",
      "It verifies that the potential reward is worth the risk, makes sure the stop-loss sits at a logical level, checks whether the broader market leader (like Bitcoin for crypto) is behaving safely, and adjusts the confidence percentage based on how accurate similar setups have actually been in the past. If a setup fails those rules, FlameGuard blocks it immediately and marks it as a No-Trade instead of letting it slip through.",
      "When a setup passes all safety checks, FlameGuard also works out practical position sizing—showing how much money is at risk, how many units to buy or sell, and whether to dial size back during a losing streak. Only approved, properly sized plans move forward to GreenLight.",
    ],
  },
  {
    step: "05",
    name: "GreenLight",
    role: "Live Entry Confirmation",
    paragraphs: [
      "Having an approved trade plan still does not mean jumping in immediately at the wrong second. GreenLight helps you stay patient and wait for proof that the market is actually moving in your favor before you enter. It turns each approved plan into a short, step-by-step live checklist right on the chart.",
      "Depending on the type of setup—like a breakout and retest, a bounce off support, a squeeze move, or a reversal after a fake-out—GreenLight tracks whether the price has already completed its first step safely without hitting the stop-loss. It marks past steps right on the chart and watches live candles for strong closing strength, healthy trading volume, and clean price reaction.",
      "Until the required checklist items actually happen, GreenLight keeps the status at WAITING or WATCH so you do not get tricked into chasing a candle moving against you. Once the checklist turns green, you know the market finally backed up the plan and Watcher begins tracking it live.",
    ],
  },
  {
    step: "06",
    name: "Watcher",
    role: "Live Tracking, Journal & Review",
    paragraphs: [
      "Watcher keeps score after your plan is saved, whether it came from CandleMind's AI Mode or your own Drawing Mode chart analysis. It watches live market prices automatically so you always know if a setup hit its entry trigger, reached Target 1 or Target 2, got stopped out, or ran out of time without setting up.",
      "It also gives you a practical trading journal where you can record real-money entries, track wins and losses over time, note any mistakes to learn from, and choose whether to receive web or email alerts for key price events. Everything stays organized in one place instead of scattered across spreadsheets or screenshots.",
      "When a trade finishes, Watcher can write a plain-English review explaining what actually happened—why the trade worked, or what broke the plan. Those real finished results then loop straight back into FlameGuard so future confidence scores and risk checks stay grounded in real outcomes, not guesswork.",
    ],
  },
];

export function AboutPage() {
  return (
    <AppShell title="About CandleMind" fullWidth>
      <div className="w-full space-y-10 pb-12 pt-1">
        {/* Plain-English Introduction */}
        <section className="w-full space-y-3.5 border-b border-subtle pb-8 text-sm leading-relaxed text-ink-secondary">
          <p>
            CandleMind is a calm, guided trading companion built to help you
            make clearer decisions across Crypto, Stocks, ETFs, Forex,
            Commodities, and Indices. Instead of rushing into trades based on
            hype or guesswork, CandleMind walks every idea through a simple
            six-step roadmap so you can see where the opportunity came from,
            whether the risk makes sense, and when to actually wait.
          </p>
          <p>
            Each step has one clear job and never repeats work from another step.
            It starts with finding the best markets in{" "}
            <span className="font-semibold text-ink">CandleRadar</span>,
            reading the real chart in{" "}
            <span className="font-semibold text-ink">TrendFollower</span>, and
            building a clear trade plan inside{" "}
            <span className="font-semibold text-ink">Vector Engine</span> by
            combining that chart with wider market context and the latest news.
          </p>
          <p>
            Before you risk a dollar,{" "}
            <span className="font-semibold text-ink">FlameGuard</span> checks
            safety and blocks weak trades. Approved ideas wait for live proof in{" "}
            <span className="font-semibold text-ink">GreenLight</span> before
            entry, and{" "}
            <span className="font-semibold text-ink">Watcher</span> tracks the
            final result—feeding real lessons back into FlameGuard so future
            checks stay honest.
          </p>
        </section>

        {/* Static 2D Visual Roadmap Diagram */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold tracking-tight text-ink">
              6-Step Prediction Roadmap
            </h2>
            <p className="text-xs leading-relaxed text-ink-secondary sm:text-sm">
              Follow how every trade idea moves from finding the right market to
              reviewing the final result.
            </p>
          </div>

          <div className="overflow-x-auto rounded-lg border border-subtle bg-[#0b1019] p-3 sm:p-5">
            <svg
              viewBox="0 0 1160 470"
              className="mx-auto block h-auto w-full min-w-[820px]"
              role="img"
              aria-label="CandleMind 6-step prediction roadmap diagram showing CandleRadar, TrendFollower, Vector Engine, FlameGuard with a Blocked No-Trade path, GreenLight, Watcher, and a feedback loop from past results back to FlameGuard."
            >
              <defs>
                <marker
                  id="arrowGold"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#d97706" />
                </marker>
                <marker
                  id="arrowSlate"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#64748b" />
                </marker>
                <marker
                  id="arrowEmerald"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#10b981" />
                </marker>
                <marker
                  id="arrowRed"
                  viewBox="0 0 10 10"
                  refX="8"
                  refY="5"
                  markerWidth="6.5"
                  markerHeight="6.5"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="#dc2626" />
                </marker>
              </defs>

              <rect width="1160" height="470" rx="8" fill="#0b1019" />

              {/* Top Stage Header */}
              <text
                x="580"
                y="32"
                textAnchor="middle"
                fill="#64748b"
                fontSize="10.5"
                fontWeight="600"
                letterSpacing="2"
              >
                01 FIND  ·  02 READ  ·  03 PLAN  ·  04 PROTECT  ·  05 CONFIRM  ·  06 REVIEW
              </text>

              {/* ================= 01. CANDLERADAR ================= */}
              <g transform="translate(105, 210)">
                <circle
                  r="68"
                  fill="#111827"
                  stroke="#475569"
                  strokeWidth="1.4"
                  strokeDasharray="5 4"
                />
                <circle r="48" fill="none" stroke="#334155" strokeWidth="1.2" />
                <circle r="28" fill="none" stroke="#334155" strokeWidth="1" />
                <line x1="-66" y1="0" x2="66" y2="0" stroke="#1e293b" strokeWidth="1" />
                <line x1="0" y1="-66" x2="0" y2="66" stroke="#1e293b" strokeWidth="1" />
                <path
                  d="M 0 0 L 48 -42 A 64 64 0 0 1 62 -12 Z"
                  fill="rgba(217,119,6,0.16)"
                  stroke="#d97706"
                  strokeWidth="1"
                />
                <circle cx="32" cy="-24" r="4" fill="#f59e0b" />
                <circle cx="-22" cy="-30" r="2.8" fill="#64748b" />
                <circle cx="20" cy="34" r="2.6" fill="#64748b" />
                <circle r="5" fill="#d97706" />

                <text x="0" y="-88" textAnchor="middle" fill="#f59e0b" fontSize="10" fontWeight="700" fontFamily="monospace">
                  01
                </text>
                <text x="0" y="92" textAnchor="middle" fill="#f1f5f9" fontSize="13" fontWeight="700">
                  CandleRadar
                </text>
                <text x="0" y="109" textAnchor="middle" fill="#94a3b8" fontSize="10">
                  All-Markets Scanner
                </text>
                <text x="0" y="123" textAnchor="middle" fill="#64748b" fontSize="9.5">
                  Crypto · Stocks · FX · ETFs
                </text>
              </g>

              {/* Connector 01 -> 02 */}
              <path
                d="M 178 210 L 222 210"
                fill="none"
                stroke="#d97706"
                strokeWidth="1.8"
                markerEnd="url(#arrowGold)"
              />
              <text x="200" y="200" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontWeight="600">
                Top Picks
              </text>

              {/* ================= 02. TRENDFOLLOWER ================= */}
              <g transform="translate(295, 210)">
                <polygon
                  points="-52,20 44,20 56,46 -40,46"
                  fill="#111827"
                  stroke="#475569"
                  strokeWidth="1.5"
                />
                <text x="2" y="37" textAnchor="middle" fill="#cbd5e1" fontSize="8.8" fontWeight="600">
                  Market Mood &amp; Flow
                </text>

                <polygon
                  points="-56,-13 40,-13 52,13 -44,13"
                  fill="#141e2e"
                  stroke="#64748b"
                  strokeWidth="1.5"
                />
                <text x="-2" y="4" textAnchor="middle" fill="#e2e8f0" fontSize="8.8" fontWeight="600">
                  Key Zones &amp; Breakouts
                </text>

                <polygon
                  points="-60,-46 36,-46 48,-20 -48,-20"
                  fill="#162235"
                  stroke="#94a3b8"
                  strokeWidth="1.6"
                />
                <text x="-6" y="-29" textAnchor="middle" fill="#f8fafc" fontSize="8.6" fontWeight="700">
                  Multi-Timeframe Trend
                </text>

                <text x="0" y="-88" textAnchor="middle" fill="#f59e0b" fontSize="10" fontWeight="700" fontFamily="monospace">
                  02
                </text>
                <text x="0" y="92" textAnchor="middle" fill="#f1f5f9" fontSize="13" fontWeight="700">
                  TrendFollower
                </text>
                <text x="0" y="109" textAnchor="middle" fill="#94a3b8" fontSize="10">
                  Closed Candles Only
                </text>
                <text x="0" y="123" textAnchor="middle" fill="#64748b" fontSize="9.5">
                  Chart &amp; Flow Check
                </text>
              </g>

              {/* Connector 02 -> 03 */}
              <path
                d="M 358 210 L 444 210"
                fill="none"
                stroke="#d97706"
                strokeWidth="1.8"
                markerEnd="url(#arrowGold)"
              />
              <text x="401" y="200" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontWeight="600">
                Chart Facts
              </text>

              {/* ================= 03. VECTOR ENGINE ================= */}
              <g transform="translate(500, 210)">
                <line x1="0" y1="-72" x2="0" y2="-48" stroke="#64748b" strokeWidth="1.4" markerEnd="url(#arrowSlate)" />
                <circle cx="0" cy="-94" r="24" fill="#111827" stroke="#64748b" strokeWidth="1.4" />
                <text x="0" y="-96" textAnchor="middle" fill="#e2e8f0" fontSize="8" fontWeight="700">
                  Market
                </text>
                <text x="0" y="-86" textAnchor="middle" fill="#cbd5e1" fontSize="7.6">
                  Context
                </text>

                <line x1="0" y1="72" x2="0" y2="48" stroke="#64748b" strokeWidth="1.4" markerEnd="url(#arrowSlate)" />
                <circle cx="0" cy="94" r="24" fill="#111827" stroke="#64748b" strokeWidth="1.4" />
                <text x="0" y="92" textAnchor="middle" fill="#e2e8f0" fontSize="8" fontWeight="700">
                  Latest
                </text>
                <text x="0" y="102" textAnchor="middle" fill="#cbd5e1" fontSize="7.6">
                  News
                </text>

                <polygon
                  points="0,-46 42,-23 42,23 0,46 -42,23 -42,-23"
                  fill="#161e2e"
                  stroke="#d97706"
                  strokeWidth="2"
                />
                <text x="0" y="-6" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="800">
                  VECTOR
                </text>
                <text x="0" y="8" textAnchor="middle" fill="#fcd34d" fontSize="8.8" fontWeight="600">
                  Trade Plan
                </text>
                <text x="0" y="21" textAnchor="middle" fill="#94a3b8" fontSize="7.2">
                  Entry · SL · TP1 · TP2
                </text>

                <text x="0" y="-128" textAnchor="middle" fill="#f59e0b" fontSize="10" fontWeight="700" fontFamily="monospace">
                  03
                </text>
                <text x="0" y="138" textAnchor="middle" fill="#f1f5f9" fontSize="13" fontWeight="700">
                  Vector Engine
                </text>
                <text x="0" y="153" textAnchor="middle" fill="#94a3b8" fontSize="10">
                  AI Trade Plan Builder
                </text>
              </g>

              {/* Connector 03 -> 04 */}
              <path
                d="M 548 210 L 626 210"
                fill="none"
                stroke="#d97706"
                strokeWidth="1.8"
                markerEnd="url(#arrowGold)"
              />
              <text x="587" y="200" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontWeight="600">
                Draft Plan
              </text>

              {/* ================= 04. FLAMEGUARD ================= */}
              <g transform="translate(690, 210)">
                <polygon
                  points="0,-58 58,0 0,58 -58,0"
                  fill="#161e2e"
                  stroke="#d97706"
                  strokeWidth="2"
                />
                <polygon
                  points="0,-46 46,0 0,46 -46,0"
                  fill="none"
                  stroke="#334155"
                  strokeWidth="1"
                  strokeDasharray="4 3"
                />
                <text x="0" y="-8" textAnchor="middle" fill="#f8fafc" fontSize="9.8" fontWeight="700">
                  RISK &amp;
                </text>
                <text x="0" y="6" textAnchor="middle" fill="#f8fafc" fontSize="9.8" fontWeight="700">
                  SAFETY
                </text>
                <text x="0" y="19" textAnchor="middle" fill="#94a3b8" fontSize="8" fontWeight="600">
                  CHECK
                </text>

                <text x="0" y="-88" textAnchor="middle" fill="#f59e0b" fontSize="10" fontWeight="700" fontFamily="monospace">
                  04
                </text>
                <text x="0" y="-70" textAnchor="middle" fill="#f1f5f9" fontSize="13" fontWeight="700">
                  FlameGuard
                </text>
              </g>

              {/* Downward Reject Branch */}
              <path
                d="M 690 270 L 690 318"
                fill="none"
                stroke="#dc2626"
                strokeWidth="1.6"
                strokeDasharray="5 4"
                markerEnd="url(#arrowRed)"
              />
              <text x="724" y="298" textAnchor="middle" fill="#f87171" fontSize="8.5" fontWeight="600">
                Too Risky
              </text>

              <g transform="translate(690, 358)">
                <polygon
                  points="-20,-34 20,-34 38,-16 38,16 20,34 -20,34 -38,16 -38,-16"
                  fill="#1f1216"
                  stroke="#dc2626"
                  strokeWidth="1.7"
                />
                <text x="0" y="-4" textAnchor="middle" fill="#fecaca" fontSize="9.2" fontWeight="700">
                  BLOCKED
                </text>
                <text x="0" y="9" textAnchor="middle" fill="#f87171" fontSize="8" fontWeight="600">
                  NO-TRADE
                </text>
                <text x="0" y="21" textAnchor="middle" fill="#94a3b8" fontSize="6.8">
                  Capital Protected
                </text>
              </g>

              {/* Forward Approved Branch 04 -> 05 */}
              <path
                d="M 751 210 L 818 210"
                fill="none"
                stroke="#10b981"
                strokeWidth="2"
                markerEnd="url(#arrowEmerald)"
              />
              <text x="784" y="199" textAnchor="middle" fill="#6ee7b7" fontSize="8.5" fontWeight="700">
                APPROVED
              </text>
              <text x="784" y="224" textAnchor="middle" fill="#94a3b8" fontSize="7.8">
                + Sized
              </text>

              {/* ================= 05. GREENLIGHT ================= */}
              <g transform="translate(860, 210)">
                <rect
                  x="-32"
                  y="-58"
                  width="64"
                  height="116"
                  rx="32"
                  fill="#111827"
                  stroke="#10b981"
                  strokeWidth="1.8"
                />
                <circle cx="0" cy="-31" r="10.5" fill="none" stroke="#475569" strokeWidth="1.3" />
                <circle cx="0" cy="0" r="10.5" fill="none" stroke="#64748b" strokeWidth="1.3" />
                <circle cx="0" cy="31" r="12" fill="#10b981" />
                <path
                  d="M -4.5 31 L -1.2 34.5 L 5 27.5"
                  fill="none"
                  stroke="#052e16"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                <text x="0" y="-88" textAnchor="middle" fill="#f59e0b" fontSize="10" fontWeight="700" fontFamily="monospace">
                  05
                </text>
                <text x="0" y="92" textAnchor="middle" fill="#f1f5f9" fontSize="13" fontWeight="700">
                  GreenLight
                </text>
                <text x="0" y="109" textAnchor="middle" fill="#94a3b8" fontSize="10">
                  Live Entry Checklist
                </text>
                <text x="0" y="123" textAnchor="middle" fill="#64748b" fontSize="9.5">
                  Wait for Proof
                </text>
              </g>

              {/* Connector 05 -> 06 */}
              <path
                d="M 896 210 L 958 210"
                fill="none"
                stroke="#d97706"
                strokeWidth="1.8"
                markerEnd="url(#arrowGold)"
              />
              <text x="927" y="200" textAnchor="middle" fill="#94a3b8" fontSize="8.5" fontWeight="600">
                Active
              </text>

              {/* ================= 06. WATCHER ================= */}
              <g transform="translate(1040, 210)">
                <ellipse
                  rx="70"
                  ry="58"
                  fill="#111827"
                  stroke="#d97706"
                  strokeWidth="1.9"
                />
                <ellipse
                  rx="50"
                  ry="38"
                  fill="none"
                  stroke="#334155"
                  strokeWidth="1.1"
                  strokeDasharray="4 4"
                />
                <text x="0" y="-10" textAnchor="middle" fill="#f8fafc" fontSize="10.5" fontWeight="700">
                  TRACK
                </text>
                <text x="0" y="4" textAnchor="middle" fill="#fcd34d" fontSize="9" fontWeight="600">
                  TP1 · TP2 · SL
                </text>
                <text x="0" y="18" textAnchor="middle" fill="#94a3b8" fontSize="7.8">
                  Journal &amp; Review
                </text>

                <text x="0" y="-88" textAnchor="middle" fill="#f59e0b" fontSize="10" fontWeight="700" fontFamily="monospace">
                  06
                </text>
                <text x="0" y="92" textAnchor="middle" fill="#f1f5f9" fontSize="13" fontWeight="700">
                  Watcher
                </text>
                <text x="0" y="109" textAnchor="middle" fill="#94a3b8" fontSize="10">
                  Real-Money Results
                </text>
                <text x="0" y="123" textAnchor="middle" fill="#64748b" fontSize="9.5">
                  Outcome Review
                </text>
              </g>

              {/* ================= FEEDBACK LOOP: WATCHER -> FLAMEGUARD ================= */}
              <path
                d="M 1040 344 C 1040 434, 712 440, 628 400 C 594 384, 594 300, 650 245"
                fill="none"
                stroke="#d97706"
                strokeWidth="1.6"
                strokeDasharray="6 5"
                markerEnd="url(#arrowGold)"
              />
              <rect
                x="788"
                y="404"
                width="228"
                height="24"
                rx="12"
                fill="#0b1019"
                stroke="#475569"
                strokeWidth="1"
              />
              <text
                x="902"
                y="420"
                textAnchor="middle"
                fill="#fcd34d"
                fontSize="9.6"
                fontWeight="600"
              >
                Past Results Improve Future Checks
              </text>
            </svg>
          </div>
        </section>

        {/* Plain-English 6-Step Breakdown */}
        <section className="space-y-2">
          <h2 className="border-b border-subtle pb-3 text-lg font-semibold tracking-tight text-ink">
            Inside the 6-Step Prediction Roadmap
          </h2>
          <div className="divide-y divide-subtle">
            {ROADMAP_STEPS.map((item) => (
              <div
                key={item.name}
                className="flex flex-col gap-3 py-6 md:flex-row md:gap-10"
              >
                <div className="md:w-64 md:shrink-0">
                  <div className="flex items-baseline gap-2.5">
                    <span className="font-mono text-xs font-semibold text-brand-text">
                      {item.step}
                    </span>
                    <h3 className="text-base font-bold text-ink">{item.name}</h3>
                  </div>
                  <p className="mt-1 text-xs font-medium text-ink-secondary">
                    {item.role}
                  </p>
                </div>

                <div className="min-w-0 flex-1 space-y-3 text-sm leading-relaxed text-ink-secondary">
                  {item.paragraphs.map((para, idx) => (
                    <p key={idx}>{para}</p>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* Disclaimer */}
        <p className="border-t border-subtle pt-6 text-[11px] text-ink-muted">
          CandleMind is decision-support and educational analytics software —
          never financial advice, and never places trades automatically.
        </p>
      </div>
    </AppShell>
  );
}
