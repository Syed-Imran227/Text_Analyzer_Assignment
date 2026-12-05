# Text Analyzer

Full-stack web app where authenticated users submit 10 text passages (150-250 words each), generate a combined Google Gemini analysis capped at 100 words or fewer, and browse their past submissions.

## What It Does

- Validates all 10 passages (150-250 words, max 5,000 characters each) live in the UI, again in FastAPI, and via PostgreSQL `CHECK` constraints.
- Prompts Gemini for a <= 100-word synthesis and enforces the 100-word cap in Python (`enforce_word_limit`) before saving.
- Persists the submission, 10 passage rows, and analysis in a single database transaction only after Gemini returns a valid response, so upstream errors never leave orphaned rows.
- Authenticates users with Argon2id password hashes (`pwdlib[argon2]`) and HS256 JWTs stored in `HttpOnly` cookies (also accepting `Authorization: Bearer` headers for Swagger UI testing).
- Protects auth and submission endpoints with a PostgreSQL sliding-window rate limiter (`429` + `Retry-After`).
- Keeps frontend and backend on one origin via Next.js runtime proxy route handlers (`frontend/src/lib/proxy.ts`), so session cookies stay same-origin in local dev and on Render.

## Stack

- **Frontend:** Next.js (App Router, TypeScript), React, Tailwind CSS, Vitest + React Testing Library
- **Backend:** FastAPI (Python 3.13), SQLAlchemy 2.0, Alembic, Pydantic v2, PyJWT, `google-genai`
- **Database:** PostgreSQL (`psycopg` v3; tested with Neon/Supabase/Render Postgres, SQLite in `pytest`)
- **AI Model:** Google Gemini (`gemini-3.5-flash-lite` by default, configurable via `GEMINI_MODEL`)
- **Hosting:** Render Blueprint (`render.yaml`, two free web services: `text-analyzer-api` + `text-analyzer-web`)

## Project Structure

```text
Text_Analyzer_Assignment/
├── .gitignore
├── render.yaml                      # Render Blueprint (API + Web free services)
├── README.md
├── docs/
│   └── schema.md                    # Postgres ER diagram, constraints, indexes, scaling notes
├── backend/
│   ├── main.py                      # FastAPI app, CORS, /health, OpenAPI config
│   ├── config.py                    # Settings & DATABASE_URL normalization
│   ├── database.py                  # SQLAlchemy engine & session dependency
│   ├── models.py
│   ├── schemas.py
│   ├── requirements.txt
│   ├── .env.example
│   ├── alembic.ini
│   ├── alembic/                     # Alembic env and revision scripts
│   ├── migrations/
│   │   └── 001_initial_schema.sql   # Raw PostgreSQL DDL
│   ├── routers/                     # auth.py, submissions.py
│   ├── services/                    # word_count, security, rate_limit, ai_service
│   └── tests/                       # pytest suite
└── frontend/
    ├── next.config.ts
    ├── package.json
    ├── .env.example
    ├── src/
    │   ├── app/                     # App Router pages & runtime proxy route handlers
    │   ├── components/              # Navbar, TextBoxCard, AnalysisResultCard, etc.
    │   └── lib/                     # wordCount, sampleTexts, api client, proxy, formatters
    └── tests/                       # Vitest unit & component tests
```

## Local Setup

Prerequisites: Python 3.13, Node.js 22+ and npm, a PostgreSQL database (Neon, Supabase, Render, or local), and a Gemini API key.

### 1. Python virtual environment & backend packages

From the repo root (`Text_Analyzer_Assignment/`):

**Windows (PowerShell):**
```powershell
python -m venv .venv
# If `python` points to the Microsoft Store alias, invoke Python 3.13 directly:
# C:\Users\<your-user>\AppData\Local\Programs\Python\Python313\python.exe -m venv .venv

cd backend
..\.venv\Scripts\activate; pip install -r requirements.txt
```

**macOS / Linux:**
```bash
python3.13 -m venv .venv
source .venv/bin/activate
pip install -r backend/requirements.txt
```

### 2. Environment variables

Copy `backend/.env.example` to `backend/.env` and update the values:

```env
DATABASE_URL=postgresql+psycopg://postgres:postgres@localhost:5432/text_analyzer
GEMINI_API_KEY=your-gemini-api-key-here
GEMINI_MODEL=gemini-3.5-flash-lite
JWT_SECRET=replace-with-a-long-random-secret-key-at-least-32-chars
JWT_EXPIRE_MINUTES=10080
APP_ENV=development
CORS_ORIGINS=http://localhost:3000
CORS_ORIGIN_REGEX=
COOKIE_SECURE=false
```

`backend/config.py` automatically normalizes `postgres://` and `postgresql://` URLs (such as Neon, Supabase, or Render Postgres connection strings) to `postgresql+psycopg://`.

Copy `frontend/.env.example` to `frontend/.env.local`:

```env
BACKEND_URL=http://127.0.0.1:8000
```

### 3. Database migrations

With `DATABASE_URL` set in `backend/.env`, run Alembic:

```powershell
cd backend
..\.venv\Scripts\activate; alembic upgrade head
```

Or apply the raw SQL migration directly with `psql`:

```powershell
psql "postgresql://<user>:<password>@<host>/<db>?sslmode=require" -f backend/migrations/001_initial_schema.sql
```

See [docs/schema.md](docs/schema.md) for the ER diagram, constraints, indexes, and scaling notes.

### 4. Start backend and frontend

