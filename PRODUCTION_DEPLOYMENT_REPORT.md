# PulseWorks AI — Production Deployment Report

**Activity:** Deploy PulseWorks AI (Frontend on Vercel, Backend on Render, Database on MongoDB Atlas) with enforced HTTPS and strict CORS.
**Final Deployment Status:** `PARTIALLY DEPLOYED`

Codebase preparation, production security hardening, automated verification, and deployment manifests are complete and verified locally. Live cloud provisioning on **Render**, **Vercel**, and **MongoDB Atlas Network Access** remains **pending manual dashboard actions** because no Render, Vercel, or GitHub CLI tools or plugin accounts were connected in this environment. No fabricated deployment URLs or unverified live checks are claimed in this report.

---

## 1. Deployment Architecture

```text
Browser (HTTPS)
   │
   ▼
Vercel Static + SPA Hosting (https://<your-vercel-domain>)
   │  - Vite React bundle (`dist/`)
   │  - HTTPS API calls (`VITE_API_BASE_URL`, `credentials: "include"`)
   │  - WSS/HTTPS Socket.IO (`withCredentials: true`)
   ▼
Render Web Service (https://<your-render-service>.onrender.com)
   │  - Express (`NODE_ENV=production`, `trust proxy = 1`, `0.0.0.0:$PORT`)
   │  - Socket.IO server (`corsOptions` + `allowRequest` origin check)
   │  - `enforceHttps` + `helmet()` + strict dynamic CORS + `requireAllowedOrigin`
   │  - HttpOnly, Secure, `SameSite=None` session cookie (`pulseworks_session`)
   ▼
MongoDB Atlas (mongodb+srv://... with TLS)
   - Dedicated production database (`pulseworks`)
   - Least-privilege database user + Atlas Network Access allowlist
```

---

## 2. Frontend Configuration (`PulseWorks_AI_Project/pulseworks-ai`)

- **Vite Build Configuration:** `package.json` uses `"build": "vite build --configLoader runner"` and `"lint": "eslint ."`, outputting static files to `dist/`.
- **Production Environment Validation (`src/config/env.js`):**
  - Exported `getApiBaseUrl()` and `getSocketUrl()`.
  - In `import.meta.env.DEV`, allows fallback to `http://localhost:5000` when `VITE_API_BASE_URL` is omitted.
  - In `import.meta.env.PROD`, requires `VITE_API_BASE_URL` (and optional `VITE_SOCKET_URL`) to be a valid `https://` URL and explicitly rejects `localhost` or `127.0.0.1`.
  - When Vite compiles with `NODE_ENV=production` / `import.meta.env.DEV === false`, the dev localhost fallback branch is dead-code-eliminated from `dist/assets/*.js`.
- **API & Socket Clients:**
  - `src/api.js` imports `getApiBaseUrl()` and preserves `credentials: "include"` on all `fetch` calls.
  - `src/realtime/socket.js` imports `getSocketUrl()` and preserves `withCredentials: true` and `transports: ["websocket", "polling"]`.
- **SPA Routing (`vercel.json`):**
  - Configured `{ "rewrites": [{ "source": "/((?!api/).*)", "destination": "/index.html" }] }` so refreshing nested React routes on Vercel does not return HTTP 404.
- **Example Env (`PulseWorks_AI_Project/pulseworks-ai/.env.example`):**
  - Documented production `VITE_API_BASE_URL` and optional `VITE_SOCKET_URL`.

---

## 3. Backend Configuration (`pulseworks-backend`)

- **Start Script & Runtime (`package.json`, `server.js`):**
  - Uses `"start": "node server.js"` and `"engines": { "node": ">=18" }`.
  - Listens on `PORT = Number(process.env.PORT) || 5000` and `HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')`.
  - Scoped `dns.setServers(['8.8.8.8', '1.1.1.1'])` to `process.platform === 'win32'` so Linux containers on Render use platform DNS.
