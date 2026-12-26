-- Publisher claim columns for the terminal outbox (follow-up to 0147).
-- 0147 was already applied on the preview branch before #1199 added these
-- columns to it, so the columns are added here instead of editing 0147.
-- IF NOT EXISTS keeps this a no-op where the edited 0147 already created them.

ALTER TABLE job_outbox ADD COLUMN IF NOT EXISTS publish_claim TEXT;
ALTER TABLE job_outbox ADD COLUMN IF NOT EXISTS publish_claimed_at TIMESTAMP;
ALTER TABLE job_outbox ADD COLUMN IF NOT EXISTS publish_attempts INTEGER NOT NULL DEFAULT 0;
