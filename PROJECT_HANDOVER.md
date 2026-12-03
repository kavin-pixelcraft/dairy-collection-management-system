# Project Handover Document — Dairy Collection Management System (DairyFlow)

**Status:** Development Phases 1–12 and Pre-Launch Verification Gate **COMPLETE** | **Live Production Deployment: PENDING** (not yet deployed).

---

## 1. Project Overview & Business Purpose

The **Dairy Collection Management System (DairyFlow)** is a full-stack, multi-tenant web application built to digitize daily milk procurement, quality-based pricing, supplier ledger management, farmer payouts, and operational analytics for dairy collection centers and cooperatives.

It replaces error-prone manual registers and floating-point spreadsheet calculations with:
- Deterministic integer fixed-point arithmetic (`paise` for money, `centilitres` for volume, and `tenths` for Fat/SNF percentages).
- Automated Fat/SNF rate calculation with historical snapshot preservation.
- Role-based access control separating daily collection operators from financial/administrative controls.
- Encrypted storage of sensitive farmer bank payout details.

---

## 2. Complete Technology Stack

| Layer | Technologies & Verified Versions |
| --- | --- |
| **Frontend** | React `19`, TypeScript `5.7`, Vite `6.2`, Tailwind CSS `3.4`, React Router `7.2`, Axios `1.8`, React Hook Form `7.92` + `@hookform/resolvers` `7.0.10` + Zod `4.6.7`, Recharts `2.15`, Lucide React |
| **Backend** | Node.js (`>= 18`; verified on `v24.18.0`), Express `4.21`, TypeScript `5.7`, Mongoose `8.9`, Zod `4.6.7`, `jsonwebtoken` `9`, `bcrypt` `6.0.0`, Helmet `8`, `express-rate-limit` `7.5`, `swagger-ui-express` `5` |
| **Database** | MongoDB Atlas (Replica Set required for multi-document ACID payment reversal transactions) |
| **Testing** | Node.js native test runner (`node --import tsx --test --test-concurrency=1`), Supertest `7`, `mongodb-memory-server` `10` |
| **Hosting Templates** | Vercel (Static Frontend + `/api/*` same-origin reverse proxy) + Render (Node.js API Web Service) |

---

## 3. Implemented Modules & Features

