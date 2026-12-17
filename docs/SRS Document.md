# Software Requirements Specification (SRS)

## AI-Assisted Trading Analysis Platform

*(IEEE 830 format)*

**Prepared for:** Dilum\
**Document version:** 2.0

---

## 1. Introduction

### 1.1 Purpose

This document specifies the requirements for a web-based trading analysis platform. The platform gives users TradingView-style manual charting tools, an AI assistant that analyzes charts, news, and fundamentals to produce trade predictions (entry, stop loss, one or more profit targets, risk/reward ratio), a trading news feed, a built-in trading education section, and links to major crypto exchanges (and, where feasible, share-market data) for the user’s own reference and manual trade execution. The system does NOT place trades automatically - all trade execution is done manually by the user in their own exchange app, based on the platform’s analysis. The system may, however, monitor a user’s already-open trade on a linked exchange and provide alerts/analysis on it.

### 1.2 Document Conventions

FR-n numbers each functional requirement; NFR-n numbers each non-functional requirement. Requirements are grouped by feature in Section 4. Supporting design detail (architecture, tech stack, database schema, folder layout, AI methodology, risks, and future enhancements) is kept in the Appendices so Sections 1-6 stay focused on requirements.

### 1.3 Intended Audience and Reading Suggestions

This document is intended for the developer (Dilum) and any collaborators on the project. Section 4 (System Features) is the primary reference during implementation; the Appendices provide supporting technical context.

### 1.4 Product Scope

The platform covers:

- Manual chart analysis tools (TradingView-style), with the full range of indicators, patterns, and drawing tools TradingView offers
- An AI prediction engine using technical indicators, chart/candlestick patterns, Smart Money Concepts (SMC), Fibonacci retracement, fundamental analysis, and news sentiment
- A live, auto-drawn prediction overlay on the chart (predicted path, SL, and one or more profit targets)
- A trading news section, including new listing/delisting news
- Multiple supporting data sources (on-chain data, sentiment indexes, liquidation heat map, community opinion)
- Full multi-timeframe analysis (the same range TradingView offers)
- Best coin to trade screening across the market, with why-not explanations for excluded coins
- A track record log of past predictions, their outcomes, and an AI-generated review of any missed predictions
- User accounts with email/password, Google Sign-In, and Two-Factor Authentication (TOTP app or email OTP)
- Optional linking of any major exchange account (read-only) for portfolio reference and open-trade monitoring
- Manual and AI operating modes, with configurable automation-approval permissions
- A beginner-to-advanced trading education (Learn) section

Out of scope: automatic trade execution/auto-trading bot. The user always places trades manually; the system only monitors, analyzes, and alerts.

### 1.5 References

- TradingView Lightweight Charts documentation
- Cloudflare Workers & Pages documentation
- Supabase PostgreSQL & Drizzle ORM documentation
- IEEE 830-1998, Recommended Practice for Software Requirements Specifications

---

## 2. Overall Description

### 2.1 Product Perspective

A new, standalone web application. It connects to external market data, news, on-chain, and sentiment providers, and to an AI model (Gemini API, with an optional open-source model for lightweight tasks) for reasoning and explanation generation. It does not place trades; it is a decision-support and education tool.

### 2.2 Product Functions

- Manual charting with a full TradingView-style tool set
- AI-generated trade predictions (technical + fundamental), with auto-drawn chart overlays
- Multi-timeframe and multi-coin market screening
- News feed with sentiment scoring, including listing/delisting alerts
- Supporting data: order book, funding/open interest, on-chain data, Fear and Greed Index, social volume, correlated assets, liquidation heat map, community opinion
- Track record logging with post-outcome AI review
- Optional exchange account linking (read-only) with open-trade monitoring and alerts
- AI model selection and an interactive chat panel to question/argue with a prediction
- Manual mode and AI mode (with approval gates) for how analysis is performed
- A structured trading education section

### 2.3 User Classes and Characteristics

- Registered user - creates an account, maintains a watchlist, views predictions, news, and education content, and may optionally connect exchange accounts in read-only mode
- Guest/visitor - may view general market data and news, with limited or no access to AI predictions

### 2.4 Operating Environment

