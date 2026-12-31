-- Migration: 04 Create shares table
-- Opt-in sharing: unguessable token (>=128 bits, stored only as hash),
-- optional expiry, revocable, read-only, no other session access.

CREATE TABLE IF NOT EXISTS shares (
    token_hash UUID PRIMARY KEY DEFAULT gen_random_random_uuid(),
    session_id UUID NOT NULL REFERENCES research_sessions(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    expires_at TIMESTAMP NULL,
    revoked_at TIMESTAMP NULL,
    created_at TIMESTAMP DEFAULT NOW(),
    -- The actual token value is NOT stored in this table;
    -- it's generated server-side and communicated out-of-band to the requestor.
    -- Only the hash is stored for revocation checking.
    UNIQUE (session_id, expires_at)
);

-- Enable RLS
ALTER TABLE shares ENABLE ROW LEVEL SECURITY;

-- Policy: users can only manage their own shares
CREATE POLICY "Users can manage own shares" ON shares
    FOR ALL USING (auth.uid() = user_id)
    WITH CHECK (auth.uid() = user_id);

-- Policy: anyone can view a share if the token is valid and not revoked;
-- this is enforced at the application level (route handler), not RLS alone.
-- The share URL /:token checks: token_hash stored, not revoked, not expired.

COMMENT ON TABLE shares IS 'Opt-in share tokens; each links one session to one owner';

-- Create index for expiry/revocation lookups
CREATE INDEX IF NOT EXISTS idx_shares_expires_at ON shares(expires_at);
CREATE INDEX IF NOT EXISTS idx_shares_revoked_at ON shares(revoked_at);
