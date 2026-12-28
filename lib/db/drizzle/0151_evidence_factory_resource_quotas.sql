-- 0151_evidence_factory_resource_quotas.sql  (STAGED, not applied anywhere live)
-- Target: szl-holdings/platform lib/db/drizzle/, after 0150.
--
-- Existing quota tables (audited on main@84f0170, lib/db/baseline/0000_baseline_from_schema.sql):
--   quota_configs / quota_violations  : org_id INTEGER, feature_key, period soft/hard limits (billing metering)
--   ai_tenant_budgets / ai_usage_records : org_id VARCHAR, USD hourly/daily/monthly budgets
-- Neither models concurrent active jobs, compute-seconds, or artifact bytes with
-- reservation semantics, and neither is tenant-keyed by TEXT tenant_id. They are
-- left untouched. This migration adds reservation-based quotas in schema
-- evidence_factory. Expand-only.

CREATE SCHEMA IF NOT EXISTS evidence_factory;

CREATE TABLE IF NOT EXISTS evidence_factory.tenant_quotas (
  tenant_id                      TEXT        PRIMARY KEY CHECK (length(tenant_id) BETWEEN 1 AND 128),
  max_concurrent_active_jobs     INTEGER     NOT NULL CHECK (max_concurrent_active_jobs >= 0),
  daily_job_budget               INTEGER     NOT NULL CHECK (daily_job_budget >= 0),
  daily_compute_seconds_budget   BIGINT      NOT NULL CHECK (daily_compute_seconds_budget >= 0),
  artifact_byte_quota            BIGINT      NOT NULL CHECK (artifact_byte_quota >= 0),
  created_at                     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at                     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- One locked counter row per tenant. All reserve/commit/release calls take
-- SELECT ... FOR UPDATE on this row, serializing concurrent reservations.
CREATE TABLE IF NOT EXISTS evidence_factory.tenant_quota_usage (
  tenant_id                  TEXT        PRIMARY KEY REFERENCES evidence_factory.tenant_quotas (tenant_id),
  active_jobs                INTEGER     NOT NULL DEFAULT 0 CHECK (active_jobs >= 0),
  budget_day                 DATE        NOT NULL DEFAULT ((NOW() AT TIME ZONE 'UTC')::date),
  jobs_today                 INTEGER     NOT NULL DEFAULT 0 CHECK (jobs_today >= 0),
  compute_seconds_today      BIGINT      NOT NULL DEFAULT 0 CHECK (compute_seconds_today >= 0),
  artifact_bytes_used        BIGINT      NOT NULL DEFAULT 0 CHECK (artifact_bytes_used >= 0),
  updated_at                 TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS evidence_factory.quota_reservations (
  reservation_id     UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          TEXT        NOT NULL REFERENCES evidence_factory.tenant_quotas (tenant_id),
  idempotency_key    TEXT        NOT NULL,
  job_id             TEXT,
  status             TEXT        NOT NULL DEFAULT 'RESERVED'
                     CHECK (status IN ('RESERVED', 'COMMITTED', 'RELEASED')),
  concurrent_jobs    INTEGER     NOT NULL DEFAULT 1 CHECK (concurrent_jobs >= 0),
  jobs               INTEGER     NOT NULL DEFAULT 1 CHECK (jobs >= 0),
  compute_seconds    BIGINT      NOT NULL DEFAULT 0 CHECK (compute_seconds >= 0),
  artifact_bytes     BIGINT      NOT NULL DEFAULT 0 CHECK (artifact_bytes >= 0),
  budget_day         DATE        NOT NULL,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  settled_at         TIMESTAMPTZ,
  CONSTRAINT evidence_factory_quota_res_idem_uq UNIQUE (tenant_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS evidence_factory_quota_res_job_idx
  ON evidence_factory.quota_reservations (tenant_id, job_id);

-- Link jobs to their reservation (column added in 0150 without FK; add FK now).
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'evidence_factory_jobs_quota_res_fk') THEN
    ALTER TABLE evidence_factory.jobs
      ADD CONSTRAINT evidence_factory_jobs_quota_res_fk
      FOREIGN KEY (quota_reservation_id)
      REFERENCES evidence_factory.quota_reservations (reservation_id);
  END IF;
END;
$$;

-- Roll the daily counters when the UTC day changes. Caller holds the row lock.
CREATE OR REPLACE FUNCTION evidence_factory.quota_roll_day(p_tenant_id TEXT)
RETURNS VOID LANGUAGE sql AS $$
  UPDATE evidence_factory.tenant_quota_usage
     SET budget_day = (NOW() AT TIME ZONE 'UTC')::date,
         jobs_today = 0,
         compute_seconds_today = 0
   WHERE tenant_id = p_tenant_id
     AND budget_day <> (NOW() AT TIME ZONE 'UTC')::date;
$$;

-- Reserve. Structured result: ok, code, reservation_id, detail.
-- Codes: OK, IDEMPOTENT_REPLAY, TENANT_NOT_FOUND, QUOTA_EXCEEDED, INVALID_ARGUMENT,
--        IDEMPOTENCY_CONFLICT.
CREATE OR REPLACE FUNCTION evidence_factory.quota_reserve(
  p_tenant_id TEXT, p_idempotency_key TEXT, p_job_id TEXT,
  p_concurrent_jobs INTEGER, p_jobs INTEGER, p_compute_seconds BIGINT, p_artifact_bytes BIGINT
) RETURNS TABLE (ok BOOLEAN, code TEXT, reservation_id UUID, detail TEXT)
LANGUAGE plpgsql AS $$
DECLARE
  q evidence_factory.tenant_quotas%ROWTYPE;
  u evidence_factory.tenant_quota_usage%ROWTYPE;
  r evidence_factory.quota_reservations%ROWTYPE;
  v_id UUID;
BEGIN
  IF p_tenant_id IS NULL OR p_idempotency_key IS NULL
     OR COALESCE(p_concurrent_jobs, -1) < 0 OR COALESCE(p_jobs, -1) < 0
     OR COALESCE(p_compute_seconds, -1) < 0 OR COALESCE(p_artifact_bytes, -1) < 0 THEN
    RETURN QUERY SELECT FALSE, 'INVALID_ARGUMENT', NULL::uuid, 'negative or null reservation amount';
    RETURN;
  END IF;

  SELECT * INTO q FROM evidence_factory.tenant_quotas WHERE tenant_id = p_tenant_id;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'TENANT_NOT_FOUND', NULL::uuid, 'no quota configured for tenant';
    RETURN;
  END IF;

  -- Serialize all quota changes for this tenant.
  SELECT * INTO u FROM evidence_factory.tenant_quota_usage
   WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'TENANT_NOT_FOUND', NULL::uuid, 'no usage row for tenant';
    RETURN;
  END IF;
  PERFORM evidence_factory.quota_roll_day(p_tenant_id);
  SELECT * INTO u FROM evidence_factory.tenant_quota_usage WHERE tenant_id = p_tenant_id;

  SELECT * INTO r FROM evidence_factory.quota_reservations
   WHERE tenant_id = p_tenant_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF r.concurrent_jobs = p_concurrent_jobs AND r.jobs = p_jobs
       AND r.compute_seconds = p_compute_seconds AND r.artifact_bytes = p_artifact_bytes
       AND r.status <> 'RELEASED' THEN
      RETURN QUERY SELECT TRUE, 'IDEMPOTENT_REPLAY', r.reservation_id, 'existing reservation returned';
    ELSE
      RETURN QUERY SELECT FALSE, 'IDEMPOTENCY_CONFLICT', r.reservation_id,
        'idempotency key reused with different amounts or already released';
    END IF;
    RETURN;
  END IF;

  IF u.active_jobs + p_concurrent_jobs > q.max_concurrent_active_jobs THEN
    RETURN QUERY SELECT FALSE, 'QUOTA_EXCEEDED', NULL::uuid,
      format('max_concurrent_active_jobs: active=%s requested=%s limit=%s', u.active_jobs, p_concurrent_jobs, q.max_concurrent_active_jobs);
    RETURN;
  END IF;
  IF u.jobs_today + p_jobs > q.daily_job_budget THEN
    RETURN QUERY SELECT FALSE, 'QUOTA_EXCEEDED', NULL::uuid,
      format('daily_job_budget: used=%s requested=%s limit=%s', u.jobs_today, p_jobs, q.daily_job_budget);
    RETURN;
  END IF;
  IF u.compute_seconds_today + p_compute_seconds > q.daily_compute_seconds_budget THEN
    RETURN QUERY SELECT FALSE, 'QUOTA_EXCEEDED', NULL::uuid,
      format('daily_compute_seconds_budget: used=%s requested=%s limit=%s', u.compute_seconds_today, p_compute_seconds, q.daily_compute_seconds_budget);
    RETURN;
  END IF;
  IF u.artifact_bytes_used + p_artifact_bytes > q.artifact_byte_quota THEN
    RETURN QUERY SELECT FALSE, 'QUOTA_EXCEEDED', NULL::uuid,
      format('artifact_byte_quota: used=%s requested=%s limit=%s', u.artifact_bytes_used, p_artifact_bytes, q.artifact_byte_quota);
    RETURN;
  END IF;

  INSERT INTO evidence_factory.quota_reservations
    (tenant_id, idempotency_key, job_id, concurrent_jobs, jobs, compute_seconds, artifact_bytes, budget_day)
  VALUES (p_tenant_id, p_idempotency_key, p_job_id, p_concurrent_jobs, p_jobs, p_compute_seconds, p_artifact_bytes, u.budget_day)
  RETURNING quota_reservations.reservation_id INTO v_id;

  UPDATE evidence_factory.tenant_quota_usage
     SET active_jobs = active_jobs + p_concurrent_jobs,
         jobs_today = jobs_today + p_jobs,
         compute_seconds_today = compute_seconds_today + p_compute_seconds,
         artifact_bytes_used = artifact_bytes_used + p_artifact_bytes,
         updated_at = NOW()
   WHERE tenant_id = p_tenant_id;

  IF p_job_id IS NOT NULL THEN
    UPDATE evidence_factory.jobs SET quota_reservation_id = v_id, updated_at = NOW()
     WHERE tenant_id = p_tenant_id AND job_id = p_job_id AND quota_reservation_id IS NULL;
  END IF;

  RETURN QUERY SELECT TRUE, 'OK', v_id, 'reserved';
END;
$$;

-- Commit: job finished and kept its artifacts. Frees the concurrency slot but
-- keeps daily job, compute-second and artifact-byte consumption charged.
-- Optional actuals adjust compute seconds / artifact bytes (delta may release).
CREATE OR REPLACE FUNCTION evidence_factory.quota_commit(
  p_tenant_id TEXT, p_reservation_id UUID,
  p_actual_compute_seconds BIGINT DEFAULT NULL, p_actual_artifact_bytes BIGINT DEFAULT NULL
) RETURNS TABLE (ok BOOLEAN, code TEXT, detail TEXT)
LANGUAGE plpgsql AS $$
DECLARE
  r evidence_factory.quota_reservations%ROWTYPE;
  v_comp BIGINT;
  v_bytes BIGINT;
BEGIN
  PERFORM 1 FROM evidence_factory.tenant_quota_usage WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'TENANT_NOT_FOUND', 'no usage row for tenant';
    RETURN;
  END IF;
  SELECT * INTO r FROM evidence_factory.quota_reservations
   WHERE reservation_id = p_reservation_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'RESERVATION_NOT_FOUND', 'reservation does not belong to tenant';
    RETURN;
  END IF;
  IF r.status = 'COMMITTED' THEN
    RETURN QUERY SELECT TRUE, 'IDEMPOTENT_REPLAY', 'already committed';
    RETURN;
  END IF;
  IF r.status = 'RELEASED' THEN
    RETURN QUERY SELECT FALSE, 'RESERVATION_RELEASED', 'released reservation cannot be committed';
    RETURN;
  END IF;
  v_comp := COALESCE(p_actual_compute_seconds, r.compute_seconds);
  v_bytes := COALESCE(p_actual_artifact_bytes, r.artifact_bytes);
  IF v_comp < 0 OR v_bytes < 0 OR v_comp > r.compute_seconds OR v_bytes > r.artifact_bytes THEN
    RETURN QUERY SELECT FALSE, 'INVALID_ARGUMENT', 'actuals must be between 0 and the reserved amount';
    RETURN;
  END IF;

  UPDATE evidence_factory.tenant_quota_usage u
     SET active_jobs = u.active_jobs - r.concurrent_jobs,
         compute_seconds_today = CASE WHEN r.budget_day = u.budget_day
                                      THEN u.compute_seconds_today - (r.compute_seconds - v_comp)
                                      ELSE u.compute_seconds_today END,
         artifact_bytes_used = u.artifact_bytes_used - (r.artifact_bytes - v_bytes),
         updated_at = NOW()
   WHERE u.tenant_id = p_tenant_id;
  UPDATE evidence_factory.quota_reservations
     SET status = 'COMMITTED', compute_seconds = v_comp, artifact_bytes = v_bytes, settled_at = NOW()
   WHERE reservation_id = p_reservation_id;
  RETURN QUERY SELECT TRUE, 'OK', 'committed';
END;
$$;

-- Release: job never ran or failed before producing artifacts. Returns every
-- reserved amount, including the concurrency slot. Daily counters are only
-- returned if the reservation belongs to the current budget day.
CREATE OR REPLACE FUNCTION evidence_factory.quota_release(
  p_tenant_id TEXT, p_reservation_id UUID
) RETURNS TABLE (ok BOOLEAN, code TEXT, detail TEXT)
LANGUAGE plpgsql AS $$
DECLARE r evidence_factory.quota_reservations%ROWTYPE;
BEGIN
  PERFORM 1 FROM evidence_factory.tenant_quota_usage WHERE tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'TENANT_NOT_FOUND', 'no usage row for tenant';
    RETURN;
  END IF;
  SELECT * INTO r FROM evidence_factory.quota_reservations
   WHERE reservation_id = p_reservation_id AND tenant_id = p_tenant_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT FALSE, 'RESERVATION_NOT_FOUND', 'reservation does not belong to tenant';
    RETURN;
  END IF;
  IF r.status = 'RELEASED' THEN
    RETURN QUERY SELECT TRUE, 'IDEMPOTENT_REPLAY', 'already released';
    RETURN;
  END IF;
  IF r.status = 'COMMITTED' THEN
    -- FIX (Qullqa, staged): a committed reservation already settled its consumption;
    -- releasing it would refund charged jobs/compute/artifact bytes (quota bypass).
    RETURN QUERY SELECT FALSE, 'RESERVATION_COMMITTED', 'committed reservation cannot be released';
    RETURN;
  END IF;

  UPDATE evidence_factory.tenant_quota_usage u
     SET active_jobs = CASE WHEN r.status = 'RESERVED' THEN u.active_jobs - r.concurrent_jobs ELSE u.active_jobs END,
         jobs_today = CASE WHEN r.budget_day = u.budget_day THEN u.jobs_today - r.jobs ELSE u.jobs_today END,
         compute_seconds_today = CASE WHEN r.budget_day = u.budget_day
                                      THEN u.compute_seconds_today - r.compute_seconds ELSE u.compute_seconds_today END,
         artifact_bytes_used = u.artifact_bytes_used - r.artifact_bytes,
         updated_at = NOW()
   WHERE u.tenant_id = p_tenant_id;
  UPDATE evidence_factory.quota_reservations
     SET status = 'RELEASED', settled_at = NOW()
   WHERE reservation_id = p_reservation_id;
  RETURN QUERY SELECT TRUE, 'OK', 'released';
END;
$$;