- Web application, accessed via desktop and mobile browsers
- Hosted on Cloudflare Pages (React frontend), Cloudflare Workers (TypeScript backend), and Supabase (managed PostgreSQL database)

### 2.5 Design and Implementation Constraints

- Must rely on free or low-cost data sources and APIs where possible
- AI reasoning layer uses the Gemini API (free via the user’s university student offer), with the option to add an open-source model for simple/low-cost tasks; only one AI model is active per analysis at a time, selectable by the user
- No auto-trading: the system must never place, modify, or cancel a trade on the user’s behalf
- Exchange API keys, where linked, default to read-only permission and are stored encrypted at rest
- Two-Factor Authentication is required before a user may link an exchange API key
- The system should avoid unnecessary AI calls (a lightweight pre-check before invoking the AI model) to control cost

### 2.6 Assumptions and Dependencies

- Market prediction is inherently uncertain; the platform is assumed to be used as decision support, not as a guarantee of profit
- Free-tier API rate limits (news, on-chain data, Gemini student access) may constrain refresh frequency and may require paid upgrades as usage grows
- Free-tier limits on Cloudflare Workers (CPU/request quotas) and Supabase (storage/connections) may require paid upgrades as real user load grows
- Depending on jurisdiction, offering trade predictions may require disclaimers clarifying the platform is not a licensed financial advisor

---

## 3. External Interface Requirements

### 3.1 User Interfaces

A responsive web UI (desktop and mobile browser) comprising: dashboard, live chart view with manual drawing tools, prediction cards, news feed, track record page, AI chat panel, learning center, and account/settings pages.

### 3.2 Software Interfaces

- Exchange APIs (Binance, KuCoin, and other major exchanges) via direct REST/WebSocket APIs, for market data and, where linked, read-only account/position data
- CoinGecko API for coin metadata
- CryptoPanic and NewsAPI for news
- Glassnode, Alternative.me Fear and Greed Index, and LunarCrush for on-chain/sentiment data
- A CoinGlass-style liquidation data source for the heat map
- Gemini API (primary AI), with optional open-source model integration
- Supabase PostgreSQL (managed via Drizzle ORM) for data storage

### 3.3 Communications Interfaces

HTTPS for all REST API traffic; Exchange public WebSockets (for live price ticks) and SSE/polling (for prediction and alert updates) to the browser.

---

## 4. System Features

### 4.1 Authentication and Account Management

- FR-1: Users can register and log in using email + password
- FR-2: Users can register and log in using Google Sign-In (OAuth)
- FR-3: Users can enable Two-Factor Authentication, using either a TOTP authenticator app (e.g. Google Authenticator) or an email-based OTP code
- FR-4: 2FA is required before a user may link an exchange API key
- FR-5: Passwords are stored using one-way hashing (bcrypt/argon2), never in plain text
- FR-6: Sessions use short-lived access tokens plus longer-lived refresh tokens (JWT-based)

### 4.2 Manual Chart Analysis Tools

- FR-7: Users can view live and historical candlestick charts for supported coins (and, where feasible, stocks)
- FR-8: Users can switch between the full range of timeframes TradingView offers (e.g. 1m, 5m, 15m, 30m, 1h, 2h, 4h, 1d, 1w, 1M, and others feasible from the data provider), not a fixed short list
- FR-9: Users can manually draw on the chart (trendlines, channels, Fibonacci tools, Gann tools, horizontal levels) similar to TradingView
- FR-10: Users can toggle the full range of TradingView-style indicators, including moving averages, oscillators (RSI, Stochastic, CCI, MACD, Williams %R), volatility tools (Bollinger Bands, ATR, Keltner Channels), volume tools (OBV, VWAP, Volume Profile), Ichimoku, Elliott Wave tools, pivot points, and SMC/Fibonacci tools

### 4.3 AI Prediction Engine

