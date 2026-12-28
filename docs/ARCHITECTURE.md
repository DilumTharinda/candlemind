# Architecture

This document expands on `SRS.md` Appendix A with diagrams. See `SRS.md` for the authoritative requirement list; this doc is implementation guidance. Diagrams are written as Mermaid flowcharts so they render directly in GitHub (and most markdown viewers) without needing separate image files.

## 1. Layered Architecture

```mermaid
flowchart TD
    FE["Frontend (React / Vite)<br/>Dashboard, Chart, News Feed,<br/>Prediction Cards, Chat Panel,<br/>Track Record, Learn Center"]
    API["API Layer (Hono / Cloudflare Workers)<br/>REST API, Auth, Routing"]
    SVC["Service Layer (TypeScript)<br/>indicators, patterns, smc, fibonacci,<br/>news, onchain, ai orchestrator, exchange APIs"]
    DATA["Data Layer<br/>Supabase PostgreSQL (Drizzle ORM)<br/>External APIs"]
    SCHED["Background Scheduler<br/>(Cloudflare Cron Triggers)"]

    FE --> API
    API --> SVC
    SVC --> DATA
    SCHED <--> SVC
```

Four layers, plus a background scheduler that runs independently of user requests:

1. **Frontend (React via Vite)** — chart view, dashboard, news feed, prediction cards, learning center, settings
2. **API layer (Hono on Cloudflare Workers)** — REST endpoints, auth, and routing
3. **Service layer (TypeScript)** — indicator calculations, pattern/SMC detection, Fibonacci calculation, news sentiment scoring, AI orchestration (multi-agent pipeline), exchange data fetching
4. **Data layer** — Supabase PostgreSQL (via Drizzle ORM), plus external APIs (exchanges, CoinGecko, CryptoPanic, NewsAPI, Glassnode, Alternative.me, LunarCrush, Gemini API)

The **background scheduler** (Cloudflare Cron Triggers) pulls new candle data, recomputes indicators/patterns/SMC zones, fetches fresh news, calls the AI pipeline, and stores new predictions — on a schedule, independent of user requests.

## 2. Data Flow — "User opens a chart and gets a prediction"

```mermaid
flowchart TD
    A["User selects coin + timeframe"] --> B["GET /market/candles"]
    B --> C["Backend reads Supabase candles table\n(or pulls from exchange API if stale)"]
    C --> D["Chart renders (Lightweight Charts)"]
    D --> E["GET /predictions/{symbol}/{timeframe}"]
    E --> F["Service layer computes signals\n(indicators, patterns, smc, fibonacci)"]
    F --> G["news/ + onchain/ supply\nsentiment + fundamentals"]
    G --> H["AI orchestrator\n(multi-agent pipeline)"]
    H --> I["Checked against minimum\nrisk/reward threshold"]
    I --> J["Stored: predictions +\nprediction_targets"]
    J --> K["Returned to frontend:\nprediction card + chart overlay"]
```

In short: the frontend first gets live candle data straight from storage (or a fresh exchange REST pull if stale) to render the chart. A separate request then asks for a prediction, which runs the service-layer signal calculations (no AI involved), adds news/fundamental context, and only then calls the AI pipeline. The result is checked against the minimum risk/reward threshold (FR-15), stored, and returned — at which point the frontend draws the prediction card and auto-draws the SL/target path on the live chart.

## 3. AI Multi-Agent Pipeline (SRS Appendix E)

```mermaid
flowchart TD
    SIG["Pre-computed signals\n(indicators, patterns, SMC, Fibonacci)"] --> T["1. Technical Analyst step"]
    T --> F["2. Fundamental Analyst step"]
    F --> N["3. News Analyst step"]
    N --> R["4. Risk Manager step\n(entry / SL / targets / risk-reward)"]
    R --> W["5. Writer step\n(plain-English explanation)"]
    W --> P["Prediction shown to user"]
    P --> C["Chat Panel (optional)\nuser questions / argues"]
    C -->|revises| T
```

Pre-computed signals flow through five sequential AI steps — Technical Analyst, Fundamental Analyst, News Analyst, Risk Manager, Writer — each of which can run on the same selected model (e.g. Gemini) with a different prompt/role, or route simple sub-tasks to a lighter/open-source model to control cost (FR-25, NFR-6). The optional chat panel lets the user question or challenge the result; the AI treats this as new input and may revise the prediction, looping back into the pipeline rather than starting over from scratch.

## 4. Deployment Topology (Cloudflare + Supabase)

```mermaid
flowchart TD
    CFP["Cloudflare Pages<br/>React (Vite) static bundle"] --> CFW["Cloudflare Workers<br/>Hono TypeScript API"]
    CRON["Cloudflare Cron Triggers<br/>(scheduled jobs)"] --> CFW
    CFW --> SB["Supabase<br/>PostgreSQL (Supavisor Pooler)"]
    CFP -->|Live ticks| EX["Exchange Public WebSockets"]
```

