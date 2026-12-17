# Infrastructure Setup Guide

This is a one-time setup guide, meant to be followed at the start of Phase 0. Work through each section in order.

---

## 1. GitHub Repository Setup

1. Create a new GitHub repository (`candlemind`).
2. Set the default branch to `main`.
3. Enable **branch protection** on `main`:
   - Require a pull request before merging.
   - Require the CI build/test check to pass before merging.
4. Create the base folder structure and commit it:
   ```
   candlemind/
   ├── docs/
   ├── backend/
   ├── frontend/
   └── .github/workflows/
   ```
5. Add a `.gitignore` covering: `node_modules/`, `.env`, `__pycache__/`, `.venv/`, build output folders.
6. Create a `.env.example` file (committed) listing every environment variable name used by the project, with placeholder values — never commit a real `.env` file with real keys.

---

## 2. Google Cloud Setup

1. Create a new Google Cloud project (or use an existing one tied to your student account, being mindful of the free-tier eligibility rules).
2. Enable billing (required even for the free tier, though you won't be charged within free limits) — set a billing budget alert as a safety net.
3. Enable the **Compute Engine API**.
4. Create a VM instance:
   - Machine type: `e2-micro` (the "always free" eligible type).
   - Region: one of the free-tier-eligible regions — `us-central1`, `us-west1`, or `us-east1`.
   - Boot disk: Ubuntu LTS (e.g. 22.04), within the free 30GB standard persistent disk limit.
   - Firewall: allow HTTP (80), HTTPS (443), and your backend's port (e.g. 8000) from the internet; keep SSH (22) restricted to your IP where possible.
5. Generate an SSH key pair locally and add the public key to the VM (via the Cloud Console or `gcloud`).
6. SSH into the VM and install:
   - Python 3.11+ and `pip`
   - Node.js 24 (LTS) and `npm`
   - PostgreSQL, then the TimescaleDB extension
   - `nginx` (to route `/api/...` to the backend and everything else to the frontend)
7. Create the application database and a dedicated database user (not the Postgres superuser) for the backend to connect with.
8. Reserve a **static external IP** for the VM so it doesn't change on restart, and (optional but recommended) point a domain name at it.
9. Set up HTTPS — e.g. via `certbot`/Let's Encrypt through `nginx` — once you have a domain pointed at the VM's static IP.

---

## 3. API Key & Account Setup

Go through each of these and store the resulting keys only in your `.env` file (never committed) and as GitHub Actions secrets (for CI/CD use).

| Service | What it's for | How to get a key |
|---|---|---|
| **Gemini API** | Primary AI reasoning layer | Use your university student Gemini Pro offer account; generate an API key from Google AI Studio under that account |
| **CoinGecko** | Coin metadata, market data | Free tier — sign up at coingecko.com/api, generate a free API key |
| **CryptoPanic** | Crypto news feed | Free tier — sign up at cryptopanic.com, generate an API token from your account settings |
| **NewsAPI** | Broader finance/world news | Free tier — sign up at newsapi.org, generate an API key |
| **Glassnode** | On-chain data | Free tier — sign up at glassnode.com, generate an API key |
| **Alternative.me Fear & Greed Index** | Market mood index | No key required — it's a fully open public endpoint |
| **LunarCrush** | Social volume/sentiment | Free tier — sign up at lunarcrush.com, generate an API key |
| **Binance / KuCoin / other exchanges** | Market data (public, no key needed) and, if a user links their account, read-only trading data | Market data needs no key. For a user's own linked account, *they* generate their own read-only API key on their exchange account and enter it in the app — the platform does not need its own exchange account for this |
| **Google OAuth (Sign-In)** | Google login | Create OAuth 2.0 credentials in Google Cloud Console → APIs & Services → Credentials; add your domain/VM address as an authorized redirect URI |
| **GitHub Actions secrets** | CI/CD deploy credentials | Store the VM's SSH private key, VM IP/hostname, and any production `.env` values as encrypted repository secrets under Settings → Secrets and variables → Actions |

**Security notes:**
- Store every key only in `.env` (local) or GitHub Actions secrets (CI) — never in code, never committed.
- Any key a *user* supplies (their own exchange API key) must be encrypted before being stored in the `exchange_api_keys` table, using a server-side encryption key that is itself stored only as an environment variable/secret, never in the repo.
- Rotate the Gemini key if the student-offer account's terms or access ever change (see `SRS.md` Appendix F — Risks).

---

## 4. Environment Variables Template (`.env.example`)

```
# Database
DATABASE_URL=postgresql://user:password@localhost:5432/candlemind

# AI
GEMINI_API_KEY=
OPEN_SOURCE_MODEL_ENDPOINT=   # optional, if self-hosting a fallback model

# Market/news/data APIs
COINGECKO_API_KEY=
CRYPTOPANIC_API_KEY=
NEWSAPI_API_KEY=
GLASSNODE_API_KEY=
LUNARCRUSH_API_KEY=

# Auth
JWT_SECRET=
GOOGLE_OAUTH_CLIENT_ID=
GOOGLE_OAUTH_CLIENT_SECRET=

# Encryption (for stored exchange API keys)
EXCHANGE_KEY_ENCRYPTION_SECRET=

# Deployment
VM_HOST=
VM_SSH_PRIVATE_KEY=
```

Once this file's real values are filled in on the VM (as an actual `.env`, not committed) and mirrored into GitHub Actions secrets for CI, Phase 0 of `DEVELOPMENT_ROADMAP.md` is unblocked.
