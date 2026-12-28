# Development Roadmap

**Audience:** this document is written as a build guide for Google Antigravity (or any agentic coding assistant) to follow phase by phase. It breaks the full requirement set in `SRS.md` into small, ordered, independently-testable phases.

## How to use this doc

- Work through phases **in order**. Each phase lists its goal, its tasks, what "done" looks like (acceptance criteria), and what it depends on.
- **Do not start a phase whose dependencies aren't met.** Do not skip ahead to a later phase's features "while you're in there."
- At the end of each phase, confirm the acceptance criteria are met before moving on. If a phase is partially done, finish it before starting the next.
- Cross-reference FR/NFR numbers against `SRS.md` Section 4/5 for exact requirement wording.
- Keep phases small on purpose — each should be completable and verifiable in a single focused work session.

---

# Sprint 1 — Prototype Web Delivery *(Completed)*

**Sprint goal:** deliver a complete, verified, production-ready prototype web application covering authentication, multi-market charting, deterministic technical/SMC/macro signals, grounded AI predictions, screening, track record, alerts, and prototype hardening.
**Sprint status:** **Completed (Phases 0–9.5 verified and ready for merge).**

---

## Phase 0 — Project & Infrastructure Setup *(Completed)*

**Goal:** a working, empty skeleton that runs, deployed, with nothing built yet.
**Depends on:** nothing (first phase).
**Status:** Completed (live on Cloudflare Workers + Static Assets + Supabase + GitHub Actions CI/CD).

Tasks:

- [x] Follow `INFRASTRUCTURE_SETUP.md` in full: GitHub repo, Cloudflare Pages & Workers, Supabase PostgreSQL, and third-party API keys/accounts.
- [x] Scaffold `backend/` (TypeScript + Hono on Cloudflare Workers, minimal root & `/api/v1/health` endpoints) and `frontend/` (React via Vite, default page).
- [x] Set up Supabase PostgreSQL; confirm connection from the backend `/api/v1/health` endpoint.
- [x] Set up the basic CI/CD pipeline from `DEPLOYMENT.md` (build + test + preview + deploy on push to `main`), even before there's real functionality to deploy.

Acceptance criteria:

- [x] Visiting the Cloudflare URL shows the default React page.
- [x] The Cloudflare Workers backend responds to `/api/v1/health` with `"database": "connected"`.
- [x] Pushing to `main` triggers an automatic deploy that succeeds.

---

## Phase 1 — Authentication & Account Management (FR-1, FR-5, FR-6) *(Completed)*

**Depends on:** Phase 0.
**Status:** Completed (email/password signup & login, PBKDF2-SHA256 hashing, JWT access + rotating refresh tokens, Supabase RLS migrations, and React auth pages with session persistence).

Tasks:

- [x] Implement email + password signup/login in Hono (TypeScript, Web Crypto PBKDF2-SHA256 password hashing).
- [x] Implement JWT access + refresh token flow.
- [x] Build basic frontend login/signup pages.
- [x] Add the `users` and `refresh_tokens` tables (see `DATABASE_SCHEMA.md`).

Acceptance criteria:
- [x] A user can sign up, log in, log out, and stay logged in across a page refresh via refresh token.

---

## Phase 2 — Google Sign-In & Two-Factor Authentication (FR-2, FR-3, FR-4) *(Completed)*

**Depends on:** Phase 1.
**Status:** Completed (Google OAuth 2.0 with automatic email linking, TOTP Authenticator App & Email OTP 2FA with AES-256-GCM secret encryption, `require2FA` guard, and React OAuth/2FA/Settings UI).

Tasks:

- [x] Add Google OAuth sign-in, linking by email to an existing account where applicable.
- [x] Add TOTP-based 2FA (`otpauth`) and email-OTP 2FA as a user-selectable option.
- [x] Enforce: 2FA required before an exchange API key can be linked (`require2FA` middleware ready for exchange linking).

Acceptance criteria:
- [x] A user can enable either 2FA method and is prompted for it at login once enabled.

---

## Phase 3 — UI Design System, Dark/Light Theme & App Shell *(Completed)*

**Depends on:** Phase 2.
**Status:** Completed (Dark/Light RGB theme system defaulting to Dark Mode, Settings-only theme switcher, CandleMind brand mark, full-width scrolling candlestick animation, responsive `AppShell`, and upgraded split-screen auth, dashboard, settings, and home pages).

