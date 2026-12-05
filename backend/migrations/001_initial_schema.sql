-- 001_initial_schema.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(320) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_submissions_user_created_desc
    ON submissions (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS submission_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL REFERENCES submissions(id) ON DELETE CASCADE,
    position SMALLINT NOT NULL,
    content TEXT NOT NULL,
    word_count INT NOT NULL,
    CONSTRAINT uq_submission_items_submission_position UNIQUE (submission_id, position),
    CONSTRAINT ck_submission_items_position_range CHECK (position >= 1 AND position <= 10),
    CONSTRAINT ck_submission_items_word_count_range CHECK (word_count >= 150 AND word_count <= 250)
);

CREATE TABLE IF NOT EXISTS analyses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    submission_id UUID NOT NULL UNIQUE REFERENCES submissions(id) ON DELETE CASCADE,
    analysis_text TEXT NOT NULL,
    word_count INT NOT NULL,
    model_used VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_analyses_word_count_range CHECK (word_count >= 1 AND word_count <= 100)
);

CREATE TABLE IF NOT EXISTS rate_limit_events (
    id BIGSERIAL PRIMARY KEY,
    bucket_key VARCHAR(255) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS ix_rate_limit_events_bucket_created_desc
    ON rate_limit_events (bucket_key, created_at DESC);
