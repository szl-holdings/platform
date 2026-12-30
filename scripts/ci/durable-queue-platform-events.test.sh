#!/usr/bin/env bash
# Disposable cluster only. Never use an application database or application environment.
set -euo pipefail
if (( EUID == 0 )); then echo 'Use a non-root test user.' >&2; exit 2; fi
cd "$(dirname "$0")/../.."
bin=$(pg_config --bindir)
tmp=$(mktemp -d /var/tmp/szl-events.XXXXXXXX)
cleanup() {
  if [[ -e "$tmp/data/postmaster.pid" ]]; then
    "$bin/pg_ctl" -D "$tmp/data" -m fast -w stop >/dev/null || return 1
  fi
  case "$tmp" in /var/tmp/szl-events.????????) rm -r -- "$tmp";; esac
}
trap cleanup EXIT
env -i PATH="$PATH" LC_ALL=C "$bin/initdb" -D "$tmp/data" -U fixture --auth-local=trust --auth-host=reject >/dev/null
env -i PATH="$PATH" LC_ALL=C "$bin/pg_ctl" -D "$tmp/data" -l "$tmp/server.log" -w \
  -o "-c listen_addresses='' -c unix_socket_directories=$tmp -p 5432" start >/dev/null
db() { env -i PATH="$PATH" "$bin/psql" -X -w -q -A -t -h "$tmp" -p 5432 -d postgres -U fixture -v ON_ERROR_STOP=1 "$@"; }
publish() {
  db -v expected_database=postgres -v queue_name=canary -v event_scope=platform_only -v destination=platform_events "$@" \
    -f scripts/ops/durable-queue-platform-events.sql
}
check() {
  if [[ "$2" != "$3" ]]; then echo "FAIL $1 expected $2 got $3" >&2; exit 1; fi
  echo "PASS $1"
}
hold() {
  local label=$1 reason=$2 rc=0
  shift 2
  publish "$@" >"$tmp/log" 2>&1 || rc=$?
  if [[ $rc != 3 ]] || ! grep -Fq "HOLD: $reason" "$tmp/log"; then cat "$tmp/log" >&2; exit 1; fi
  echo "PASS $label"
}
for file in 0027_durable_job_queue 0147_durable_job_lease_fence 0148_job_outbox_publish_claim; do
  db -f "lib/db/drizzle/$file.sql"
done
# Use the actual event schema, including its UUID key and enum types.
sed -n -e '/^CREATE TYPE "public"\."event_action"/p' -e '/^CREATE TYPE "public"\."event_severity"/p' \
  -e '/^CREATE TABLE "platform_events" (/,/^);/p' lib/db/baseline/0000_baseline_from_schema.sql | db
db <<'SQL'
INSERT INTO durable_jobs(job_id, type, queue, payload)
VALUES ('private-fixture', 'test', 'canary', '{"private":"must never escape"}'),
       ('other', 'test', 'other', '{}');
INSERT INTO job_runs(id,job_id,lease_epoch,status,completed_at)
SELECT i, 'private-fixture', i, CASE WHEN i = 3 THEN 'completed' ELSE 'failed' END, now()
FROM generate_series(1,5) i;
INSERT INTO job_outbox(id,job_id,lease_epoch,event_type,payload)
VALUES (9007199254740992,'private-fixture',1,'retry','{"run_id":1}'),
       (9007199254740993,'private-fixture',2,'dead_letter','{"run_id":2}'),
       (9007199254740994,'private-fixture',3,'completed','{"run_id":3}'),
       (9007199254740995,'other',1,'completed','{}'),
       (9007199254740996,'private-fixture',4,'retry','{"run_id":4}');
UPDATE job_outbox SET publish_claim='other', publish_claimed_at=now()-interval '1 day' WHERE lease_epoch=4;
SQL
hold wrong-database 'verify primary' -v expected_database=other
hold wrong-destination 'verify primary' -v destination=other
hold tenant-scope 'verify primary' -v event_scope=tenant
hold missing-queue 'verify primary' -v queue_name=
check committed-ack 'postgres|canary|3|0' "$(publish)"
check distinct-acks '3|3' "$(db -c 'SELECT count(published_at),sum(publish_attempts) FROM job_outbox')"
check safe-view '3|0|3' "$(db -c "SELECT count(*),count(*) FILTER (WHERE payload::text LIKE '%private%'),count(DISTINCT severity) FROM platform_events")"
check narrow-projection 3 "$(db -c "SELECT count(*) FROM platform_events WHERE payload - 'event_type' - 'outcome_ref' = '{}'::jsonb AND length(payload->>'outcome_ref')=64")"
check idle 'postgres|canary|0|0' "$(publish)"
db -c "UPDATE job_outbox SET published_at=NULL WHERE lease_epoch=3;
  UPDATE platform_events SET actor_id='unexpected' WHERE payload->>'event_type'='completed'"
hold issuer-mismatch 'conflicting platform event'
db -c "UPDATE platform_events SET actor_id=NULL, processed_at=now() WHERE payload->>'event_type'='completed'"
check exact-replay 'postgres|canary|1|1' "$(publish)"
check no-duplicate 3 "$(db -c 'SELECT count(*) FROM platform_events')"
# Insert a lower id so it is staged before the collision. Neither write can survive.
db <<'SQL'
INSERT INTO job_outbox(id,job_id,lease_epoch,event_type,payload)
VALUES (12,'private-fixture',5,'retry','{"run_id":5}');
UPDATE job_outbox SET published_at=NULL WHERE lease_epoch=3;
UPDATE platform_events SET payload='{"unexpected":true}' WHERE payload->>'event_type'='completed';
SQL
hold collision 'conflicting platform event'
check rolled-back-sink 3 "$(db -c 'SELECT count(*) FROM platform_events')"
check rolled-back-ack '0|0' "$(db -c 'SELECT count(published_at),sum(publish_attempts) FROM job_outbox WHERE id=12')"
db -c "UPDATE job_outbox SET payload='{\"run_id\":4}' WHERE id=12"
hold wrong-run 'unverified queue outcome'
db -c "UPDATE job_outbox SET payload='{\"run_id\":5,\"unexpected\":true}' WHERE id=12"
hold unexpected-fields 'unverified queue outcome'
