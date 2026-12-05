# Text Analyzer

Full-stack web app where authenticated users submit 10 text passages (150-250 words each), generate a combined Google Gemini analysis capped at 100 words or fewer, and browse their past submissions.

## What It Does

- Validates all 10 passages (150-250 words, max 5,000 characters each) live in the UI, again in FastAPI, and via PostgreSQL `CHECK` constraints.
- Prompts Gemini for a <= 100-word synthesis and enforces the 100-word cap in Python (`enforce_word_limit`) before saving.
- Persists the submission, 10 passage rows, and analysis in a single database transaction only after Gemini returns a valid response, so upstream errors never leave orphaned rows.
- Authenticates users with Argon2id password hashes (`pwdlib[argon2]`) and HS256 JWTs stored in `HttpOnly` cookies (also accepting `Authorization: Bearer` headers for Swagger UI testing).
- Protects auth and submission endpoints with a PostgreSQL sliding-window rate limiter (`429` + `Retry-After`).
- Keeps frontend and backend on one origin using Next.js `rewrites` in local dev and Vercel Services (`vercel.json`) in production.

## Stack

- **Frontend:** Next.js (App Router, TypeScript), React, Tailwind CSS, Vitest + React Testing Library
- **Backend:** FastAPI (Python 3.13), SQLAlchemy 2.0, Alembic, Pydantic v2, PyJWT, `google-genai`
- **Database:** Neon PostgreSQL (`psycopg` v3), with SQLite used in `pytest`
- **AI Model:** Google Gemini (`gemini-2.5-flash` by default, configurable via `GEMINI_MODEL`)
- **Hosting:** Vercel Services (`vercel.json`)

## Project Structure

```text
Text_Analyzer_Assignment/
├── .gitignore
├── vercel.json                      # Vercel Services routing (frontend + backend)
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
    ├── next.config.ts               # Local proxy rewrites to FastAPI
    ├── package.json
    ├── .env.example
    ├── src/
    │   ├── app/                     # /, /login, /signup, /history, /history/[id]
    │   ├── components/              # Navbar, TextBoxCard, AnalysisResultCard, etc.
    │   └── lib/                     # wordCount, sampleTexts, api client, formatters
    └── tests/                       # Vitest unit & component tests
```

## Local Setup

Prerequisites: Python 3.13, Node.js 22+ and npm, a PostgreSQL database (Neon or local), and a Gemini API key.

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
GEMINI_MODEL=gemini-2.5-flash
JWT_SECRET=replace-with-a-long-random-secret-key-at-least-32-chars
JWT_EXPIRE_MINUTES=10080
APP_ENV=development
CORS_ORIGINS=http://localhost:3000
COOKIE_SECURE=false
```

`backend/config.py` automatically normalizes `postgres://` and `postgresql://` URLs (such as Neon connection strings) to `postgresql+psycopg://`.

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

Open [http://localhost:3000](http://localhost:3000). In development, `frontend/next.config.ts` proxies `/auth/*`, `/submissions*`, `/docs`, `/redoc`, `/openapi.json`, and `/health` to `BACKEND_URL`, so session cookies stay same-origin.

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

FastAPI serves OpenAPI docs on the same origin:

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

## Deploying to Vercel

The root `vercel.json` configures Vercel Services to deploy `frontend/` (Next.js) and `backend/` (`main:app`) together under one domain.

1. Create a Neon PostgreSQL database and run `alembic upgrade head` against it.
2. Import the repository in Vercel with the project root directory set to `.` so Vercel reads `vercel.json`.
3. Set these environment variables in Vercel Project Settings:
   - `DATABASE_URL`: Neon connection string (pooled endpoint with `?sslmode=require`)
   - `GEMINI_API_KEY`: Google Gemini API key
   - `GEMINI_MODEL`: `gemini-2.5-flash`
   - `JWT_SECRET`: random secret (32+ characters)
   - `JWT_EXPIRE_MINUTES`: `10080`
   - `APP_ENV`: `production`
   - `COOKIE_SECURE`: `true`
   - `CORS_ORIGINS`: your deployed URL(s), comma-separated or JSON array (e.g. `https://your-app.vercel.app`)
4. Deploy and check `/health` and `/docs`.

## Architecture Notes & Assumptions

- Word counts split on whitespace on both sides (`trim().split(/\s+/)` in TypeScript, `len(text.strip().split())` in Python), with empty or whitespace-only text returning `0`.
- If Gemini returns more than 100 words, `enforce_word_limit` cuts cleanly at a sentence boundary (`.`, `!`, `?`) as long as at least 60 words remain, or truncates at 100 words with `...`.
- Gemini requests use an explicit timeout and bounded retries on transient `429`/`5xx` errors, returning `502` or `504` without writing partial records to Postgres.
- Rate limits (10 req / 5 min per IP on auth; 5 req / 1 min and 30 req / 1 hr per user on submissions) are tracked in `rate_limit_events` so the stack stays dependency-light without Redis. See [docs/schema.md](docs/schema.md) for how this scales.
