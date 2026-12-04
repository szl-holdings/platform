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
  END IF;
END
$$;
