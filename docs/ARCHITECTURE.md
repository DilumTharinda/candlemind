# Architecture

This document expands on `SRS.md` Appendix A with diagrams. See `SRS.md` for the authoritative requirement list; this doc is implementation guidance. Diagrams are written as Mermaid flowcharts so they render directly in GitHub (and most markdown viewers) without needing separate image files.

## 1. Layered Architecture

```mermaid
flowchart TD
    FE["Frontend (React / Vite)<br/>Dashboard, Chart, News Feed,<br/>Prediction Cards, Chat Panel,<br/>Track Record, Learn Center"]
    API["API Layer (FastAPI)<br/>REST + WebSocket, Auth, Routing"]
    SVC["Service Layer<br/>indicators, patterns, smc, fibonacci,<br/>news, onchain, ai orchestrator, exchange (ccxt)"]
    DATA["Data Layer<br/>PostgreSQL + TimescaleDB<br/>External APIs"]
    SCHED["Background Scheduler<br/>(APScheduler)"]

    FE --> API
    API --> SVC
    SVC --> DATA
    SCHED <--> SVC
```

Four layers, plus a background scheduler that runs independently of user requests:

1. **Frontend (React via Vite)** — chart view, dashboard, news feed, prediction cards, learning center, settings
2. **API layer (FastAPI)** — REST endpoints and WebSocket for live updates; handles auth and routing
3. **Service layer** — indicator calculations, pattern/SMC detection, Fibonacci calculation, news sentiment scoring, AI orchestration (multi-agent pipeline), exchange data fetching (ccxt)
4. **Data layer** — PostgreSQL + TimescaleDB, plus external APIs (exchanges, CoinGecko, CryptoPanic, NewsAPI, Glassnode, Alternative.me, LunarCrush, Gemini API)

The **background scheduler** (APScheduler) pulls new candle data, recomputes indicators/patterns/SMC zones, fetches fresh news, calls the AI pipeline, stores new predictions, and pushes live updates via Socket.IO — on a timer, not in response to a user request.

## 2. Data Flow — "User opens a chart and gets a prediction"

```mermaid
flowchart TD
    A["User selects coin + timeframe"] --> B["GET /market/candles"]
    B --> C["Backend reads candles hypertable\n(or pulls via ccxt if stale)"]
    C --> D["Chart renders (Lightweight Charts)"]
    D --> E["GET /predictions/{symbol}/{timeframe}"]
    E --> F["Service layer computes signals\n(indicators, patterns, smc, fibonacci)"]
    F --> G["news/ + onchain/ supply\nsentiment + fundamentals"]
    G --> H["AI orchestrator\n(multi-agent pipeline)"]
    H --> I["Checked against minimum\nrisk/reward threshold"]
    I --> J["Stored: predictions +\nprediction_targets"]
    J --> K["Returned to frontend:\nprediction card + chart overlay"]
```

In short: the frontend first gets live candle data straight from storage (or a fresh ccxt pull if stale) to render the chart. A separate request then asks for a prediction, which runs the service-layer signal calculations (no AI involved), adds news/fundamental context, and only then calls the AI pipeline. The result is checked against the minimum risk/reward threshold (FR-15), stored, and returned — at which point the frontend draws the prediction card and auto-draws the SL/target path on the live chart.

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

## 4. Deployment Topology (single VM)

```mermaid
flowchart TD
    NGINX["nginx (port 80 / 443)"] --> FE["React frontend (built static bundle)"]
    NGINX --> BE["FastAPI backend (port 8000)"]
    BE --> WS["Socket.IO\n(live updates)"]
    BE --> SCHED["APScheduler\n(background jobs)"]
    SCHED --> DB["PostgreSQL + TimescaleDB"]
    WS --> DB

    subgraph VM["Google Cloud Compute Engine VM (e2-micro)"]
        NGINX
        FE
        BE
        WS
        SCHED
        DB
    end
```

Everything — `nginx`, the built React static bundle (`frontend/dist`), the FastAPI backend (with its Socket.IO and APScheduler processes), and PostgreSQL + TimescaleDB — runs on one Google Cloud Compute Engine `e2-micro` VM for the initial build. `nginx` routes `/` to the frontend and `/api/...` to the backend. See `DEPLOYMENT.md` for how code gets onto this VM and `INFRASTRUCTURE_SETUP.md` for how the VM itself is provisioned.
