# Lightyear (`v2-staging` / `Akshit`)

Lightyear is a non-custodial Solana trading terminal and analytics suite built with a **Next.js 16 cockpit** frontend (`cockpit/`) and a **Rust / Axum backend engine** (`lightyear-engine-rs/`) backed by **PostgreSQL**.

> **Branch Purpose (`v2-staging` / `Akshit`)**
>
> This branch (`fork/v2-staging`, synced to `sidak/Akshit`) houses the Rust engine rewrite and Next.js 16 cockpit overhaul, keeping staging and active feature work strictly isolated from production `main`. Do not merge or push directly to `main` from this branch.

---

## Architecture Overview

```text
┌────────────────────────────┐        HTTPS / REST        ┌───────────────────────────────┐
│   cockpit/ (Next.js 16)    │ ─────────────────────────▶ │ lightyear-engine-rs/ (Axum)   │
│   Port: 3000               │                            │ Port: 8080 (0.0.0.0:$PORT)    │
│   React 19 + Privy + Kit   │ ◀───────────────────────── │ Rust 2024 + Tokio + Reqwest   │
└────────────────────────────┘      JSON + CORS Creds     └──────────────┬────────────────┘
                                                                         │ sqlx PgPool
                                                                         ▼
                                                          ┌───────────────────────────────┐
                                                          │         PostgreSQL 15+        │
                                                          │  Auto-migrated via 001_init   │
                                                          └───────────────────────────────┘
```

- **`cockpit/`** — Next.js `16.1.6` / React `19.2.3` frontend (`next start -H 0.0.0.0` on port `3000`) using `@privy-io/react-auth` (`^3.15.0`), `@solana/kit` (`^6.5.0`), `lightweight-charts` (`^5.2.1`), Tailwind CSS v4, and Next.js API routes (`/api/news`, `/api/market/history`, `/api/tokens`, `/api/tokens/search`).
- **`lightyear-engine-rs/`** — Rust (`edition = "2024"`) API service powered by `axum` `0.8`, `sqlx` `0.8`, `reqwest` `0.12`, and `tower-http` `0.6`. Binds `0.0.0.0:$PORT` (default `8080`) and serves `GET /health` plus `/api/*` endpoints (users, KYC, balances, quotes, swaps, pulse/trending, token overview/audit/OHLCV/trades, watchlists, trading presets, limit orders, portfolio, status, transactions, and TDS certificates).
- **PostgreSQL** — Stores `users`, `transactions`, `watchlists`, `trading_presets`, and `limit_orders`. Schema initialization runs automatically on engine startup via `lightyear-engine-rs/migrations/001_init.sql`.
- *(Note: `lightyear-engine/` and the root `docker-compose.yml` are legacy Go artifacts retained from `main`; active `v2-staging` / `Akshit` deployments use `lightyear-engine-rs/` and `cockpit/`.)*

---

## Required Environment Variables

> Never commit `.env`, `.env.local`, or real secret values to Git.

### 1. Rust Engine (`lightyear-engine-rs/.env`)

Defined in `lightyear-engine-rs/.env.example` and parsed in `lightyear-engine-rs/src/config.rs`:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATABASE_URL` | **Yes** | — | PostgreSQL connection URI (e.g. `postgres://user:password@localhost:5432/lightyear?sslmode=disable`) |
| `PORT` | No | `8080` | Listen port; binds `0.0.0.0:$PORT` (leading `:` is stripped if present) |
| `ALLOWED_ORIGINS` | No | Built-in defaults* | Comma-separated CORS origins allowed with credentials |
| `CORS_ALLOWED_ORIGINS` | No | — | Additional comma-separated CORS origins merged into `allowed_origins` |
| `FRONTEND_URL` | No | — | Frontend URL(s) also merged into `allowed_origins` |
| `HELIUS_API_KEY` | Recommended | — | Helius API key; takes precedence to construct `https://mainnet.helius-rpc.com/?api-key=...` |
| `SOLANA_RPC_URL` | No | — | Fallback Solana RPC endpoint used when `HELIUS_API_KEY` is unset |
| `JUPITER_API_URL` | No | `https://lite-api.jup.ag/swap/v1` | Jupiter Swap API base URL |
| `JUPITER_API_KEY` | No | — | Optional Jupiter API key |
| `ADMIN_SECRET` | No | — | Shared secret checked via `x-admin-secret` header on `/api/admin/kyc/approve` |

