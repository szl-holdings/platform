-- Forward-only archive checkpoint schema for already-provisioned ledgers.
-- The migration owner records independently hashed archive bundles here before
-- raising the runtime's fixed ledger budgets. Runtime roles remain read-only
-- for this manifest and cannot delete ledger evidence.

CREATE TABLE IF NOT EXISTS aef_evidence_ledger_archive (
  archive_id            TEXT PRIMARY KEY,
  tenant_id             TEXT NOT NULL,
  first_ledger_sequence BIGINT NOT NULL,
  last_ledger_sequence  BIGINT NOT NULL,
  first_entry_sha256    TEXT NOT NULL CHECK (first_entry_sha256 ~ '^[0-9a-f]{64}$'),
  last_entry_sha256     TEXT NOT NULL CHECK (last_entry_sha256 ~ '^[0-9a-f]{64}$'),
  archive_sha256        TEXT NOT NULL CHECK (archive_sha256 ~ '^[0-9a-f]{64}$'),
  archived_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  retention_until        TIMESTAMPTZ NOT NULL,
  CHECK (first_ledger_sequence <= last_ledger_sequence),
  UNIQUE (tenant_id, first_ledger_sequence, last_ledger_sequence)
);

CREATE INDEX IF NOT EXISTS aef_evidence_ledger_archive_retention_idx
  ON aef_evidence_ledger_archive (retention_until, tenant_id);

REVOKE UPDATE, DELETE, TRUNCATE ON aef_evidence_ledger_archive FROM PUBLIC;

DO $$
DECLARE
  runtime_role TEXT := NULLIF(current_setting('aef.evidence_runtime_role', true), '');
BEGIN
  IF runtime_role IS NULL THEN
    runtime_role := current_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = runtime_role) THEN
    EXECUTE format('GRANT SELECT ON aef_evidence_ledger_archive TO %I', runtime_role);
  END IF;
END
$$;
