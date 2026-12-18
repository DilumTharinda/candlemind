# Contributing / Working Agreements

This applies equally to a human contributor and to Google Antigravity working on this project. If you're Antigravity picking up work here: read `README.md`, `SRS.md`, and `DEVELOPMENT_ROADMAP.md` before writing any code, and follow the phase you're currently on — don't jump ahead.

## Branching

- `main` is always deployable. Never commit directly to it (branch protection enforces this).
- Branch naming: `phase-<n>-<short-description>`, e.g. `phase-4-manual-charting`.
- One phase (or one clearly-scoped task within a phase) per pull request where practical — keep PRs reviewable.

## Commits

- Write commit messages in the imperative mood: "Add candlestick pattern detection", not "Added" or "Adding".
- Reference the FR/NFR number(s) a commit implements where applicable, e.g. `Add RSI/MACD indicator wrappers (FR-10)`.

## Code style

**Workspace & Dependencies**

- The repo uses **npm workspaces** (`backend`, `frontend`) with a single root `node_modules/` and `package-lock.json`. Always install packages from the repo root using `npm install <pkg> -w backend` or `npm install <pkg> -w frontend` — never create separate lockfiles inside `backend/` or `frontend/`.
- Production bundles stay strictly separated (Wrangler bundles only `backend/`; Vite bundles only `frontend/`), so backend secrets and server-only packages never enter the client bundle.

**Backend (TypeScript / Hono / Cloudflare Workers)**

- Strict TypeScript (`tsc --noEmit` must pass); avoid `any`.
- One module per concern inside `backend/src/services/` — don't mix, e.g., SMC detection logic into the indicators module.
- The AI layer (`backend/src/services/ai/`) never invents price levels — it only reasons over values the rest of the service layer has already computed. If you find yourself asking the AI for a number instead of computing it in code, stop and compute it instead.
- All new endpoints get a Zod request/response schema in `backend/src/schemas/`, documented in `API_REFERENCE.md` in the same PR.

**Frontend (React / Vite)**

- Functional components with hooks; no class components.
- Keep chart-specific logic inside `components/Chart/`; don't scatter TradingView Lightweight Charts calls elsewhere.
- Any new user-facing text must be plain, non-technical English (NFR-5) — this includes AI explanation copy, lesson content, and error messages.

## Database changes

- Every schema change goes through a migration (Drizzle Kit) — never a manual `ALTER TABLE` in the Supabase SQL Editor.
- Update `DATABASE_SCHEMA.md` in the same PR as the migration that changes the schema.

## Documentation discipline

- `SRS.md` is final and should not be edited to reflect implementation details — if a requirement turns out to be wrong or incomplete, flag it for discussion rather than silently changing it.
- Every other doc in `docs/` (`ARCHITECTURE.md`, `DATABASE_SCHEMA.md`, `API_REFERENCE.md`, `DEPLOYMENT.md`, `DEVELOPMENT_ROADMAP.md`) should be updated in the same PR as any change that makes it inaccurate. A PR that changes behavior without updating the matching doc is incomplete.
- Diagrams live in `docs/diagrams/` as SVG files; update the SVG source, not just the embedding doc, if a diagram needs to change.

## AI-generated predictions — non-negotiable rules

- No auto-trading, ever (SRS Section 1.4, "Out of scope"). Any code path that would place, modify, or cancel an order on a linked exchange account is a bug, not a feature — raise it immediately rather than merging it.
- Every prediction surface must carry the "not financial advice" disclaimer (NFR-7).
- Before adding a new AI call anywhere, check whether the token/cost pre-check (FR-25) already covers it, or needs extending.

## Testing expectations

- Indicator, pattern, and SMC detection logic needs unit tests against known historical data with known expected output (see `DEVELOPMENT_ROADMAP.md` Phase 13) — these are the easiest bugs to introduce silently and the hardest to notice without a fixed-answer test.
- Auth and 2FA flows need tests covering both the happy path and expired/invalid token cases.

## Questions or ambiguity

If a requirement in `SRS.md` is ambiguous or seems to conflict with another part of the spec, don't guess silently — note the ambiguity in the PR description and proceed with the most conservative reading (when in doubt, favor "ask the user for approval" over "act automatically," per the AI-mode approval-gate principle in FR-46).
