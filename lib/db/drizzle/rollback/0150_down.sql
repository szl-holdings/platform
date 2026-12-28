-- 0150_down.sql (STAGED). Roll back 0150_evidence_factory_fenced_jobs_outbox.sql.
-- Refuses to drop non-empty job/outbox tables unless the operator has exported
-- them and set szl.allow_drop_with_rows = on inside the transaction.
-- If 0151 is still applied, run 0151_down.sql first (FK from jobs to quota_reservations).
BEGIN;
DO $$
DECLARE n bigint := 0;
BEGIN
  IF to_regclass('evidence_factory.jobs') IS NOT NULL THEN
    SELECT count(*) INTO n FROM evidence_factory.jobs;
  END IF;
  IF to_regclass('evidence_factory.outbox') IS NOT NULL THEN
    SELECT n + count(*) INTO n FROM evidence_factory.outbox;
  END IF;
  IF n > 0 AND current_setting('szl.allow_drop_with_rows', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'ROLLBACK_BLOCKED: evidence_factory jobs/outbox hold % rows; export and verify backup first', n;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'evidence_factory_jobs_quota_res_fk') THEN
    RAISE EXCEPTION 'ROLLBACK_ORDER: run 0151_down.sql before 0150_down.sql';
  END IF;
END;
$$;
DROP FUNCTION IF EXISTS evidence_factory.mark_outbox_dispatched(BIGINT, TEXT);
DROP FUNCTION IF EXISTS evidence_factory.claim_outbox(TEXT, INTEGER);
DROP FUNCTION IF EXISTS evidence_factory.advance_evidence_state(TEXT, TEXT, BIGINT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS evidence_factory.dead_letter_job(TEXT, TEXT, TEXT, BIGINT, TEXT);
DROP FUNCTION IF EXISTS evidence_factory.complete_job(TEXT, TEXT, TEXT, BIGINT, JSONB);
DROP FUNCTION IF EXISTS evidence_factory.heartbeat_job(TEXT, TEXT, TEXT, BIGINT, INTEGER);
DROP FUNCTION IF EXISTS evidence_factory.claim_job(TEXT, TEXT, TEXT, INTEGER);
DROP FUNCTION IF EXISTS evidence_factory.submit_job(TEXT, TEXT, TEXT, TEXT, JSONB);
DROP TABLE IF EXISTS evidence_factory.evidence_state_history;
DROP TABLE IF EXISTS evidence_factory.outbox;
DROP TABLE IF EXISTS evidence_factory.jobs;
-- Does not touch public.durable_jobs, public.job_runs, public.dead_letter_queue,
-- or public.job_outbox (PR #1195 objects).
COMMIT;