The built React (Vite) frontend is hosted on **Cloudflare Pages** (free tier, unlimited bandwidth, automatic PR previews). The TypeScript **Hono** backend runs on **Cloudflare Workers** with **Cron Triggers** for scheduled background jobs, connecting to **Supabase PostgreSQL** via Drizzle ORM and the Supavisor transaction pooler. See `DEPLOYMENT.md` for CI/CD and `INFRASTRUCTURE_SETUP.md` for one-time setup.

## 5. Modular Codebase Layout & Performance Architecture

Following Phase 9.5 hardening, all large monolithic files were decomposed into small, focused domain modules with zero runtime or API regressions:

### Backend (`backend/src/`)
- **`services/candle-radar/`** (`index.ts`, `universes.ts`, `scanner.ts`, `whyNot.ts`) — **CandleRadar** multi-market screener & why-not diagnostics.
- **`services/trend-follower/`** (`index.ts`, `types.ts`, `scoring.ts`, `mtfAlignment.ts`) — **TrendFollower** closed-candle indicators, patterns, SMC, regime & MTF alignment.
- **`services/vector-engine/`** (`index.ts`, `orchestrator.ts`, `multiAgentPipeline.ts`, `deterministicVerdict.ts`, `prompts.ts`, `repository.ts`, `types.ts`, `traderContext.ts`, `macroFundamentals.ts`, `gemini.ts`, `chatAnalyst.ts`) — **Vector Engine** AI thesis synthesis & chat analyst.
- **`services/flame-guard/`** (`index.ts`, `calibration.ts`, `precheck.ts`, `riskGate.ts`) — **FlameGuard** asymmetric risk gate, Brier calibration, FR-25 cache precheck & position sizing.
- **`services/green-light/`** (`index.ts`, `types.ts`, `playbook.ts`) — **GreenLight** live 4- to 5-point entry confirmation playbooks & historical Step-1 lookback.
- **`services/watcher/`** (`index.ts`, `rules.ts`, `evaluator.ts`, `backtest.ts`) — **Watcher** outcome evaluation, real-money journal stats & historical backtesting.
- **`services/exchange/marketData/`** (`catalogs.ts`, `cryptoAdapters.ts`, `yahooAdapter.ts`, `candlesService.ts`) — re-exported by `services/exchange/marketData.ts`.
- **`services/news/`** (`classifier.ts`, `fetchers.ts`, `repository.ts`, `index.ts`) and **`services/notifications/`** (`emailProvider.ts`, `dispatcher.ts` — Brevo transactional email provider & per-event alert dispatcher).
- **`services/auth/`** (`crypto.ts`, `emailOtp.ts`, `googleOAuth.ts`, `password.ts`, `repository.ts`, `tokens.ts`, `totp.ts`, `webauthn.ts`) and **`routes/auth/`** (`helpers.ts`, `credentials.ts`, `oauth.ts`, `twoFactor.ts`, `passkeys.ts`) mounted by `routes/auth.ts`.

### Frontend (`frontend/src/`)
- **`features/vector-engine/`** — `convertAiToDrawings.ts`, `overlay/{helpers.ts,VectorOverlay.tsx}`, `panel/{panelHelpers.ts,VectorIcons.tsx,VectorPanel.tsx}`.
- **`features/green-light/`** — `index.ts`, `greenLightEvaluator.ts`.
- **`features/trend-follower/`** — `index.ts`, `TrendFollowerDrawer.tsx`.
- **`lib/api/`** — split domain API modules (`auth`, `preferences`, `market`, `news`, `predictions`, `candleRadar`, `watcher`, `index.ts`) plus **`lib/webauthn.ts`** for native Passkey ceremonies.
- **`pages/{about,candle-radar,watcher,chart,dashboard,news,settings}/`** — page-scoped folders including **`pages/about/AboutPage.tsx`** (static full-width 6-Step Prediction Roadmap), **`pages/watcher/`** (`WatcherPage`, `RealMoneyPerformanceHero`, `WatcherCard`, `WatcherDetailSubPage`, `TradeJournalModal`, `WatcherNotificationDrawer`, `WatcherHelpers`), **`pages/candle-radar/`** (`CandleRadarPage`, `CandleRadarDropdown`, `CandleRadarVisuals`), **`pages/ForgotPasswordPage.tsx`**, **`pages/PublicLiveChartPage.tsx`**, and **`components/NotificationCenterPanel.tsx`**. Legacy routes `/screener` and `/track-record` redirect to `/candle-radar` and `/watcher`.
- **Rendering Performance:** Heavy chart subtrees (`TradingChart`, `DrawingOverlay`, `VectorOverlay`, `ChartDrawingToolbar`, `VectorPanel`, `TrendFollowerDrawer`) are wrapped in `React.memo`, with lazy-loaded routes/modals and synchronous `renderTick` pan/zoom/price-scale overlay sync.
