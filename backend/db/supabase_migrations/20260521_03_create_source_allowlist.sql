-- Migration: 03 Create source_allowlist table
-- Phase 2A: Stores the allowlist of real URLs from Tavily search, 
-- used to validate the Writer's Sources section

CREATE TABLE IF NOT EXISTS source_allowlist (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES research_sessions(id) ON DELETE CASCADE,
    url TEXT NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);

-- Enable RLS
ALTER TABLE source_allowlist ENABLE ROW LEVEL SECURITY;

-- Policy: users can only manage their own allowlist entries
CREATE POLICY "Users can manage own source_allowlist" ON source_allowlist
    FOR ALL USING (auth.uid() IN (
        SELECT user_id FROM research_sessions WHERE id = session_id
    ))
    WITH CHECK (auth.uid() IN (
        SELECT user_id FROM research_sessions WHERE id = session_id
    ));

COMMENT ON TABLE source_allowlist IS 'URL allowlist per session; enforces Phase 2A real-source rule';

-- Create index for faster lookups by session_id
CREATE INDEX IF NOT EXISTS idx_source_allowlist_session_id ON source_allowlist(session_id);
