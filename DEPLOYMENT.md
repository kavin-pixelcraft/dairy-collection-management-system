# Production Deployment Guide (MongoDB Atlas + Vercel + Render)

> **Status Note:** This repository contains deployment **templates** ([vercel.json](vercel.json), [render.yaml](render.yaml), [server/.env.example](server/.env.example), and [client/.env.example](client/.env.example)). Replace all placeholder hostnames and configure secret environment variables in your hosting dashboards before launching production.

---

## 1. Recommended Architecture

```text
Browser (HTTPS)
   │
   ▼
Vercel (Custom Domain / Frontend Static Host: client/dist)
   ├── /*       ──► SPA fallback (/index.html)
   └── /api/*   ──► Same-origin reverse-proxy rewrite ──► Render Backend (server/dist/server.js)
                                                               │
                                                               ▼
                                                    MongoDB Atlas (ap-south-1 Replica Set)
                                                    Database: dairy_collection_prod
```

**Why Same-Origin Proxy (`/api/*` rewrite on Vercel)?**
- The backend issues the refresh cookie (`dairy_refresh_token`) with `httpOnly: true`, `sameSite: 'lax'`, `secure: true` (when `NODE_ENV=production`), and `path: '/api/v1/auth'`.
- Routing `/api/*` through the frontend origin keeps API calls same-origin so `SameSite=Lax; Secure` cookies work reliably across modern browsers without weakening cookie policy to `SameSite=None`.
- The frontend `client/src/api/http.ts` defaults to `/api/v1` when `VITE_API_BASE_URL` is unset, working out of the box with the Vercel rewrite.

---

## 2. MongoDB Atlas Production Setup

1. **Dedicated Production Database (`dairy_collection_prod`):**
   - Never share the development database (`dairy_collection_db`) with production data.
   - Use a dedicated database name (`dairy_collection_prod`) or a dedicated Atlas project/cluster for production.
2. **Cluster & Replica-Set Requirement:**
   - Provision an **Atlas Replica Set** (M0/M2/M5/M10+; Mumbai `ap-south-1` or nearest region).
   - Multi-document ACID transactions (`POST /api/v1/payments/:id/reverse`) require a replica set (`supportsTransactions()` checks `hello.setName` at runtime).
3. **Least-Privilege Database User:**
   - Create a dedicated production user (e.g., `dairy_prod_app`) in **Database Access** with **Read and write to any database** scoped strictly to `dairy_collection_prod` (or custom role with `readWrite` on `dairy_collection_prod` only).
   - Do not use an organization/atlasAdmin root user for the runtime application connection string.
4. **Network Access & IP Allowlisting:**
   - Remove `0.0.0.0/0` if used in development.
   - Add Render's static outbound IP addresses (or VPC peering / PrivateLink on paid tiers) to Atlas **Network Access**.
5. **TLS & Connection String:**
   - MongoDB Atlas enforces TLS by default (`mongodb+srv://...`).
   - Format:
     ```text
     mongodb+srv://<db_username>:<db_password>@<cluster-host>/dairy_collection_prod?retryWrites=true&w=majority&appName=DairyCollectionProd
     ```
6. **Backup & Recovery:**
   - Enable **Cloud Backup** snapshots (recommended for M10+ production clusters; enable Continuous Cloud Backup / Point-in-Time Recovery if required by financial compliance) and test a restore procedure before go-live.

---

## 3. Secure Secret Generation

Generate fresh, independent secrets locally (never reuse development keys and never commit secrets to Git):