*\*Built-in default CORS origins in `config.rs`: `http://localhost:3000`, `http://localhost:3005`, `http://127.0.0.1:3005`, `http://localhost:3006`, and `https://lightyear.up.railway.app`.*

### 2. Next.js Cockpit (`cockpit/.env.local`)

Defined in `cockpit/.env.example`, `cockpit/Dockerfile`, `cockpit/lib/engine.ts`, `cockpit/components/`, and `cockpit/app/api/`:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `NEXT_PUBLIC_PRIVY_APP_ID` | **Yes** (for wallet auth) | `""` | Privy App ID for wallet login & transaction signing |
| `NEXT_PUBLIC_ENGINE_API_URL` | **Yes** | `http://localhost:8080` | Public URL of `lightyear-engine-rs` (primary variable in `cockpit/lib/engine.ts`) |
| `NEXT_PUBLIC_ENGINE_URL` | Recommended | — | Fallback engine URL read directly by `Header.tsx`, `KYCModal.tsx`, and `TransactionHistory.tsx`; set to the same value as `NEXT_PUBLIC_ENGINE_API_URL` |
| `NEXT_PUBLIC_HELIUS_API_KEY` | Recommended | `""` | Helius API key used by client-side Solana RPC / WebSocket subscriptions (`@solana/kit`) |
| `JUPITER_API_KEY` | No | `""` | Server-side Jupiter API key used in `cockpit/app/api/tokens/route.ts` |
| `FREECRYPTO_API_KEY` | No | `""` | Server-side FreeCrypto API key used in `/api/market/history`, `/api/tokens/search`, and `/api/tokens` |
| `NEWSDATA_API_KEY` | No | — | Server-side NewsData API key used in `cockpit/app/api/news/route.ts` |

> **Docker / Build-Time Note:** `cockpit/Dockerfile` consumes `NEXT_PUBLIC_PRIVY_APP_ID`, `NEXT_PUBLIC_HELIUS_API_KEY`, `NEXT_PUBLIC_ENGINE_URL`, and `NEXT_PUBLIC_ENGINE_API_URL` as `ARG` + `ENV` during `npm run build`. Ensure these variables are set before building the production image.

---

## Local Development

### Prerequisites
- **Rust**: `1.88+` (required for `let`-chains; `edition = "2024"`)
- **Node.js**: `20+` (with `npm`)
- **PostgreSQL**: `15+`

### 1. Start the Rust Engine (`lightyear-engine-rs/`)

```bash
cd lightyear-engine-rs
cp .env.example .env
# Edit .env and set DATABASE_URL (and HELIUS_API_KEY / JUPITER_API_KEY as needed)

NO_PROXY="*" no_proxy="*" cargo run
```

> Clearing `NO_PROXY="*"` / `no_proxy="*"` prevents local or system HTTP proxy settings from interfering with `reqwest` / Solana RPC / Jupiter requests during local development.

Verify the engine is healthy and connected to PostgreSQL:

```bash
curl http://localhost:8080/health
```

Expected response:

```json
{
  "status": "ok",
  "message": "Lightyear Engine is online and ready for liftoff",
  "database": "connected",
  "rpc": "configured"
}
```

*(If neither `HELIUS_API_KEY` nor `SOLANA_RPC_URL` is configured, `"rpc"` reports `"public_fallback"`.)*

### 2. Start the Cockpit Frontend (`cockpit/`)

```bash
cd cockpit
cp .env.example .env.local
# Edit .env.local and set NEXT_PUBLIC_PRIVY_APP_ID, NEXT_PUBLIC_ENGINE_API_URL, NEXT_PUBLIC_ENGINE_URL, etc.

npm install
npm run dev
```

Available scripts in `cockpit/package.json`:
- `npm run dev` — Starts Next.js development server (`http://localhost:3000`)
- `npm run build` — Creates production Next.js build
- `npm run start` — Starts production server (`next start -H 0.0.0.0`, port `3000`)
- `npm run lint` — Runs ESLint

---

## Railway Dual-Service Deployment Setup