- **Startup Guardrails (`app.validateRuntimeConfig` in `server.js`):**
  - Requires `JWT_SECRET` >= 32 characters and `MONGODB_URI` / `MONGO_URI` before connecting.
  - Validates `getSessionCookieOptions()` at startup.
  - In `NODE_ENV=production`, requires non-empty `FRONTEND_URL` or `CLIENT_ORIGINS`, requires every allowed origin to start with `https://`, and logs a warning if `COOKIE_SAME_SITE` is not `"none"`.
  - On fatal startup errors, logs `error.message` and exits with `process.exit(1)`.
- **AI Referer (`controllers/aiController.js`):**
  - Updated OpenRouter `"HTTP-Referer"` header from hardcoded `"http://localhost:5173"` to `process.env.FRONTEND_URL || "http://localhost:5173"`.
- **Render Blueprint (`pulseworks-backend/render.yaml`):**
  - Configured Web Service `pulseworks-backend` (`runtime: node`, `buildCommand: npm install`, `startCommand: npm start`, `healthCheckPath: /api/health`, `NODE_ENV=production`, `COOKIE_SAME_SITE=none`, `JWT_EXPIRES_IN=7d`, `OPENROUTER_MODEL=openrouter/free`, with secrets marked `sync: false`).

---

## 4. MongoDB Atlas Configuration

- **Connection & TLS (`config/db.js`):**
  - Connects via `resolveMongoConnectionConfig(process.env)` using `MONGODB_URI` (or legacy `MONGO_URI`) and explicitly enables `{ tls: true }` for `mongodb+srv://` URIs.
  - Production connection connects cleanly to the existing `pulseworks` database without modifying or resetting collections.
  - `NODE_ENV=test` / `MONGODB_TEST_URI` isolation safeguards remain intact so automated tests run exclusively against `pulseworks_test`.
- **Atlas Network Access & Security Requirement:**
  - During this session, the local machine IP was not allowlisted on the Atlas cluster.
  - For Render-to-Atlas connectivity, **do not blindly enable `0.0.0.0/0`** without understanding the security tradeoff: `0.0.0.0/0` permits TCP connections from any internet IP (leaving authentication and TLS as the sole barrier).
  - Recommended secure setup: on Render (or via Atlas IP Access List), allow **Render's static outbound IP addresses** for your region/service, and use a **dedicated least-privilege database user** (`readWrite` on the `pulseworks` database only, not `atlasAdmin` or cluster-wide `dropDatabase`).

---

## 5. Environment-Variable Checklist

| Variable | Platform | Required | Purpose |
| --- | --- | --- | --- |
| `NODE_ENV` | Render (Backend) | Yes (`production`) | Enables production HTTPS enforcement, secure cookies, strict origin list, and `0.0.0.0` bind. |
| `PORT` | Render (Backend) | Auto-injected | Listening port provided by Render (fallback `5000` locally). |
| `MONGODB_URI` | Render (Backend) | Yes | MongoDB Atlas `mongodb+srv://` TLS connection string for `pulseworks`. |
| `JWT_SECRET` | Render (Backend) | Yes | Signing secret (>= 32 random characters) for session JWTs. |
| `JWT_EXPIRES_IN` | Render (Backend) | Recommended (`7d`) | Session JWT and cookie lifetime (`<n>s\|m\|h\|d`). |
| `FRONTEND_URL` | Render (Backend) | Yes | Exact deployed Vercel HTTPS origin (e.g., `https://pulseworks.vercel.app`) and OpenRouter `HTTP-Referer`. |
| `CLIENT_ORIGINS` | Render (Backend) | Optional | Comma-separated additional trusted HTTPS origins if preview/custom domains are needed. |
| `COOKIE_SAME_SITE` | Render (Backend) | Yes (`none`) | Enables cross-site HttpOnly cookie transmission between Vercel and Render HTTPS domains. |
| `CLOUDINARY_CLOUD_NAME` | Render (Backend) | If uploads used | Cloudinary cloud identifier for task attachments (server-side only). |
| `CLOUDINARY_API_KEY` | Render (Backend) | If uploads used | Cloudinary API key (server-side only). |
| `CLOUDINARY_API_SECRET` | Render (Backend) | If uploads used | Cloudinary API secret (server-side only). |
| `OPENROUTER_API_KEY` | Render (Backend) | If AI summarizer used | Server-side API key for OpenRouter task summarization. |
| `OPENROUTER_MODEL` | Render (Backend) | Optional (`openrouter/free`) | OpenRouter model identifier. |
| `AUTO_SEED_DEV_ACCOUNTS` | Render (Backend) | Keep `false`/unset | Must remain disabled in production (already ignored outside `NODE_ENV=development`). |
| `VITE_API_BASE_URL` | Vercel (Frontend) | Yes | Deployed Render HTTPS API base URL (`https://<your-render-service>.onrender.com/api`). |
| `VITE_SOCKET_URL` | Vercel (Frontend) | Optional | Explicit HTTPS Socket.IO origin if different from `VITE_API_BASE_URL` origin. |