Tasks:

- [x] Set up Dark and Light theme system (`ThemeContext`, Tailwind `darkMode: "class"`, CSS custom properties, persisted in `localStorage`) ready for TradingView Lightweight Charts dynamic theming in Phase 4.
- [x] Build CandleMind brand mark (`CandleMindLogo`), minimalist scrolling `CandlestickGraphic`, and shared `AppShell` layout (compact left icon navigation rail, top bar with search pill, user avatar menu, and responsive mobile nav).
- [x] Upgrade all existing pages (`LoginPage`, `SignupPage`, `AuthCallbackPage`, `DashboardPage`, `SettingsPage`, `HomePage`) to the split-screen auth and card-based dashboard aesthetic in both Dark and Light modes, keeping honest empty states for upcoming phases and NFR-7 disclaimers.

Acceptance criteria:
- [x] All existing pages render cleanly in both Dark and Light themes, theme preference persists across page reloads, and navigation/auth/2FA flows continue working on desktop and mobile browsers.

---

## Phase 4 — Market Data & Manual Charting (FR-7 to FR-10) *(Completed)*

**Depends on:** Phase 3.

Tasks:

- [x] Backend: pull historical + recent candles across all 9 market categories (`spot`, `futures`, `margin`, `stocks`, `indices`, `forex`, `commodities`, `etfs`, `bonds`) with multi-exchange Cloudflare fallback (Binance → KuCoin → OKX) and Yahoo Finance; add `candles` + `watchlists` Drizzle migration (`0003`) and `/api/v1/watchlist` CRUD.
- [x] Frontend: connect to exchange public WebSockets (Binance Spot & USD-M Futures) for live 1–2s price updates + 15s REST refresh for traditional markets + `IndexedDB` local deep-history cache with infinite scroll-back.
- [x] Frontend: integrate TradingView Lightweight Charts v5 (wired to `ThemeContext` for dark/light themes) in a full-width desktop & responsive mobile layout with 9 chart types (incl. Heikin Ashi, Renko, Line Break), resizable panes, multi-chart splits (`2H`, `2V`, `4 Grid`), Bar Replay, Symbol Comparison, and Templates.
- [x] Frontend: full 15-timeframe switcher (`1m`–`1M`) + multi-market Symbol Search modal (`/` shortcut) + customizable `★` Favorites Bar.
- [x] Frontend: full interactive drawing suite (Trendline, Ray, H/V Line, Channel, Fib Retracement/Extension, Gann Fan, Rectangle, Ellipse, Triangle, Brush, Arrow, Text, Callout, Price Label, Long/Short R:R, Measure, Magnet, Eraser, Drag-to-Move/Resize, Undo/Redo, 4-tab Settings modal, Object Tree) and full indicator suite (12 overlays incl. Volume Profile VPVR + 8 simultaneous sub-pane oscillators).

Acceptance criteria:
- [x] A logged-in user can open a live chart for any supported market/symbol, switch timeframes, stack multiple indicators, resize panes, customize tool/indicator settings, and draw on the chart manually — with no AI involved yet. "Manual mode" (FR-45) is fully working on desktop and mobile.

---

## Phase 5 — Indicator, Pattern & SMC Engine (service layer + live Signals Drawer, no AI yet) *(Completed)*

**Depends on:** Phase 4.

Tasks:

- [x] Build `backend/src/services/indicators/` (full server-side indicator suite, TradingView-style Technical Rating gauge, RSI/MACD divergence detector, and Market Regime & Volatility classifier — FR-19 prep).
- [x] Build `backend/src/services/patterns/` (candlestick pattern + chart pattern detection with confidence & bias).
- [x] Build `backend/src/services/smc/` (BOS, CHoCH, Bullish/Bearish Order Blocks, Fair Value Gaps, clustered S/R zones, liquidity sweeps, and Wyckoff phase).
- [x] Build `backend/src/services/fibonacci/` (swing-based retracement levels, Golden Pocket check, and extension targets).
- [x] Build `backend/src/services/signals/` (unified `TechnicalSignalsReport` aggregator, Multi-Timeframe Alignment matrix across `15m`/`1h`/`4h`/`1d` — FR-18 prep, and deterministic structural SL/TP candidate framing — FR-15 prep).
- [x] Expose `GET /api/v1/market/signals` and `GET /api/v1/market/mtf-alignment` + unit tests (`backend/tests/signals.test.ts`) proving correctness on known OHLCV fixtures independent of any AI.
- [x] Frontend: add collapsible **Signals Drawer** on `ChartPage` with Technical Rating gauge, MTF alignment grid, patterns/divergences, and 1-click real backend SMC Order Block / FVG overlay on the chart.

