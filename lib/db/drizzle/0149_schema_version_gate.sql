-- 0149_schema_version_gate.sql  (STAGED, not applied anywhere live)
-- Target: szl-holdings/platform  lib/db/drizzle/  (Drizzle journal stream).
-- Numbering: main@84f0170 ends at 0146. Open PR #1195 (head 3db4356d) and its
-- base line #1182 already carry 0147_durable_job_lease_fence and
-- 0148_job_outbox_publish_claim, so the next free number is 0149.
--
-- Purpose: give the service boot/deploy gate a DB-side, append-only record of
-- which schema contract a database was admitted under, plus a read-only view
-- over BOTH existing trackers:
--   drizzle.__drizzle_migrations  (hash = sha256 of file, created_at = journal "when")
--   public.__manual_migrations    (filename + sha256 checksum)
-- Expand-only: creates new objects, alters nothing that exists.

CREATE TABLE IF NOT EXISTS public.schema_contract_admissions (
  admission_id        BIGSERIAL PRIMARY KEY,
  contract_id         TEXT        NOT NULL,
  contract_sha256     TEXT        NOT NULL CHECK (contract_sha256 ~ '^[0-9a-f]{64}$'),
  drizzle_head_tag    TEXT        NOT NULL,
  manual_file_count   INTEGER     NOT NULL CHECK (manual_file_count >= 0),
  admitted_by         TEXT        NOT NULL,
  admitted_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS schema_contract_admissions_contract_idx
  ON public.schema_contract_admissions (contract_id, admitted_at DESC);

-- Append-only: admissions are evidence. Refuse UPDATE/DELETE/TRUNCATE.
CREATE OR REPLACE FUNCTION public.schema_contract_admissions_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'schema_contract_admissions is append-only (% refused)', TG_OP
    USING ERRCODE = 'P0001';
END;
$$;

DROP TRIGGER IF EXISTS schema_contract_admissions_no_update ON public.schema_contract_admissions;
CREATE TRIGGER schema_contract_admissions_no_update
  BEFORE UPDATE OR DELETE ON public.schema_contract_admissions
  FOR EACH ROW EXECUTE FUNCTION public.schema_contract_admissions_append_only();

DROP TRIGGER IF EXISTS schema_contract_admissions_no_truncate ON public.schema_contract_admissions;
CREATE TRIGGER schema_contract_admissions_no_truncate
  BEFORE TRUNCATE ON public.schema_contract_admissions
  FOR EACH STATEMENT EXECUTE FUNCTION public.schema_contract_admissions_append_only();

-- Read-only unified view of both trackers. Tolerates a missing tracker by
-- being created only when the tracker exists; the boot gate itself checks
-- tracker existence with to_regclass and fails closed.
DO $$
BEGIN
  IF to_regclass('drizzle.__drizzle_migrations') IS NOT NULL
     AND to_regclass('public.__manual_migrations') IS NOT NULL THEN
    EXECUTE $v$
      CREATE OR REPLACE VIEW public.schema_migration_ledger AS
        SELECT 'drizzle'::text AS stream, NULL::text AS filename, hash AS sha256, created_at AS journal_when
          FROM drizzle.__drizzle_migrations
        UNION ALL
        SELECT 'manual'::text, filename, checksum, NULL::bigint
          FROM public.__manual_migrations
    $v$;
  END IF;
END;
$$;
