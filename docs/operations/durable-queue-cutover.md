# Durable queue cutover for platform #1182

This procedure covers the transition from Drizzle 0146 to 0148 on the public schema. The 0147 migration leaves existing jobs with a null expiry. The new worker treats that as an expired lease even if the old worker just sent a heartbeat. The old worker can still write unfenced results. **Never run the two worker versions together.**

## Before migration

1. Confirm the target primary, release revision, verified restore point and rollback owner. Reconcile the legacy tracker first if the database came from a schema push. See [migration authority](known-gaps.md#2026-10-11-migration-authority-boundary) and [database procedures](../../lib/db/AGENTS.md).
2. Pause producers, scheduled submissions and automatic worker restarts. Stop new claims and drain existing handlers. Verify all old workers and publishers have exited across every deployment. A shutdown timeout alone does not prove that a handler finished.
3. Use a new psql session with protected connection settings pointing at the same primary as the migrator. Run from the repository root with read access to all queue and tracker rows.

```sh
psql -X -w -v phase=before -f scripts/ops/durable-queue-cutover.sql
```

Require exit code zero and a PASS row for the intended database and phase. Any error, running job, orphan attempt, partial schema or unexpected tracker tail means stop. Investigate outstanding effects against worker logs and business records. Never clear statuses, manufacture migration records or run backfill simply to obtain a pass. The read-only snapshot cannot detect an idle worker, prevent its restart, or certify earlier migration history. Maintain the operational freeze throughout.

## Migrate and verify

Run the repository's forward-only migration under the approved change window. The command may include other pending manual migrations. Review them first. The second check requires both lease and publisher columns, the unique terminal-event constraint, no running work or outstanding publisher claims, and the recorded timestamps and exact SQL digests for 0146 through 0148. A later migration tail requires a separate review of this version-specific check.

```sh
pnpm --filter @szl-holdings/db migrate &&
psql -X -w -v phase=after -f scripts/ops/durable-queue-cutover.sql
```

Only after a successful check, start one new worker with its intended idempotent sink. On a segregated canary queue, verify one successful run, one terminal outbox event and its publication acknowledgement. Check the pending backlog and confirm other work remains paused or isolated before restoring normal traffic. If the canary cannot be isolated, rehearse on a disposable clone before activation. Handler effects must tolerate retries across attempts. A sink must deduplicate redelivery of the same event.

If validation or the canary fails, keep producers paused and drain the new workers. Preserve the tracker, run records and outbox for reconciliation. Use a reviewed forward repair or the approved restore procedure. Restarting unfenced binaries with outstanding leases or claims risks duplicate execution.

## Test the check

Run `bash scripts/ci/durable-queue-cutover.test.sh` as a non-root user with PostgreSQL server tools, psql, pg_config and sha256sum installed. The script uses a private socket-only cluster, synthetic tracker rows and the repository's queue migrations. It never reads application database settings. A successful run includes expected rejection cases and exits zero.
