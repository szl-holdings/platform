-- 0147_down.sql (STAGED COMPATIBILITY SCRIPT for PR #1195 objects).
-- 0147_durable_job_lease_fence.sql and 0148_job_outbox_publish_claim.sql belong
-- to open PR #1195, not to this P4 package. This script is provided only so a
-- rollback plan can name the exact objects. It is NOT recommended: dropping
-- lease_epoch / lease_expires_at / job_outbox destroys fencing state and
-- unpublished terminal events. Prefer app rollback that leaves these columns.
--
-- Compatibility rules:
--   * Old queue code on main@84f0170 ignores lease_epoch, lease_expires_at and
--     job_outbox, so leaving them in place is safe for the old app.
--   * #1195 workers REQUIRE lease_epoch. Do not drop these objects while any
--     #1195 worker is running.
--   * Unpublished job_outbox rows must be drained or exported before any drop.
BEGIN;
DO $$
DECLARE n bigint := 0;
BEGIN
  IF to_regclass('public.job_outbox') IS NOT NULL THEN
    SELECT count(*) INTO n FROM public.job_outbox WHERE published_at IS NULL;
  END IF;
  IF n > 0 AND current_setting('szl.allow_drop_with_rows', true) IS DISTINCT FROM 'on' THEN
    RAISE EXCEPTION 'ROLLBACK_BLOCKED: job_outbox has % unpublished rows', n;
  END IF;
END;
$$;
-- Intentionally does not drop by default. Uncomment only with explicit approval
-- after export:
-- DROP TABLE IF EXISTS public.job_outbox;
-- ALTER TABLE IF EXISTS public.job_runs DROP COLUMN IF EXISTS lease_epoch;
-- ALTER TABLE IF EXISTS public.durable_jobs DROP COLUMN IF EXISTS lease_expires_at;
-- ALTER TABLE IF EXISTS public.durable_jobs DROP COLUMN IF EXISTS lease_epoch;
COMMIT;