Acceptance criteria:
- [x] Given a symbol + timeframe, the backend returns a verified structured JSON object of all computed signals (indicators, divergences, patterns, SMC zones, Fibonacci levels, MTF alignment, regime, and structural SL/TP candidates) with no AI call involved, and the user can inspect them live in the Chart Signals Drawer.

---

## Phase 6 — News & Supporting Data Sources (FR-26 to FR-36) *(Completed)*

**Depends on:** Phase 3.

Tasks:

- [x] Integrate CryptoPanic + NewsAPI (when configured) with free zero-key CryptoCompare fallback; store deduplicated headlines in Supabase `news_articles` (migration `0004`); add deterministic sentiment scoring.
- [x] Add listing/delisting news detection (FR-28) exposed at `GET /api/v1/news/listings`.
- [x] Integrate order book imbalance (KuCoin/OKX), perpetual funding rate & open interest, Alternative.me Fear & Greed Index, CoinGecko BTC.D / market cap, Yahoo DXY & S&P 500, and Mempool.space BTC on-chain metrics at `GET /api/v1/market/supporting`.
- [x] Build the liquidation heat map (`GET /api/v1/market/heatmap`, FR-35) and aggregated community opinion (`GET /api/v1/market/community-opinion`, FR-36).
- [x] Frontend: build `/news` (`NewsPage.tsx`) with News Feed, Listings/Delistings, Liquidation Heat Map, and Market Intel tabs; wire live Recent News into `DashboardPage.tsx` and activate News nav in `AppShell.tsx`.

Acceptance criteria:
- [x] The news feed shows live, sentiment-tagged items with listing/delisting detection; the liquidation heat map, order book, funding/OI, Fear & Greed, macro, on-chain, and community opinion widgets render real data.

---

## Phase 7 — AI Prediction Engine, MVP (FR-11 to FR-15, FR-17 to FR-21, plus FR-23 MVP) *(Completed)*

**Depends on:** Phases 5 and 6.

Tasks:

- [x] Integrate the Gemini API (`backend/src/services/ai/gemini.ts`, `gemini-3.5-flash-lite` default with automatic 404 model fallback chain, `temperature: 0`, and `x-goog-api-key` support for AI Studio + Vertex AI Express on Cloudflare Workers).
- [x] Build a deterministic 5-pillar grounded prediction engine (`backend/src/services/ai/predictionEngine.ts`): scores Technicals (35%) + SMC Structure (22%) + Multi-Timeframe Alignment (18%) + Macro & Geopolitical Fundamentals (15%) + Asset News & Order Flow (10%) to eliminate LLM verdict flip-flopping, then uses Gemini to write clear, multi-paragraph plain-English explanations with cited `sources_used`, `chart_tools`, and risk warnings.
- [x] Add Macro & Geopolitical fundamental analysis (`analyzeMacroFundamentals`, live WTI Crude Oil `CL=F` in `supporting/index.ts`, and Global Macro & Finance RSS in `news/index.ts`) factoring country wars/geopolitical conflict, oil prices, Fed/interest-rate policy, S&P 500 & DXY trends, and institutional/ETF flows.
- [x] Enforce the minimum risk/reward threshold (FR-15) before a prediction is shown, downgrading low-R:R or low-conviction setups to `no_trade` (`skipped_low_rr`) with a clear explanation.
- [x] Store predictions in the `predictions` + `prediction_targets` tables (migration `0005`) and expose `POST /api/v1/predictions/analyze`, `POST /api/v1/predictions/chat`, `GET /api/v1/predictions`, `GET /api/v1/predictions/:id`, and `DELETE /api/v1/predictions/:id` + 8 unit tests (`backend/tests/predictions.test.ts`).
- [x] **Extra (pulled forward from Phase 8):** Build Full-Market AI Chat (`POST /api/v1/predictions/chat`) with live multi-coin screening, on-demand technical + fundamental analysis for any mentioned coin/stock/commodity, and ability to question or revise active predictions (while still enforcing FR-15) + delete controls for saved predictions and chat messages.
- [x] **Frontend AI Mode & Animated Chart Overlay:** Build floating top-right `Manual | ✦ AI Mode` + `Chat` switcher in `ChartPage.tsx`; auto-sync chart indicators to AI-relevant tools; render timeframe-locked step-by-step animated SVG prediction overlay (`AiPredictionOverlay.tsx`) with OB/FVG/S&R zones, Risk/Reward box, glowing projected price path, anti-collision target callouts, auto-zoom, and future X-axis dates/times (`TradingChart.tsx`).
- [x] **Panel UX, Navigation & Watchlist Polish:** Add resizable (`380px`–`680px`) and pop-out movable floating desktop AI Panel (`PredictionPanel.tsx`), mobile split-view layout (chart + explanation visible simultaneously), auto-navigation when opening a saved prediction for another symbol/market/timeframe, live Recent AI Predictions on `DashboardPage.tsx`, and per-market Watchlist starring (`SYMBOL:MARKET`, e.g. `BTC/USDT:SPOT` vs `FUTURES` vs `MARGIN`).

