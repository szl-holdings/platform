#!/usr/bin/env bash
# A private local cluster. Never read application database connection settings.
set -euo pipefail
if (( EUID == 0 )); then echo 'Use a non-root test user.' >&2; exit 2; fi
cd "$(dirname "$0")/../.."
bin=$(pg_config --bindir)
tmp=$(mktemp -d /tmp/szl-cutover.XXXXXXXX)
cleanup() {
  if [[ -e "$tmp/data/postmaster.pid" ]]; then
    "$bin/pg_ctl" -D "$tmp/data" -m fast -w stop >/dev/null || return 1
  fi
  case "$tmp" in /tmp/szl-cutover.????????) rm -r -- "$tmp";; esac
}
trap cleanup EXIT
env -i PATH="$PATH" LC_ALL=C "$bin/initdb" -D "$tmp/data" -U fixture --auth-local=trust --auth-host=reject >/dev/null
env -i PATH="$PATH" LC_ALL=C "$bin/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -w \
  -o "-c listen_addresses='' -c unix_socket_directories=$tmp -p 5432" start >/dev/null
db() { env -i PATH="$PATH" "$bin/psql" -X -w -q -A -t -h "$tmp" -p 5432 -d postgres -U fixture -v ON_ERROR_STOP=1 "$@"; }
check() {
  local phase=$1 expected=$2 label=$3 reason=${4:-} rc=0
  db -v VERBOSITY=verbose -v phase="$phase" -f scripts/ops/durable-queue-cutover.sql >"$tmp/log" 2>&1 || rc=$?
  if [[ $expected == PASS && $rc == 0 ]] &&
     grep -Eq "^postgres[|][^|]+[|]${phase}[|]PASS$" "$tmp/log"; then
    echo "$label -> PASS"
  elif [[ $expected == HOLD && $rc == 3 && -n $reason ]] &&
       grep -Fq " $reason" "$tmp/log"; then
    echo "$label -> HOLD ($reason)"
  else
    echo "$label: expected $expected $reason, psql exited $rc" >&2
    cat "$tmp/log" >&2
    exit 1
  fi
}
track() {
  local digest
  digest=$(sha256sum "$1" | cut -d ' ' -f 1)
  db -c "INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ('$digest',$2)"
}
db -f lib/db/drizzle/0027_durable_job_queue.sql
check before HOLD missing-tracker '42P01: relation "drizzle.__drizzle_migrations" does not exist'
db -c 'CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations(hash text, created_at bigint)'
track lib/db/drizzle/0146_zero_trust_auth_hardening.sql 1780473600000
check bad HOLD invalid-phase 'P0001: HOLD: specify before or after on the target primary'
check before PASS drained
check after HOLD premature-start 'P0001: HOLD: unresolved Drizzle tracker'
db -c "INSERT INTO durable_jobs(job_id,type,status,last_heartbeat_at) VALUES ('j','test','running',NOW())"
check before HOLD fresh-legacy-handler 'P0001: HOLD: running job or attempt'
db -c "UPDATE durable_jobs SET status='completed' WHERE job_id='j'; INSERT INTO job_runs(job_id) VALUES ('orphan')"
check before HOLD orphan-attempt 'P0001: HOLD: running job or attempt'
db -c "UPDATE job_runs SET status='failed' WHERE job_id='orphan'"
db -f lib/db/drizzle/0147_durable_job_lease_fence.sql
check before HOLD untracked-schema 'P0001: HOLD: partial or untracked lease migration'
track lib/db/drizzle/0147_durable_job_lease_fence.sql 1780560000000
check after HOLD partial-journal 'P0001: HOLD: unresolved Drizzle tracker'
track lib/db/drizzle/0148_job_outbox_publish_claim.sql 1780646400000
check after HOLD missing-publish-columns '42703: column "publish_claim" does not exist'
db -f lib/db/drizzle/0148_job_outbox_publish_claim.sql
check after PASS ready-for-canary
db -c "UPDATE durable_jobs SET status='running' WHERE job_id='j'"
check after HOLD legacy-null-lease 'P0001: HOLD: running job or attempt'
db -c "UPDATE durable_jobs SET status='completed' WHERE job_id='j'; INSERT INTO job_outbox(job_id,lease_epoch,event_type,publish_claim) VALUES ('j',1,'completed','active')"
check after HOLD publisher-claim 'P0001: HOLD: invalid lease or outstanding publisher claim'
db -c "UPDATE job_outbox SET publish_claim=NULL, publish_claimed_at=NOW() WHERE job_id='j'"
check after HOLD claim-time-only 'P0001: HOLD: invalid lease or outstanding publisher claim'
db -c "UPDATE job_outbox SET publish_claimed_at=NULL; UPDATE durable_jobs SET lease_expires_at=NOW() WHERE job_id='j'"
check after HOLD leftover-lease 'P0001: HOLD: invalid lease or outstanding publisher claim'
db -c "UPDATE durable_jobs SET lease_expires_at=NULL WHERE job_id='j'"
# A lookalike table with just a non-unique index must not pass.
db -c 'ALTER TABLE job_outbox RENAME TO original_outbox;
       CREATE TABLE job_outbox (LIKE original_outbox);
       CREATE INDEX fixture_event_idx ON job_outbox(job_id,lease_epoch,event_type)'
check after HOLD missing-event-key 'P0001: HOLD: missing terminal event uniqueness'
db -c "ALTER TABLE job_outbox RENAME TO lookalike_outbox;
       ALTER TABLE original_outbox RENAME TO job_outbox;
       UPDATE drizzle.__drizzle_migrations SET hash='bad' WHERE created_at=1780560000000"
check after HOLD digest-drift 'P0001: HOLD: unresolved Drizzle tracker'
