CREATE TABLE IF NOT EXISTS research_sessions (
    id          TEXT PRIMARY KEY,
    user_id     TEXT NOT NULL,
    topic       TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'running',
    error_message TEXT,
    created_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS reports (
    id          TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(16)))),
    session_id  TEXT UNIQUE REFERENCES research_sessions(id),
    user_id     TEXT NOT NULL,
    topic       TEXT NOT NULL,
    content     TEXT,
    pdf_path    TEXT,
    created_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id  TEXT REFERENCES research_sessions(id),
    event_type  TEXT,
    agent_name  TEXT,
    payload     TEXT,
    created_at  TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_log (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     TEXT,
    action      TEXT NOT NULL,
    session_id  TEXT,
    details     TEXT,
    created_at  TEXT DEFAULT (datetime('now'))
);
