-- Migration: 02 Create reports table
-- Stores the final report markdown, confidence scores, and sources

CREATE TABLE IF NOT EXISTS reports (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL UNIQUE REFERENCES research_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    markdown TEXT NOT NULL,
    confidence_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    sources_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at TIMESTAMP DEFAULT NOW(),
    pdf_path TEXT
);

-- Enable RLS
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;

-- Policy: users can only read/write their own reports
CREATE POLICY "Users can manage own reports" ON reports
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

COMMENT ON TABLE reports IS 'Research report markdown + metadata; tied to research_sessions';
