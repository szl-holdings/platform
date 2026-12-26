#!/usr/bin/env python3
"""Local verification for the staged P4 PostgreSQL layer.

Runs ONLY against the disposable scratch cluster on the Unix socket given by
PGHOST (must be under /var/tmp/qullqa-evidence-factory-vnext-p4-20261226).
Synthetic data only. Prints one line per check and a final summary.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import threading
import time

HERE = os.path.dirname(os.path.abspath(__file__))
DB_ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
BASE = DB_ROOT
MIG = os.path.join(DB_ROOT, "drizzle")
SOCK = os.environ.get("PGHOST", "")
_TARGET = " ".join([SOCK, os.environ.get("PGHOSTADDR", ""), os.environ.get("DATABASE_URL", "")]).lower()
if "neon.tech" in _TARGET or not SOCK:
    sys.exit("refusing: run only against a local disposable PostgreSQL socket (PGHOST), never Neon")

RESULTS: list[tuple[str, bool, str]] = []


def psql(db: str, sql: str, check: bool = True) -> subprocess.CompletedProcess:
    p = subprocess.run(["psql", "-X", "-q", "-A", "-t", "-P", "pager=off", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", sql],
                       capture_output=True, text=True, timeout=60)
    if check and p.returncode != 0:
        raise RuntimeError(p.stderr.strip())
    return p


def val(db: str, sql: str) -> str:
    return psql(db, sql).stdout.strip()


def check(name: str, cond: bool, info: str = "") -> None:
    RESULTS.append((name, bool(cond), info))
    print(f"{'PASS' if cond else 'FAIL'}  {name}" + (f"  [{info}]" if info else ""))


def apply_file(db: str, path: str) -> None:
    sql = open(path).read().replace("--> statement-breakpoint", ";")
    p = subprocess.run(["psql", "-X", "-q", "-P", "pager=off", "-v", "ON_ERROR_STOP=1", "-d", db, "-f", "-"],
                       input=sql, capture_output=True, text=True, timeout=60)
    if p.returncode != 0:
        raise RuntimeError(f"{path}: {p.stderr.strip()}")


def sha(path: str) -> str:
    return hashlib.sha256(open(path, "rb").read()).hexdigest()


def fresh_db(name: str) -> None:
    psql("postgres", f'DROP DATABASE IF EXISTS {name}')
    psql("postgres", f'CREATE DATABASE {name}')


UPSTREAM = [
    os.path.join(HERE, "fixtures", "upstream", "0027_durable_job_queue.sql"),
    os.path.join(HERE, "fixtures", "upstream", "0147_durable_job_lease_fence.sql"),
    os.path.join(HERE, "fixtures", "upstream", "0148_job_outbox_publish_claim.sql"),
]
STAGED = [
    os.path.join(MIG, "0149_schema_version_gate.sql"),
    os.path.join(MIG, "0150_evidence_factory_fenced_jobs_outbox.sql"),
    os.path.join(MIG, "0151_evidence_factory_resource_quotas.sql"),
]

# ---------------------------------------------------------------- schema gate
def build_gate_fixture(db: str, manifest: dict) -> None:
    fresh_db(db)
    psql(db, 'CREATE SCHEMA drizzle')
    psql(db, 'CREATE TABLE drizzle.__drizzle_migrations (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at bigint)')
    psql(db, 'CREATE TABLE public.__manual_migrations (filename TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), applied_by TEXT)')
    for f in UPSTREAM:
        apply_file(db, f)
    for e in manifest["drizzle"]:
        psql(db, f"INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('{e['sha256']}', {int(e['journal_when'])})")
    for e in manifest["manual"]:
        psql(db, f"INSERT INTO public.__manual_migrations (filename, checksum) VALUES ('{e['filename']}', '{e['sha256']}')")
    for f in STAGED:
        apply_file(db, f)


def run_gate(manifest_path: str) -> tuple[int, dict]:
    p = subprocess.run([sys.executable, os.path.join(DB_ROOT, "python", "schema_version_gate.py"),
                        "--manifest", manifest_path], capture_output=True, text=True, timeout=60,
                       env=dict(os.environ, PGDATABASE=os.environ["PGDATABASE"]))
    return p.returncode, json.loads(p.stdout.strip().splitlines()[-1])


def test_schema_gate() -> None:
    print("\n== 1. Boot schema version check ==")
    mpath = os.path.join(DB_ROOT, "contracts", "schema_contract_manifest.json")
    manifest = json.load(open(mpath))
    db = "p4_gate"
    build_gate_fixture(db, manifest)
    os.environ["PGDATABASE"] = db
    check("0149 created view public.schema_migration_ledger over both trackers",
          val(db, "SELECT to_regclass('public.schema_migration_ledger') IS NOT NULL") == "t")
    rc, r = run_gate(mpath)
    check("gate passes at expected version", rc == 0 and r["code"] == "SCHEMA_OK", f"exit={rc} code={r['code']}")

    last = manifest["drizzle"][-1]
    psql(db, f"DELETE FROM drizzle.__drizzle_migrations WHERE hash = '{last['sha256']}'")
    rc, r = run_gate(mpath)
    check("gate fails closed when behind (0151 pending)", rc == 3 and r["code"] == "SCHEMA_BEHIND" and last["path"] in r["pending"],
          f"exit={rc} code={r['code']} pending={r['pending']}")
    psql(db, f"INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('{last['sha256']}', {int(last['journal_when'])})")

    m0 = manifest["manual"][0]
    psql(db, f"DELETE FROM public.__manual_migrations WHERE filename = '{m0['filename']}'")
    rc, r = run_gate(mpath)
    check("gate fails closed when a manual migration is pending", rc == 3 and r["code"] == "SCHEMA_BEHIND",
          f"exit={rc} code={r['code']} pending={r['pending']}")
    psql(db, f"INSERT INTO public.__manual_migrations (filename, checksum) VALUES ('{m0['filename']}', '{m0['sha256']}')")

    e150 = [e for e in manifest["drizzle"] if e["filename"].startswith("0150_")][0]
    psql(db, f"UPDATE drizzle.__drizzle_migrations SET hash = repeat('0', 64) WHERE hash = '{e150['sha256']}'")
    rc, r = run_gate(mpath)
    check("gate fails closed on drizzle checksum mismatch", rc == 3 and r["code"] == "SCHEMA_CHECKSUM_MISMATCH",
          f"exit={rc} code={r['code']} mismatched={[m['file'] for m in r['mismatched']]}")
    psql(db, f"UPDATE drizzle.__drizzle_migrations SET hash = '{e150['sha256']}' WHERE hash = repeat('0', 64)")

    psql(db, f"UPDATE public.__manual_migrations SET checksum = repeat('f', 64) WHERE filename = '{m0['filename']}'")
    rc, r = run_gate(mpath)
    check("gate fails closed on manual checksum drift", rc == 3 and r["code"] == "SCHEMA_CHECKSUM_MISMATCH",
          f"exit={rc} code={r['code']}")
    psql(db, f"UPDATE public.__manual_migrations SET checksum = '{m0['sha256']}' WHERE filename = '{m0['filename']}'")

    psql(db, "INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES (repeat('a', 64), 1780992000000)")
    rc, r = run_gate(mpath)
    check("gate fails closed on unknown newer migration (ahead)", rc == 3 and r["code"] == "SCHEMA_UNKNOWN_AHEAD",
          f"exit={rc} code={r['code']}")
    psql(db, "DELETE FROM drizzle.__drizzle_migrations WHERE hash = repeat('a', 64)")

    psql(db, "ALTER TABLE public.__manual_migrations RENAME TO __manual_migrations_hidden")
    rc, r = run_gate(mpath)
    check("gate fails closed when a tracker is missing", rc == 3 and r["code"] == "SCHEMA_TRACKER_MISSING",
          f"exit={rc} code={r['code']} missing={r['missing_trackers']}")
    psql(db, "ALTER TABLE public.__manual_migrations_hidden RENAME TO __manual_migrations")

    rc, r = run_gate(mpath)
    check("gate passes again after restoring expected state", rc == 0 and r["code"] == "SCHEMA_OK", f"exit={rc} code={r['code']}")

    p = psql(db, "UPDATE public.schema_contract_admissions SET admitted_by = 'x'", check=False)
    psql(db, "INSERT INTO public.schema_contract_admissions (contract_id, contract_sha256, drizzle_head_tag, manual_file_count, admitted_by) "
             f"VALUES ('{manifest['contract_id']}', '{sha(mpath)}', '0151_evidence_factory_resource_quotas', {len(manifest['manual'])}, 'scratch-test')")
    p = psql(db, "DELETE FROM public.schema_contract_admissions", check=False)
    check("schema_contract_admissions is append-only", p.returncode != 0 and "append-only" in p.stderr, p.stderr.strip().splitlines()[0][:90] if p.stderr.strip() else "")


# ------------------------------------------------------------- jobs + outbox
def test_jobs() -> None:
    print("\n== 2. Fenced jobs and idempotent outbox ==")
    db = "p4_jobs"
    fresh_db(db)
    for f in UPSTREAM + STAGED:
        apply_file(db, f)

    r1 = val(db, "SELECT job_id || '|' || inserted FROM evidence_factory.submit_job('tenant-a','idem-1','job-1','eval')")
    r2 = val(db, "SELECT job_id || '|' || inserted FROM evidence_factory.submit_job('tenant-a','idem-1','job-1-retry','eval')")
    n_jobs = val(db, "SELECT count(*) FROM evidence_factory.jobs WHERE tenant_id='tenant-a'")
    n_sub = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE idempotency_key='job:job-1:submitted'")
    check("duplicate dispatch is idempotent (same job, one row, one submitted event)",
          r1 == "job-1|true" and r2 == "job-1|false" and n_jobs == "1" and n_sub == "1",
          f"first={r1} second={r2} jobs={n_jobs} submitted_events={n_sub}")
    rb = val(db, "SELECT job_id || '|' || inserted FROM evidence_factory.submit_job('tenant-b','idem-1','job-b1','eval')")
    check("same idempotency key in another tenant is a separate job", rb == "job-b1|true", rb)

    c1 = val(db, "SELECT lease_generation FROM evidence_factory.claim_job('tenant-a','job-1','worker-1',1)")
    check("claim returns lease_generation 1", c1 == "1", f"gen={c1}")
    c2 = val(db, "SELECT count(*) FROM evidence_factory.claim_job('tenant-a','job-1','worker-2',60)")
    check("second worker cannot claim a live lease", c2 == "0", f"rows={c2}")

    time.sleep(1.3)
    c3 = val(db, "SELECT lease_generation FROM evidence_factory.claim_job('tenant-a','job-1','worker-2',60)")
    check("expired lease reclaimed by worker-2 bumps fence to 2", c3 == "2", f"gen={c3}")

    stale = val(db, "SELECT evidence_factory.complete_job('tenant-a','job-1','worker-1',1,'{\"by\":\"w1\"}')")
    ob = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE event_type='evidence_job.completed'")
    st = val(db, "SELECT status || '|' || lease_owner FROM evidence_factory.jobs WHERE job_id='job-1'")
    check("stale worker completion rejected (0 rows updated) and no outbox row", stale == "0" and ob == "0" and st == "RUNNING|worker-2",
          f"updated={stale} completed_events={ob} job={st}")
    stale_hb = val(db, "SELECT evidence_factory.heartbeat_job('tenant-a','job-1','worker-1',1,60)")
    stale_dl = val(db, "SELECT evidence_factory.dead_letter_job('tenant-a','job-1','worker-1',1,'x')")
    check("stale worker heartbeat and dead-letter rejected", stale_hb == "0" and stale_dl == "0", f"hb={stale_hb} dlq={stale_dl}")
    wrong_tenant = val(db, "SELECT evidence_factory.complete_job('tenant-b','job-1','worker-2',2,'{}')")
    check("completion scoped to tenant (wrong tenant updates 0)", wrong_tenant == "0", f"updated={wrong_tenant}")

    # crash before commit: completion + outbox in one transaction, then ROLLBACK
    psql(db, "BEGIN; SELECT evidence_factory.complete_job('tenant-a','job-1','worker-2',2,'{\"by\":\"w2\"}'); ROLLBACK;")
    st = val(db, "SELECT status FROM evidence_factory.jobs WHERE job_id='job-1'")
    ob = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE event_type='evidence_job.completed'")
    check("crash-before-commit leaves job RUNNING and no orphan outbox row", st == "RUNNING" and ob == "0", f"status={st} completed_events={ob}")

    done = val(db, "SELECT evidence_factory.complete_job('tenant-a','job-1','worker-2',2,'{\"by\":\"w2\"}')")
    st = val(db, "SELECT status FROM evidence_factory.jobs WHERE job_id='job-1'")
    ob = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE event_type='evidence_job.completed'")
    again = val(db, "SELECT evidence_factory.complete_job('tenant-a','job-1','worker-2',2,'{}')")
    ob2 = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE event_type='evidence_job.completed'")
    check("atomic completion + outbox insert; repeat completion is a no-op",
          done == "1" and st == "COMPLETED" and ob == "1" and again == "0" and ob2 == "1",
          f"updated={done} status={st} completed_events={ob} repeat={again} events_after_repeat={ob2}")

    # dead-letter path on a separate job
    val(db, "SELECT * FROM evidence_factory.submit_job('tenant-a','idem-2','job-2','eval')")
    g = val(db, "SELECT lease_generation FROM evidence_factory.claim_job('tenant-a','job-2','worker-3',60)")
    dl = val(db, f"SELECT evidence_factory.dead_letter_job('tenant-a','job-2','worker-3',{g},'boom')")
    dlob = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE event_type='evidence_job.dead_letter'")
    check("fenced dead-letter writes DLQ outbox event atomically", dl == "1" and dlob == "1", f"updated={dl} dlq_events={dlob}")

    # evidence states stay distinct and forward-only
    val(db, "SELECT * FROM evidence_factory.submit_job('tenant-a','idem-3','job-3','eval')")
    g = val(db, "SELECT lease_generation FROM evidence_factory.claim_job('tenant-a','job-3','worker-4',60)")
    steps = []
    for a, b in [("PUBLISHED", "RUNNING"), ("RUNNING", "EVALUATED"), ("EVALUATED", "EXECUTION_AUTHORIZED"), ("EXECUTION_AUTHORIZED", "VERIFIED")]:
        steps.append(val(db, f"SELECT evidence_factory.advance_evidence_state('tenant-a','job-3',{g},'{a}','{b}','worker-4')"))
    skip = psql(db, f"SELECT evidence_factory.advance_evidence_state('tenant-a','job-3',{g},'PUBLISHED','VERIFIED','worker-4')", check=False)
    row = val(db, "SELECT evidence_state || '|' || (published_at IS NOT NULL) || (running_at IS NOT NULL) || (evaluated_at IS NOT NULL) || (execution_authorized_at IS NOT NULL) || (verified_at IS NOT NULL) FROM evidence_factory.jobs WHERE job_id='job-3'")
    hist = val(db, "SELECT string_agg(to_state, '>' ORDER BY history_id) FROM evidence_factory.evidence_state_history WHERE job_id='job-3'")
    stale_adv = val(db, "SELECT evidence_factory.advance_evidence_state('tenant-a','job-3',0,'PUBLISHED','RUNNING','worker-old')")
    check("evidence states advance one edge at a time with separate timestamps",
          steps == ["1", "1", "1", "1"] and row == "VERIFIED|truetruetruetruetrue", f"steps={steps} row={row}")
    check("skipping states is refused; history keeps each state distinct",
          skip.returncode != 0 and "EVIDENCE_TRANSITION_INVALID" in skip.stderr and hist == "PUBLISHED>RUNNING>EVALUATED>EXECUTION_AUTHORIZED>VERIFIED",
          f"history={hist}")
    check("stale generation cannot advance evidence state", stale_adv == "0", f"updated={stale_adv}")

    claimed = val(db, "SELECT count(*) FROM evidence_factory.claim_outbox('dispatcher-1', 2)")
    check("outbox dispatch claim marks rows DISPATCHING", claimed == "2", f"claimed={claimed}")

    # dead_letter_job must refuse an expired lease (folded fix).
    val(db, "SELECT * FROM evidence_factory.submit_job('tenant-a','idem-exp','job-exp','eval')")
    val(db, "SELECT claimed FROM evidence_factory.claim_job('tenant-a','job-exp','worker-exp',0)")
    psql(db, "SELECT pg_sleep(0.05)")
    expired_dl = val(db, "SELECT evidence_factory.dead_letter_job('tenant-a','job-exp','worker-exp',1,'late')")
    exp_status = val(db, "SELECT status FROM evidence_factory.jobs WHERE tenant_id='tenant-a' AND job_id='job-exp'")
    exp_ob = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE tenant_id='tenant-a' AND aggregate_id='job-exp' AND event_type='evidence_job.dead_letter'")
    check("dead_letter_job refuses an expired lease and leaves the job RUNNING",
          expired_dl == "0" and exp_status == "RUNNING" and exp_ob == "0",
          f"returned={expired_dl} status={exp_status} dlq_outbox={exp_ob}")

    # Outbox DISPATCHING reclaim after dispatcher crash / lease expiry.
    # Drain remaining PENDING/FAILED rows first so the reclaim assertion is exact.
    val(db, "SELECT count(*) FROM evidence_factory.claim_outbox('dispatcher-drain', 1000)")
    held = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE status='DISPATCHING' AND dispatch_owner='dispatcher-1'")
    psql(db, "UPDATE evidence_factory.outbox SET dispatch_expires_at = NOW() - INTERVAL '1 second' WHERE status='DISPATCHING' AND dispatch_owner='dispatcher-1'")
    # Keep every other DISPATCHING lease live so only dispatcher-1's expired rows are eligible.
    psql(db, "UPDATE evidence_factory.outbox SET dispatch_expires_at = NOW() + INTERVAL '10 minutes' WHERE status='DISPATCHING' AND dispatch_owner IS DISTINCT FROM 'dispatcher-1'")
    before_ids = val(db, "SELECT COALESCE(string_agg(outbox_id::text, ',' ORDER BY outbox_id), '') FROM evidence_factory.outbox WHERE dispatch_owner='dispatcher-1' AND status='DISPATCHING'")
    reclaimed = val(db, "SELECT count(*) FROM evidence_factory.claim_outbox('dispatcher-2', 10) WHERE dispatch_owner='dispatcher-2'")
    moved = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE status='DISPATCHING' AND dispatch_owner='dispatcher-2' AND dispatch_expires_at > NOW() AND outbox_id::text = ANY (string_to_array('" + before_ids + "', ','))")
    stale_mark = val(db, "SELECT evidence_factory.mark_outbox_dispatched((SELECT min(outbox_id) FROM evidence_factory.outbox WHERE dispatch_owner='dispatcher-2'), 'dispatcher-1')")
    check("expired DISPATCHING outbox rows are reclaimed by a new dispatcher",
          held == "2" and reclaimed == "2" and moved == "2",
          f"held={held} reclaimed={reclaimed} moved={moved} ids={before_ids}")
    check("stale dispatcher cannot mark a reclaimed outbox row dispatched",
          stale_mark == "0", f"stale_mark={stale_mark}")
    live_before = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE status='DISPATCHING' AND dispatch_owner='dispatcher-2' AND dispatch_expires_at > NOW()")
    live_claim = val(db, "SELECT count(*) FROM evidence_factory.claim_outbox('dispatcher-3', 10)")
    still_owned = val(db, "SELECT count(*) FROM evidence_factory.outbox WHERE status='DISPATCHING' AND dispatch_owner='dispatcher-2' AND dispatch_expires_at > NOW()")
    check("unexpired DISPATCHING outbox rows are not stolen",
          live_claim == "0" and live_before == still_owned and live_before == "2",
          f"live_claim={live_claim} owned_before={live_before} owned_after={still_owned}")
    marked = val(db, "SELECT evidence_factory.mark_outbox_dispatched((SELECT min(outbox_id) FROM evidence_factory.outbox WHERE dispatch_owner='dispatcher-2'), 'dispatcher-2')")
    check("current dispatcher can mark a reclaimed outbox row dispatched",
          marked == "1", f"marked={marked}")


# ------------------------------------------------------------------- quotas
def setup_quota_db(db: str) -> None:
    fresh_db(db)
    for f in UPSTREAM + STAGED:
        apply_file(db, f)
    psql(db, "INSERT INTO evidence_factory.tenant_quotas VALUES ('tenant-a', 2, 3, 100, 1000), ('tenant-b', 5, 50, 1000, 10000)")
    psql(db, "INSERT INTO evidence_factory.tenant_quota_usage (tenant_id) VALUES ('tenant-a'), ('tenant-b')")


def q(db: str, sql: str) -> dict:
    return json.loads(val(db, sql))


def test_quotas() -> None:
    print("\n== 3. Resource quotas ==")
    db = "p4_quota"
    setup_quota_db(db)
    sys.path.insert(0, os.path.join(DB_ROOT, "python"))
    os.environ["PGDATABASE"] = db
    import quota_guard  # noqa: E402

    r = quota_guard.reserve("tenant-a", "res-1", concurrent_jobs=1, jobs=1, compute_seconds=10, artifact_bytes=100)
    check("within-quota reserve succeeds (python adapter)", r.ok and r.code == "OK", f"code={r.code}")
    r2 = quota_guard.reserve("tenant-a", "res-1", concurrent_jobs=1, jobs=1, compute_seconds=10, artifact_bytes=100)
    check("reserve replay with same idempotency key returns same reservation", r2.ok and r2.code == "IDEMPOTENT_REPLAY" and r2.reservation_id == r.reservation_id, f"code={r2.code}")
    r3 = quota_guard.reserve("tenant-a", "res-2", concurrent_jobs=1, jobs=1, compute_seconds=10, artifact_bytes=100)
    r4 = quota_guard.reserve("tenant-a", "res-3", concurrent_jobs=1, jobs=1, compute_seconds=10, artifact_bytes=100)
    check("over concurrent cap fails closed with QUOTA_EXCEEDED", r3.ok and not r4.ok and r4.code == "QUOTA_EXCEEDED" and r4.http_status == 429,
          f"code={r4.code} detail={r4.detail}")
    nf = quota_guard.reserve("tenant-none", "res-x")
    check("unknown tenant fails closed with TENANT_NOT_FOUND", not nf.ok and nf.code == "TENANT_NOT_FOUND" and nf.http_status == 404, f"code={nf.code}")

    rel = quota_guard.release("tenant-a", r3.reservation_id)
    u = val(db, "SELECT active_jobs || '|' || jobs_today || '|' || compute_seconds_today || '|' || artifact_bytes_used FROM evidence_factory.tenant_quota_usage WHERE tenant_id='tenant-a'")
    check("release restores available quota", rel.ok and u == "1|1|10|100", f"code={rel.code} usage(active|jobs|compute|bytes)={u}")
    rel2 = quota_guard.release("tenant-a", r3.reservation_id)
    u2 = val(db, "SELECT active_jobs || '|' || jobs_today FROM evidence_factory.tenant_quota_usage WHERE tenant_id='tenant-a'")
    check("release is idempotent", rel2.ok and rel2.code == "IDEMPOTENT_REPLAY" and u2 == "1|1", f"code={rel2.code} usage={u2}")

    wrong = quota_guard.release("tenant-b", r.reservation_id)
    ub = val(db, "SELECT active_jobs FROM evidence_factory.tenant_quota_usage WHERE tenant_id='tenant-b'")
    check("wrong-tenant release refused (RESERVATION_NOT_FOUND), tenant-b untouched", not wrong.ok and wrong.code == "RESERVATION_NOT_FOUND" and ub == "0",
          f"code={wrong.code} tenant_b_active={ub}")
    bt = quota_guard.reserve("tenant-b", "res-1", concurrent_jobs=1, jobs=1, compute_seconds=1, artifact_bytes=1)
    check("tenant-b has its own quota and idempotency namespace", bt.ok and bt.code == "OK" and bt.reservation_id != r.reservation_id, f"code={bt.code}")

    # daily job budget: tenant-a daily_job_budget = 3; jobs_today is 1 now
    a = quota_guard.reserve("tenant-a", "res-4", concurrent_jobs=0, jobs=1)
    b = quota_guard.reserve("tenant-a", "res-5", concurrent_jobs=0, jobs=1)
    c = quota_guard.reserve("tenant-a", "res-6", concurrent_jobs=0, jobs=1)
    check("daily job budget enforced", a.ok and b.ok and not c.ok and c.code == "QUOTA_EXCEEDED" and "daily_job_budget" in c.detail,
          f"codes={[a.code, b.code, c.code]} detail={c.detail}")

    # transaction rollback restores quota
    before = val(db, "SELECT active_jobs || '|' || artifact_bytes_used FROM evidence_factory.tenant_quota_usage WHERE tenant_id='tenant-b'")
    psql(db, "BEGIN; SELECT evidence_factory.quota_reserve('tenant-b','res-rb',NULL,1,1,5,500); ROLLBACK;")
    after = val(db, "SELECT active_jobs || '|' || artifact_bytes_used FROM evidence_factory.tenant_quota_usage WHERE tenant_id='tenant-b'")
    nres = val(db, "SELECT count(*) FROM evidence_factory.quota_reservations WHERE idempotency_key='res-rb'")
    check("transaction rollback restores reserved quota", before == after and nres == "0", f"before={before} after={after} reservations={nres}")

    # commit frees concurrency slot, keeps bytes charged; artifact quota
    cm = quota_guard.commit("tenant-b", bt.reservation_id)
    ub2 = val(db, "SELECT active_jobs || '|' || artifact_bytes_used FROM evidence_factory.tenant_quota_usage WHERE tenant_id='tenant-b'")
    check("commit frees concurrency slot and keeps artifact bytes charged", cm.ok and ub2 == "0|1", f"code={cm.code} usage={ub2}")

    rel_committed = quota_guard.release("tenant-b", bt.reservation_id)
    ub_committed = val(db, "SELECT active_jobs || '|' || jobs_today || '|' || compute_seconds_today || '|' || artifact_bytes_used FROM evidence_factory.tenant_quota_usage WHERE tenant_id='tenant-b'")
    st_committed = val(db, f"SELECT status FROM evidence_factory.quota_reservations WHERE reservation_id = '{bt.reservation_id}'")
    check("quota_release refuses a COMMITTED reservation and does not refund usage",
          (not rel_committed.ok) and rel_committed.code == "RESERVATION_COMMITTED" and st_committed == "COMMITTED" and ub_committed.endswith("|1"),
          f"code={rel_committed.code} status={st_committed} usage={ub_committed}")
    big = quota_guard.reserve("tenant-b", "res-big", concurrent_jobs=1, jobs=1, compute_seconds=0, artifact_bytes=10000)
    check("artifact byte quota enforced", not big.ok and big.code == "QUOTA_EXCEEDED" and "artifact_byte_quota" in big.detail, f"code={big.code} detail={big.detail}")
    cs = quota_guard.reserve("tenant-b", "res-cs", concurrent_jobs=1, jobs=1, compute_seconds=5000, artifact_bytes=0)
    check("daily compute-second budget enforced", not cs.ok and cs.code == "QUOTA_EXCEEDED" and "daily_compute_seconds_budget" in cs.detail, f"code={cs.code} detail={cs.detail}")

    # concurrent race: tenant-c cap 3 concurrent, 12 threads race
    psql(db, "INSERT INTO evidence_factory.tenant_quotas VALUES ('tenant-c', 3, 1000, 100000, 1000000)")
    psql(db, "INSERT INTO evidence_factory.tenant_quota_usage (tenant_id) VALUES ('tenant-c')")
    outcomes: list[str] = []
    lock = threading.Lock()

    def worker(i: int) -> None:
        res = quota_guard.reserve("tenant-c", f"race-{i}", concurrent_jobs=1, jobs=1)
        with lock:
            outcomes.append(res.code)

    ts = [threading.Thread(target=worker, args=(i,)) for i in range(12)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    active = val(db, "SELECT active_jobs FROM evidence_factory.tenant_quota_usage WHERE tenant_id='tenant-c'")
    okc = outcomes.count("OK")
    exc = outcomes.count("QUOTA_EXCEEDED")
    check("concurrent reservation race cannot exceed cap (12 threads, cap 3)", okc == 3 and exc == 9 and active == "3",
          f"OK={okc} QUOTA_EXCEEDED={exc} active_jobs={active} other={[o for o in outcomes if o not in ('OK','QUOTA_EXCEEDED')]}")


# ----------------------------------------------------------------- rollback
def snapshot(db: str) -> str:
    return val(db, """
      SELECT COALESCE(string_agg(n.nspname || '.' || c.relname, ',' ORDER BY n.nspname, c.relname), '')
        FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE c.relkind IN ('r','v') AND n.nspname NOT IN ('pg_catalog','information_schema')
    """) + " || funcs=" + val(db, """
      SELECT COALESCE(string_agg(p.oid::regprocedure::text, ',' ORDER BY p.oid::regprocedure::text), '')
        FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname NOT IN ('pg_catalog','information_schema')
    """) + " || dj_cols=" + val(db, "SELECT string_agg(column_name, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_name='durable_jobs'")


def test_rollback() -> None:
    print("\n== 4. Migration rollback ==")
    db = "p4_rb"
    fresh_db(db)
    for f in UPSTREAM:
        apply_file(db, f)
    base = snapshot(db)
    for f in STAGED:
        apply_file(db, f)
    up = snapshot(db)
    check("up migrations add objects", up != base, "")

    # representative rows
    psql(db, "INSERT INTO durable_jobs (job_id, type) VALUES ('legacy-1', 'eval')")
    val(db, "SELECT * FROM evidence_factory.submit_job('tenant-a','idem-1','job-1','eval')")
    psql(db, "INSERT INTO evidence_factory.tenant_quotas VALUES ('tenant-a', 2, 3, 100, 1000)")
    psql(db, "INSERT INTO evidence_factory.tenant_quota_usage (tenant_id) VALUES ('tenant-a')")
    val(db, "SELECT * FROM evidence_factory.quota_reserve('tenant-a','res-1','job-1',1,1,10,100)")
    psql(db, "INSERT INTO public.schema_contract_admissions (contract_id, contract_sha256, drizzle_head_tag, manual_file_count, admitted_by) VALUES ('c', repeat('1',64), '0151', 63, 'scratch')")

    rb = os.path.join(MIG, "rollback")
    # guard: refuse to drop non-empty tables
    p = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, "-f", os.path.join(rb, "0151_down.sql")], capture_output=True, text=True)
    still = val(db, "SELECT to_regclass('evidence_factory.quota_reservations') IS NOT NULL")
    check("0151_down refuses to drop non-empty reservations without export flag", p.returncode != 0 and "ROLLBACK_BLOCKED" in p.stderr and still == "t",
          p.stderr.strip().splitlines()[0][:100] if p.stderr.strip() else "")

    # order guard
    p = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", "SET szl.allow_drop_with_rows = on", "-f", os.path.join(rb, "0150_down.sql")], capture_output=True, text=True)
    check("0150_down refuses while 0151 FK still present (order guard)", p.returncode != 0 and "ROLLBACK_ORDER" in p.stderr,
          p.stderr.strip().splitlines()[0][:100] if p.stderr.strip() else "")

    # export representative rows + sha256 before destructive rollback
    dump = os.path.join(os.environ.get("P4_LOG_DIR", "/tmp"), "rollback_export_evidence_factory.sql")
    with open(dump, "w") as fh:
        # pg_dump intersects -n and -t, so dump the schema and the public table separately.
        subprocess.run(["pg_dump", "-d", db, "--data-only", "-n", "evidence_factory"], stdout=fh, check=True, timeout=60)
        subprocess.run(["pg_dump", "-d", db, "--data-only", "-t", "public.schema_contract_admissions"], stdout=fh, check=True, timeout=60)
    dump_sha = sha(dump)
    print(f"INFO  pre-rollback export {dump} sha256={dump_sha} bytes={os.path.getsize(dump)}")

    for name in ["0151_down.sql", "0150_down.sql", "0149_down.sql"]:
        p = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", "SET szl.allow_drop_with_rows = on", "-f", os.path.join(rb, name)], capture_output=True, text=True)
        check(f"{name} applies", p.returncode == 0, p.stderr.strip()[:120])
    after = snapshot(db)
    legacy = val(db, "SELECT count(*) FROM durable_jobs WHERE job_id='legacy-1'")
    fence_cols = val(db, "SELECT count(*) FROM information_schema.columns WHERE table_name='durable_jobs' AND column_name IN ('lease_epoch','lease_expires_at')")
    outbox = val(db, "SELECT to_regclass('public.job_outbox') IS NOT NULL")
    check("rollback returns schema to pre-0149 state", after == base, "" if after == base else f"diff base={base} after={after}")
    check("rollback preserves legacy durable_jobs row and #1195 fence columns/outbox", legacy == "1" and fence_cols == "2" and outbox == "t",
          f"legacy_rows={legacy} fence_cols={fence_cols} job_outbox={outbox}")

    # idempotent re-apply
    for f in STAGED:
        apply_file(db, f)
    reapplied = snapshot(db)
    diff = "" if reapplied == up else "only_up=%s only_reapplied=%s" % (sorted(set(up.replace(" || ", ",").split(",")) - set(reapplied.replace(" || ", ",").split(","))), sorted(set(reapplied.replace(" || ", ",").split(",")) - set(up.replace(" || ", ",").split(","))))
    check("re-apply after rollback reproduces the upgraded schema", reapplied == up, diff)

    # 0151_down alone must clear jobs.quota_reservation_id so 0151 can be re-applied.
    db2 = "p4_rb_quota_link"
    fresh_db(db2)
    for f in UPSTREAM + STAGED:
        apply_file(db2, f)
    val(db2, "SELECT * FROM evidence_factory.submit_job('tenant-a','idem-link','job-link','eval')")
    psql(db2, "INSERT INTO evidence_factory.tenant_quotas VALUES ('tenant-a', 2, 3, 100, 1000)")
    psql(db2, "INSERT INTO evidence_factory.tenant_quota_usage (tenant_id) VALUES ('tenant-a')")
    val(db2, "SELECT * FROM evidence_factory.quota_reserve('tenant-a','res-link','job-link',1,1,10,100)")
    linked_before = val(db2, "SELECT count(*) FROM evidence_factory.jobs WHERE quota_reservation_id IS NOT NULL")
    p = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db2, "-c", "SET szl.allow_drop_with_rows = on", "-f", os.path.join(rb, "0151_down.sql")], capture_output=True, text=True)
    dangling = val(db2, "SELECT count(*) FROM evidence_factory.jobs WHERE quota_reservation_id IS NOT NULL")
    try:
        apply_file(db2, os.path.join(MIG, "0151_evidence_factory_resource_quotas.sql"))
        reapplied_0151 = True
        err = ""
    except RuntimeError as exc:
        reapplied_0151 = False
        err = str(exc)[:160]
    fk = val(db2, "SELECT count(*) FROM pg_constraint WHERE conname='evidence_factory_jobs_quota_res_fk'")
    check("0151_down clears dangling quota links and 0151 re-applies",
          p.returncode == 0 and linked_before == "1" and dangling == "0" and reapplied_0151 and fk == "1",
          f"linked_before={linked_before} dangling={dangling} reapplied={reapplied_0151} fk={fk} err={err}")
    for f in STAGED:
        apply_file(db, f)
    check("re-applying staged migrations twice is idempotent", snapshot(db) == up)
    # restore exported data
    p = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, "-f", dump], capture_output=True, text=True)
    restored = val(db, "SELECT (SELECT count(*) FROM evidence_factory.jobs) || '|' || (SELECT count(*) FROM evidence_factory.quota_reservations) || '|' || (SELECT count(*) FROM public.schema_contract_admissions)")
    check("exported rows restore into re-applied schema (data-preserving rollback)", p.returncode == 0 and restored == "1|1|1" and sha(dump) == dump_sha,
          f"jobs|reservations|admissions={restored} export_sha256={dump_sha}")

    # down scripts on already-clean DB are idempotent
    for name in ["0151_down.sql", "0150_down.sql", "0149_down.sql"]:
        subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, "-c", "SET szl.allow_drop_with_rows = on", "-f", os.path.join(rb, name)], capture_output=True, text=True, check=True)
    for name in ["0151_down.sql", "0150_down.sql", "0149_down.sql"]:
        p = subprocess.run(["psql", "-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", db, "-f", os.path.join(rb, name)], capture_output=True, text=True)
        check(f"{name} is idempotent on already rolled-back schema", p.returncode == 0, p.stderr.strip()[:100])


def main() -> int:
    print(f"scratch server: {val('postgres', 'select version()')}")
    test_schema_gate()
    test_jobs()
    test_quotas()
    test_rollback()
    failed = [r for r in RESULTS if not r[1]]
    print(f"\nSUMMARY: {len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