1. **Authentication & Session Management (`Phase 3`):** Email/password login, 15-minute JWT access tokens, 7-day rotating `httpOnly` refresh cookies (`dairy_refresh_token`), instant logout revocation, refresh-token reuse detection, and single-flight Axios refresh concurrency.
2. **Dashboard & Live Aggregations (`Phase 4`):** Live KPI summary cards (registered/active farmers, today's total/morning/evening collections, total payable, pending dues), Recharts daily trend & monthly performance charts, and recent collection entries.
3. **Farmer Management (`Phase 5`):** Full CRUD, sequential `FRM-XXXX` code generation, optional/shared household phone support, Cow/Buffalo milk type tags, AES-256-GCM bank detail encryption with masked listing and Admin-only reveal, search/status/milkType filtering, and soft deactivation preserving historical records.
4. **Milk Collection Management (`Phase 6`):** Morning/evening collection entry, live Fat/SNF quote preview, active duplicate prevention (`farmerId + date + session + milkType`), historical pricing snapshot preservation, and Admin-only voiding with audit trail.
5. **Configurable Milk Pricing Engine (`Phase 7`):** Cow and Buffalo rate policies with `effectiveFrom` scheduling (`Active` / `Scheduled` / `Historical`), minimum rate floor (`minRatePerLitre`), and interactive Fat × SNF rate matrix.
6. **Payment & Settlement Management (`Phase 8`):** Running integer-paise farmer ledger, cash/bank payouts (`PAY-XXXX`) with `idempotencyKey` deduplication, atomic MongoDB Atlas transaction reversals restoring exact pending balances, and monthly farmer statements.
7. **Reports & CSV Exports (`Phase 9`):** Seven backend-aggregated reports (Daily Collections, Monthly Collections, Farmer-wise Collections, Cow vs. Buffalo, Milk Quality, Payments, Pending Payments) with Recharts visualizations and formula-injection-safe RFC 4180 CSV downloads (`Content-Disposition` exposed over CORS).
8. **Settings & Configuration (`Phase 10`):** Dairy business profile, morning/evening session cutoffs (`HH:MM`, `morningCutoffTime < eveningCutoffTime`), Admin profile updates, User Management (create, activate/deactivate), and password updates with automatic revocation of all active sessions.
9. **Security Hardening & Production Prep (`Phases 11–12`):** OWASP/RBAC/tenant-isolation regression suite, Zod `4.6.7` & `bcrypt@6.0.0` remediation (`0` production vulnerabilities), route-level `React.lazy` bundle splitting, production Swagger restriction, and Vercel/Render hosting templates + documentation.

---

## 4. Admin & Operator Roles & Permissions

| Capability | Admin | Operator |
| --- | --- | --- |
| Dashboard (`GET /api/v1/dashboard/summary`) | Full KPIs including financial totals | Collection & supplier counts only (financials hidden) |
| Farmers (`/api/v1/farmers/*`) | Full CRUD, status toggle, bank reveal | Create/view/edit directory; bank details masked; no status/bank reveal |
| Milk Collections (`/api/v1/collections/*`) | Record, edit, void collections, init default rates | Record & view; restricted from Admin-only void/init actions |
| Milk Rates (`/api/v1/rates/*`) | Configure/schedule Cow & Buffalo rates | View rate charts & matrices |
| Payments (`/api/v1/payments/*`) | Full ledger, payouts, reversals, statements | **Blocked (`403` API / UI hidden & redirected)** |
| Reports (`/api/v1/reports/*`) | Reports 1–7 + CSV exports | Reports 1–5 + CSV exports only (**`403` on Reports 6–7**) |
| Settings & Users (`/api/v1/settings`, `/api/v1/auth/users*`, `PATCH /auth/profile`) | Full Dairy Profile, Cutoffs, Admin Profile, User Management | **Blocked (`403` API / UI hidden & redirected)** |
| Own Password (`/api/v1/auth/change-password`) | Allowed (revokes all active sessions) | Allowed (revokes all active sessions) |

---

## 5. Database Architecture & Data Conventions

- **Core Collections (`server/src/models/`):**
  - `DairySettings` — Tenant profile, morning/evening session cutoffs, `allowOverpayment` policy.
  - `User` — Tenant-scoped Admin/Operator accounts, `bcrypt` password hash, `tokenVersion`, `activeSessions` (hashed refresh tokens, max 10).
  - `Farmer` — Tenant-scoped suppliers (`dairyId + farmerCode` unique), optional/shared phone, AES-256-GCM encrypted `bankDetails`.
  - `MilkRate` — Tenant-scoped Cow/Buffalo rate rules with `effectiveFrom` date keys.
  - `MilkCollection` — Daily deliveries with partial unique index preventing duplicate active (`status: 'recorded'`) entries per `dairyId + farmerId + date + session + milkType`, storing immutable pricing snapshots.
  - `Payment` — Payouts (`PAY-XXXX`), `idempotencyKey`, `status` (`completed` / `reversed`), `reversalReason`, and `auditLog`.
- **Fixed-Point Integer Conventions:**
  - Money is stored in **integer `paise`** (`₹1 = 100 paise`).
  - Milk volume is stored in **integer `centilitres`** (`1 L = 100 centilitres`).
  - Fat & SNF percentages are stored in **integer `tenths`** (`3.5% = 35 tenths`).
  - All totals, weighted averages, and invoice amounts (`integer half-up rounding`) avoid IEEE-754 floating-point drift.

---

## 6. Authentication & Security Architecture

- **Memory-Only Access Tokens:** Frontend stores the 15-minute JWT access token strictly in JavaScript closure ([client/src/api/http.ts](client/src/api/http.ts)) — zero `localStorage`/`sessionStorage` token storage.
- **Hardened Refresh Cookies:** `dairy_refresh_token` is `httpOnly: true`, `sameSite: 'lax'`, `secure: true` in `production`, scoped to `path: '/api/v1/auth'`.
- **Multi-Tenant Isolation:** Every business query and unique index is scoped by `dairyId`.
- **Rate Limiting & Error Hygiene:** Dedicated `express-rate-limit` protections on login, refresh, and password change; Helmet headers; `1mb` JSON limit; normalized `400 INVALID_JSON` / `413 PAYLOAD_TOO_LARGE` responses; stack traces and `/api/v1/docs*` disabled when `NODE_ENV === 'production'`.

---

## 7. Reports, CSV Exports & Payment Functionality

- **Payments:** Running ledger computes `totalEarnedPaise - totalCompletedPaidPaise`. Concurrent retries are protected via `idempotencyKey`. Reversals (`POST /api/v1/payments/:id/reverse`) run atomically inside a Mongoose `ClientSession` transaction (`completed -> reversed`) on MongoDB Atlas replica sets.
- **Reports & CSV:** Seven backend-aggregated reports format integer units only at presentation/export time. CSV endpoints neutralize spreadsheet formulas (`=`, `+`, `-`, `@`, `\t`, `\r`) and expose safe `Content-Disposition` filenames over CORS.

---

## 8. Testing & Verification Results

All automated checks passed cleanly in **Phase 12 — Milestone 3** (`0` modifications after verification):
- **Server Typecheck & Build (`npm --prefix server run typecheck && build`):** Exit `0`
- **Backend Regression Suite (`npm --prefix server test`):** **61/61 passing across 13 suites** (`0` failed, `0` skipped, `112,729.06 ms`)
- **Client Typecheck & Production Build (`npm --prefix client run typecheck && build`):** Exit `0` (`2,224` modules, `8.05s`, `index` chunk `337.17 kB` / `110.38 kB` gzip, `0` chunk-size warnings)
- **Production Dependency Audit (`npm audit --omit=dev`):** `0` vulnerabilities in both `server` and `client`
- **Secret Hygiene & Production Guards:** Verified `.gitignore`, `.env.example` placeholders, `vercel.json` backend placeholder, `render.yaml` `sync: false` secrets, production Swagger block, and `seed:demo` production block.

---

## 9. Production Deployment Architecture

- **Frontend (Vercel):** Builds `client/dist` (`npm run build:client`), serves static SPA (`/(.*) -> /index.html`), and proxies `/api/:path*` to the backend via [vercel.json](vercel.json) so cookies remain same-origin (`SameSite=Lax; Secure`).
- **Backend (Render):** Runs `node dist/server.js` from `server/` ([render.yaml](render.yaml)) with `trust proxy: 1` and health check `/api/v1/health`.
- **Database (MongoDB Atlas):** Dedicated production database `dairy_collection_prod` on a replica-set cluster (`ap-south-1` recommended).

---

## 10. Local Setup Instructions

```bash
# 1. Install dependencies
npm --prefix server install
npm --prefix client install

# 2. Copy env templates and fill local values (never commit .env)
cp server/.env.example server/.env
cp client/.env.example client/.env

# 3. Bootstrap Admin (and optional dev demo data)
npm run seed:admin
npm run seed:demo

# 4. Run dev servers
npm run dev:server
npm run dev:client
```

---

## 11. Required Environment Variable Names (Never Store Values in Repo)

- **Backend (`server`):** `NODE_ENV`, `PORT`, `CLIENT_ORIGIN`, `MONGODB_URI`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `JWT_ACCESS_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN`, `FIELD_ENCRYPTION_KEY` *(plus temporary CLI-only `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` during initial bootstrap)*.
- **Frontend (`client`):** `VITE_API_BASE_URL` *(optional; leave empty when using Vercel same-origin `/api/*` rewrite or Vite dev proxy)*.

---

## 12. Deployment Steps in Execution Order

1. Provision production MongoDB Atlas replica-set cluster (`dairy_collection_prod`), least-privilege DB user, restricted IP allowlist, TLS, and automated backups.
2. Generate fresh independent production secrets (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, 64-hex `FIELD_ENCRYPTION_KEY`).
3. Create Render web service from [render.yaml](render.yaml), configure all environment variables + `CLIENT_ORIGIN`, deploy, and confirm `GET /api/v1/health` returns `200` (`database: "connected"`).
4. Replace `https://REPLACE_WITH_YOUR_RENDER_BACKEND_URL/api/:path*` in [vercel.json](vercel.json) with your live Render URL, deploy frontend on Vercel, and attach custom HTTPS domain if required (updating `CLIENT_ORIGIN` on Render to match).
5. Run one-off `npm --prefix server run seed:admin` against production DB, then immediately clear temporary `ADMIN_*` environment variables.
6. Execute post-deploy smoke tests per [DEPLOYMENT.md](DEPLOYMENT.md) (login, `Secure` cookie refresh, RBAC checks, Swagger `404` verification, CSV export).

---

## 13. Known Limitations & Project Status

### Completed
- All 12 development phases (Phases 1–12), including backend, frontend, and documentation ([README.md](README.md), [DEPLOYMENT.md](DEPLOYMENT.md), and all 12 phase `.docx` reports).
- **61/61** backend regression tests passing; clean server and client TypeScript checks and production builds.
- **0** production dependency vulnerabilities (`npm audit --omit=dev`).

### Pending (Live Deployment Not Yet Executed)
- Production MongoDB Atlas provisioning (`dairy_collection_prod`).
- Production secrets generation and configuration in hosting dashboards.
- Render backend and Vercel frontend live deployment (plus replacing `REPLACE_WITH_YOUR_RENDER_BACKEND_URL` in [vercel.json](vercel.json)).
- Production Admin bootstrap (`seed:admin`).
- Live production smoke tests and custom HTTPS domain setup (if required).

### Known Architectural Considerations
- `express-rate-limit` uses in-memory storage (sufficient for single-instance deployment; adopt a Redis store before scaling horizontally across multiple backend instances).
- If deploying frontend and backend cross-origin without the Vercel `/api/*` proxy rewrite, `SameSite=None; Secure` cookies and `VITE_API_BASE_URL` are required.

---

## 14. Maintenance & Troubleshooting Guidance

- Refer to [README.md](README.md) for local setup, scripts, and common troubleshooting (Atlas DNS SRV issues, `422` missing milk rates, env validation errors).
- Refer to [DEPLOYMENT.md](DEPLOYMENT.md) for Atlas backup/recovery, secret rotation, and production verification steps.
- Never run `npm run seed:demo` in production (hard-blocked when `NODE_ENV=production`).

---

## 15. Final Git & Portfolio Handover Checklist

**Observed Repository State:** The project root is **not currently initialized as a Git repository** (`git status` reports `not a git repository`). No commits or remotes exist yet.

1. **Before Initializing & Pushing to GitHub:**
   - Run `git init` and `git status` to verify `.gitignore` excludes `server/.env`, `client/.env`, `node_modules/`, `server/dist/`, `client/dist/`, and `client/tsconfig.tsbuildinfo`.
   - Confirm zero secrets exist in staged files (`server/.env.example`, `client/.env.example`, `vercel.json`, `render.yaml`).
   - Add a `LICENSE` file if publishing publicly, and remove `client/README.md` (default Vite template) if desired.
2. **Portfolio Project Description:**
   - Highlight: full-stack TypeScript MERN architecture, integer fixed-point financial/unit math (`paise`/`centilitres`/`tenths`), AES-256-GCM bank detail encryption, dual-token `httpOnly` session rotation & revocation, atomic MongoDB Atlas transaction reversals, 7 RBAC-filtered reports with formula-safe CSV export, and 61 automated integration/security tests.
3. **Screenshots & Demo Preparation:**
   - Use `npm run seed:demo` locally (`NODE_ENV=development`) to populate realistic dairy data, then capture clean 1440×900 screenshots of Dashboard KPIs/charts, Farmers Directory + masked payout account, Milk Collections live quote, Fat × SNF Rate Matrix, Payments Ledger + Statement modal, Reports + Recharts, and Settings/RBAC views.
4. **Client Demonstration Checklist:**
   - Walk through Admin login -> Farmer registration (masked bank details) -> Cow/Buffalo Rate Matrix -> Milk Collection quote & duplicate prevention -> Payment recording & atomic reversal -> Reports & CSV download -> Operator login showing restricted sidebar, hidden financial KPIs, and `/payments`/`/settings` route protection.