Acceptance criteria:
- [x] Selecting a coin + timeframe produces a deterministic, grounded AI prediction with a plain-English explanation, cited sources, and animated chart overlay using real computed signals and macro/news fundamentals; users can also chat with the AI across any asset and manage saved predictions.

---

## Phase 8 — Multi-Agent Pipeline, Model Selection & Chat Panel (FR-16, FR-22, FR-23, FR-25) *(Completed)*

**Depends on:** Phase 7.

Tasks:

- [x] Split the prediction reasoning into a 5-agent pipeline matching `SRS Document.md` Appendix E (`backend/src/services/ai/multiAgentPipeline.ts`): Technical Analyst → Fundamental Analyst → News Analyst → Risk Manager → Writer, persisted in `predictions.agent_steps`.
- [x] Add the zero-LLM-cost "best coin to trade" market screener (`backend/src/services/ai/screener.ts`, `GET /api/v1/predictions/best-coins`, FR-16) and plain-English "why not" explanations (`POST /api/v1/predictions/why-not`, FR-17), plus the dedicated `/screener` page (`ScreenerPage.tsx`) activated in `AppShell.tsx`.
- [x] Expand multi-timeframe agreement check (`evaluateMtfAgreement`, FR-18) and elevated risk/volatility warnings (FR-19) surfaced across the Screener, `PredictionPanel.tsx` MTF Agreement matrix, and collapsible 5-Agent Reasoning Breakdown.
- [x] Add AI model selection (`AI_MODEL_CATALOG` in `gemini.ts`, `GET/PATCH /api/v1/users/me`, `users.preferred_ai_model` & `users.default_min_rr`, SettingsPage.tsx AI Model & Risk Preferences card, active model badge in `PredictionPanel.tsx` — FR-22).
- [x] Extend the Phase 7 AI Chat Panel with persistent DB chat threads (`prediction_chat_messages` migration `0006`, `GET/POST/DELETE /api/v1/predictions/:id/chat`) and saved revised predictions linked to messages (FR-23).
- [x] Add the FR-25 token/cost pre-check (`backend/src/services/ai/precheck.ts`, logarithmic 0.35% price bucketing + 15m TTL `input_fingerprint` cache, `forceRefresh` override, and UI cached banner in `PredictionPanel.tsx`).
- [x] Add Phase 8 automated tests (`backend/tests/phase8.test.ts` — 41/41 tests passing across 8 suites).

Acceptance criteria:
- [x] Predictions cite a transparent 5-agent reasoning breakdown with MTF agreement and FR-19 risk warnings; users can screen top setups and ask "Why Not?" on `/screener`, switch their active AI model & default Min R:R in Settings, reuse fresh FR-25 cached analyses (or force re-run), and hold persistent chat threads per prediction.

---

## Phase 9 — Track Record & Post-Outcome Review (FR-41 to FR-44, FR-24) *(Completed)*