**Backend (`http://127.0.0.1:8000`):**
```powershell
cd backend
..\.venv\Scripts\activate; uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

**Frontend (`http://localhost:3000`):**
```powershell
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Dynamic Next.js Route Handlers under `frontend/src/app/` (`/auth/[...path]`, `/submissions`, `/submissions/[...path]`, `/docs`, `/redoc`, `/openapi.json`, `/health`) forward API requests through `frontend/src/lib/proxy.ts` to `BACKEND_URL` at request time (defaulting to `http://127.0.0.1:8000` in development), keeping session cookies on the same origin.

## Running Tests

**Backend (`pytest`):**

Uses an isolated SQLite database and a mocked Gemini client, so no live database or API key is required.

```powershell
cd backend
..\.venv\Scripts\activate; pytest -v
```

**Frontend (Vitest, ESLint, TypeScript, Next build):**

```powershell
cd frontend
npm test
npm run lint
npx tsc --noEmit
npm run build
```

## API & Swagger Docs

FastAPI serves OpenAPI docs on the unified origin via the frontend runtime proxy:

- Swagger UI: [http://localhost:3000/docs](http://localhost:3000/docs) (`/docs`)
- ReDoc: `/redoc`
- OpenAPI schema: `/openapi.json`
- Health check: `/health`

| Method | Endpoint | Auth | Notes |
| --- | --- | --- | --- |
| `POST` | `/auth/signup` | No | Creates user, sets `HttpOnly` cookie, returns token and user |
| `POST` | `/auth/login` | No | Verifies credentials, sets `HttpOnly` cookie, returns token and user |
| `POST` | `/auth/logout` | No | Clears the `access_token` cookie |
| `GET` | `/auth/me` | Yes | Returns the signed-in user |
| `POST` | `/submissions` | Yes | Validates 10 passages (150-250 words), calls Gemini, saves <= 100-word analysis |
| `GET` | `/submissions` | Yes | Paginated list (`limit`, `offset`) of the current user's submissions |
| `GET` | `/submissions/{id}` | Yes | Returns all 10 passages and analysis for a single submission |
| `GET` | `/health` | No | Checks API and database connectivity |

To test protected endpoints in Swagger UI, log in via `/auth/login` (or `/auth/signup`), copy `access_token` from the response, and click **Authorize**.

## Deploying to Render (Blueprint)

The root `render.yaml` Blueprint defines two free Render web services:

- **`text-analyzer-api`** (`backend/`, Python 3.13.5): installs `requirements.txt`, runs `alembic upgrade head && uvicorn main:app --host 0.0.0.0 --port $PORT`, and exposes `/health`.
- **`text-analyzer-web`** (`frontend/`, Node 22.14.0): runs `npm ci --include=dev && npm run build` (including build-time `devDependencies` such as Tailwind CSS and TypeScript while `NODE_ENV=production`) and `npm run start -- -H 0.0.0.0 -p $PORT`.

### Why a Next.js runtime proxy (`src/lib/proxy.ts`)

`next.config.ts` `rewrites()` resolves `BACKEND_URL` at build time, which fails when service URLs are injected at runtime on Render. Instead, `frontend/src/lib/proxy.ts` (`proxyToBackend`) reads `process.env.BACKEND_URL` on each incoming request, forwards headers, bodies, query strings, and all `Set-Cookie` headers from `text-analyzer-api`, and returns `502` if the upstream API is still waking up (`503` if `BACKEND_URL` is missing in production).

### Setup Steps

1. **Create a PostgreSQL database** on [Neon](https://neon.tech), [Supabase](https://supabase.com), or Render Postgres, and copy the connection string (include `?sslmode=require` for Neon/Supabase). `backend/config.py` normalizes `postgres://` and `postgresql://` URLs automatically, and `text-analyzer-api`'s start command runs `alembic upgrade head` on startup.
2. **Deploy Blueprint on Render:** Open the Render Dashboard -> **New** -> **Blueprint**, connect the GitHub repository, and confirm `render.yaml`.
3. **Enter prompted secrets (`sync: false`)** for `text-analyzer-api`:
   - `DATABASE_URL`: your PostgreSQL connection string
   - `GEMINI_API_KEY`: your Google Gemini API key

   The Blueprint automatically configures `GEMINI_MODEL=gemini-3.5-flash-lite`, generates `JWT_SECRET`, sets `APP_ENV=production`, `COOKIE_SECURE=true`, `CORS_ORIGIN_REGEX=^https://text-analyzer.*\.onrender\.com$`, and wires `BACKEND_URL` on `text-analyzer-web` from `text-analyzer-api`'s `RENDER_EXTERNAL_URL`.
4. **Verify:** Visit `https://<your-web-service>.onrender.com/health` and `/docs`. On Render's free tier, idle services spin down after ~15 minutes of inactivity, so the first request after sleep can take 30-60 seconds while the API container wakes up.

## Architecture Notes & Assumptions

- Word counts split on whitespace on both sides (`trim().split(/\s+/)` in TypeScript, `len(text.strip().split())` in Python), with empty or whitespace-only text returning `0`.
- If Gemini returns more than 100 words, `enforce_word_limit` cuts cleanly at a sentence boundary (`.`, `!`, `?`) as long as at least 60 words remain, or truncates at 100 words with `...`.
- Gemini requests use an explicit timeout and bounded retries on transient `429`/`5xx` errors, returning `502` or `504` without writing partial records to Postgres.
- Rate limits (10 req / 5 min per IP on auth; 5 req / 1 min and 30 req / 1 hr per user on submissions) are tracked in `rate_limit_events` so the stack stays dependency-light without Redis. See [docs/schema.md](docs/schema.md) for how this scales.
