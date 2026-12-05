# PostgreSQL Database Schema

Relational schema for the Text Analyzer app. Designed for PostgreSQL (Neon in production), with SQLAlchemy 2.0 compatibility for local SQLite testing.

## ER Diagram

```mermaid
erDiagram
    users {
        uuid id PK
        varchar_320 email UK "NOT NULL"
        text password_hash "NOT NULL"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }

    submissions {
        uuid id PK
        uuid user_id FK "NOT NULL -> users.id ON DELETE CASCADE"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }

    submission_items {
        uuid id PK
        uuid submission_id FK "NOT NULL -> submissions.id ON DELETE CASCADE"
        smallint position "NOT NULL CHECK (1..10)"
        text content "NOT NULL"
        integer word_count "NOT NULL CHECK (150..250)"
    }

    analyses {
        uuid id PK
        uuid submission_id FK,UK "NOT NULL -> submissions.id ON DELETE CASCADE"
        text analysis_text "NOT NULL"
        integer word_count "NOT NULL CHECK (1..100)"
        varchar_100 model_used "NOT NULL"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }

    rate_limit_events {
        bigserial id PK
        varchar_255 bucket_key "NOT NULL"
        timestamptz created_at "NOT NULL DEFAULT now()"
    }

    users ||--o{ submissions : "creates"
    submissions ||--|{ submission_items : "contains 10 items"
    submissions ||--|| analyses : "has 1 analysis"
```

`rate_limit_events` has no foreign key to `users` because `bucket_key` tracks both unauthenticated IP buckets (`auth:<ip>`) and authenticated user buckets (`submit:<user_id>`).

## Tables & Constraints

Defined in `backend/migrations/001_initial_schema.sql` (with `pgcrypto` enabled for `gen_random_uuid()`), `backend/alembic/versions/001_initial.py`, and `backend/models.py`.

