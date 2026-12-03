# Dairy Collection Management System (DairyFlow)

An enterprise-grade, multi-tenant **Dairy Collection Management System** built with **TypeScript**, **React**, **Express**, and **MongoDB Atlas**. Designed around strict integer fixed-point arithmetic (`paise` for money, `centilitres` for volume, and `tenths` for Fat/SNF percentages), AES-256-GCM field-level encryption for farmer bank details, and role-based access control (`admin` and `operator`).

---

## Key Features

- **Dashboard & Analytics:** Live KPI cards (registered/active farmers, today's total/morning/evening collections, total payable, pending dues), daily trend and monthly performance Recharts visualizations, and recent collection feed (financial KPIs hidden from Operators).
- **Farmer Management:** Supplier directory with auto-generated sequential codes (`FRM-XXXX`), optional/shared household phone numbers, Cow/Buffalo milk type tags, AES-256-GCM encrypted payout bank details with masked display and Admin-only reveal, and soft deactivation preserving historical records.
- **Milk Collection Management:** Morning/evening shift entry with live Fat/SNF rate calculation preview, strict active duplicate prevention (`farmerId + date + session + milkType`), historical pricing snapshot preservation, and Admin-only voiding with audit trail.
- **Configurable Milk Pricing Engine:** Cow and Buffalo rate policies with scheduled future `effectiveFrom` dates, `Active` / `Scheduled` / `Historical` lifecycle states, minimum floor rate (`minRatePerLitre`), and interactive Fat × SNF rate matrix.
- **Payment & Settlement Management (Admin Only):** Running integer-paise farmer ledger, cash and bank-transfer payouts (`PAY-XXXX`) with `idempotencyKey` protection, atomic MongoDB Atlas transaction reversals restoring exact pending dues, and monthly farmer statements.
- **Reports & CSV Exports:** Seven backend-aggregated reports (Daily Collections, Monthly Collections, Farmer-wise Collections, Cow vs. Buffalo, Milk Quality, Payments, and Pending Payments) with Recharts charts and RFC 4180 + formula-injection-safe CSV downloads (`Content-Disposition` exposed over CORS). Reports 1–5 are available to both Admin and Operator; Reports 6–7 are strictly Admin-only.
- **Settings & Security:** Dairy business profile, morning/evening session cutoff configuration (`HH:MM`, `morningCutoffTime < eveningCutoffTime`), Admin profile updates, User Management (create/activate/deactivate Operators and Admins), and password updates with automatic session revocation.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Frontend** | React 19, TypeScript 5.7, Vite 6.2, Tailwind CSS 3.4, React Router 7, Axios, React Hook Form + `@hookform/resolvers` 7 + Zod 4.6, Recharts, Lucide Icons |
| **Backend** | Node.js (>= 18; verified on Node 24), Express 4.21, TypeScript 5.7, Mongoose 8.9, Zod 4.6, `jsonwebtoken` 9, `bcrypt` 6, Helmet, `express-rate-limit`, `swagger-ui-express` |
| **Database** | MongoDB Atlas (Replica Set for atomic multi-document transactions) |
| **Testing** | Node.js native test runner (`node --import tsx --test`), Supertest, `mongodb-memory-server` |

---

## Architecture & Folder Structure

```text
Dairy Collection Management System/
├── package.json                 # Root workspace scripts (dev, build, test, typecheck, seed)
├── vercel.json                  # Vercel frontend + same-origin /api/* reverse-proxy template
├── render.yaml                  # Render backend web service template
├── DEPLOYMENT.md                # MongoDB Atlas & Vercel/Render production deployment guide
├── server/
│   ├── .env.example             # Backend environment variable placeholders
│   ├── package.json             # Server scripts & dependencies
│   ├── tests/                   # 13 automated test suites (61 tests)
│   └── src/
│       ├── app.ts               # Express app, Helmet, CORS, parsers, Swagger guard
│       ├── server.ts            # Startup, DB connect, graceful SIGINT/SIGTERM shutdown
│       ├── config/              # Zod env validation & Mongoose database connection
│       ├── constants/           # Domain enums & shared constants
│       ├── controllers/         # HTTP request handlers & cookie management
│       ├── docs/                # OpenAPI 3.0.3 specification
│       ├── middleware/          # Auth, RBAC, tenant context, rate limits, error handler
│       ├── models/              # DairySettings, User, Farmer, MilkRate, MilkCollection, Payment
│       ├── routes/              # /api/v1/* Express routers & /health
│       ├── seed/                # seedAdmin.ts & seedDemo.ts (demo blocked in production)
│       ├── services/            # Business logic, integer math & aggregations
│       ├── types/               # Shared TypeScript definitions
│       ├── utils/               # Integer money/units, AES-256-GCM crypto, JWT, CSV safety
│       └── validators/          # Zod 4 request/query/params schemas
└── client/
    ├── .env.example             # Optional VITE_API_BASE_URL placeholder
    ├── package.json             # Client scripts & dependencies
    ├── vite.config.ts           # Vite config & /api dev proxy to http://localhost:5000
    └── src/
        ├── App.tsx              # React.lazy route code-splitting & ProtectedRoute guards
        ├── api/                 # Axios client, refresh concurrency queue & typed API modules
        ├── components/          # UI primitives, modals, charts, report & settings panels
        ├── context/             # AuthContext & ToastContext
        ├── hooks/               # Custom hooks (e.g. useDebounce)
        ├── pages/               # Route pages (Dashboard, Farmers, Collections, Rates, Payments, Reports, Account)
        ├── types/               # Frontend DTO interfaces
        └── utils/               # Fixed-point formatting & dashboard event helpers
```

---

## Prerequisites

- **Node.js** `>= 18` (LTS 20/22 or 24 recommended) and **npm**
- **MongoDB Atlas** cluster (replica set required for atomic payment reversals; M0+ supported) or local MongoDB replica set

---

## Local Development Setup

### 1. Install Dependencies

Install dependencies in both `server` and `client`:

```bash
npm --prefix server install
npm --prefix client install
```

### 2. Configure Environment Variables

Copy the example templates and fill in local values (never commit `.env` files):

```bash
cp server/.env.example server/.env
cp client/.env.example client/.env
```

On Windows PowerShell:

```powershell
Copy-Item server\.env.example server\.env
Copy-Item client\.env.example client\.env
```

Required variables in `server/.env`:

- `NODE_ENV=development`
- `PORT=5000`
- `CLIENT_ORIGIN=http://localhost:5173`
- `MONGODB_URI` — MongoDB Atlas or local connection string
- `JWT_ACCESS_SECRET` — Random string (`>= 32` chars)
- `JWT_REFRESH_SECRET` — Distinct random string (`>= 32` chars)
- `JWT_ACCESS_EXPIRES_IN=15m`
- `JWT_REFRESH_EXPIRES_IN=7d`
- `FIELD_ENCRYPTION_KEY` — 64-character hex string (32 bytes for AES-256-GCM)

Optional variables in `client/.env`:

- `VITE_API_BASE_URL` — Leave empty in local development; Vite proxies `/api` to `http://localhost:5000` ([client/vite.config.ts](client/vite.config.ts)), and `client/src/api/http.ts` defaults to `/api/v1`.

### 3. Bootstrap Admin & Optional Demo Data

To bootstrap an Admin user (using `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` in `server/.env` or interactive/CLI input):

```bash
npm run seed:admin
```

To seed sample development data (hard-blocked when `NODE_ENV=production`):

```bash
npm run seed:demo
```

### 4. Start Development Servers

Run backend (`http://localhost:5000`) and frontend (`http://localhost:5173`) in separate terminals:

```bash
npm run dev:server
npm run dev:client
```

---

## Build, Typecheck & Test Commands

All root scripts delegate cleanly to `server` and `client`:

| Command | Action |
| --- | --- |
| `npm run typecheck:server` | Run `tsc --noEmit` in `server/` |
| `npm run typecheck:client` | Run `tsc -b` in `client/` |
| `npm run build:server` | Compile backend TypeScript to `server/dist/` |
| `npm run build:client` | Typecheck and build Vite production bundle to `client/dist/` |
| `npm --prefix server run start` | Run compiled production server (`node dist/server.js`) |
| `npm run test:server` | Run full backend test suite (`node --import tsx --test --test-concurrency=1 "tests/**/*.test.ts"`) |
| `npm --prefix server run test:watch` | Run backend tests in watch mode |
| `npm --prefix client run preview` | Preview built `client/dist/` locally |

---

## API Documentation & Endpoint Overview

In `development` and `test` environments, interactive Swagger UI and OpenAPI JSON are served at:

- `GET /api/v1/docs` (Swagger UI)
- `GET /api/v1/docs.json` (OpenAPI 3.0.3 JSON)

> In `production` (`NODE_ENV=production`), `/api/v1/docs` and `/api/v1/docs.json` are automatically disabled (`404 ROUTE_NOT_FOUND`).

| Prefix | Scope & Access |
| --- | --- |
| `GET /api/v1/health` | Public health check (`status`, `database`, `uptimeSeconds`, `timestamp`) |
| `/api/v1/auth/*` | Login, refresh rotation, logout, `/me`, Admin profile (`PATCH /profile`), password change, User Management (Admin) |
| `/api/v1/dashboard/*` | Live KPIs, trends, and recent collections (financials hidden for Operators) |
| `/api/v1/farmers/*` | Farmer CRUD, status toggle, encrypted bank details (reveal Admin-only) |
| `/api/v1/collections/*` | Live Fat/SNF rate quote, standard rate init, collection CRUD, Admin voiding |
| `/api/v1/rates/*` | Cow/Buffalo rate rules, scheduling, and Fat × SNF matrix |
| `/api/v1/payments/*` | Farmer ledger, payouts, atomic reversals, monthly statements (**Admin only**) |
| `/api/v1/reports/*` | Reports 1–5 (Admin & Operator), Reports 6–7 (Admin only), CSV export |
| `/api/v1/settings` | Dairy profile and morning/evening session cutoffs (**Admin only**) |

---

## Authentication, RBAC & Security Design

- **Dual-Token Architecture:** Short-lived JWT access token (`15m`) kept strictly in JavaScript memory closure (`client/src/api/http.ts`, never `localStorage`/`sessionStorage`) + long-lived `7d` refresh token stored in an `httpOnly`, `SameSite=Lax`, `Secure` (in production) cookie (`dairy_refresh_token`, path `/api/v1/auth`).
- **Session Revocation & Rotation:** Refresh tokens are SHA-256 hashed in `User.activeSessions`. Password changes increment `tokenVersion` and clear active sessions immediately; refresh reuse revokes the compromised session.
- **Encryption at Rest:** Farmer bank account numbers are encrypted using AES-256-GCM (`FIELD_ENCRYPTION_KEY`) and masked in directory/summary responses.
- **Input & HTTP Hardening:** Strict Zod 4 validation, NoSQL operator sanitization, `1mb` JSON payload limit, Helmet security headers, `Content-Disposition` CORS exposure, and scoped `express-rate-limit` protections on login, refresh, and password change.

---

## CSV Exports & Reporting

- All seven reports compute totals using integer `paise`, `centilitres`, and `tenths` before formatting to display units.
- CSV exports (`GET /api/v1/reports/:reportType/export`) return `text/csv; charset=utf-8` with safe `Content-Disposition` filenames and RFC 4180 + spreadsheet formula-injection neutralization (prefixing values starting with `=`, `+`, `-`, `@`, `\t`, or `\r`).

---

## Deployment Architecture

The recommended production topology uses a **same-origin reverse-proxy** architecture (`vercel.json` + `render.yaml` templates included in the repository):

- **Frontend:** Vercel static hosting (`client/dist`) with SPA fallback and `/api/*` rewrite proxying to the backend.
- **Backend:** Render Node.js web service (`server/dist/server.js`) with health check `/api/v1/health`.
- **Database:** Dedicated MongoDB Atlas production database (`dairy_collection_prod`) on a replica-set cluster.

See [DEPLOYMENT.md](DEPLOYMENT.md) for the complete Atlas, hosting, secret generation, and verification guide.

---

## Troubleshooting

- **MongoDB Atlas DNS / Connection Errors on Local Windows Networks:** If `mongodb+srv://` fails DNS SRV resolution on local ISPs/routers, configure system DNS to `8.8.8.8` / `1.1.1.1` or verify your current IP is allowlisted in Atlas Network Access.
- **Startup Error `Invalid environment configuration`:** Ensure `server/.env` has valid `MONGODB_URI`, 32+ char `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`, and an exact 64-character hex `FIELD_ENCRYPTION_KEY`.
- **Rate Quote Returns `422 No active milk rate configured`:** Initialize standard Cow/Buffalo rates from the Milk Collections banner or configure rate policies on `/rates`.
- **Refresh Cookie Not Sent in Cross-Origin Setup:** Either use the same-origin `/api/*` rewrite in [vercel.json](vercel.json) (recommended) or serve frontend and backend under the same domain over HTTPS so `SameSite=Lax; Secure` cookies are sent.
