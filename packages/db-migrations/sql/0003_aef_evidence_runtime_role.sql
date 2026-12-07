-- Forward-only privilege alignment for deployments where the migration owner
-- and the API runtime use different database roles.
-- Set aef.evidence_runtime_role in the migration session to the API role.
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

-- The runtime enforces fixed total and per-tenant budgets before appending.
-- This index supports the operator-led archive and retention workflow without
-- granting the runtime role destructive access to the append-only table.
CREATE INDEX IF NOT EXISTS aef_evidence_ledger_tenant_created_at_idx
  ON aef_evidence_ledger (tenant_id, created_at, ledger_sequence);
