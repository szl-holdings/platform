-- 0150_evidence_factory_fenced_jobs_outbox.sql  (STAGED, not applied anywhere live)
-- Target: szl-holdings/platform lib/db/drizzle/, after 0149.
--
-- Relationship to PR #1195 (0147 + 0148):
--   #1195 adds durable_jobs.lease_epoch / lease_expires_at, job_runs.lease_epoch,
--   and public.job_outbox (terminal events keyed by job_id, lease_epoch, event_type,
--   plus publish_claim columns in 0148). That queue has no tenant_id, no
--   per-tenant idempotency key, and no evidence lifecycle.
--   This migration does NOT alter durable_jobs, job_runs, dead_letter_queue or
--   job_outbox. It adds a separate schema "evidence_factory" for tenant-scoped
--   Release Admission & Evidence Factory jobs, so it cannot collide with #1195
--   whichever lands first. Expand-only.

CREATE SCHEMA IF NOT EXISTS evidence_factory;

-- Tenant-scoped fenced jobs.
CREATE TABLE IF NOT EXISTS evidence_factory.jobs (
  job_id            TEXT        NOT NULL,
  tenant_id         TEXT        NOT NULL CHECK (length(tenant_id) BETWEEN 1 AND 128),
  idempotency_key   TEXT        NOT NULL CHECK (length(idempotency_key) BETWEEN 1 AND 256),
  job_type          TEXT        NOT NULL,
  payload_json      JSONB       NOT NULL DEFAULT '{}'::jsonb,
  status            TEXT        NOT NULL DEFAULT 'QUEUED'
                    CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED', 'DEAD_LETTER', 'CANCELLED')),
  -- Monotonic fence. Incremented on every successful claim (including reclaim
  -- of an expired lease). Never decremented.
  lease_generation  BIGINT      NOT NULL DEFAULT 0 CHECK (lease_generation >= 0),
  lease_owner       TEXT,
  lease_expires_at  TIMESTAMPTZ,
  attempt_count     INTEGER     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts      INTEGER     NOT NULL DEFAULT 3 CHECK (max_attempts >= 1),
  -- Evidence lifecycle is kept separate from execution status and is never
  -- collapsed into one "green" badge. States only move forward along the
  -- allowed edges enforced by evidence_factory.advance_evidence_state().
  evidence_state    TEXT        NOT NULL DEFAULT 'PUBLISHED'
                    CHECK (evidence_state IN ('PUBLISHED', 'RUNNING', 'EVALUATED',
                                              'EXECUTION_AUTHORIZED', 'VERIFIED')),
  published_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  running_at              TIMESTAMPTZ,
  evaluated_at            TIMESTAMPTZ,
  execution_authorized_at TIMESTAMPTZ,
  verified_at             TIMESTAMPTZ,
  result_json       JSONB,
  last_error        TEXT,
  quota_reservation_id UUID,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at      TIMESTAMPTZ,
  PRIMARY KEY (tenant_id, job_id),
  CONSTRAINT evidence_factory_jobs_idem_uq UNIQUE (tenant_id, idempotency_key),
  CONSTRAINT evidence_factory_jobs_lease_shape CHECK (
    (status = 'RUNNING' AND lease_owner IS NOT NULL AND lease_expires_at IS NOT NULL)
    OR (status <> 'RUNNING')
  )
);

CREATE INDEX IF NOT EXISTS evidence_factory_jobs_claim_idx
  ON evidence_factory.jobs (tenant_id, status, lease_expires_at);
CREATE INDEX IF NOT EXISTS evidence_factory_jobs_evidence_state_idx
  ON evidence_factory.jobs (tenant_id, evidence_state);

