-- #1182, 0146 -> 0148. Run in a fresh psql -X session with -v phase=before or after.
-- This snapshot cannot prevent a stopped worker from restarting.
\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL search_path = pg_catalog;
SET LOCAL row_security = off;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';
SELECT set_config('szl.queue_phase', :'phase', true) AS selected_phase \gset
DO $check$
DECLARE
  phase text := current_setting('szl.queue_phase');
  expected bigint;
BEGIN
  IF phase NOT IN ('before', 'after') OR pg_is_in_recovery() THEN
    RAISE EXCEPTION 'HOLD: specify before or after on the target primary';
  END IF;
  IF EXISTS (SELECT FROM public.durable_jobs WHERE status = 'running') OR
     EXISTS (SELECT FROM public.job_runs WHERE status = 'running') THEN
    RAISE EXCEPTION 'HOLD: running job or attempt, including orphan or legacy work';
  END IF;

  -- Match the reviewed journal tail and the exact UTF-8 SQL files, not only row count.
  expected := CASE phase WHEN 'before' THEN 1780473600000 ELSE 1780646400000 END;
  IF (SELECT max(created_at) FROM drizzle.__drizzle_migrations) IS DISTINCT FROM expected
     OR EXISTS (
       SELECT FROM (VALUES
         (1780473600000, '97acae518da92f7aa6386571b019f3c36c756de010bcdbc108e36a18245be0ec'),
         (1780560000000, '4614ccc2552876b0b459db9d877eb968ae7d1df4ae985b27f711ddf992bc1c18'),
         (1780646400000, '3819d8efec3eee5292fad89942ddff6988f54aa23004a96089a56d7f7650578b')
       ) v(stamp, digest)
       LEFT JOIN drizzle.__drizzle_migrations m ON m.created_at = v.stamp
       WHERE v.stamp <= expected
       GROUP BY v.stamp, v.digest
       HAVING count(m.created_at) <> 1 OR min(m.hash) IS DISTINCT FROM v.digest
     ) THEN
    RAISE EXCEPTION 'HOLD: unresolved Drizzle tracker, digest mismatch or unexpected journal tail';
  END IF;

  IF phase = 'before' THEN
    IF to_regclass('public.job_outbox') IS NOT NULL OR EXISTS (
      SELECT FROM pg_attribute WHERE NOT attisdropped
      AND attrelid IN ('public.durable_jobs'::regclass, 'public.job_runs'::regclass)
      AND attname IN ('lease_epoch','lease_expires_at')
    ) THEN
      RAISE EXCEPTION 'HOLD: partial or untracked lease migration';
    END IF;
  ELSE
    PERFORM lease_epoch FROM public.job_runs LIMIT 0;
    PERFORM id, job_id, lease_epoch, event_type, payload, created_at, published_at,
            publish_claim, publish_claimed_at, publish_attempts FROM public.job_outbox LIMIT 0;
    IF EXISTS (SELECT FROM public.durable_jobs WHERE lease_epoch IS NULL
               OR lease_epoch < 0 OR lease_expires_at IS NOT NULL)
      OR EXISTS (SELECT FROM public.job_outbox
                 WHERE publish_claim IS NOT NULL OR publish_claimed_at IS NOT NULL) THEN
      RAISE EXCEPTION 'HOLD: invalid lease or outstanding publisher claim';
    END IF;
    IF NOT EXISTS (
      SELECT FROM pg_constraint c
      WHERE c.conrelid = 'public.job_outbox'::regclass AND c.contype = 'u'
        AND NOT c.condeferrable AND c.convalidated
        AND pg_get_constraintdef(c.oid) = 'UNIQUE (job_id, lease_epoch, event_type)'
    ) THEN
      RAISE EXCEPTION 'HOLD: missing terminal event uniqueness';
    END IF;
  END IF;
END;
$check$;
SELECT current_database() AS database_name, transaction_timestamp() AS observed_at,
       current_setting('szl.queue_phase') AS checked_phase, 'PASS' AS snapshot;
ROLLBACK;