**Depends on:** Phase 7.

Tasks:

- [x] Background job & on-demand evaluator (`backend/src/services/ai/outcomeEvaluator.ts`, Cloudflare Cron Trigger `*/15 * * * *` in `wrangler.jsonc` + `scheduled()` in `backend/src/index.ts`, `POST /api/v1/predictions/evaluate`): checks open predictions against live candles chronologically, marks `prediction_targets.hit`/`hit_at`, uses conservative same-bar SL tie-breaking, computes `realized_r`, and closes outcomes in `prediction_outcomes` (migration `0007`).
- [x] On a wrong prediction (`hit_sl`), trigger the AI's structured post-outcome review (`FR-24`, with deterministic fallback) and store it in `prediction_outcomes.ai_review_text` + on-demand `POST /api/v1/predictions/:id/review`.
- [x] Frontend: build the Track Record & Alerts page (`frontend/src/pages/TrackRecordPage.tsx`, `/track-record` activated in `AppShell.tsx`) with Win Rate/Avg R KPIs, filter tabs, target hit checkmarks, FR-24 review cards, and one-click **"Compare on Chart →"** linking to the pinned dashed prediction footprint (`?predictionId=...`).
- [x] Add SL/target proximity alerts (`alerts` table migration `0007`, `backend/src/services/alerts/index.ts`, `GET/POST/DELETE /api/v1/alerts`, `POST /api/v1/alerts/check`, header bell badge in `AppShell.tsx`, and quick **"🔔 Watch"** button in `PredictionPanel.tsx` — FR-44), with graceful in-memory fallback (`memoryAlerts`) when migration `0007` is pending.
- [x] Chart UX, footprint & short-trade fixes: **Compare on Chart** bold dotted actual price path overlay (`?predictionId=...&compare=1`, sky-blue `#38bdf8` dotted line + legend pill in `AiPredictionOverlay.tsx` / `ChartPage.tsx`), pinned dashed prediction footprint (`createdAt`, elapsed vs. future clip paths), auto-detected local timezone (`UTC±H:MM` pill on main & oscillator charts), and short-trade prediction path/target backup & reconstruction (`shortTp1`/`shortTp2` clamps, `resolveEffectiveTargets`, `priceLineVisible: false` on volume histogram).
- [x] **Accuracy Engine v2 (`v2.0-regime-calibrated`):** closed-candle filtering (`dropFormingCandle`), regime-aware de-duplicated scoring (`trendScore`, `momentumScore`, `volumeRatio`, `volumeConfirmed`, `scoringMode`), pullback/retest entry zones (`"market"` vs. `"wait_for_retest"`), ATR-scaled reachable-range targets & time horizons, scenario framing (`baseCase`/`invalidationCase`), Bayesian confidence calibration & Cold Streak Guard (`backend/src/services/ai/calibration.ts`), news freshness decay (18h half-life), reliability/relevance weighting, `measured` vs. `modeled` data tags, and **"Why This Might Fail"** cards in `PredictionPanel.tsx`.
- [x] **Backtest & Confidence Calibration Lab:** zero-look-ahead chronological replay engine (`backend/src/services/ai/backtest.ts`, `GET /api/v1/predictions/backtest`) comparing engine Win Rate, Avg R, Expectancy, Profit Factor, Max Drawdown, regime breakdown, and calibration bands against an EMA20/50 trend baseline on `/track-record`.
- [x] **Screener v2 & Unified Decision Parity:** extracted `evaluateUnifiedAssetDecision()` (`backend/src/services/ai/predictionEngine.ts`) as the single source of truth shared by AI Analysis and Screener (250 closed bars, raw unweighted MTF agreement, 25 global + 8 dedicated asset headlines), eliminated BTC-to-altcoin data leakage (`toGlobalMacroOnlySupporting`), added a 2-stage dynamic liquid funnel (top 10 live pairs → top 6 finalists), 3-tier classification (`Top Picks` / `Watchlist · Breakout Pending` with `trigger_condition` / `Avoid`), Setup Quality (`Q`), Relative Strength (`RS`), Trend Efficiency, and 3-minute scan caching (`forceRefresh=1`) in `ScreenerPage.tsx`.
- [x] **Professional UI & API copy polish:** removed all user-visible `FR-*`, `NFR-*`, and `Phase *` development labels across pages/components/prompts and replaced informal `"Plain-English"` wording with professional market-analysis copy.
- [x] Add automated tests (`backend/tests/phase9.test.ts`, `accuracyV2.test.ts`, `screenerV2.test.ts`, `screenerParity.test.ts` — **60/60 tests passing across 12 suites**).

