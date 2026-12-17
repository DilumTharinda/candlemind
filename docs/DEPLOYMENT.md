# Deployment

Covers FR-52 to FR-54 (`SRS.md` Section 4.11). Assumes `INFRASTRUCTURE_SETUP.md` has already been completed (Cloudflare Pages & Workers configured, Supabase project created, GitHub Actions secrets configured).

## Overview

```mermaid
flowchart TD
    A["Push to a feature branch"] --> B["Open PR against main"]
    B --> C["GitHub Actions: typecheck + test + lint + build"]
    C -->|pass| D["Cloudflare Pages PR preview URL"]
    D --> E["PR reviewed and merged into main"]
    E --> F["GitHub Actions: build + test (main)"]
    F -->|pass| G["Run Drizzle migrations + Deploy Workers & Pages"]
    G --> H["Health check (/api/v1/health)"]
    H -->|fails| I["Pipeline fails loudly"]
    H -->|passes| J["Live"]
```

## Pipeline stages

### 1. On every push / pull request (`ci.yml`)
- Single root `npm ci` (using root `package-lock.json` and npm workspaces) on Node.js 24.
- Backend: `npm run typecheck` and `npm test` (Vitest).
- Frontend: `npm run lint` and `npm run build` (outputs `frontend/dist`).
- Branch protection on `main` requires both checks to pass.

### 2. On a pull request targeting `main` (`preview.yml` + Cloudflare Pages)
- Runs full backend + frontend verification.
- Cloudflare Pages (connected to GitHub) automatically generates a unique preview URL for every PR.

### 3. On push to `main` (`deploy.yml`)
- Re-runs backend + frontend tests and builds against `main` via root npm workspaces.
- Applies pending Drizzle migrations to Supabase (`npm run db:migrate`) when `DATABASE_URL` is configured.
- Deploys `backend/` to **Cloudflare Workers** via `npm run deploy -w backend` (Wrangler bundles only backend code and backend dependencies).
- Deploys `frontend/dist` to **Cloudflare Pages** via `npx wrangler pages deploy frontend/dist` (Vite bundles only frontend browser code).
- Runs a health check against `WORKERS_HEALTH_URL` (`/api/v1/health`), failing loudly if it doesn't return HTTP 200.

## Workflow file layout

```
.github/workflows/
├── ci.yml              # stage 1 — typecheck, test, lint, build on every push/PR
├── preview.yml         # stage 2 — PR verification targeting main
└── deploy.yml          # stage 3 — production deploy to Cloudflare + Supabase migrations
```

## Secrets required (GitHub repo → Settings → Secrets and variables → Actions)

- `CLOUDFLARE_API_TOKEN` — API token with Workers Scripts Edit + Cloudflare Pages Edit permissions
- `CLOUDFLARE_ACCOUNT_ID` — your Cloudflare account ID
- `CLOUDFLARE_PAGES_PROJECT` — Cloudflare Pages project name (e.g. `candlemind`)
- `DATABASE_URL` — Supabase PostgreSQL connection string (for Drizzle migrations)
- `VITE_API_URL` — deployed Cloudflare Workers base URL (e.g. `https://candlemind-api.<subdomain>.workers.dev`)
- `WORKERS_HEALTH_URL` — full health check URL (`<VITE_API_URL>/api/v1/health`)

## Rollback

Both Cloudflare Workers and Cloudflare Pages keep instant deployment history in the Cloudflare dashboard — a bad deploy can be rolled back in one click or by re-running `deploy.yml` on the previous known-good commit on `main`.

## Database migrations

All schema changes use **Drizzle Kit** (`npm run db:generate` locally, `npm run db:migrate` in CI/CD) so schema changes in `DATABASE_SCHEMA.md` are versioned and applied automatically, never by hand in the Supabase SQL Editor.