-- Idempotent outbox, written in the same transaction as job state transitions.
CREATE TABLE IF NOT EXISTS evidence_factory.outbox (
  outbox_id        BIGSERIAL   PRIMARY KEY,
  tenant_id        TEXT        NOT NULL,
  idempotency_key  TEXT        NOT NULL,
  aggregate_type   TEXT        NOT NULL,
  aggregate_id     TEXT        NOT NULL,
  event_type       TEXT        NOT NULL,
  payload_json     JSONB       NOT NULL DEFAULT '{}'::jsonb,
  status           TEXT        NOT NULL DEFAULT 'PENDING'
                   CHECK (status IN ('PENDING', 'DISPATCHING', 'DISPATCHED', 'FAILED')),
  attempt_count    INTEGER     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  available_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  dispatched_at    TIMESTAMPTZ,
  dispatch_owner   TEXT,
  -- Dispatch lease. Set when a dispatcher claims the row. If the dispatcher
  -- crashes while the row is DISPATCHING, claim_outbox reclaims it after this
  -- timestamp. A NULL expiry on a DISPATCHING row is treated as expired.
  dispatch_expires_at TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT evidence_factory_outbox_idem_uq UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS evidence_factory_outbox_pending_idx
  ON evidence_factory.outbox (available_at)
  WHERE status IN ('PENDING', 'FAILED');

-- Idempotent column add for a database that already created outbox without the lease.
ALTER TABLE evidence_factory.outbox
  ADD COLUMN IF NOT EXISTS dispatch_expires_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS evidence_factory_outbox_dispatching_idx
  ON evidence_factory.outbox (dispatch_expires_at)
  WHERE status = 'DISPATCHING';

-- Append-only evidence-state history (one row per accepted transition).
CREATE TABLE IF NOT EXISTS evidence_factory.evidence_state_history (
  history_id       BIGSERIAL   PRIMARY KEY,
  tenant_id        TEXT        NOT NULL,
  job_id           TEXT        NOT NULL,
  from_state       TEXT,
  to_state         TEXT        NOT NULL,
  lease_generation BIGINT      NOT NULL,
  actor            TEXT        NOT NULL,
  recorded_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Submit (idempotent per tenant). Returns the existing job on duplicate key.
-- p_inserted tells the caller whether this call created the row.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION evidence_factory.submit_job(
  p_tenant_id TEXT, p_idempotency_key TEXT, p_job_id TEXT, p_job_type TEXT,
  p_payload JSONB DEFAULT '{}'::jsonb
) RETURNS TABLE (job_id TEXT, inserted BOOLEAN, status TEXT, evidence_state TEXT)
LANGUAGE plpgsql AS $$
DECLARE
  v_inserted BOOLEAN := FALSE;
  v_job evidence_factory.jobs%ROWTYPE;
BEGIN
  INSERT INTO evidence_factory.jobs (job_id, tenant_id, idempotency_key, job_type, payload_json)
  VALUES (p_job_id, p_tenant_id, p_idempotency_key, p_job_type, COALESCE(p_payload, '{}'::jsonb))
  ON CONFLICT ON CONSTRAINT evidence_factory_jobs_idem_uq DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  SELECT * INTO v_job FROM evidence_factory.jobs j
   WHERE j.tenant_id = p_tenant_id AND j.idempotency_key = p_idempotency_key;
  IF v_inserted THEN
    INSERT INTO evidence_factory.evidence_state_history
      (tenant_id, job_id, from_state, to_state, lease_generation, actor)
    VALUES (p_tenant_id, v_job.job_id, NULL, 'PUBLISHED', 0, 'submit');
    INSERT INTO evidence_factory.outbox
      (tenant_id, idempotency_key, aggregate_type, aggregate_id, event_type, payload_json)
    VALUES (p_tenant_id, 'job:' || v_job.job_id || ':submitted', 'evidence_job', v_job.job_id,
            'evidence_job.submitted', jsonb_build_object('evidence_state', 'PUBLISHED'))
    ON CONFLICT ON CONSTRAINT evidence_factory_outbox_idem_uq DO NOTHING;
  END IF;
  RETURN QUERY SELECT v_job.job_id, v_inserted, v_job.status, v_job.evidence_state;
END;
$$;

-- ---------------------------------------------------------------------------
-- Claim: queued job, or RUNNING job whose lease expired. Bumps the fence.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION evidence_factory.claim_job(
  p_tenant_id TEXT, p_job_id TEXT, p_worker TEXT, p_lease_seconds INTEGER
) RETURNS TABLE (claimed BOOLEAN, lease_generation BIGINT, lease_expires_at TIMESTAMPTZ)
LANGUAGE plpgsql AS $$
BEGIN
  RETURN QUERY
  UPDATE evidence_factory.jobs j
     SET status = 'RUNNING',
         lease_generation = j.lease_generation + 1,
         lease_owner = p_worker,
         lease_expires_at = NOW() + make_interval(secs => p_lease_seconds),
         attempt_count = j.attempt_count + 1,
         updated_at = NOW()
   WHERE j.tenant_id = p_tenant_id
     AND j.job_id = p_job_id
     AND (j.status = 'QUEUED'
          OR (j.status = 'RUNNING' AND j.lease_expires_at <= NOW()))
  RETURNING TRUE, j.lease_generation, j.lease_expires_at;
END;
$$;

-- Heartbeat: only the current owner at the expected generation, unexpired lease.
CREATE OR REPLACE FUNCTION evidence_factory.heartbeat_job(
  p_tenant_id TEXT, p_job_id TEXT, p_worker TEXT, p_expected_generation BIGINT,
  p_lease_seconds INTEGER
) RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE n INTEGER;
BEGIN
  UPDATE evidence_factory.jobs j
     SET lease_expires_at = NOW() + make_interval(secs => p_lease_seconds),
         updated_at = NOW()
   WHERE j.tenant_id = p_tenant_id AND j.job_id = p_job_id
     AND j.status = 'RUNNING'
     AND j.lease_owner = p_worker
     AND j.lease_generation = p_expected_generation
     AND j.lease_expires_at > NOW();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;

-- Complete: fenced UPDATE + outbox insert in ONE statement (atomic; a stale
-- worker updates 0 rows and therefore inserts no outbox row).
CREATE OR REPLACE FUNCTION evidence_factory.complete_job(
  p_tenant_id TEXT, p_job_id TEXT, p_worker TEXT, p_expected_generation BIGINT,
  p_result JSONB DEFAULT '{}'::jsonb
) RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE n INTEGER;
BEGIN
  WITH done AS (
    UPDATE evidence_factory.jobs j
       SET status = 'COMPLETED',
           result_json = COALESCE(p_result, '{}'::jsonb),
           completed_at = NOW(),
           lease_owner = NULL,
           lease_expires_at = NULL,
           updated_at = NOW()
     WHERE j.tenant_id = p_tenant_id AND j.job_id = p_job_id
       AND j.status = 'RUNNING'
       AND j.lease_owner = p_worker
       AND j.lease_generation = p_expected_generation
       AND j.lease_expires_at > NOW()
    RETURNING j.tenant_id, j.job_id, j.lease_generation
  ), ob AS (
    INSERT INTO evidence_factory.outbox
      (tenant_id, idempotency_key, aggregate_type, aggregate_id, event_type, payload_json)
    SELECT tenant_id,
           'job:' || job_id || ':gen:' || lease_generation || ':completed',
           'evidence_job', job_id, 'evidence_job.completed',
           jsonb_build_object('lease_generation', lease_generation, 'result', COALESCE(p_result, '{}'::jsonb))
      FROM done
    ON CONFLICT ON CONSTRAINT evidence_factory_outbox_idem_uq DO NOTHING
    RETURNING outbox_id
  )
  SELECT count(*) INTO n FROM done;
  RETURN n;
END;
$$;

-- Dead-letter: fenced the same way; writes the DLQ event to the outbox atomically.
CREATE OR REPLACE FUNCTION evidence_factory.dead_letter_job(
  p_tenant_id TEXT, p_job_id TEXT, p_worker TEXT, p_expected_generation BIGINT,
  p_error TEXT
) RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE n INTEGER;
BEGIN
  WITH dead AS (
    UPDATE evidence_factory.jobs j
       SET status = 'DEAD_LETTER',
           last_error = p_error,
           completed_at = NOW(),
           lease_owner = NULL,
           lease_expires_at = NULL,
           updated_at = NOW()
     WHERE j.tenant_id = p_tenant_id AND j.job_id = p_job_id
       AND j.status = 'RUNNING'
       AND j.lease_owner = p_worker
       AND j.lease_generation = p_expected_generation
       AND j.lease_expires_at > NOW()
    RETURNING j.tenant_id, j.job_id, j.lease_generation
  ), ob AS (
    INSERT INTO evidence_factory.outbox
      (tenant_id, idempotency_key, aggregate_type, aggregate_id, event_type, payload_json)
    SELECT tenant_id,
           'job:' || job_id || ':gen:' || lease_generation || ':dead_letter',
           'evidence_job', job_id, 'evidence_job.dead_letter',
           jsonb_build_object('lease_generation', lease_generation, 'error', p_error)
      FROM dead
    ON CONFLICT ON CONSTRAINT evidence_factory_outbox_idem_uq DO NOTHING
    RETURNING outbox_id
  )
  SELECT count(*) INTO n FROM dead;
  RETURN n;
END;
$$;

-- Evidence-state advance. Forward-only along explicit edges; requires the
-- caller's expected generation to equal the job's current generation, so a
-- stale worker cannot advance evidence. Each state stamps its own timestamp.
CREATE OR REPLACE FUNCTION evidence_factory.advance_evidence_state(
  p_tenant_id TEXT, p_job_id TEXT, p_expected_generation BIGINT,
  p_from TEXT, p_to TEXT, p_actor TEXT
) RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE n INTEGER;
BEGIN
  IF NOT (
       (p_from = 'PUBLISHED' AND p_to = 'RUNNING')
    OR (p_from = 'RUNNING' AND p_to = 'EVALUATED')
    OR (p_from = 'EVALUATED' AND p_to = 'EXECUTION_AUTHORIZED')
    OR (p_from = 'EXECUTION_AUTHORIZED' AND p_to = 'VERIFIED')
  ) THEN
    RAISE EXCEPTION 'EVIDENCE_TRANSITION_INVALID: % -> %', p_from, p_to USING ERRCODE = 'P0001';
  END IF;

  WITH adv AS (
    UPDATE evidence_factory.jobs j
       SET evidence_state = p_to,
           running_at = CASE WHEN p_to = 'RUNNING' THEN NOW() ELSE j.running_at END,
           evaluated_at = CASE WHEN p_to = 'EVALUATED' THEN NOW() ELSE j.evaluated_at END,
           execution_authorized_at = CASE WHEN p_to = 'EXECUTION_AUTHORIZED' THEN NOW() ELSE j.execution_authorized_at END,
           verified_at = CASE WHEN p_to = 'VERIFIED' THEN NOW() ELSE j.verified_at END,
           updated_at = NOW()
     WHERE j.tenant_id = p_tenant_id AND j.job_id = p_job_id
       AND j.evidence_state = p_from
       AND j.lease_generation = p_expected_generation
    RETURNING j.tenant_id, j.job_id, j.lease_generation
  ), hist AS (
    INSERT INTO evidence_factory.evidence_state_history
      (tenant_id, job_id, from_state, to_state, lease_generation, actor)
    SELECT tenant_id, job_id, p_from, p_to, lease_generation, p_actor FROM adv
    RETURNING history_id
  ), ob AS (
    INSERT INTO evidence_factory.outbox
      (tenant_id, idempotency_key, aggregate_type, aggregate_id, event_type, payload_json)
    SELECT tenant_id, 'job:' || job_id || ':evidence:' || p_to,
           'evidence_job', job_id, 'evidence_job.evidence_state',
           jsonb_build_object('from', p_from, 'to', p_to, 'lease_generation', lease_generation)
      FROM adv
    ON CONFLICT ON CONSTRAINT evidence_factory_outbox_idem_uq DO NOTHING
    RETURNING outbox_id
  )
  SELECT count(*) INTO n FROM adv;
  RETURN n;
END;
$$;

-- Outbox dispatch claim (SKIP LOCKED), and fenced dispatch completion.
-- Dispatch lease length is fixed at 60 seconds so the function signature stays
-- claim_outbox(TEXT, INTEGER) and 0150_down.sql continues to drop it.
CREATE OR REPLACE FUNCTION evidence_factory.claim_outbox(
  p_dispatcher TEXT, p_limit INTEGER
) RETURNS SETOF evidence_factory.outbox LANGUAGE sql AS $$
  UPDATE evidence_factory.outbox o
     SET status = 'DISPATCHING',
         dispatch_owner = p_dispatcher,
         attempt_count = o.attempt_count + 1,
         dispatch_expires_at = NOW() + INTERVAL '60 seconds'
   WHERE o.outbox_id IN (
     SELECT outbox_id FROM evidence_factory.outbox
      WHERE (
              status IN ('PENDING', 'FAILED') AND available_at <= NOW()
            )
         OR (
              status = 'DISPATCHING'
              AND (dispatch_expires_at IS NULL OR dispatch_expires_at <= NOW())
            )
      ORDER BY available_at, outbox_id
      LIMIT p_limit
      FOR UPDATE SKIP LOCKED)
  RETURNING o.*;
$$;

CREATE OR REPLACE FUNCTION evidence_factory.mark_outbox_dispatched(
  p_outbox_id BIGINT, p_dispatcher TEXT
) RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE n INTEGER;
BEGIN
  UPDATE evidence_factory.outbox
     SET status = 'DISPATCHED', dispatched_at = NOW(), dispatch_expires_at = NULL
   WHERE outbox_id = p_outbox_id AND status = 'DISPATCHING' AND dispatch_owner = p_dispatcher;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