Acceptance criteria:
- [x] A prediction that has run its course shows up on `/track-record` with its real outcome, hit targets, realized R-multiple, FR-24 AI explanation on misses, and Compare on Chart actual-path overlay; users can manage and receive SL/target proximity alerts checked automatically every 15 minutes or on demand; Accuracy Engine v2, Backtest & Calibration Lab, and Screener v2 run in unified decision parity with professional user-facing copy.

---

## Phase 9.5 — Prototype Hardening, QA & Stabilization *(Completed — Final Phase of Sprint 1)*

**Depends on:** Phases 0–9.
**Goal:** stabilize and polish the prototype web application before Sprint 1 delivery.

**Target areas:**
- UI & responsive error fixes
- Security audit & fixes
- Performance optimization
- QA testing (end-to-end & regression)
- Codebase cleanup (unused, duplicate, and dead code removal)
- Architecture fixes

**Completed fixes & verification:**
- [x] **Cloudflare Parity & Multi-Exchange Market Data:** UTC-aligned OKX/KuCoin/Gate.io/MEXC fallback chain with Binance 451 circuit breaker, 8s upstream timeouts, automatic chart retry, universal multi-exchange search, and per-market Watchlist starring.
- [x] **Security & Reliability Hardening:** Rate limiting, security headers, HttpOnly refresh cookie, silent 401 token refresh, bounded TTL caches, `ErrorBoundary`, and unified price/number formatters.
- [x] **Settings, Storage & Dashboard Upgrades:** Persistent `user_preferences` table, Storage Management cleanup (7d/14d/30d news retention & cache cleanup), customizable Dashboard live category line charts with auto-swapping news carousel & 30s auto-refresh, priority-ordered Settings tabs (default `AI & Analysis`), custom themed dropdowns, and mobile-first responsive layouts.
- [x] **TradingView Pro Charting Suite:** All **30 indicators** (live chart + backend AI scoring & Gemini prompt), **30 drawing tools** with sidebar-integrated 4-side drag-and-drop toolbar & viewport-pinned bottom dock, **20 chart types** preserving zoom/timeframe, Light Mode crisp vector rendering (no black drop-shadow blur), synchronous 60fps pan/zoom/price-scale overlay sync, slimmer oscillator sub-panes (`115px` default / `18%` auto-fit) with taller main chart (`560px` default), and unified single chart-only top bar.
- [x] **AI Prediction & Real-Market Confirmation v2:** SMC Supply & Demand Zones (`DBR`/`RBR`/`RBD`/`DBD`), single canonical post-confirmation entry with adjusted R:R box, **dual-path real-market confirmation** (1-bar directional expansion at `~85%` volume + 2-bar sustained acceptance), fixed one-shot breakout lockout bug, near-zone/FVG front-run retest tolerance, unified top-left HUD & bottom-left live status pill, anti-clutter priority budget for linked AI drawing overlays, and smart live/historical prediction auto-fit zoom.
- [x] **Seasonal Ambient Effects:** Scheduled holiday animations (`christmas_snow`, `new_year_fireworks`, `spring_blossom`, `vesak_lanterns`, autumn leaves) with per-effect toggles, intensity control, preview mode, and chart-pause setting.
- [x] **Modular Architecture Refactor & Performance Optimization:** Split all 7 >1,000-line backend files into focused modules behind thin barrels (`services/ai/prediction/`, `outcome/`, `screener/`, `exchange/marketData/`, `signals/`, `news/`, `routes/auth/`); split frontend `lib/api/`, created `features/ai-prediction/` and `pages/{chart,settings,screener,news,dashboard,track-record}/`; lazy-loaded public routes, Chart modals/drawers, `LiquidationHeatmapCanvas`, and `SecurityTab` (`qrcode.react`); wrapped heavy chart subtrees in `React.memo`; removed 11 re-export stubs, 3 redundant `.gitkeep` files, and 1 unused barrel.
  - Bundle reductions: `ChartPage` **`368.81 kB → 273.16 kB` (−26%)**, `SettingsPage` **`70.16 kB → 48.53 kB` (−30.8%)**, `index.js` **`264.87 kB → 239.73 kB` (−9.5%)**.
