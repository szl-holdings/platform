# Data migration rollback plan — P4 PostgreSQL layer (Release Admission & Evidence Factory vNext)

Status: STAGED / LOCAL ONLY. Nothing here has been applied to Neon, staging, or production.
Prepared: 2026-12-26, about 1:01 PM ET.
Target: szl-holdings/platform, Drizzle stream `lib/db/drizzle/`, main `84f017042d24f8c680caf6a85d7f5f1e9c7e1788`.

## 1. Migrations covered

| Migration | Owner | Objects | Down script |
|---|---|---|---|
| `0147_durable_job_lease_fence.sql` | open PR #1195 (head `3db4356d29b9e470ac20c155be4ff4d52fa1f57a`) | `durable_jobs.lease_epoch`, `durable_jobs.lease_expires_at`, `job_runs.lease_epoch`, `job_outbox` | `migrations/rollback/0147_down.sql` (compatibility notes; drops commented out) |
| `0148_job_outbox_publish_claim.sql` | open PR #1195 | `job_outbox.publish_claim`, `publish_claimed_at`, `publish_attempts` | covered by `0147_down.sql` notes (dropping `job_outbox` removes them) |
| `0149_schema_version_gate.sql` | this package | `public.schema_contract_admissions` (append-only), `public.schema_migration_ledger` view, append-only trigger function | `migrations/rollback/0149_down.sql` |
| `0150_evidence_factory_fenced_jobs_outbox.sql` | this package | schema `evidence_factory`; `jobs`, `outbox`, `evidence_state_history`; submit/claim/heartbeat/complete/dead-letter/evidence/outbox functions | `migrations/rollback/0150_down.sql` |
| `0151_evidence_factory_resource_quotas.sql` | this package | `tenant_quotas`, `tenant_quota_usage`, `quota_reservations`; FK from `jobs.quota_reservation_id`; reserve/commit/release functions | `migrations/rollback/0151_down.sql` |

All three staged migrations are expand-only: they create new objects and do not alter, rename, or drop any existing column or table. They do not touch `durable_jobs`, `job_runs`, `dead_letter_queue`, or `job_outbox`.

## 2. Expand-and-contract rules for the P5 bounded canary

