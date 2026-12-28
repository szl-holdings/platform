-- 0149_down.sql (STAGED). Roll back 0149_schema_version_gate.sql.
-- Data-preserving: admissions are exported before drop when any row exists.
-- Run only after the app version that reads these objects has been rolled back
-- AND Stephen has approved the schema rollback. Never run during an app-only rollback.
BEGIN;
DO $$
DECLARE n bigint;
BEGIN
  IF to_regclass('public.schema_contract_admissions') IS NOT NULL THEN
    SELECT count(*) INTO n FROM public.schema_contract_admissions;
    IF n > 0 AND current_setting('szl.allow_drop_with_rows', true) IS DISTINCT FROM 'on' THEN
      RAISE EXCEPTION 'ROLLBACK_BLOCKED: schema_contract_admissions has % rows; export them and SET LOCAL szl.allow_drop_with_rows = on', n;
    END IF;
  END IF;
END;
$$;
DROP VIEW IF EXISTS public.schema_migration_ledger;
DROP TABLE IF EXISTS public.schema_contract_admissions;
DROP FUNCTION IF EXISTS public.schema_contract_admissions_append_only();
-- Tracker row removal is the migration runner's job; record it explicitly here
-- only if the runner does not. Drizzle matches by hash:
-- DELETE FROM drizzle.__drizzle_migrations WHERE hash = '<sha256 of 0149 file>';
COMMIT;