- FR-11: For a selected coin and timeframe, the system generates a prediction containing: direction (buy/sell), entry price, stop loss, one or more profit targets (as many as the setup justifies, not limited to two), risk/reward ratio, a confidence/strength label, and a plain-English explanation
- FR-12: The prediction explanation states which signals were used (e.g. Fibonacci level, SMC order block, chart pattern, relevant news, fundamentals) and how they combined to produce the result
- FR-13: The system automatically draws the predicted price path, SL, and all profit target levels directly on the live chart
- FR-14: Predictions draw on the full tool set in 4.2 as relevant to the situation - the AI does not apply every tool to every prediction; it selects only what is relevant and states which tools it used and why
- FR-15: The system only shows a prediction when the risk/reward ratio meets a minimum threshold (configurable, default 1:1.5 or better)
- FR-16: The system screens the market and suggests the best coin(s) to trade at a given time, based on combined technical, fundamental, and sentiment scoring
- FR-17: The system can explain, on request, why a given coin was not selected (a why-not explanation)
- FR-18: The system performs a multi-timeframe check - a strong signal is only shown when multiple relevant timeframes broadly agree on direction
- FR-19: The system flags elevated-risk conditions (high volatility, major scheduled news/events) with a visible warning on the related prediction
- FR-20: The AI reasoning pipeline may use multiple specialized AI steps (technical analysis, news analysis, risk calculation, explanation writing) rather than one AI call doing everything
- FR-21: The AI must incorporate both technical analysis and fundamental analysis (project fundamentals, tokenomics, on-chain health, relevant macro/news factors) before producing a prediction
- FR-22: Only one AI model is active for a given analysis at a time; the user can select which AI model to use from a settings option
- FR-23: A chat panel lets the user ask the AI questions about a prediction, challenge/argue with its reasoning, and have the AI revise the prediction in response, within the same conversation
- FR-24: After a prediction’s outcome is known, the system compares the predicted direction/path to the real market movement; if the prediction was wrong, the AI generates a plain-English explanation of why, based on what actually happened
- FR-25: Before invoking the AI model, the system runs lightweight checks (e.g. whether conditions have meaningfully changed) to avoid unnecessary AI calls

### 4.4 News Section

- FR-26: The system displays a live feed of crypto/trading news, tagged by related coin where possible
- FR-27: Each news item has a sentiment score (positive/negative/neutral) used as an input to the prediction engine
- FR-28: The system surfaces new coin listing/delisting news, and the equivalent (new listings/delistings) for share-market trading where feasible

### 4.5 Supporting Data Sources

- FR-29: The system incorporates order book / liquidity data from exchange APIs
- FR-30: The system incorporates funding rate and open interest data (for futures markets)
- FR-31: The system incorporates on-chain data (e.g. large wallet movements, exchange inflow/outflow)
- FR-32: The system incorporates the Fear and Greed Index as an overall market mood input
- FR-33: The system incorporates social volume/mentions data per coin
- FR-34: The system incorporates correlated asset data (e.g. BTC dominance, DXY)
- FR-35: The system displays a liquidation heat map (CoinGlass-style), showing zones with large clusters of leveraged positions
- FR-36: The system displays aggregated community/market opinion alongside the AI’s own analysis

### 4.6 Exchange Linking and Open-Trade Monitoring

- FR-37: Users may optionally link any major supported exchange account (e.g. Binance, KuCoin, Bybit, OKX, Coinbase, Kraken) via API key, for portfolio reference
- FR-38: Linked API keys default to read-only permission; the system never submits, modifies, or cancels trade orders
- FR-39: API keys are stored encrypted at rest
- FR-40: The system may read a user’s currently open positions on a linked account and provide alerts, warnings, and ongoing analysis of that open trade (e.g. price approaching stop loss, changed market conditions), without ever acting on the trade itself

### 4.7 Track Record

- FR-41: Every prediction generated is logged permanently
- FR-42: The system records whether each prediction would have hit any of its profit targets or its stop loss, based on actual subsequent price movement
- FR-43: Users can view a history/track record page showing past predictions, outcomes, and the AI’s post-outcome review for any misses (see FR-24)

### 4.8 Alerts

- FR-44: Users can receive an alert when the live price approaches a prediction’s SL or a profit target

### 4.9 Operating Modes

