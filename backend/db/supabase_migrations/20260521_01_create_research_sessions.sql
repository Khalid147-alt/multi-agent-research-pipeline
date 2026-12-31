-- Migration: 01 Create research_sessions table
-- Tables: research_sessions, profiles (from Supabase Auth), reports, source_allowlist, shares

-- research_sessions table: stores per-user research session state
-- Persists across restarts, replaces /tmp SQLite ephemerality
CREATE TABLE IF NOT EXISTS research_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    topic TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'queued',
    error_message TEXT,
    created_at TIMESTAMP DEFAULT NOW(),
    finished_at TIMESTAMP NULL
);

-- Enable RLS so each user can only access their own rows
ALTER TABLE research_sessions ENABLE ROW LEVEL SECURITY;

-- Policy: users can only CRUD their own sessions (user_id = auth.uid())
CREATE POLICY "Users can manage own research_sessions" ON research_sessions
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Grant public read access to the session view if needed (adjust as needed)
-- GRANT SELECT ON research_sessions TO anon;

-- comments table for tracking session state changes
COMMENT ON TABLE research_sessions IS 'Per-user research sessions; replaces ephemeral /tmp SQLite';