Deploy the staging stack on Railway as **two separate services** in the same project alongside a **PostgreSQL** service, both tracking the `Akshit` (or `v2-staging`) branch:

1. **PostgreSQL Service**
   - Provision a Railway PostgreSQL instance in the project.

2. **Engine Service (Root Directory: `/lightyear-engine-rs`)**
   - Set **Root Directory** to `/lightyear-engine-rs`.
   - Build & deploy settings are auto-detected from `lightyear-engine-rs/railway.toml`:
     - `builder = "DOCKERFILE"`, `dockerfilePath = "Dockerfile"`
     - `healthcheckPath = "/health"`, `healthcheckTimeout = 30`
   - Configure variables:
     - `DATABASE_URL` = `${{Postgres.DATABASE_URL}}` (Railway reference variable)
     - `HELIUS_API_KEY`, `JUPITER_API_KEY`, `ADMIN_SECRET` (as needed)
     - `ALLOWED_ORIGINS` (or `FRONTEND_URL` / `CORS_ALLOWED_ORIGINS`) = `https://${{cockpit.RAILWAY_PUBLIC_DOMAIN}}`

3. **Cockpit Service (Root Directory: `/cockpit`)**
   - Set **Root Directory** to `/cockpit`.
   - Uses `cockpit/Dockerfile` (`node:20-alpine`, `EXPOSE 3000`, `CMD ["npm", "start"]`).
   - Configure variables (available at both build time and runtime):
     - `NEXT_PUBLIC_ENGINE_API_URL` = `https://${{lightyear-engine-rs.RAILWAY_PUBLIC_DOMAIN}}`
     - `NEXT_PUBLIC_ENGINE_URL` = `https://${{lightyear-engine-rs.RAILWAY_PUBLIC_DOMAIN}}`
     - `NEXT_PUBLIC_PRIVY_APP_ID` = `<your-privy-app-id>`
     - `NEXT_PUBLIC_HELIUS_API_KEY` = `<your-helius-api-key>`
     - Optional server-side keys: `JUPITER_API_KEY`, `FREECRYPTO_API_KEY`, `NEWSDATA_API_KEY`

4. **CORS & Domain Checklist**
   - **CORS matching:** `ALLOWED_ORIGINS` / `FRONTEND_URL` on the engine service must exactly match the Cockpit's public HTTPS origin (no trailing slash; `config.rs` trims trailing slashes automatically, and `allow_credentials(true)` requires explicit origins rather than `*`).
   - **Privy domain whitelisting:** In the Privy Dashboard for your `NEXT_PUBLIC_PRIVY_APP_ID`, add your Railway Cockpit URL (`https://<cockpit-domain>.up.railway.app`) and `http://localhost:3000` under **Allowed Origins / Domains** so embedded wallet login and signing work without origin errors.

---

## Implementation Notes

- **Rust 1.88+ Docker Builder (`rust:1-slim-bookworm`)**: While `lightyear-engine-rs/Cargo.toml` sets `edition = "2024"` and `rust-version = "1.85"`, the engine code uses `let`-chains (`if let ... && ...`) stabilized in Rust 1.88. `lightyear-engine-rs/Dockerfile` uses `FROM rust:1-slim-bookworm AS builder` so CI/Railway builds always use a current Rust 1.88+ toolchain.
- **Idempotent Migrations Over Legacy Go Schema**: On every boot, `repository::init_pool` executes `lightyear-engine-rs/migrations/001_init.sql` inside a single transaction. All `CREATE TABLE`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`, and `CREATE INDEX IF NOT EXISTS` statements are idempotent, and `DO $$ ... $$` blocks safely backfill `users.solana_wallet` (from legacy `wallet_address`, `wallet`, or `solana_address`) and `transactions.tx_signature` (from legacy `signature`) when upgrading an existing Go-era database.
- **Dev-Only `@privy-io/react-auth` Key Warning**: When running `npm run dev` on React `19.2.3` and Next.js `16.1.6`, `@privy-io/react-auth` (`^3.15.0`) can log a harmless React `key` prop warning in the development console. This originates inside the upstream Privy React component tree in dev mode and does not affect production builds (`npm run build` / `npm start`) or wallet authentication.
