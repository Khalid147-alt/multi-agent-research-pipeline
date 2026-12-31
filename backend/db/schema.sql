-- Local PostgreSQL schema. Mirrors db/sqlite_schema.sql and matches the SQL
-- used by api/research.py and crew/research_crew.py (TEXT ids so asyncpg can
-- bind plain Python strings for both SQLite and Postgres).

CREATE TABLE IF NOT EXISTS research_sessions (
    id            TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL,
    topic         TEXT NOT NULL,
    status        VARCHAR(20) NOT NULL DEFAULT 'running',
    error_message TEXT,
    created_at    TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reports (
    id          TEXT PRIMARY KEY DEFAULT md5(random()::text || clock_timestamp()::text),
    session_id  TEXT UNIQUE REFERENCES research_sessions(id),
    user_id     TEXT NOT NULL,
    topic       TEXT NOT NULL,
    content     TEXT,
    pdf_path    TEXT,
    created_at  TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
    id          BIGSERIAL PRIMARY KEY,
    session_id  TEXT REFERENCES research_sessions(id),
    event_type  VARCHAR(50),
    agent_name  VARCHAR(100),
    payload     JSONB,
    created_at  TIMESTAMP DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_log (
    id          BIGSERIAL PRIMARY KEY,
    user_id     TEXT,
    action      VARCHAR(50) NOT NULL,
    session_id  TEXT,
    details     JSONB,
    created_at  TIMESTAMP DEFAULT NOW()
);
