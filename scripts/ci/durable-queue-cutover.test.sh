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
  local actual=HOLD
  if db -v phase="$1" -f scripts/ops/durable-queue-cutover.sql >"$tmp/log" 2>&1; then
    grep -q '|PASS$' "$tmp/log" || { cat "$tmp/log"; exit 1; }
    actual=PASS
  fi
  echo "$3 -> $actual"
  if [[ "$actual" != "$2" ]]; then cat "$tmp/log"; exit 1; fi
}
track() {
  local digest
  digest=$(sha256sum "$1" | cut -d ' ' -f 1)
  db -c "INSERT INTO drizzle.__drizzle_migrations(hash,created_at) VALUES ('$digest',$2)"
}
db -f lib/db/drizzle/0027_durable_job_queue.sql
check before HOLD missing-tracker
db -c 'CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations(hash text, created_at bigint)'
track lib/db/drizzle/0146_zero_trust_auth_hardening.sql 1780473600000
check bad HOLD invalid-phase
check before PASS drained
check after HOLD premature-start
db -c "INSERT INTO durable_jobs(job_id,type,status,last_heartbeat_at) VALUES ('j','test','running',NOW())"
check before HOLD fresh-legacy-handler
db -c "UPDATE durable_jobs SET status='completed' WHERE job_id='j'; INSERT INTO job_runs(job_id) VALUES ('orphan')"
check before HOLD orphan-attempt
db -c "UPDATE job_runs SET status='failed' WHERE job_id='orphan'"
db -f lib/db/drizzle/0147_durable_job_lease_fence.sql
check before HOLD untracked-schema
track lib/db/drizzle/0147_durable_job_lease_fence.sql 1780560000000
check after HOLD partial-journal
track lib/db/drizzle/0148_job_outbox_publish_claim.sql 1780646400000
check after HOLD missing-publish-columns
db -f lib/db/drizzle/0148_job_outbox_publish_claim.sql
check after PASS ready-for-canary
db -c "UPDATE durable_jobs SET status='running' WHERE job_id='j'"
check after HOLD legacy-null-lease
db -c "UPDATE durable_jobs SET status='completed' WHERE job_id='j'; INSERT INTO job_outbox(job_id,lease_epoch,event_type,publish_claim) VALUES ('j',1,'completed','active')"
check after HOLD publisher-claim
db -c "UPDATE job_outbox SET publish_claim=NULL WHERE job_id='j'; UPDATE drizzle.__drizzle_migrations SET hash='bad' WHERE created_at=1780560000000"
check after HOLD digest-drift
