# Infrastructure Setup Guide

This is a one-time setup guide, meant to be followed at the start of Phase 0. All services below are **\$0 free-tier with no credit card required**.

---

## 1. GitHub Repository Setup

1. Create a GitHub repository (`candlemind`) with `main` as the default branch.
2. Enable **branch protection** on `main`:
   - Require a pull request before merging.
   - Require `Backend Tests` and `Frontend Lint & Build` checks to pass.
3. Base folder structure (npm workspaces monorepo with a single shared root `node_modules/`):
   ```
   candlemind/
   ├── package.json     # npm workspaces root (`npm run dev` starts both)
   ├── docs/
   ├── backend/         # TypeScript + Hono (Cloudflare Workers)
   ├── frontend/        # React + Vite (Cloudflare Pages)
   └── .github/workflows/
   ```
4. Keep `.env` out of Git (`.gitignore` covers it); commit `.env.example` with placeholders only.

---

## 2. Supabase Database Setup (Free PostgreSQL)

1. Sign up at [supabase.com](https://supabase.com) (free tier, no credit card).
2. Create a new project (e.g. `candlemind`), choose a region close to your users, and save the database password.
3. Open **Project Settings → Database → Connect**:
   - Copy the **Transaction Pooler** URI (port `6543`) — use this as `DATABASE_URL` for Cloudflare Workers.
   - Copy the **Project URL** (`SUPABASE_URL`) from **Project Settings → Data API**, plus the **Publishable key** (`SUPABASE_PUBLISHABLE_KEY`) and **Secret key** (`SUPABASE_SECRET_KEY`, server-only) from **Project Settings → API Keys**.

---

## 3. Cloudflare Setup (Pages + Workers)

1. Sign up at [dash.cloudflare.com](https://dash.cloudflare.com) (free tier, no credit card).
2. Copy your **Account ID** from the right sidebar (`CLOUDFLARE_ACCOUNT_ID`).
3. Create an API Token (**My Profile → API Tokens → Create Token**):
   - Permissions: **Account → Workers Scripts → Edit** and **Account → Cloudflare Pages → Edit**.
   - Save the token as `CLOUDFLARE_API_TOKEN` in GitHub Actions secrets.
4. Create the unified **Cloudflare Worker (with Static Assets)** project (`Workers & Pages → Create → Import a repository`):
   - Repository: `candlemind`
   - Project name: `candlemind` (matches root `wrangler.jsonc`)
   - Build command: `npm run build`
   - Deploy command: `npx wrangler deploy`
   - Path: `/` (repo root)
5. Set **Cloudflare Worker runtime secrets** (Cloudflare Dashboard → Workers & Pages → `candlemind` → Settings → Variables and Secrets):
   - `DATABASE_URL` (Supabase Transaction Pooler URI)
   - `SUPABASE_URL` (Supabase Project URL)
   - `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_...`)
   - `SUPABASE_SECRET_KEY` (`sb_secret_...`, server-only Secret)
   - `JWT_SECRET`
   - `EXCHANGE_KEY_ENCRYPTION_SECRET`
   - Plus AI/news API keys as you reach Phases 6–7.

---

## 4. Local Development Requirements

- **Node.js 24 (LTS)** and `npm`
- **Docker** (optional, for local PostgreSQL via `docker compose up -d`)
- Run `npm install` once at the repo root (`candlemind/`) to install dependencies into a single shared `node_modules/`.
- Run `npm run dev` at the repo root to start both the backend Worker (`localhost:8787`) and the React frontend (`localhost:5173`) with one command.
- Copy `.env.example` to `.env` at the repo root (`candlemind/.env`) and fill in your local values — backend (`wrangler dev`), frontend (`vite`), and Drizzle all read from this single root `.env` file.

---

## 5. Third-Party API Keys (Phases 2, 6, 7)

| Service | What it's for | How to get a key |
|---|---|---|
| **Gemini API** | Primary AI reasoning layer | Google AI Studio (student account) |
| **CoinGecko** | Coin metadata, market data | Free tier at coingecko.com/api |
| **CryptoPanic** | Crypto news feed | Free tier at cryptopanic.com |
| **NewsAPI** | Broader finance/world news | Free tier at newsapi.org |
| **Glassnode** | On-chain data | Free tier at glassnode.com |
| **Alternative.me Fear & Greed Index** | Market mood index | No key required (public endpoint) |
| **LunarCrush** | Social volume/sentiment | Free tier at lunarcrush.com |
| **Google OAuth** | Google Sign-In (Phase 2) | Google Cloud Console → APIs & Services → Credentials (`GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, redirect URI `/api/v1/auth/google/callback`) |
| **Brevo** | Email OTP 2FA & trade/price alert delivery | Free tier at brevo.com (`BREVO_API_KEY`, `EMAIL_FROM`; optional locally — logs to terminal if omitted) |

**Security notes:**
- Never commit `.env`.
- User-supplied exchange API keys must always be read-only and encrypted at rest using `EXCHANGE_KEY_ENCRYPTION_SECRET`.
