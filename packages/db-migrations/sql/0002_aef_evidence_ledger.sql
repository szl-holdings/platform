-- AEF durable, tamper-evident evidence ledger.
--
-- The application serializes append transactions with an advisory lock and
-- records the previous row digest so the chain can be independently audited.
-- Runtime roles should receive INSERT and SELECT only. UPDATE and DELETE are
-- intentionally absent from the runtime contract.

CREATE TABLE IF NOT EXISTS aef_evidence_ledger (
  ledger_sequence BIGINT PRIMARY KEY,
  entry_id        TEXT NOT NULL UNIQUE,
  request_id      TEXT NOT NULL,
  tenant_id       TEXT NOT NULL,
  entry_json      JSONB NOT NULL,
  entry_sha256    TEXT NOT NULL CHECK (entry_sha256 ~ '^[0-9a-f]{64}$'),
  previous_sha256 TEXT CHECK (previous_sha256 IS NULL OR previous_sha256 ~ '^[0-9a-f]{64}$'),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS aef_evidence_ledger_request_idx
  ON aef_evidence_ledger (request_id, ledger_sequence);

CREATE INDEX IF NOT EXISTS aef_evidence_ledger_tenant_idx
  ON aef_evidence_ledger (tenant_id, ledger_sequence);

CREATE INDEX IF NOT EXISTS aef_evidence_ledger_created_at_idx
  ON aef_evidence_ledger (created_at, ledger_sequence);

-- Durable operator-owned archive checkpoints. The runtime never receives
-- destructive access to the ledger or write access to this manifest. An
-- archive bundle must be independently hashed and retained before an operator
-- raises either admission budget.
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

-- Keep destructive mutations out of the default grant surface. The migration
-- owner may still administer the table, while the runtime role is granted only
-- SELECT and INSERT by the deployment-specific privilege step.
REVOKE UPDATE, DELETE, TRUNCATE ON aef_evidence_ledger FROM PUBLIC;

-- The production AEF runtime uses the least-privilege database role. The
-- migration runner may set `aef.evidence_runtime_role` for a dedicated
-- runtime role. When it is absent, grant the role that applies the migration,
-- which keeps the migration aligned with deployments that use the same URL.
DO $$
DECLARE
  runtime_role TEXT := NULLIF(current_setting('aef.evidence_runtime_role', true), '');
BEGIN
  IF runtime_role IS NULL THEN
    runtime_role := current_user;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = runtime_role) THEN
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON aef_evidence_ledger FROM %I', runtime_role);
    EXECUTE format('GRANT SELECT, INSERT ON aef_evidence_ledger TO %I', runtime_role);
    EXECUTE format('GRANT SELECT ON aef_evidence_ledger_archive TO %I', runtime_role);
  END IF;
END
$$;
