# CandleMind — AI-Assisted Trading Analysis Platform

[![CI](https://github.com/DilumTharinda/candlemind/actions/workflows/ci.yml/badge.svg)](https://github.com/DilumTharinda/candlemind/actions/workflows/ci.yml)
[![PR Preview](https://github.com/DilumTharinda/candlemind/actions/workflows/preview.yml/badge.svg)](https://github.com/DilumTharinda/candlemind/actions/workflows/preview.yml)
[![Production Deploy](https://github.com/DilumTharinda/candlemind/actions/workflows/deploy.yml/badge.svg)](https://github.com/DilumTharinda/candlemind/actions/workflows/deploy.yml)

**Live App:** [https://candlemind.official-web-site.workers.dev](https://candlemind.official-web-site.workers.dev) · **API Health:** [`/api/v1/health`](https://candlemind.official-web-site.workers.dev/api/v1/health)

## What this is

**CandleMind** is a web-based trading analysis platform combining TradingView-style manual charting with an AI assistant that analyzes charts, news, and fundamentals to produce decision-support trade predictions (entry, stop loss, one or more profit targets, risk/reward ratio). It links to major crypto exchanges for reference and optional open-trade monitoring. It does **not** place trades automatically — all execution is manual, by the user, in their own exchange app.

Full requirements are in [`SRS.md`](./SRS.md) (IEEE 830 format) — treat that as the source of truth for _what_ to build. This README and the other docs in this folder explain _how_ to build it.

## Core principles

- **No auto-trading.** The system never places, modifies, or cancels a trade. It only analyzes, predicts, and (optionally) monitors a user's already-open position for alerts.
- **AI never invents numbers.** All indicators, Fibonacci levels, patterns, and SMC zones are computed in code. The AI reasons over those pre-computed signals and news/fundamentals to write explanations and decide SL/target framing.
- **Cost-aware.** Free-tier APIs wherever possible; avoid unnecessary AI calls (pre-check before invoking the model).
- **Plain-English explanations.** Every prediction and lesson is written for a non-expert reader.

## Doc index

| Doc                                                    | Purpose                                                                                          |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| [`SRS.md`](./SRS.md)                                   | Full requirements specification (IEEE 830 format) — final, do not modify                         |
| [`DEVELOPMENT_ROADMAP.md`](./DEVELOPMENT_ROADMAP.md)   | The requirements broken into small, ordered build phases — the main guide for Google Antigravity |
| [`INFRASTRUCTURE_SETUP.md`](./INFRASTRUCTURE_SETUP.md) | Cloudflare Pages/Workers, Supabase PostgreSQL, GitHub repo, and API key setup                    |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md)                 | System architecture with text diagrams (layers, data flow, AI pipeline)                          |
| [`DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md)           | Full table-by-table database schema                                                              |
| [`API_REFERENCE.md`](./API_REFERENCE.md)               | Backend REST & real-time endpoint reference                                                      |
| [`DEPLOYMENT.md`](./DEPLOYMENT.md)                     | CI/CD pipeline detail                                                                            |
| [`CONTRIBUTING.md`](./CONTRIBUTING.md)                 | Coding conventions and working agreements                                                        |

## Tech stack (summary — see `ARCHITECTURE.md` for detail)

| Layer                 | Choice                                                                     |
| --------------------- | -------------------------------------------------------------------------- |
| Frontend              | React (Vite)                                                               |
| Charting              | TradingView Lightweight Charts                                             |
| Backend               | TypeScript + Hono (Cloudflare Workers)                                     |
| Real-time             | Exchange public WebSockets + Workers SSE/polling                           |
| Database              | Supabase (PostgreSQL + Drizzle ORM)                                        |
| Exchange connectivity | Exchange REST/WebSocket APIs (Binance, KuCoin, etc.)                       |
| Indicators            | TypeScript (`technicalindicators` + custom SMC/Fibonacci)                  |
| AI reasoning          | Gemini API (selectable), optional open-source model                        |
| Hosting               | Cloudflare Pages (frontend) + Cloudflare Workers (backend) + Supabase (DB) |
| CI/CD                 | GitHub Actions                                                             |

## Project status

**Sprint 1 (Prototype Web Delivery) — COMPLETED (Phases 0 through 9.5)** and deployed on Cloudflare Workers + Static Assets + Supabase. Highlights include hardened auth (Forgot/Reset/Change Password, `HttpOnly` cookie sessions with zero `localStorage` refresh tokens, Google OAuth, and Multi-Method MFA with WebAuthn Passkeys + TOTP + Email OTP), Brevo transactional email delivery with sanitized client errors, global Notification Center panel, public view-only Live Chart (`/live-chart`), Dark/Light theme system, TradingView-grade charting (30 indicators / 30 drawing tools / 20 chart types, Copy AI Analysis → Editable Drawing Mode with 3rd SL handle, and fixed Y-axis auto-zoom), **6 modular named core systems** (**CandleRadar**, **TrendFollower**, **Vector Engine**, **FlameGuard**, **GreenLight**, **Watcher**), the plain-English **`/about`** 6-Step Prediction Roadmap page, 7-section reorganized Settings shell, 3D candle-flame brand logo & animated favicon, and mobile UI polish across all pages (**18/18 backend test files, 114/114 tests passed**).

**Next up (Sprint 2):** **Phases 10–13** (Exchange Linking & Open-Trade Monitoring, AI Mode & Automation Permissions, Trading Education / Learn Section, and Launch Readiness — see `DEVELOPMENT_ROADMAP.md`).

## Folder structure (see `SRS Document.md` Appendix D for full detail)

```
candlemind/
├── package.json            (npm workspaces root — single shared node_modules/, `npm run dev`)
├── docs/                   <- this folder
├── backend/                (TypeScript + Hono on Cloudflare Workers)
│   ├── drizzle/            (migrations 0000–0010)
│   └── src/
│       ├── routes/auth/    (credentials, oauth, twoFactor, passkeys, helpers)
│       └── services/
│           ├── candle-radar/    (universes, scanner, whyNot, index)
│           ├── trend-follower/  (types, scoring, mtfAlignment, index)
│           ├── vector-engine/   (orchestrator, multiAgentPipeline, deterministicVerdict, prompts, repository, types, traderContext, macroFundamentals, gemini, chatAnalyst, index)
│           ├── flame-guard/     (calibration, precheck, riskGate, index)
│           ├── green-light/     (types, playbook, index)
│           ├── watcher/         (rules, evaluator, backtest, index)
│           ├── exchange/marketData/
│           └── {indicators,smc,patterns,fibonacci,news,supporting,alerts,notifications,users,auth,market}/
└── frontend/               (React via Vite on Cloudflare Pages)
    └── src/
        ├── features/               (vector-engine/, green-light/, trend-follower/)
        ├── lib/api/                (auth, preferences, market, news, predictions, candleRadar, watcher, index)
        ├── components/             (AppShell, NotificationCenterPanel, Chart/, Dashboard/, SeasonalEffectsLayer)
        └── pages/                  (about/, candle-radar/, watcher/, chart/, dashboard/, news/, settings/, ForgotPasswordPage, PublicLiveChartPage)
```

## Local development

Run once from the repo root (`candlemind/`):

```bash
npm install
npm run dev
```

This installs all backend and frontend dependencies into a single root `node_modules/` and starts both the Cloudflare Workers backend (`http://localhost:8787`) and the React frontend (`http://localhost:5173`) together. Production builds remain fully isolated (Wrangler bundles only `backend/`; Vite bundles only `frontend/dist/`).
