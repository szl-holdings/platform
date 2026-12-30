#!/usr/bin/env python3
# Supplemental check (Qullqa): real backend termination instead of ROLLBACK.
# Session 1 opens a transaction, runs the claim / completion statement, then its
# backend is terminated with pg_terminate_backend (connection lost before COMMIT).
import importlib.util
import sys
from pathlib import Path


def check(ok, message):
    if not ok:
        raise SystemExit("FAIL" + message)
    print("PASS" + message)


def main():
    if len(sys.argv) != 2 or not sys.argv[1].strip() or sys.argv[1].startswith("-"):
        raise SystemExit("Pass an explicit disposable test database DSN. This resets public tables.")
    import psycopg

    dsn = sys.argv[1]
    spec = importlib.util.spec_from_file_location("t", str(Path(__file__).resolve().parent / "test_pr1195_crash_and_rollback.py"))
    t = importlib.util.module_from_spec(spec); spec.loader.exec_module(t)

    admin = psycopg.connect(dsn, autocommit=True)
    def ex(sql, params=None):
        with admin.cursor() as c:
            c.execute(sql, params)
            return c.fetchall() if c.description else None

    ex("DROP TABLE IF EXISTS public.job_outbox, public.job_runs, public.dead_letter_queue, public.durable_jobs CASCADE")
    ex(t.BASE_0027_SQL)
    ex(t.UPSTREAM_0147.read_text()); ex(t.UPSTREAM_0148.read_text())
    ex("INSERT INTO durable_jobs (job_id, type, queue) VALUES ('kill-1', 'test', 'kq')")

    def kill(work):
        victim = psycopg.connect(dsn, autocommit=True)
        pid = victim.info.backend_pid
        victim.autocommit = False
        with victim.cursor() as c:
            c.execute("BEGIN")
            rows = work(c)
        assert len(rows) == 1, rows
        admin.execute("SELECT pg_terminate_backend(%s)", (pid,))
        try:
            victim.rollback()
            lost = False
        except psycopg.Error:
            lost = True
        try:
            victim.close()
        except psycopg.Error:
            # The backend was deliberately terminated. Preserve the rollback result.
            if not lost:
                raise
        return lost

    def claim(c):
        c.execute(t.CLAIM_SQL, {"queue": "kq", "claim_limit": 1, "worker": "w-kill"})
        return c.fetchall()

    lost = kill(claim)
    row = ex("SELECT status, lease_epoch, worker_id FROM durable_jobs WHERE job_id='kill-1'")[0]
    runs = ex("SELECT count(*) FROM job_runs WHERE job_id='kill-1'")[0][0]
    ok = lost and row == ("pending", 0, None) and runs == 0
    check(ok, f" a1-kill: backend terminated before claim commit -> connection_lost={lost} job={row} job_runs={runs}")

    live = psycopg.connect(dsn, autocommit=True)
    with live.cursor() as c:
        c.execute(t.CLAIM_SQL, {"queue": "kq", "claim_limit": 1, "worker": "w-live"})
        claimed = c.fetchall()
    run_id = ex("SELECT id FROM job_runs WHERE job_id='kill-1'")[0][0]
    epoch = ex("SELECT lease_epoch FROM durable_jobs WHERE job_id='kill-1'")[0][0]
    check(len(claimed) == 1 and epoch == 1, f" a1-kill: fresh claim after crash committed lease_epoch={epoch}")

    def complete(c):
        c.execute(t.COMPLETE_SQL, {"job_id": "kill-1", "worker": "w-live", "lease_epoch": epoch, "duration_ms": 5, "run_id": run_id})
        return c.fetchall()

    lost = kill(complete)
    row = ex("SELECT status, lease_epoch, worker_id, completed_at IS NULL FROM durable_jobs WHERE job_id='kill-1'")[0]
    run = ex("SELECT status FROM job_runs WHERE id=%s", (run_id,))[0][0]
    ob = ex("SELECT count(*) FROM job_outbox")[0][0]
    ok = lost and row == ("running", 1, "w-live", True) and run == "running" and ob == 0
    check(ok, f" a2-kill: backend terminated before completion/outbox commit -> connection_lost={lost} job={row} run={run} outbox={ob}")

    with live.cursor() as c:
        c.execute(t.COMPLETE_SQL, {"job_id": "kill-1", "worker": "w-live", "lease_epoch": epoch, "duration_ms": 5, "run_id": run_id})
        done = c.fetchall()
    ob = ex("SELECT count(*) FROM job_outbox WHERE job_id='kill-1' AND event_type='completed'")[0][0]
    st = ex("SELECT status FROM durable_jobs WHERE job_id='kill-1'")[0][0]
    check(len(done) == 1 and ob == 1 and st == "completed", f" a2-kill: completion after crash committed status={st} outbox_completed={ob}")


if __name__ == "__main__":
    main()
