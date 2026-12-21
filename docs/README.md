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

**Sprint 1 (Prototype Web Delivery) — Phases 0 through 9 are complete** and deployed on Cloudflare Workers + Static Assets + Supabase (project skeleton, CI/CD, email/password auth, Google Sign-In, TOTP/Email OTP 2FA, Dark/Light UI design system + `AppShell`, TradingView-grade multi-market manual charting with auto-detected local timezone, deterministic Indicator/Pattern/SMC/Fibonacci/MTF Signal Engine, News & Market Intelligence with 2D Liquidation Heat Map, deterministic Gemini AI Prediction Engine v2 (`v2.0-regime-calibrated`) with pinned dashed footprints and Compare on Chart actual-path overlays, 5-agent reasoning pipeline, AI model selection, pre-check caching, Screener v2 with unified AI decision parity, persistent chat threads, Track Record & Backtest/Confidence Calibration Lab, Cloudflare Cron outcome evaluator, post-outcome AI reviews, SL/target proximity alerts, and polished professional UI copy).

**Next up (final phase of Sprint 1):** **Phase 9.5 — Prototype Hardening, QA & Stabilization** (UI, security, performance, QA testing, dead/duplicate code cleanup, and architecture fixes before Prototype web delivery). **Sprint 2** will follow with **Phases 10–13** (Exchange Linking & Open-Trade Monitoring, AI Mode & Automation Permissions, Trading Education / Learn Section, and Launch Readiness — see `DEVELOPMENT_ROADMAP.md`).

## Folder structure (see `ARCHITECTURE.md` Appendix D in SRS for full detail)

```
candlemind/
├── package.json            (npm workspaces root — single shared node_modules/, `npm run dev`)
├── docs/                   <- this folder
├── backend/                (TypeScript + Hono on Cloudflare Workers)
└── frontend/               (React via Vite on Cloudflare Pages)
```

## Local development

Run once from the repo root (`candlemind/`):

```bash
npm install
npm run dev
```

This installs all backend and frontend dependencies into a single root `node_modules/` and starts both the Cloudflare Workers backend (`http://localhost:8787`) and the React frontend (`http://localhost:5173`) together. Production builds remain fully isolated (Wrangler bundles only `backend/`; Vite bundles only `frontend/dist/`).
