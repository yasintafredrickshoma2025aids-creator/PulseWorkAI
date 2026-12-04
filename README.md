# PulseWorks AI

PulseWorks uses an Express/MongoDB API and a separate React/Vite frontend. Authentication is a signed JWT in an HttpOnly cookie; browser code never reads or persists the token.

## Setup

Requirements: Node.js 18+ and MongoDB.

1. In `pulseworks-backend`, install dependencies and configure `.env` using `.env.example` as a reference. Keep the existing `.env` and all credentials private.
2. Set `MONGODB_URI` (or the supported legacy `MONGO_URI`), a random `JWT_SECRET` of at least 32 characters, `JWT_EXPIRES_IN` (for example `7d`), `FRONTEND_URL` (the exact Vite origin), and `NODE_ENV`.
3. Keep Cloudinary credentials in the backend `.env` only. For local development, set `FRONTEND_URL=http://localhost:5173` and `COOKIE_SAME_SITE=lax`.
4. To enable task summaries, set `OPENROUTER_API_KEY` and `OPENROUTER_MODEL=openrouter/free` in the backend `.env`. Keep the key server-side; never add a `VITE_` prefix.
5. In `PulseWorks_AI_Project\pulseworks-ai`, install frontend dependencies and set `VITE_API_BASE_URL=http://localhost:5000` in its local environment file.

Run the API from `pulseworks-backend`:

```powershell
npm install
npm run dev
```

Run the frontend from `PulseWorks_AI_Project\pulseworks-ai` in a second terminal:

```powershell
npm install
npm run dev
```

The API listens on port 5000 and Vite typically serves the app on port 5173.

## Authentication and access

- `POST /api/auth/register` accepts `name`, `email`, `password`, and `confirmPassword`; public registration always creates a `member`.
- `POST /api/auth/login` accepts `email` and `password`. Both auth endpoints set the HttpOnly session cookie; neither returns a JWT in JSON.
- `POST /api/auth/logout` clears the cookie and invalidates the current JWT version for that account.
- `GET /api/auth/me` returns the current safe user profile.
- Members can access and modify their own tasks and profile. Admins can view all tasks and users, manage task CRUD, and change another account's role.
- Task attachment upload remains `POST /api/tasks/:id/attachments`, with ownership enforced by the API.
- Each task card can request a summary from `POST /api/ai/summarize`; it requires the authenticated session cookie and accepts `{ "task": { "title": "...", "description": "...", "status": "...", "priority": "...", "dueDate": "..." } }`.
- AI summaries are limited to five requests per authenticated user per 15-minute window in each backend process. The endpoint returns a summary, key points, and next actions.
- AI errors include safe response codes such as `AI_PROVIDER_CREDITS`, `AI_PROVIDER_RATE_LIMIT`, and `AI_MODEL_UNAVAILABLE`; check backend stage/status logs for diagnosis. `AI_PROVIDER_CREDITS` requires resolving the OpenRouter account balance or model pricing.
- Unsafe browser requests must have an Origin/Referer matching the configured frontend allow-list. CORS uses the same exact origins and credentials.

For cross-site deployments, serve the frontend and API over HTTPS, set `COOKIE_SAME_SITE=none`, and configure `FRONTEND_URL`/`CLIENT_ORIGINS` to the exact frontend origin. The API also validates the Origin or Referer on every state-changing request as CSRF protection.

## Provision the first administrator

First register the intended account through the app. Then, from `pulseworks-backend`, use a trusted operator terminal to promote that existing account:

```powershell
$env:ADMIN_EMAIL = "admin@example.com"
npm run admin:promote
Remove-Item Env:ADMIN_EMAIL
```

The command requires the account to exist and changes only its role. Do not expose administrator access through public registration or profile updates.

## API routes

| Method | Path | Access |
|---|---|---|
| POST | `/api/auth/register` | Public, rate limited |
| POST | `/api/auth/login` | Public, rate limited |
| POST | `/api/auth/logout` | Public cookie clearing; exact Origin required |
| GET | `/api/auth/me` | Authenticated |
| GET | `/api/admin/users` | Admin |
| GET | `/api/admin/tasks` | Admin |
| PATCH | `/api/admin/users/:id/role` | Admin |
| GET/POST | `/api/tasks` | Authenticated |
| GET/PATCH/DELETE | `/api/tasks/:id` | Owner or admin |
| POST | `/api/tasks/:id/attachments` | Owner or admin |
| POST | `/api/ai/summarize` | Authenticated; 5 requests per 15 minutes |
| GET | `/api/users/:id` | Owner or admin |
| PATCH/DELETE | `/api/users/:id` | Owner or admin; profile updates cannot change roles |

Use the frontend to test browser cookie behavior. API tools that make state-changing requests must send an `Origin` matching `FRONTEND_URL` or `CLIENT_ORIGINS`.
