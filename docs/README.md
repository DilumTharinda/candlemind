# CandleMind — AI-Assisted Trading Analysis Platform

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
| [`INFRASTRUCTURE_SETUP.md`](./INFRASTRUCTURE_SETUP.md) | Google Cloud VM setup, GitHub repo setup, and all API key/account setup                          |
| [`ARCHITECTURE.md`](./ARCHITECTURE.md)                 | System architecture with text diagrams (layers, data flow, AI pipeline)                          |
| `DATABASE_SCHEMA.md`                                   | Full table-by-table database schema _(planned)_                                                  |
| `API_REFERENCE.md`                                     | Backend REST/WebSocket endpoint reference _(planned)_                                            |
| `DEPLOYMENT.md`                                        | CI/CD pipeline detail _(planned)_                                                                |
| `CONTRIBUTING.md`                                      | Coding conventions and working agreements _(planned)_                                            |

## Tech stack (summary — see `ARCHITECTURE.md` for detail)

| Layer | Choice |
|---|---|
| Frontend | React (Vite) |
| Charting | TradingView Lightweight Charts |
| Backend | Python + FastAPI |
| Real-time | Socket.IO |
| Database | PostgreSQL + TimescaleDB |
| Exchange connectivity | ccxt (any major exchange) |
| Indicators | pandas-ta |
| AI reasoning | Gemini API (selectable), optional open-source model |
| Hosting | Single Google Cloud Compute Engine VM |
| CI/CD | GitHub Actions |

## Project status

Specification complete (`SRS.md`, v2.0, IEEE 830 format). Build has not yet started. Follow `DEVELOPMENT_ROADMAP.md` phase by phase, starting from Phase 0.

## Folder structure (see `ARCHITECTURE.md` Appendix D in SRS for full detail)

```
candlemind/
├── docs/                  <- this folder
├── backend/                (Python + FastAPI)
└── frontend/                (React via Vite)
```
