#!/usr/bin/env bash
# Disposable Linux regression only. No external database URL, TCP listener or shared cluster.
set -euo pipefail
umask 077
if ! command -v initdb >/dev/null; then
  bindir=$(pg_config --bindir)
  export PATH="$bindir:$PATH"
fi
cd "$(dirname "$0")/../.."
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS PGPORT PGPASSWORD PGDATABASE PGUSER DATABASE_URL
lab=$(mktemp -d /tmp/aef-ledger.XXXXXXXX)
export PGHOST="$lab" PGUSER=aef_migrator PGDATABASE=postgres PGPORT=5432
echo "Isolated PostgreSQL files retained under $lab"
initdb -D "$lab/data" --username="$PGUSER" --auth-local=trust --auth-host=reject \
  --no-locale --encoding=UTF8 > "$lab/init.log"
start() {
  pg_ctl -D "$lab/data" -l "$lab/pg.log" -o "-k $lab -c listen_addresses='' -c jit=off" -w start
}
stop() { pg_ctl -D "$lab/data" -m fast -w stop; }
start
trap stop EXIT
sql() { psql -X -qAt -v ON_ERROR_STOP=1 "$@"; }
bootstrap() {
  sql -v expected_host="$PGHOST" -v expected_database="$PGDATABASE" \
    -v expected_owner="$PGUSER" -v runtime_role=aef_writer "$@" \
    -f packages/db-migrations/aef-ledger.psql
}
reject() {
  if bootstrap "$@" > "$lab/reject.log" 2>&1; then
    echo "Unexpected bootstrap success" >&2
    exit 1
  fi
  grep -Eq 'AEF target or runtime role mismatch|AEF runtime requires' "$lab/reject.log"
}
sql -c 'CREATE ROLE aef_writer LOGIN'
reject -v expected_database=other
reject -v expected_host=other
reject -v expected_owner=other
reject -v runtime_role=aef_migrator
reject -v runtime_role=absent
[[ $(sql -c "SELECT to_regclass('public.aef_evidence_ledger') IS NULL") == t ]]
bootstrap
bootstrap
[[ $(sql -c "SELECT has_table_privilege('aef_writer','aef_evidence_ledger','UPDATE,DELETE,TRUNCATE')") == f ]]
[[ $(sql -c "SELECT has_table_privilege('aef_writer','aef_evidence_ledger_archive','INSERT,UPDATE,DELETE,TRUNCATE')") == f ]]

# Exercise the actual TypeScript store and its startup probe across separate processes.
cat > "$lab/check.mjs" <<'JS'
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const src = pathToFileURL(process.cwd() + '/packages/aef-evidence-ledger/src/postgres-store.ts');
const { PostgresLedgerStore } = await import(src);
const { EvidenceEntrySchema } = await import(new URL('./types.ts', src));
const { Pool } = createRequire(src)('pg');
const pool = new Pool({ host: process.env.PGHOST, database: process.env.PGDATABASE, user: 'aef_writer' });
const store = new PostgresLedgerStore('', pool);
const entry = (i) => EvidenceEntrySchema.parse({
  entryId: 'id-' + i, requestId: 'request-' + i, tenantId: 'tenant-' + (i % 2),
  chunkId: 'chunk', sourceId: 'source', finalScore: 1, policyAllow: i % 2 === 0,
  requestedAt: '2026-01-01T00:00:00.000Z',
  approvalDecision: { approvalRequestId: 'approval-' + i, verdict: 'reviewed', decidedAt: '2026-01-01' },
});
async function verify() {
  if (process.argv[2] === 'reject-drift') {
    // Exercise a retry independently of startup. A new row preceding the
    // corrupt duplicate in this transaction must be rolled back as well.
    await assert.rejects(store.appendBatchAsync([entry(13), entry(0)]), /replay does not match/);
    await assert.rejects(store.probe(), /digest chain verification failed/);
    assert.equal(store.count(), 0);
    console.log('Rejected drift on replay and restore, cache still empty');
    return;
  }
  await store.probe();
  if (process.argv[2] === 'append') {
    await Promise.all(Array.from({ length: 12 }, (_, i) => store.appendAsync(entry(i))));
    await store.appendAsync(entry(0));
    await assert.rejects(store.appendBatchAsync([entry(13), { ...entry(0), finalScore: 0 }]), /collision/);
    await store.probe();
  }
  assert.equal(store.count(), 12);
  assert.equal(store.query({ tenantId: 'tenant-1', policyAllow: false }).length, 6);
  console.log(process.argv[2], 'verified 12 synthetic rows under the runtime role');
}
try {
  await verify();
} finally {
  await store.close();
}
JS
node --import tsx "$lab/check.mjs" append
stop
start
node --import tsx "$lab/check.mjs" restart
[[ $(sql -c "SELECT count(*) FROM aef_evidence_ledger") == 12 ]]
pg_dump -Fc -f "$lab/ledger.dump" postgres
sha256sum "$lab/ledger.dump" > "$lab/ledger.sha256"
sha256sum -c "$lab/ledger.sha256"
createdb restored
pg_restore --exit-on-error --single-transaction -d restored "$lab/ledger.dump"
PGDATABASE=restored node --import tsx "$lab/check.mjs" restore
# Fork the same restored database for each independent negative control.
reject_drift() {
  local db=$1 assignment=$2
  createdb -T restored "$db"
  PGDATABASE="$db" sql -c "UPDATE aef_evidence_ledger SET $assignment WHERE entry_id = 'id-0'"
  PGDATABASE="$db" node --import tsx "$lab/check.mjs" reject-drift
  [[ $(PGDATABASE="$db" sql -c 'SELECT count(*) FROM aef_evidence_ledger') == 12 ]]
  echo "Verified rollback for $db"
}
reject_drift tenant_drift "tenant_id = 'other'"
reject_drift request_drift "request_id = 'other'"
reject_drift extra_field "entry_json = jsonb_set(entry_json, '{unexpected}', 'true')"
reject_drift nested_field "entry_json = jsonb_set(entry_json, '{approvalDecision,unexpected}', 'true')"
reject_drift missing_default "entry_json = entry_json - 'boostApplied'"
# A deliberately corrupted restored copy must fail the actual chain verifier.
PGDATABASE=restored sql -c "UPDATE aef_evidence_ledger SET previous_sha256 = repeat('0', 64) WHERE ledger_sequence = 2"
if PGDATABASE=restored node --import tsx "$lab/check.mjs" check > "$lab/corruption.log" 2>&1; then
  echo "Corrupted restored copy passed verification" >&2
  exit 1
fi
grep -q 'digest chain verification failed at sequence 2' "$lab/corruption.log"

# Simulate the original ledger without the archive and retain a pre-existing row.
createdb legacy
export PGDATABASE=legacy
pg_dump -t public.aef_evidence_ledger postgres | sql
bootstrap
[[ $(sql -c "SELECT count(*) FROM aef_evidence_ledger") == 12 ]]
[[ $(sql -c "SELECT has_table_privilege('aef_writer','aef_evidence_ledger_archive','SELECT')") == t ]]
sql -c 'GRANT UPDATE(archive_sha256) ON aef_evidence_ledger_archive TO aef_writer'
sql -c 'REVOKE INSERT ON aef_evidence_ledger FROM aef_writer'
reject
[[ $(sql -c "SELECT has_table_privilege('aef_writer','aef_evidence_ledger','INSERT')") == f ]]
echo "Fresh, repeat, restart, restore, legacy and rollback checks passed"