- [x] **Mobile UI Polish:** Auto-collapsed mobile checklist HUD, hidden narrow-screen countdown overlap, adaptive non-overlapping Liquidation Heatmap X-axis timestamps, wrapped `PredictionPanel` mobile header & smooth scrolling, and unified custom dropdowns across `ScreenerPage`, `ChartMenus`, and `SettingsPage`.
- [x] **Dynamic Multi-Playbook AI Confirmation & Historical Lookback:** Context-driven playbook selection (`liquidity_sweep_reversal`, `squeeze_breakout`, `momentum_continuation`, `mean_reversion_fade`, `trendline_break`, `break_and_retest`, `support_retest`), market-situation-aware historical Step-1 lookback (strict closed-bar cross-through break & zone rejection checks with dynamic Step-2 pullback spacing), anti-chase / exhaustion-base guards, and directional rejection confirmation safeguards.
- [x] **Confidence Calibration & Order-Flow Conflict Guards:** Differentiated Bayesian confidence curve (`32%–82%` uncalibrated / `88%` verified), depth- and timeframe-weighted order book scoring, contrarian Extreme Fear/Greed + opposing order-book conflict penalties & risk warnings, and Screener `setup_quality` conflict deduction (`-6`).
- [x] **Track Record v2, Real-Money Journal & Notification Matrix:** Unified AI Mode + Drawing Mode tracking (`POST /api/v1/predictions/drawing`, `PATCH /:id/tracking`, `PATCH /:id/trade-journal`, `PATCH /:id/notifications`), daily/weekly/monthly real-money PnL & equity curve hero (`RealMoneyPerformanceHero`), interactive hover-zoom directional cards (`WatcherCard`), dedicated clickable **Analysis Detail sub-page** (`WatcherDetailSubPage` with circular confidence ring, view-only live chart, SL/Invalidated/Expired AI review, real-money journal, per-analysis price alerts, and list-view resources & multi-agent pipeline), global **Notification Center panel** (`NotificationCenterPanel`), and per-event in-app + Brevo email notification matrix (`services/notifications/emailProvider.ts`, `services/notifications/dispatcher.ts`, `POST /api/v1/alerts/test-email`).
- [x] **Account Security, Passwords & Multi-Method MFA:** Added Forgot/Reset/Change Password (`POST /auth/forgot-password`, `/reset-password`, `/change-password`, `/change-password/send-code`, `ForgotPasswordPage.tsx`), hardened sessions with zero `localStorage` refresh tokens and server-set `HttpOnly` cookies (`cm_refresh_token`, `cm_mfa_challenge`), native Web Crypto WebAuthn Passkeys (`services/auth/webauthn.ts`, `routes/auth/passkeys.ts`, `frontend/src/lib/webauthn.ts`), independent multi-MFA (Passkey + TOTP + Email OTP) with automatic strongest-method login selection (`PATCH /auth/mfa/preference`), and applied Supabase migration `0010_multi_mfa_and_passkeys.sql`.
- [x] **Brevo Email Provider Overhaul:** Completely removed Resend across backend, tests, `.env.example`, and docs; standardized transactional emails on Brevo (`POST https://api.brevo.com/v3/smtp/email`) with sanitized client-facing errors (zero owner email or secret leakage).
- [x] **Public Live Chart, Auth UI & Settings Reorganization:** Added view-only `/live-chart` accessible without login, redesigned Home/Login/Signup split views with candle-flame animated logo & favicon, reorganized Settings into 7 priority-ordered sections (`Account & Security` → `AI & Analysis` → `Risk Management` → `Alerts & Notifications` → `Chart & Appearance` → `Dashboard Layout` → `Storage & Data`) with MFA KPI badge on Dashboard, and added top history dropdown in the AI Panel.
- [x] **Copy AI Analysis → Editable Drawing Mode & Auto-Zoom Fix:** Added pixel-exact conversion (`convertAiToDrawings.ts`) copying AI tools, arrowed scenario/invalidation paths, and editable text callout badges to Drawing Mode with a 3rd draggable Stop-Loss handle; auto-hid manual drawings in AI Mode; and fixed vertical Y-axis auto-zoom squashing via `autoscaleInfoProvider: () => null` on main-scale indicator overlays.
- [x] **6-System Modularization & About Page (`/about`):** Organized the 6 core systems into dedicated backend and frontend folders with zero logic changes — **CandleRadar** (`candle-radar`), **TrendFollower** (`trend-follower`), **Vector Engine** (`vector-engine`), **FlameGuard** (`flame-guard`), **GreenLight** (`green-light`), and **Watcher** (`watcher`) — updated all user-facing labels with legacy redirects (`/screener` → `/candle-radar`, `/track-record` → `/watcher`), and created the static full-width plain-English **`/about`** page with a non-duplicative 2D-shape 6-Step Prediction Roadmap diagram.
- [x] **Brand Motion & Loading Polish:** Centered 3D-rotating `CandleMindLogo` aligned over the sidebar rail, snappy left-to-right `FullScreenSessionSkeleton` splash separated cleanly from minimal `RouteLoadingSkeleton`, and hover-zoom elevation across Watcher and CandleRadar cards.
- [x] **Final Verification:** Backend `tsc --noEmit` (**0 errors**), `vitest run` (**18/18 test files, 114/114 tests passed** including auth/MFA/passkey security, Confirmation v2, Track Record v2, forensic replay, calibration differentiation, and order-flow conflict tests), Frontend `eslint .` (**0 errors, 0 warnings**), and `tsc -b && vite build` (**clean production build in 3.39s**).