### `users`

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `UUID` | `PRIMARY KEY` | `gen_random_uuid()` in SQL, `uuid.uuid4` in ORM |
| `email` | `VARCHAR(320)` | `UNIQUE NOT NULL` | Lowercased email (RFC 5321 max length) |
| `password_hash` | `TEXT` | `NOT NULL` | Argon2id hash (`pwdlib[argon2]`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Creation timestamp (UTC) |

### `submissions`

One submission batch representing 10 passages analyzed together.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `UUID` | `PRIMARY KEY` | Submission ID |
| `user_id` | `UUID` | `NOT NULL REFERENCES users(id) ON DELETE CASCADE` | Owning user |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Creation timestamp (UTC) |

Indexes:
- `PRIMARY KEY (id)`
- `CREATE INDEX ix_submissions_user_created_desc ON submissions (user_id, created_at DESC);`

### `submission_items`

Individual passage (`1..10`) belonging to a submission.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `UUID` | `PRIMARY KEY` | Item ID |
| `submission_id` | `UUID` | `NOT NULL REFERENCES submissions(id) ON DELETE CASCADE` | Parent submission |
| `position` | `SMALLINT` | `NOT NULL` | Ordinal slot `1..10` |
| `content` | `TEXT` | `NOT NULL` | Passage text (capped at 5,000 chars by the API) |
| `word_count` | `INTEGER` | `NOT NULL` | Stored whitespace word count |

Constraints:
- `PRIMARY KEY (id)`
- `CONSTRAINT uq_submission_items_submission_position UNIQUE (submission_id, position)`
- `CONSTRAINT ck_submission_items_position_range CHECK (position >= 1 AND position <= 10)`
- `CONSTRAINT ck_submission_items_word_count_range CHECK (word_count >= 150 AND word_count <= 250)`

### `analyses`

Combined Gemini output for a submission (1:1 with `submissions`).

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `UUID` | `PRIMARY KEY` | Analysis ID |
| `submission_id` | `UUID` | `NOT NULL UNIQUE REFERENCES submissions(id) ON DELETE CASCADE` | Enforces 1:1 link |
| `analysis_text` | `TEXT` | `NOT NULL` | Output text (`<= 100` words) |
| `word_count` | `INTEGER` | `NOT NULL` | Verified output word count |
| `model_used` | `VARCHAR(100)` | `NOT NULL` | Gemini model ID (e.g. `gemini-3.5-flash-lite`) |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Creation timestamp (UTC) |

Constraints:
- `PRIMARY KEY (id)`
- `UNIQUE (submission_id)`
- `CONSTRAINT ck_analyses_word_count_range CHECK (word_count >= 1 AND word_count <= 100)`

### `rate_limit_events`

Sliding-window timestamp log used to enforce endpoint rate limits without adding Redis.

| Column | Type | Constraints | Notes |
| --- | --- | --- | --- |
| `id` | `BIGSERIAL` / `INTEGER` | `PRIMARY KEY` | `BIGSERIAL` in Postgres; `INTEGER` autoincrement in SQLite tests |
| `bucket_key` | `VARCHAR(255)` | `NOT NULL` | `auth:<ip>` or `submit:<user_id>` |
| `created_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | Request timestamp (UTC) |

Indexes:
- `PRIMARY KEY (id)`
- `CREATE INDEX ix_rate_limit_events_bucket_created_desc ON rate_limit_events (bucket_key, created_at DESC);`

## Indexes

| Index | Columns | Why |
| --- | --- | --- |
| `users_email_key` (unique) | `(email)` | Fast email lookup and uniqueness check on signup/login |
| `ix_submissions_user_created_desc` | `(user_id, created_at DESC)` | Serves `GET /submissions` scoped to a user ordered newest-first without a sort step |
| `uq_submission_items_submission_position` (unique) | `(submission_id, position)` | Enforces slots `1..10` and speeds up ordered loading (`GET /submissions/{id}`) and `position = 1` excerpt queries |
| `analyses_submission_id_key` (unique) | `(submission_id)` | Enforces 1:1 cardinality and indexes submission-to-analysis joins |
| `ix_rate_limit_events_bucket_created_desc` | `(bucket_key, created_at DESC)` | Covers sliding-window lookups (`WHERE bucket_key = $1 AND created_at >= $2`) |

## Normalization & Design Choices

1. **Separate `submission_items` table instead of `text_1..text_10` or JSONB:** Putting each passage in its own row satisfies 1NF/3NF, avoids repeating columns, and lets Postgres enforce `position BETWEEN 1 AND 10`, `word_count BETWEEN 150 AND 250`, and `UNIQUE (submission_id, position)` via constraints rather than application code alone. It also lets `GET /submissions` fetch only `position = 1` for a preview excerpt and aggregate `SUM(word_count)` in SQL without pulling all 10 bodies.
2. **Separate `analyses` table:** Keeps the user's submitted input separate from derived AI metadata (`model_used`, `word_count`, `created_at`). If multi-model comparisons or re-runs are added later, relaxing `UNIQUE(submission_id)` to `(submission_id, model_used)` requires no changes to `submissions`.
3. **Stored `word_count` columns:** Because passages and analyses are immutable once saved, storing `word_count` avoids recomputing whitespace splits on every read and makes DB-level `CHECK` constraints straightforward.
4. **Atomic writes:** `POST /submissions` validates inputs, checks rate limits, calls Gemini, and enforces the 100-word cap before committing `submissions`, 10 `submission_items`, and `analyses` in a single transaction. If Gemini fails or times out, nothing is persisted.

## Scaling at 1M+ Users

Assuming 1M users and an average of 10 submissions per user (~10M `submissions`, ~100M `submission_items`, ~10M `analyses`, roughly 150-250 GB total data):

- **Index lookup cost:** `ix_submissions_user_created_desc` keeps single-user history queries at `O(log N + page_size)` even at 100M rows. History list endpoints should continue projecting only the first passage excerpt (`position = 1`) rather than loading all 10 TOASTed `TEXT` columns.
- **Cursor pagination:** `LIMIT / OFFSET` works well for recent pages, but for users with large histories, switching `GET /submissions` to keyset pagination (`WHERE user_id = $1 AND (created_at, id) < ($cursor_ts, $cursor_id) ORDER BY created_at DESC, id DESC LIMIT $limit`) keeps deep pagination `O(1)`.
- **Connection pooling:** Ephemeral serverless functions open many short-lived connections. Routing traffic through Neon's PgBouncer transaction pooler alongside SQLAlchemy `pool_pre_ping=True` prevents connection exhaustion.
- **Partitioning, replicas, and archival:** Hash-partitioning `submissions`, `submission_items`, and `analyses` by `user_id` (or `submission_id`) keeps active B-trees in memory and isolates vacuum work. History reads can move to Neon read replicas, and old `submission_items.content` can be tiered to object storage while keeping metadata and `analyses` in Postgres.
- **Rate-limiter offloading:** `enforce_rate_limit` prunes expired rows for the active `bucket_key` on each write, which keeps single-key size small. At high write volume (1,000+ RPS) or with many one-off IPs leaving stale keys behind, add a scheduled cleanup job (`DELETE FROM rate_limit_events WHERE created_at < NOW() - INTERVAL '2 hours'`) or move rate-limit counters to Redis / Upstash with TTLs so Postgres handles only durable data.