1. **Expand first.** Apply 0149, then 0150, then 0151 before any new app version is deployed. Because the changes are additive, the currently deployed app (main `84f0170`, and #1195 workers if #1195 is live) keeps working unchanged against the expanded schema.
2. **Old app stays compatible during canary.** The old app never reads `evidence_factory.*` or `schema_contract_admissions`. Canary instances of the new app run the boot gate (`python/schema_version_gate.py`) and refuse to serve unless the schema matches their contract.
3. **App rollback does not drop schema.** Rolling the application back to the previous version leaves 0149–0151 in place. Schema rollback is a separate, later, explicitly approved step, and only after no running version depends on the new objects.
4. **Contract only after the rollback window closes.** Dropping columns or tables (the contract phase) happens only after the canary is promoted and the rollback window has expired, and only with Stephen's approval.
5. **Boot gate and newer schemas.** The gate fails closed with `SCHEMA_UNKNOWN_AHEAD` if the database has migrations the running service's contract does not list. During a canary where the new schema is ahead of the old app, the old app does not run this gate, so it is unaffected. A service rolled forward must ship a manifest that includes every applied migration.
6. **Forward-only repo policy.** `lib/db/AGENTS.md` states platform migrations are forward-only and there are no rollback migrations. The down scripts here are operator rollback tools for an approved emergency, not part of the normal migration runner.

## 3. Pre-migration backup and verification (before any admitted apply)

1. Take an encrypted logical backup of the target database (`pg_dump -Fc`) plus the paired manifest used by the backup-freshness lane (PR #1178). Record database identity, server version, and time in ET.
2. Record `sha256sum` of the dump, the manifest, and every migration file to be applied. Store them next to the backup manifest.
3. Record tracker state before apply:
   ```sql
   SELECT id, hash, created_at FROM drizzle.__drizzle_migrations ORDER BY id;
   SELECT filename, checksum, applied_at FROM public.__manual_migrations ORDER BY filename;
   ```
4. Restore the dump into a disposable database and confirm row counts of `durable_jobs`, `job_runs`, `dead_letter_queue` (and `job_outbox` if present) match the source. A backup that has not been restore-tested is not a rollback guarantee.
5. Apply on staging first, run `tests/run_p4_tests.py` equivalent checks, then request production admission.

## 4. Data-preserving rollback procedure

Order matters: 0151, then 0150, then 0149. 0150 refuses to run while the 0151 foreign key exists.

1. Stop writers of the new objects (canary instances and dispatchers). Leave the old app running if it does not use them.
2. Export the new tables and hash the export:
   ```bash
   pg_dump "$DB" --data-only -n evidence_factory > rollback_export_evidence_factory.sql
   pg_dump "$DB" --data-only -t public.schema_contract_admissions >> rollback_export_evidence_factory.sql
   sha256sum rollback_export_evidence_factory.sql
   ```
   (`-n` and `-t` together intersect in pg_dump, so the two dumps are separate and concatenated.)
3. Run the down scripts. Each refuses to drop a non-empty table unless the operator sets the flag inside the session after the export is verified:
   ```bash
   psql "$DB" -v ON_ERROR_STOP=1 -c "SET szl.allow_drop_with_rows = on" -f migrations/rollback/0151_down.sql
   psql "$DB" -v ON_ERROR_STOP=1 -c "SET szl.allow_drop_with_rows = on" -f migrations/rollback/0150_down.sql
   psql "$DB" -v ON_ERROR_STOP=1 -c "SET szl.allow_drop_with_rows = on" -f migrations/rollback/0149_down.sql
   ```
   Each script runs in one transaction.
4. Remove the tracker rows for the rolled-back files, matching by hash, only as part of the same approved change:
   ```sql
   DELETE FROM drizzle.__drizzle_migrations WHERE hash IN ('<sha256 0151>', '<sha256 0150>', '<sha256 0149>');
   ```
5. If data must come back, re-apply 0149–0151 and load the export after checking its SHA-256:
   ```bash
   sha256sum -c <<< "<recorded sha>  rollback_export_evidence_factory.sql"
   psql "$DB" -v ON_ERROR_STOP=1 -f rollback_export_evidence_factory.sql
   ```
6. If the rollback is caused by data corruption rather than schema, restore the verified pre-migration backup to a new database/branch and switch over; do not overwrite the damaged database in place.

## 5. Verification queries

```sql
-- New objects gone after full rollback:
SELECT to_regclass('evidence_factory.jobs'), to_regclass('evidence_factory.outbox'),
       to_regclass('evidence_factory.quota_reservations'),
       to_regclass('public.schema_contract_admissions'), to_regclass('public.schema_migration_ledger');

-- #1195 objects and legacy queue untouched:
SELECT column_name FROM information_schema.columns
 WHERE table_name = 'durable_jobs' AND column_name IN ('lease_epoch', 'lease_expires_at');
SELECT to_regclass('public.job_outbox');
SELECT count(*) FROM durable_jobs;

-- After re-apply, boot gate must return SCHEMA_OK:
--   python3 python/schema_version_gate.py --manifest contracts/schema_contract_manifest.json
```

## 6. #1195 (0147/0148) compatibility

- Old code on main ignores `lease_epoch`, `lease_expires_at`, and `job_outbox`. Leaving them in place during an app rollback is safe.
- #1195 workers require `lease_epoch`. Never drop those columns while a #1195 worker runs.
- `job_outbox` can hold unpublished terminal events. Drain or export them before any drop.
- `0147_down.sql` therefore documents the objects and blocks when unpublished outbox rows exist, but leaves the DROP statements commented out. Prefer forward fixes.

## 7. Local proof

On disposable PostgreSQL 17.12, the rollback sequence was exercised: apply up migrations, insert representative rows, confirm the non-empty guard and the order guard, export, roll back 0151 → 0150 → 0149, confirm the schema equals the pre-0149 state and the legacy row plus #1195 columns survive, re-apply, re-apply again (idempotent), restore the export (jobs, reservations, admissions = 1|1|1), and run each down script again on the clean schema. See `logs/local-tests.txt`.

## 8. Approval gates

Stephen's explicit approval is required before: pushing a branch, opening a PR, merging, deploying, applying 0147–0151 or any down script to staging or production Neon, or restoring a backup over a live database.
