-- Migration: 05 Create audit_log table
-- Tracks security-relevant events: login, logout, share, delete, export

CREATE TABLE IF NOT EXISTS audit_log (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    action VARCHAR(50) NOT NULL,  -- e.g., "login", "logout", "share_create", "share_revoke", "session_delete", "data_export"
    session_id UUID REFERENCES research_sessions(id) ON DELETE SET NULL,
    ip_address INET,
    user_agent TEXT,
    details JSONB,  -- free-form key-value for extra context (no secrets, no full prompts)
    created_at TIMESTAMP DEFAULT NOW()
);

-- Enable RLS so only admins or the affected user can read their own logs
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;

-- Policy: users can see their own audit actions; service_role can see all
CREATE POLICY "Users can see own audit_log" ON audit_log
    FOR ALL USING (auth.uid() = user_id);

-- Comment
COMMENT ON TABLE audit_log IS 'Audit trail for security events: auth, share, session management, data export. '
    'No secrets, keys, or full prompts stored. IP and user-agent captured.';

-- Indexes for common query patterns
CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON audit_log(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);
CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_log_session_id ON audit_log(session_id);
