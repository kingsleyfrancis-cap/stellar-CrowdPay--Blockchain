-- Add pseudonymous email support for GDPR erasure
-- This migration adds a column to store deterministically hashed/pseudonymous emails
-- while maintaining NOT NULL constraint

-- Create a mapping table to track original -> pseudonymous email relationship (for potential restoration)
CREATE TABLE IF NOT EXISTS email_erasures (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  original_email  TEXT NOT NULL,
  pseudonymous_email TEXT NOT NULL,
  created_at      TIMESTAMPTZ DEFAULT NOW()
);

-- Add pseudonymous_email column to users table (keeps NOT NULL constraint)
ALTER TABLE users ADD COLUMN IF NOT EXISTS pseudonymous_email TEXT NOT NULL;

-- Create index for lookups by pseudonymous email
CREATE INDEX IF NOT EXISTS users_pseudonymous_email_idx ON users (pseudonymous_email);

-- Update existing records to have a pseudonymous email based on hash of original
-- This uses a deterministic function so the same original email always maps to the same pseudonymous value
UPDATE users SET pseudonymous_email = 
  encode(digest(concat(email, 'crowdpay-gdpr-salt'), 'sha256'), 'hex');

-- Add comment documenting the GDPR erasure approach
COMMENT ON COLUMN users.pseudonymous_email IS 'Deterministically hashed email for GDPR erasure compliance while maintaining NOT NULL constraint';