---

## 6. HTTPS Implementation

- **Proxy Awareness (`server.js`):** Configured `app.set('trust proxy', 1)` so `req.secure` and `x-forwarded-proto` are honored accurately behind Render's TLS-terminating reverse proxy.
- **Request Enforcement (`middleware/security.js` -> `enforceHttps`, `isSecureRequest`):**
  - Active when `NODE_ENV === 'production'` or `FORCE_HTTPS === 'true'`.
  - Allows internal health check paths (`/` and `/api/health`) without redirecting so Render health probes succeed.
  - Passes through requests where `req.secure === true` or `x-forwarded-proto` starts with `https` (prevents redirect loops).
  - Redirects insecure `GET`/`HEAD` requests with `301` to `https://<validated-host><originalUrl>` (validating `Host` against `/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/` to block header injection).
  - Rejects insecure `POST`, `PATCH`, `PUT`, `DELETE`, and `OPTIONS` requests with HTTP `403` (`{"message":"HTTPS is required."}`).
- **Frontend HTTPS Enforcement (`src/config/env.js`):** Production builds throw if `VITE_API_BASE_URL` (or `VITE_SOCKET_URL`) is missing, non-HTTPS, or points to `localhost`/`127.0.0.1`.

---

## 7. CORS Implementation

- **Dynamic Origin Allowlist (`middleware/security.js` -> `getAllowedOrigins`, `isOriginAllowed`):**
  - Parses and normalizes `CLIENT_ORIGINS` and `FRONTEND_URL` via `new URL(value).origin`.
  - Automatically **excludes all `localhost` and `127.0.0.1` origins when `NODE_ENV === 'production'`**.
  - Never uses `*` or reflects untrusted `Origin` headers.
- **Express CORS (`corsOptions`):** `credentials: true`, `methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS']`, `allowedHeaders: ['Content-Type']`, `optionsSuccessStatus: 204`.
- **Mutation Guard (`requireAllowedOrigin`):** Rejects `POST`, `PATCH`, `PUT`, and `DELETE` requests from untrusted or missing `Origin`/`Referer` headers with HTTP `403` (`{"message":"Request origin is not allowed."}`).

---

## 8. Cookie Security Configuration

- Implemented in `pulseworks-backend/utils/sessionCookie.js`:
  - Cookie name: `pulseworks_session`
  - `httpOnly: true` (never placed in `localStorage` or response JSON)
  - `secure: process.env.NODE_ENV === 'production' || sameSite === 'none'`
  - `sameSite`: configured via `COOKIE_SAME_SITE` (`none` required in Render/Vercel cross-site production)
  - `path: '/'`
  - `clearSessionCookie(res)` passes the exact same `httpOnly`, `secure`, `sameSite`, and `path` attributes so logout clears cross-site cookies reliably.

---

## 9. Socket.IO Configuration

- **Backend (`server.js`):**
  - Attached `new Server(httpServer, { cors: corsOptions, allowRequest })` so both Socket.IO polling/WebSocket handshakes validate `request.headers.origin` against the same `corsOptions` allowlist (`credentials: true`, no wildcard).
  - Reuses existing `createWorkspaceSocket(io)` authentication via HttpOnly JWT cookie and workspace membership checks.
- **Frontend (`src/realtime/socket.js`):**
  - Resolves HTTPS URL via `getSocketUrl()` and connects with `withCredentials: true` and `transports: ["websocket", "polling"]`.

---