---

# Sprint 2 — Post-Prototype Features & Launch Readiness

**Sprint goal:** expand the delivered prototype with read-only exchange monitoring, interactive AI automation checkpoints, the trading education center, and full launch readiness.

---

## Phase 10 — Exchange Linking & Open-Trade Monitoring (FR-37 to FR-40)

**Depends on:** Phase 2 (2FA required first), Phase 7.

Tasks:

- Build exchange API key linking (major supported exchanges via REST API + Web Crypto HMAC signing), encrypted at rest, read-only by default.
- Pull the user's open positions from the linked exchange.
- Build alerting/analysis on open positions (price nearing SL/target, changed conditions) — using the Phase 7/8 AI pipeline, not a separate system.

Acceptance criteria: a user can link a read-only exchange key and see live alerts/analysis on a position they already hold there — with no order ever being placed by the system.

---

## Phase 11 — AI Mode & Automation Permissions (FR-45 to FR-47)

**Depends on:** Phases 4, 7, 8.

Tasks:

- Build "AI mode": the system auto-switches tabs/coins and timeframes, but pauses for user approval at each configured checkpoint (drawing, switching, tool selection, finalizing explanation).
- Build the automation-permission settings screen (which actions need approval vs. run automatically).

Acceptance criteria: in AI mode, the system visibly asks for approval at each checkpoint the user has configured as "ask first," and proceeds automatically for ones set to "automatic."

---

## Phase 12 — Trading Education / Learn Section (FR-48 to FR-51)

**Depends on:** Phase 3 (can be built in parallel with other phases).

Tasks:

- Build the static `/learn` section with the full curriculum from `SRS Document.md` Section 4.10, each lesson with at least one visual.
- Wire up contextual links from live predictions/features to the matching lesson (FR-50).

Acceptance criteria: a brand-new user can read through the curriculum in order, with visuals on every lesson, and land on the right lesson by clicking through from a live prediction.

---

## Phase 13 — Hardening, Testing & Launch Readiness

**Depends on:** all prior phases.

Tasks:

- Add automated tests for the indicator/pattern/SMC engine (known historical cases with known expected output).
- Load-test the WebSocket/live-update path.
- Security review: encryption at rest for API keys, HTTPS everywhere, 2FA enforcement paths.
- Review every AI-facing surface for the NFR-7 "not financial advice" disclaimer.
- Final CI/CD review: confirm preview deployments and main-branch auto-deploy both work reliably (see `DEPLOYMENT.md`).

Acceptance criteria: the platform can be demoed end-to-end, from signup through a real AI prediction, a chat follow-up, a track-record entry, and a learning-center lesson, with no manual steps outside what's documented.
