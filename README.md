# PulseWorks AI

PulseWorks uses an Express/MongoDB API and a separate React/Vite frontend. Authentication is a signed JWT in an HttpOnly cookie; browser code never reads or persists the token.

## Setup

Requirements: Node.js 18+ and MongoDB.

1. In `pulseworks-backend`, install dependencies and configure `.env` using `.env.example` as a reference. Keep the existing `.env` and all credentials private.
2. Set `MONGODB_URI` (or the supported legacy `MONGO_URI`), a random `JWT_SECRET` of at least 32 characters, `JWT_EXPIRES_IN` (for example `7d`), `FRONTEND_URL` (the exact Vite origin), and `NODE_ENV`.
3. Keep Cloudinary credentials in the backend `.env` only. For local development, set `FRONTEND_URL=http://localhost:5173` and `COOKIE_SAME_SITE=lax`.
4. To enable task summaries, set `OPENROUTER_API_KEY` and `OPENROUTER_MODEL=openrouter/free` in the backend `.env`. Keep the key server-side; never add a `VITE_` prefix.
5. In `PulseWorks_AI_Project\pulseworks-ai`, install frontend dependencies and set `VITE_API_BASE_URL=http://localhost:5000` in its local environment file. Socket.IO uses the same host by default; set `VITE_SOCKET_URL` only when the socket server has a different origin.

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
- Each account has one private personal workspace. The API migrates existing users and their tasks into owner-only workspaces at startup. A workspace owner can invite an existing account; the recipient must accept before becoming an active member.
- Owners can see pending invitees in the member panel, but pending invitees cannot access the member directory or private conversations until they accept. Invitation email matching is normalized and also tolerates legacy mixed-case account addresses.
- Accepted workspace membership grants access to the member directory and private direct messaging only. It does not grant access to another person's tasks, activity feed, notifications, or owner-only workspace chat.
- Members and admins can access and modify tasks only in their own personal workspace. Admins retain user-management access, but their role does not grant access to another person's private workspace data.
- Task attachment upload remains `POST /api/tasks/:id/attachments`, with ownership enforced by the API.
- Each task card can request a summary from `POST /api/ai/summarize`; it requires the authenticated session cookie and accepts `{ "task": { "title": "...", "description": "...", "status": "...", "priority": "...", "dueDate": "..." } }`.
- AI summaries are limited to five requests per authenticated user per 15-minute window in each backend process. The endpoint returns a summary, key points, and next actions.
- AI errors include safe response codes such as `AI_PROVIDER_CREDITS`, `AI_PROVIDER_RATE_LIMIT`, and `AI_MODEL_UNAVAILABLE`; check backend stage/status logs for diagnosis. `AI_PROVIDER_CREDITS` requires resolving the OpenRouter account balance or model pricing.
- Unsafe browser requests must have an Origin/Referer matching the configured frontend allow-list. CORS uses the same exact origins and credentials.
- Socket.IO handshakes use the existing HttpOnly session cookie, JWT subject/version, and current user token version. No token is exposed to frontend JavaScript; logging out invalidates the session and disconnects its live sockets.

## Workspace activity, notifications, and chat

- Task creation, updates, status changes, assignment changes, deletion, and attachment uploads are persisted as workspace activity and emitted to authenticated workspace sockets.
- Notifications are stored per workspace owner, include unread/read state, and are delivered with live unread-count updates. Activity, notifications, and messages are available through protected, page/limit-paginated REST endpoints.
- Workspace chat messages are persisted and broadcast only after the socket has joined its authorized personal workspace. Messages are limited to 2,000 characters and rate limited per connection.
- The dashboard loads its workspace through `GET /api/workspaces/me`. The workspace ID is not treated as authorization: REST and socket access are always checked against the authenticated account.
- Private conversations use the existing message collection and store sender, recipient, workspace, content, timestamps, and read status. Message events are delivered only to the sender's and recipient's authenticated user rooms.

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
| GET | `/api/admin/tasks` | Admin; own personal workspace only |
| PATCH | `/api/admin/users/:id/role` | Admin |
| GET/POST | `/api/tasks` | Authenticated; own personal workspace only |
| GET/PATCH/DELETE | `/api/tasks/:id` | Own personal workspace |
| POST | `/api/tasks/:id/attachments` | Own personal workspace |
| POST | `/api/ai/summarize` | Authenticated; 5 requests per 15 minutes |
| GET | `/api/users/:id` | Owner or admin |
| PATCH/DELETE | `/api/users/:id` | Owner or admin; profile updates cannot change roles |
| GET | `/api/workspaces/me` | Authenticated |
| GET | `/api/workspaces/:workspaceId/activity?page=1&limit=30` | Authenticated workspace owner |
| GET | `/api/workspaces/:workspaceId/notifications?page=1&limit=30` | Authenticated workspace owner |
| GET | `/api/workspaces/:workspaceId/messages?page=1&limit=50` | Authenticated workspace owner |
| PATCH | `/api/workspaces/notifications/:notificationId/read` | Authenticated notification recipient |
| GET | `/api/workspaces/messaging` | Authenticated; personal and accepted-member workspaces |
| GET | `/api/workspaces/invitations` | Authenticated invitation recipient |
| POST | `/api/workspaces/:workspaceId/invitations` | Workspace owner; invite an existing account by email |
| POST | `/api/workspaces/invitations/:invitationId/accept` | Authenticated invitation recipient |
| GET | `/api/workspaces/:workspaceId/members` | Workspace owner or active member |
| GET | `/api/workspaces/:workspaceId/conversations` | Workspace owner or active member |
| GET | `/api/workspaces/:workspaceId/conversations/:userId/messages?page=1&limit=50` | Active members of the same workspace |
| POST | `/api/workspaces/:workspaceId/conversations/:userId/messages` | Active members of the same workspace |
| PATCH | `/api/workspaces/:workspaceId/conversations/:userId/read` | Authenticated conversation recipient |

Private messaging Socket.IO events:

- Client → server: `private:message:send` with `{ workspaceId, recipientId, content }`; `private:conversation:read` with `{ workspaceId, senderId }`.
- Server → client: `private:message:new`, `private:message:read`, `private:unread_count`, and `private:conversation:unread_count`.
- Membership events: `workspace:invitation:new` is sent to the invited account, and `workspace:member:joined` is sent after acceptance.
- The Socket.IO handshake still uses the existing HttpOnly session cookie. Message send/read authorization is checked against the authenticated sender and both users' active workspace membership; client-supplied sender IDs are ignored.

Use the frontend to test browser cookie behavior. API tools that make state-changing requests must send an `Origin` matching `FRONTEND_URL` or `CLIENT_ORIGINS`.