- FR-45: The platform offers a Manual mode, where the user draws and analyzes the chart themselves with full access to all charting tools
- FR-46: The platform offers an AI mode, where the AI automatically switches chart tabs/coins and selects relevant timeframes, but must request user approval before: drawing on the chart, switching tabs/coins, selecting a tool, or finalizing a prediction explanation
- FR-47: Users can customize which automated actions in AI mode require approval versus which may run automatically

### 4.10 Trading Education (Learn) Section

- FR-48: The system provides a dedicated Learn section covering, in a beginner-to-advanced sequence: trading basics, history of digital currency, chart patterns, candlestick patterns, technical indicators explained simply, SMC, fundamental analysis, the trading process/steps, trading psychology, asset management, and risk management
- FR-49: Each lesson includes plain-English text plus at least one supporting visual (diagram, annotated chart image, or graph)
- FR-50: Lessons are linked contextually from the platform (e.g. a prediction using an SMC order block links to the matching lesson)
- FR-51: The curriculum is self-paced, presented in the beginner-to-advanced order by default

### 4.11 Deployment Pipeline

- FR-52: Pushing to the main branch automatically triggers a build, test, and deploy pipeline
- FR-53: Pull requests targeting main automatically generate a preview deployment and run build/test checks before merge
- FR-54: On success, the pipeline deploys automatically to Cloudflare (Workers & Pages) and runs pending Supabase migrations over a secure connection

---

## 5. Other Nonfunctional Requirements

- NFR-1 (Performance): Live price updates must reach the user’s browser within about 1-2 seconds of the exchange publishing them (via WebSocket)
- NFR-2 (Security): All sensitive data (passwords, API keys) must be hashed or encrypted at rest; all traffic served over HTTPS
- NFR-3 (Reliability): Background prediction jobs run on a fixed schedule, independent of user traffic
- NFR-4 (Scalability): Initial deployment targets free-tier Cloudflare Pages/Workers and Supabase; the architecture should allow scaling tiers or moving services to larger instances later without a full rewrite
- NFR-5 (Usability): Explanations must be written in plain, non-technical English
- NFR-6 (Cost): Prefer free-tier data sources and APIs; keep paid AI usage within the free student allowance where possible; avoid unnecessary AI calls (see FR-25)
- NFR-7 (Transparency): Every prediction must visibly state it is not guaranteed and not financial advice

---

## 6. Other Requirements

None beyond those captured above; supporting design detail follows in the Appendices.

---

## Appendix A: System Architecture

Four layers:

1. Frontend (React) - chart view, dashboard, news feed, prediction cards, learning center, settings
2. API layer (TypeScript + Hono on Cloudflare Workers) - REST endpoints, auth, and routing
3. Service layer (TypeScript) - indicator calculations, pattern/SMC detection, Fibonacci calculation, news sentiment scoring, AI orchestration (multi-agent pipeline), exchange REST/WebSocket data fetching
4. Data layer - Supabase PostgreSQL via Drizzle ORM (candles, users, predictions, outcomes), plus external APIs (exchanges, CoinGecko, CryptoPanic, NewsAPI, Glassnode, Alternative.me, LunarCrush, Gemini API)

A background scheduler (Cloudflare Cron Triggers) runs independently of user requests: on a timer, it pulls new candle data, recomputes indicators/patterns/SMC zones, fetches fresh news, calls the AI pipeline, and stores new predictions.

## Appendix B: Technology Stack

| Layer | Choice |
| --- | --- |
| Frontend | React (Vite + TypeScript) |
| Charting | TradingView Lightweight Charts |
| Backend | TypeScript + Hono (Cloudflare Workers) |
| Real-time | Exchange public WebSockets + Workers SSE/polling |
| Database | Supabase (PostgreSQL + Drizzle ORM) |
| Exchange connectivity | Exchange REST/WebSocket APIs (Binance, KuCoin, etc.) |
| Indicators | TypeScript (`technicalindicators` + custom SMC/Fibonacci) |
| Market data | Exchange public APIs, CoinGecko |
| News | CryptoPanic, NewsAPI |
| On-chain / sentiment | Glassnode, Alternative.me Fear and Greed Index, LunarCrush |
| AI reasoning | Gemini API (selectable), optional open-source model for lightweight tasks |
| Hosting | Cloudflare Pages (frontend) + Cloudflare Workers (backend) + Supabase (DB) |
| Auth | Email/password (Web Crypto / scrypt + JWT), Google OAuth, 2FA (TOTP + email OTP) |
| CI/CD | GitHub Actions + Wrangler (build/test/preview, auto-deploy to Cloudflare) |

