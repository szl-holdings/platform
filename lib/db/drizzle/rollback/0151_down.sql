-- 0151_down.sql (STAGED). Roll back 0151_evidence_factory_resource_quotas.sql.
BEGIN;
DO $$
DECLARE n bigint := 0;
BEGIN
  IF to_regclass('evidence_factory.quota_reservations') IS NOT NULL THEN
    SELECT count(*) INTO n FROM evidence_factory.quota_reservations;
  END IF;
  IF n > 0 AND current_setting('szl.allow_drop_with_rows', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'ROLLBACK_BLOCKED: quota_reservations holds % rows; export and verify backup first', n;
  END IF;
END;
$$;
ALTER TABLE IF EXISTS evidence_factory.jobs DROP CONSTRAINT IF EXISTS evidence_factory_jobs_quota_res_fk;
-- FIX (Qullqa, staged): clear dangling links so 0151 can be re-applied cleanly.
DO $$
BEGIN
  IF to_regclass('evidence_factory.jobs') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'evidence_factory'
                 AND table_name = 'jobs' AND column_name = 'quota_reservation_id') THEN
    UPDATE evidence_factory.jobs SET quota_reservation_id = NULL WHERE quota_reservation_id IS NOT NULL;
  END IF;
END;
$$;
DROP FUNCTION IF EXISTS evidence_factory.quota_release(TEXT, UUID);
DROP FUNCTION IF EXISTS evidence_factory.quota_commit(TEXT, UUID, BIGINT, BIGINT);
DROP FUNCTION IF EXISTS evidence_factory.quota_reserve(TEXT, TEXT, TEXT, INTEGER, INTEGER, BIGINT, BIGINT);
DROP FUNCTION IF EXISTS evidence_factory.quota_roll_day(TEXT);
DROP TABLE IF EXISTS evidence_factory.quota_reservations;
DROP TABLE IF EXISTS evidence_factory.tenant_quota_usage;
DROP TABLE IF EXISTS evidence_factory.tenant_quotas;
COMMIT;
