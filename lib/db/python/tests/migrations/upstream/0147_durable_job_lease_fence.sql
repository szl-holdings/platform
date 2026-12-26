-- Fenced durable-job leases and a transactional terminal outbox.
-- lease_epoch increases on every successful claim. Heartbeat, completion,
-- failure, and dead-letter writes must match the current owner and epoch
-- and an unexpired lease. Recovery requeues only expired leases.

ALTER TABLE durable_jobs ADD COLUMN IF NOT EXISTS lease_epoch INTEGER NOT NULL DEFAULT 0;
ALTER TABLE durable_jobs ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMP;

ALTER TABLE job_runs ADD COLUMN IF NOT EXISTS lease_epoch INTEGER;

CREATE TABLE IF NOT EXISTS job_outbox (
  id BIGSERIAL PRIMARY KEY,
  job_id TEXT NOT NULL,
  lease_epoch INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  published_at TIMESTAMP,
  UNIQUE (job_id, lease_epoch, event_type)
);

CREATE INDEX IF NOT EXISTS job_outbox_unpublished_idx
  ON job_outbox (created_at)
  WHERE published_at IS NULL;
