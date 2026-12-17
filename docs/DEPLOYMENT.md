# Deployment

Covers FR-52 to FR-54 (`SRS.md` Section 4.11). Assumes `INFRASTRUCTURE_SETUP.md` has already been completed (VM provisioned, GitHub repo created, secrets configured).

## Overview

```mermaid
flowchart TD
    A["Push to a feature branch"] --> B["Open PR against main"]
    B --> C["GitHub Actions: build + test"]
    C -->|pass| D["Preview deployment"]
    D --> E["PR reviewed and merged into main"]
    E --> F["GitHub Actions: build + test (main)"]
    F -->|pass| G["Deploy to production VM via SSH"]
    G --> H["Health check"]
    H -->|fails| I["Pipeline fails loudly"]
    H -->|passes| J["Live"]
```

## Pipeline stages

### 1. On every push / pull request (any branch)
- Install backend dependencies (`pip install -r requirements.txt`), run backend tests.
- Install frontend dependencies (`npm ci`), run frontend build and any frontend tests/lint.
- If both pass, the check is marked green — this is the required check branch protection on `main` enforces (see `INFRASTRUCTURE_SETUP.md` Section 1).

### 2. On a pull request targeting `main`
- In addition to stage 1, build a **preview deployment**: build the frontend and backend as they would run in production, and deploy to a temporary/preview target (e.g. a separate path or port on the VM, or a short-lived preview environment) so changes can be reviewed before merge.
- Comment the preview URL on the PR (optional but recommended).

### 3. On push to `main` (i.e., after a PR is merged)
- Re-run build + test (stage 1) against `main` itself.
- On success, deploy to the production VM:
  1. SSH into the VM using the stored deploy key (GitHub Actions secret).
  2. Pull the latest `main` branch on the VM (or rsync the built artifacts).
  3. Install/update backend dependencies; run any pending database migrations.
  4. Rebuild the frontend (`npm run build`).
  5. Restart the backend process (e.g. via `systemd` or a process manager like `pm2`/`supervisor`) and reload `nginx` if its config changed.
  6. Run a basic health check against the deployed health endpoint; fail the pipeline loudly if it doesn't respond.

## Suggested tooling

- **GitHub Actions** (free for standard use on public/most private repos) for all of the above.
- A `systemd` service (or `supervisor`) to keep the FastAPI backend and the APScheduler process running and auto-restarting on the VM.
- `nginx` as the reverse proxy (see `ARCHITECTURE.md` Section 4 for the topology).

## Example workflow file layout

```
.github/workflows/
├── ci.yml              # stage 1 — build + test, runs on every push/PR
├── preview.yml         # stage 2 — preview deploy, runs on PRs targeting main
└── deploy.yml          # stage 3 — production deploy, runs on push to main
```

## Secrets required (set in GitHub repo settings -> Secrets and variables -> Actions)

- `VM_HOST` — the VM's static IP or domain
- `VM_SSH_PRIVATE_KEY` — private key matching the public key installed on the VM
- `VM_SSH_USER` — the SSH user to deploy as
- Any production `.env` values the build step needs (API keys, DB connection string, JWT secret, etc. — see `INFRASTRUCTURE_SETUP.md` Section 4)

## Rollback

Keep the previous release's build artifacts (or rely on `git` history) so a bad deploy can be rolled back by re-running the deploy step against the last known-good commit on `main`, rather than needing a manual fix on the VM.

## Database migrations

Use a migration tool (e.g. Alembic for the FastAPI/SQLAlchemy backend) so schema changes in `DATABASE_SCHEMA.md` are applied automatically as part of the deploy step, never by hand on the VM.