## 10. Deployment URLs

- **Vercel Frontend URL:** *Not yet provisioned* (requires manual Git push + Vercel project setup; format: `https://<vercel-project>.vercel.app`)
- **Render Backend URL:** *Not yet provisioned* (requires manual Git push + Render Web Service setup; format: `https://<render-service>.onrender.com`)
- **MongoDB Atlas Cluster:** Configured externally by user (`mongodb+srv://...` via `MONGODB_URI` secret in Render)

---

## 11. Local Pre-Deployment Verification Results

All checks below were executed **after the final code edits**:

1. **Backend Syntax Check (`npm --prefix pulseworks-backend run check`):** **PASS** (exit `0`).
2. **Backend Jest Suite (`npm --prefix pulseworks-backend test`):** **PASS** — **4 test suites passed (4/4), 36 tests passed (36/36)** against isolated local `pulseworks_test` DB, including new `tests/productionSecurity.test.js` (9 tests covering HTTPS enforcement, redirect-loop prevention, strict production CORS, missing/untrusted origin rejection, `SameSite=None; Secure; HttpOnly` cookies, and `validateRuntimeConfig`).
3. **Backend Coverage (`npm --prefix pulseworks-backend run test:coverage`):** **PASS** — **36/36 passed** (`59.5%` Statements, `42.6%` Branches, `56.9%` Functions, `61.4%` Lines; `security.js` `89.79%` Stmts / `92.68%` Lines).
4. **Backend Legacy Test Suite (`npm --prefix pulseworks-backend run test:legacy`):** **PASS** — **19/19 passed** (`0` failed, including Socket.IO Team Chat and 3-user private messaging suites).
5. **Backend Ephemeral Server Startup & Health Check:** **PASS** — spawned `server.js` bound to `127.0.0.1:5099` against `pulseworks_test`; observed `Listening on 127.0.0.1:5099` and `GET /api/health` -> HTTP `200` `{"status":"ok","database":"connected",...}`.
6. **Backend Production Dependency Audit (`npm --prefix pulseworks-backend audit --omit=dev`):** **2 critical advisories** in the MongoDB driver dependency tree; the audit reports a fix through `mongoose@9.13.4`, which is a breaking major-version upgrade. It was not forced to avoid changing Mongoose schema/query behavior without explicit major-upgrade testing.
7. **Frontend ESLint (`npm --prefix PulseWorks_AI_Project/pulseworks-ai run lint`):** **PASS** (exit `0`).
8. **Frontend Production Vite Build (`npm --prefix PulseWorks_AI_Project/pulseworks-ai run build` with `VITE_API_BASE_URL=https://pulseworks-api.example.com/api`):** **PASS** — `1732 modules transformed`, built `dist/index.html` (`0.55 kB`), `dist/assets/index-C7qZufjg.css` (`40.07 kB`), `dist/assets/index-7RKuiiui.js` (`355.41 kB`, gzip `107.25 kB`). Verified `dist/assets/*.js` contains `pulseworks-api.example.com` and **zero** occurrences of `localhost:5000`.

---

## 12. Known Limitations

1. **Cloud Dashboards Unavailable:** Neither `vercel`, `render`, `gh` CLIs nor Marketplace deployment plugin accounts are installed/signed in locally; live cloud deployment cannot execute automatically.
2. **Independent Git Repositories:** The backend and frontend are separate repositories on `main`, with origins `PulseWorkAI.git` and `PulseWorkAI-Frontend.git` respectively. The frontend's local and remote `main` histories are unrelated; preserve both histories by merging the remote README commit before pushing, after reviewing the remote contents and obtaining explicit approval.
3. **Production Dependency Advisory:** `mongodb` driver under `mongoose` carries 2 critical advisories. The current audit offers `mongoose@9.13.4` as a fix, which is a major version bump requiring explicit compatibility testing.

---

## 13. Manual Steps Required to Complete Live Deployment

1. **Git Preparation & Push (without losing frontend work):**
   - Review uncommitted changes in both `pulseworks-backend/` and `PulseWorks_AI_Project/pulseworks-ai/`.
   - Keep the backend and frontend in their separate repositories and verify each origin before committing or pushing. Resolve the frontend's unrelated remote README history only after reviewing it and obtaining explicit approval; never force-push.
   - Verify `.env`, `.env.local`, `.env.test` are NOT staged (`git status`), then commit and push.