```bash
# Generate JWT_ACCESS_SECRET (64 hex chars / 256-bit)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Generate JWT_REFRESH_SECRET (distinct 64 hex chars / 256-bit)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

# Generate FIELD_ENCRYPTION_KEY (required: exact 64 hex chars = 32 bytes for AES-256-GCM)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Store secrets exclusively in your hosting provider's encrypted environment variable manager (Render Dashboard / Secret Files).

---

## 4. Backend Deployment (Render)

Review [render.yaml](render.yaml) before creating the service:

- **Root Directory:** `server`
- **Build Command:** `npm ci && npm run build`
- **Start Command:** `npm run start` (runs `node dist/server.js`)
- **Health Check Path:** `/api/v1/health`

### Required Render Environment Variables (Names Only)

| Variable | Production Requirement |
| --- | --- |
| `NODE_ENV` | `production` (disables Swagger `/api/v1/docs*`, enables `Secure` cookies, suppresses stack traces, blocks `seed:demo`) |
| `PORT` | Injected automatically by Render (or `5000` if self-hosted) |
| `CLIENT_ORIGIN` | Exact HTTPS frontend origin(s), comma-separated (e.g., `https://your-domain.com`) |
| `MONGODB_URI` | Production Atlas replica-set URI pointing to `dairy_collection_prod` |
| `JWT_ACCESS_SECRET` | Fresh random string (`>= 32` chars) |
| `JWT_REFRESH_SECRET` | Distinct fresh random string (`>= 32` chars) |
| `JWT_ACCESS_EXPIRES_IN` | `15m` |
| `JWT_REFRESH_EXPIRES_IN` | `7d` |
| `FIELD_ENCRYPTION_KEY` | Fresh 64-character hex string (32 bytes for AES-256-GCM) |

> **Important:** `server/src/app.ts` sets `app.set('trust proxy', 1)` for Render's reverse proxy, and `express-rate-limit` uses in-memory storage (suitable for a single Render instance; configure a Redis store before scaling horizontally to multiple instances).

---

## 5. Frontend Deployment (Vercel)

Review [vercel.json](vercel.json) before deploying:

1. **Replace the Backend URL Placeholder:**
   Update `https://REPLACE_WITH_YOUR_RENDER_BACKEND_URL/api/:path*` in [vercel.json](vercel.json) with your actual Render backend `https://` URL before deploying.
2. **Build & Output Settings:**
   - Install command: `npm --prefix client ci`
   - Build command: `npm run build:client`
   - Output directory: `client/dist`
3. **Environment Variables:**
   - When using the [vercel.json](vercel.json) `/api/:path*` rewrite, leave `VITE_API_BASE_URL` unset so requests target same-origin `/api/v1`.
   - Only set `VITE_API_BASE_URL` if deploying cross-origin without proxy rewrites (note: cross-origin requires `SameSite=None; Secure` cookies).
4. **Custom Domain & HTTPS:**
   - Attach your custom domain in Vercel (automatic TLS certificate) and ensure `CLIENT_ORIGIN` on Render matches the exact `https://` custom domain (plus `https://www.` if both are served).

---

## 6. Initial Production Admin Bootstrap

Do **not** run `npm run seed:demo` in production (it is hard-blocked when `NODE_ENV=production`).

To create the initial production Admin account:

1. Temporarily set `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` (must satisfy the 12+ character strong password policy: uppercase, lowercase, digit, special character) in your one-off bootstrap environment or Render Shell targeting the production `MONGODB_URI` and `FIELD_ENCRYPTION_KEY`.
2. Run:
   ```bash
   npm --prefix server run seed:admin
   ```
3. **Immediately remove/clear** `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from runtime environment variables after bootstrap completes.

---

## 7. Post-Deployment Verification & Smoke Tests

Run these checks once live hosting is configured:

1. **Health Check:**
   `GET https://<your-frontend-domain>/api/v1/health` returns `200` with `"status": "ok"` and `"database": "connected"`.
2. **Production Swagger Restriction:**
   `GET https://<your-frontend-domain>/api/v1/docs` and `/api/v1/docs.json` return `404` (`ROUTE_NOT_FOUND`).
3. **Authentication & Cookie Security:**
   Log in as the bootstrapped Admin over HTTPS; inspect `Set-Cookie` for `dairy_refresh_token` (`HttpOnly`, `Secure`, `SameSite=Lax`). Reload the page to confirm silent `/api/v1/auth/refresh` succeeds.
4. **Core Flows:**
   - Create an Operator user and confirm Operator cannot access `/payments`, `/settings`, or Reports 6–7 (`403`).
   - Initialize or configure Milk Rates, record a test collection (and void if needed), verify encrypted bank details are masked on Farmers list, and test CSV export (`Content-Disposition` filename preserved).
5. **Cleanup:**
   Remove any temporary smoke-test records if created during verification.