## Appendix C: Database Design (key tables)

- users - id, email, password\_hash, auth\_provider, google\_id, is\_verified, two\_factor\_secret, two\_factor\_enabled, two\_factor\_method, created\_at
- exchange\_api\_keys - id, user\_id, exchange\_name, api\_key\_encrypted, api\_secret\_encrypted, permission\_level, created\_at
- watchlists - id, user\_id, symbol, added\_at
- candles (indexed by symbol, timeframe, timestamp) - symbol, timeframe, timestamp, open, high, low, close, volume
- predictions - id, symbol, timeframe, direction, entry\_price, stop\_loss, risk\_reward\_ratio, confidence\_score, explanation\_text, ai\_model\_used, created\_at
- prediction\_targets - id, prediction\_id, target\_order (1,2,3,...), target\_price, hit (bool), hit\_at
- prediction\_outcomes - id, prediction\_id, hit\_stop\_loss, closed\_price, closed\_at, ai\_review\_text (post-outcome explanation)
- news\_articles - id, source, title, url, published\_at, sentiment\_score, related\_symbols, is\_listing\_event
- alerts - id, user\_id, symbol, condition, is\_triggered, created\_at
- sessions/refresh\_tokens - id, user\_id, token\_hash, expires\_at, created\_at

## Appendix D: Folder Structure (summary)

```
candlemind/
package.json (npm workspaces root — single shared node_modules/, `npm run dev`)
backend/
  wrangler.toml, drizzle.config.ts
  src/
    routes/ (health, auth, users, exchange_keys, predictions, market, news, alerts, learn)
    services/ (indicators, patterns, smc, fibonacci, news, onchain, ai, exchange)
    db/ (client.ts, schema.ts), schemas/, types/
    index.ts
frontend/
  public/ (_redirects)
  src/
    pages/ (auth, dashboard, chart, predictions, news, learn, settings)
    components/ (Chart, PredictionCard, NewsFeed, HeatMap, ChatPanel)
    lib/ (api.ts, ws.ts)
```

## Appendix E: AI Prediction Methodology

The backend computes all numeric signals (indicators, Fibonacci levels, detected patterns, SMC zones) in code - the AI model never invents price levels. The AI’s role is to reason over these pre-computed signals, fundamentals, and news sentiment, and to write the final plain-English explanation and decide the SL/target/confidence framing. Recommended as a multi-agent pipeline:

1. Technical Analyst step - summarizes indicator/pattern/SMC/Fibonacci signals
2. Fundamental Analyst step - summarizes project fundamentals, tokenomics, on-chain health
3. News Analyst step - summarizes relevant news sentiment
4. Risk Manager step - determines entry/SL/targets/risk-reward ratio and whether the setup clears the minimum threshold
5. Writer step - produces the final plain-English explanation shown to the user

Each step can use the same underlying model (the user’s selected model, e.g. Gemini) with a different prompt/role, or mix in a lighter/open-source model for simple sub-tasks to reduce cost. A chat panel allows the user to question or challenge a prediction; the AI treats this as new input and may revise the prediction accordingly.

## Appendix F: Risks

- Market prediction is inherently uncertain; no model guarantees profitable outcomes. The platform must present predictions as analysis/decision support, not guaranteed advice.
- Free-tier API rate limits may constrain how often predictions can be refreshed.
- Free-tier Cloudflare Workers CPU limits and Supabase storage/connection quotas may constrain heavy workloads as usage grows.
- Regulatory disclaimers may be required depending on jurisdiction.

## Appendix G: Future Enhancements (not in initial build)

- Backtesting module to validate the prediction engine against historical data before trusting it live
- Paper trading simulation mode
- Portfolio tracking across linked exchanges
- Expanded 2FA options (hardware keys)
- Broader share-market (stock) support beyond news/listing alerts