2. **MongoDB Atlas Network Access & User:**
   - In MongoDB Atlas -> **Database Access**, confirm a least-privilege user exists for `pulseworks` (`readWrite` on `pulseworks`).
   - In **Network Access**, add Render's outbound static IP addresses (found in Render Dashboard -> Connect -> Outbound IP addresses). Avoid `0.0.0.0/0` unless you explicitly accept public-IP exposure protected by Atlas SCRAM auth + TLS.
3. **Render Backend Deployment:**
   - Create a Web Service connected to the backend repo (or Blueprint from `pulseworks-backend/render.yaml`).
   - Set **Root Directory** (if monorepo), **Build Command** `npm install`, **Start Command** `npm start`, **Health Check Path** `/api/health`.
   - Enter required secrets/env vars (`MONGODB_URI`, strong `JWT_SECRET`, `COOKIE_SAME_SITE=none`, initial `FRONTEND_URL`, optional `CLOUDINARY_*`, `OPENROUTER_API_KEY`).
   - Deploy and confirm `https://<your-render-service>.onrender.com/api/health` returns HTTP `200`.
4. **Vercel Frontend Deployment:**
   - Import the frontend repository in Vercel (Root Directory pointing to `PulseWorks_AI_Project/pulseworks-ai`).
   - Framework Preset: **Vite**, Build Command: `npm run build`, Output Directory: `dist`.
   - Add Vercel Environment Variable: `VITE_API_BASE_URL=https://<your-render-service>.onrender.com/api`.
   - Deploy and capture the real `https://<your-vercel-app>.vercel.app` URL.
5. **Lock Down Backend CORS (`FRONTEND_URL`) on Render:**
   - Update Render `FRONTEND_URL` (and `CLIENT_ORIGINS` if needed) to the exact `https://<your-vercel-app>.vercel.app` origin and redeploy Render.
6. **Live Production Verification:**
   - Test `GET https://<render>/api/health` -> `200`.
   - Test `http://<render>/api/tasks` -> `301` redirect to HTTPS.
   - Test untrusted `Origin` preflight/POST -> rejected (`403` / no `Access-Control-Allow-Origin`).
   - Register/login from the Vercel HTTPS URL, inspect `pulseworks_session` cookie (`HttpOnly`, `Secure`, `SameSite=None`), verify Task CRUD, nested-route refresh (no 404), and two-user Socket.IO Team Chat + Private Messaging.

---

## 14. Production Security Checklist

- [x] HTTPS redirect + proxy trust (`app.set('trust proxy', 1)`) implemented in backend (`enforceHttps`).
- [x] HTTPS-only production URL validation implemented in frontend (`src/config/env.js`) with localhost stripped from prod bundle.
- [x] Strict dynamic origin allowlist (no `*` with credentials, no localhost in `NODE_ENV=production`, `requireAllowedOrigin` on mutations).
- [x] Cross-site cookie support (`HttpOnly`, `Secure`, `SameSite=None`, matched `clearSessionCookie`, no JWT in JSON/localStorage).
- [x] Socket.IO origin validation + credentialed WebSocket configuration.
- [x] `helmet()`, rate limiting (`apiLimiter`, `authLimiter`), RBAC, and `pulseworks_test` isolation preserved.
- [x] No secrets committed to Git or placed in Vercel `VITE_*` variables.
- [ ] Live Render HTTPS endpoint & `/api/health` verified.
- [ ] Live Vercel HTTPS frontend & SPA routing verified.
- [ ] Live MongoDB Atlas connection from Render verified.
- [ ] Live cross-site Vercel -> Render login, cookies, CORS rejection, CRUD, and Socket.IO verified.

---

## 15. Final Deployment Status

**`PARTIALLY DEPLOYED`** — Production configuration, security hardening, manifests, and automated/build verification are complete locally; live cloud deployment awaits user dashboard actions (Git push, Render, Vercel, Atlas Network Access).
