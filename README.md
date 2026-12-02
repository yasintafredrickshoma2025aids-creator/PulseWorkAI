# PulseWorks Backend

A secure Express 4 + MongoDB/Mongoose API for PulseWorks AI. Includes Helmet security headers, allow-list CORS, rate limiting, JWT authentication, password hashing, sanitized/allow-listed CRUD, and centralized error handling.

## Requirements
- Node.js 18+
- MongoDB Atlas cluster or local MongoDB
- VS Code / terminal

## Setup (Windows PowerShell)
```powershell
cd path\to\pulseworks-backend
npm install
Copy-Item .env.example .env
```
Open `.env` and set:
- `MONGO_URI`: your MongoDB connection string (keep it secret)
- `JWT_SECRET`: a random secret at least 32 characters long
- `CLIENT_ORIGINS`: exact frontend origins, comma-separated (e.g. `http://localhost:5173,http://localhost:5174`)
- `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET`: server-side Cloudinary credentials used for task image attachments; never expose these to the frontend.

Run the backend and frontend in separate PowerShell terminals from the project folder:
```powershell
npm run dev
```
```powershell
npm run dev:frontend
```
Open `http://localhost:5173`. The frontend calls `http://localhost:5000/api` by default; set `VITE_API_BASE_URL` if your API uses a different address.

For backend production mode:
```powershell
npm start
```
The API defaults to `http://localhost:5000`.

## Routes

### Public
| Method | Path | Description |
|---|---|---|
| GET | `/` | API status |
| GET | `/api/health` | Health check |
| POST | `/api/auth/register` | Register user; returns JWT |
| POST | `/api/auth/login` | Login; returns JWT |

### Authenticated (send `Authorization: Bearer <token>`)
| Method | Path | Description |
|---|---|---|
| GET | `/api/users` | List users (passwords excluded) |
| GET | `/api/users/:id` | Read user |
| PATCH | `/api/users/:id` | Update own profile; admin may update any user |
| DELETE | `/api/users/:id` | Delete own account; admin may delete any user |
| GET | `/api/tasks` | List own tasks (admin sees all); optional `?status=todo` |
| POST | `/api/tasks` | Create task |
| GET | `/api/tasks/:id` | Read task |
| PATCH | `/api/tasks/:id` | Update task |
| DELETE | `/api/tasks/:id` | Delete task |
| POST | `/api/tasks/:id/attachments` | Upload one image attachment (owner or admin) |

## Example requests

Register:
```json
{
  "name": "Alex Doe",
  "email": "alex@example.com",
  "password": "securePassword123"
}
```

Login:
```json
{ "email": "alex@example.com", "password": "securePassword123" }
```

Create task (with Bearer token):
```json
{
  "title": "Build dashboard",
  "description": "Create the responsive dashboard shell",
  "status": "todo",
  "priority": "high",
  "dueDate": "2026-12-10T00:00:00.000Z"
}
```

## Postman quick test
1. `POST http://localhost:5000/api/auth/register` with JSON body above.
2. Copy `token` from response.
3. In Postman Authorization, choose **Bearer Token** and paste it.
4. `POST http://localhost:5000/api/tasks` with task JSON.
5. Test `GET`, `PATCH`, and `DELETE` at `/api/tasks/:id` using the returned task `_id`.

Upload an image attachment with the same Bearer token:
1. Send `POST http://localhost:5000/api/tasks/<TASK_ID>/attachments`.
2. Use `multipart/form-data` with a file field named `attachment`.
3. JPG, PNG, WebP, and GIF images are accepted up to 5 MB. The response includes the HTTPS Cloudinary URL saved on the task.

## Security notes
- Helmet sets security response headers; `x-powered-by` is disabled.
- CORS allows only origins listed in `CLIENT_ORIGINS`; requests from Postman/curl without an Origin header are allowed for development/testing.
- Client input is recursively stripped of `$`/dot keys and then allow-listed per endpoint.
- Passwords are hashed with bcrypt and never returned by user serialization.
- JWT protects user and task routes. Regular users can only access their own tasks/profile; admin role can access all tasks/users.
- Do not commit `.env`, Atlas credentials, or JWT secrets. Set a strong secret and HTTPS in production.

## Note
This is a complete runnable backend project, but it cannot connect to your private MongoDB Atlas database until you configure your own `.env`. The default admin role is not assignable through public registration; create/administer an admin account manually in your trusted database workflow.
