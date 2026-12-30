#!/usr/bin/env python3
# test_pr1195_crash_and_rollback.py
#
# Run against a disposable PostgreSQL database: the 0147 rollback scripts use
# public.job_outbox, so this test resets the corresponding public tables.
#
# Usage:
#   python test_pr1195_crash_and_rollback.py <disposable-test-DSN>
# An explicit disposable test database is required. Never use a shared database.

import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent
MIGRATIONS = ROOT / "migrations"
UPSTREAM_0147 = MIGRATIONS / "upstream" / "0147_durable_job_lease_fence.sql"
UPSTREAM_0148 = MIGRATIONS / "upstream" / "0148_job_outbox_publish_claim.sql"
ROLLBACK_0147 = MIGRATIONS / "rollback" / "0147_down.sql"

BASE_0027_SQL = r"""
CREATE TABLE durable_jobs (
  id SERIAL PRIMARY KEY,
  job_id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  queue TEXT NOT NULL DEFAULT 'default',
  priority INTEGER NOT NULL DEFAULT 50,
  payload JSONB NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending',
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3,
  scheduled_at TIMESTAMP NOT NULL DEFAULT NOW(),
  started_at TIMESTAMP,
  completed_at TIMESTAMP,
  last_heartbeat_at TIMESTAMP,
  error TEXT,
  worker_id TEXT,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE job_runs (
  id SERIAL PRIMARY KEY,
  job_id TEXT NOT NULL,
  attempt_number INTEGER NOT NULL DEFAULT 1,
  worker_id TEXT,
  started_at TIMESTAMP NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMP,
  status TEXT NOT NULL DEFAULT 'running',
  error TEXT,
  duration_ms BIGINT
);

CREATE TABLE dead_letter_queue (
  id SERIAL PRIMARY KEY,
  original_job_id TEXT NOT NULL,
  type TEXT NOT NULL,
  queue TEXT NOT NULL DEFAULT 'default',
  payload JSONB NOT NULL DEFAULT '{}',
  error TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  max_retries INTEGER NOT NULL DEFAULT 3
);
"""

CLAIM_SQL = r"""
WITH claimed AS (
  SELECT child.job_id
  FROM durable_jobs AS child
  WHERE child.queue = %(queue)s
    AND child.status IN ('pending', 'waiting')
    AND child.scheduled_at <= NOW()
  ORDER BY child.priority, child.scheduled_at, child.job_id
  LIMIT %(claim_limit)s
  FOR UPDATE SKIP LOCKED
),
started AS (
  UPDATE durable_jobs AS job
  SET status = 'running',
      started_at = NOW(),
      worker_id = %(worker)s,
      last_heartbeat_at = NOW(),
      lease_epoch = job.lease_epoch + 1,
      lease_expires_at = NOW() + INTERVAL '60 seconds',
      updated_at = NOW()
  FROM claimed
  WHERE job.job_id = claimed.job_id
  RETURNING job.*
),
attempts AS (
  INSERT INTO job_runs
    (job_id, attempt_number, worker_id, started_at, status, lease_epoch)
  SELECT job_id, retry_count + 1, worker_id, started_at, 'running', lease_epoch
  FROM started
  RETURNING job_id, id
)
SELECT started.*, attempts.id AS run_id
FROM started
JOIN attempts USING (job_id)
"""

COMPLETE_SQL = r"""
WITH owned AS (
  UPDATE durable_jobs
  SET status = 'completed',
      completed_at = NOW(),
      updated_at = NOW(),
      lease_expires_at = NULL
  WHERE job_id = %(job_id)s
    AND status = 'running'
    AND worker_id = %(worker)s
    AND lease_epoch = %(lease_epoch)s
    AND lease_expires_at > NOW()
  RETURNING job_id, lease_epoch
),
finished AS (
  UPDATE job_runs
  SET status = 'completed',
      completed_at = NOW(),
      duration_ms = %(duration_ms)s
  WHERE id = %(run_id)s
    AND EXISTS (SELECT 1 FROM owned)
  RETURNING id
),
queued AS (
  INSERT INTO job_outbox (job_id, lease_epoch, event_type, payload)
  SELECT job_id,
         lease_epoch,
         'completed',
         jsonb_build_object('run_id', %(run_id)s::bigint)
  FROM owned
  ON CONFLICT (job_id, lease_epoch, event_type) DO NOTHING
  RETURNING id
)
SELECT job_id FROM owned
"""

DROP_STATEMENTS = (
    "DROP TABLE IF EXISTS public.job_outbox;",
    "ALTER TABLE IF EXISTS public.job_runs DROP COLUMN IF EXISTS lease_epoch;",
    "ALTER TABLE IF EXISTS public.durable_jobs DROP COLUMN IF EXISTS lease_expires_at;",
    "ALTER TABLE IF EXISTS public.durable_jobs DROP COLUMN IF EXISTS lease_epoch;",
)


def make_0147_down_drop(source):
    """Return companion 0147_down_drop: only the four DROP lines uncommented."""
    result = source
    for statement in DROP_STATEMENTS:
        commented = "-- " + statement
        if result.count(commented) != 1:
            raise RuntimeError(
                "0147_down.sql does not contain exactly one expected line: "
                + commented
            )
        result = result.replace(commented, statement, 1)
    return result


def main():
    if len(sys.argv) != 2 or not sys.argv[1].strip() or sys.argv[1].startswith("-"):
        raise SystemExit("Pass an explicit disposable test database DSN. This resets public tables.")
    import psycopg

    dsn = sys.argv[1]
    conn = psycopg.connect(dsn, autocommit=True)

    def print_notice(diagnostic):
        message = diagnostic.message_primary or ""
        if message.startswith("PASS"):
            print(message, flush=True)

    conn.add_notice_handler(print_notice)

    def execute(sql, params=None):
        with conn.cursor() as cur:
            if params is None:
                cur.execute(sql)
            else:
                cur.execute(sql, params)

    def query(sql, params=None):
        with conn.cursor() as cur:
            if params is None:
                cur.execute(sql)
            else:
                cur.execute(sql, params)
            return cur.fetchall()

    def scalar(sql):
        rows = query(sql)
        return rows[0][0] if rows else None

    def fail(message):
        escaped = message.replace("'", "''")
        execute(
            f"""
            DO $test_failure$
            BEGIN
              RAISE EXCEPTION 'ASSERTION FAILED: {escaped}';
            END
            $test_failure$;
            """
        )
        raise AssertionError(message)  # Unreachable if PostgreSQL is behaving.

    def check(condition, label):
        failure = ("Assertion failed: " + label).replace("'", "''")
        notice = ("PASS " + label).replace("'", "''")
        execute(
            f"""
            DO $test_assertion$
            BEGIN
              IF (({condition}) IS NOT TRUE) THEN
                RAISE EXCEPTION '{failure}';
              END IF;
              RAISE NOTICE '{notice}';
            END
            $test_assertion$;
            """
        )

    def reset_base():
        execute(
            """
            DROP TABLE IF EXISTS
              public.job_outbox,
              public.job_runs,
              public.dead_letter_queue,
              public.durable_jobs
            CASCADE;
            """
        )
        execute(BASE_0027_SQL)

    def apply_0147_and_0148():
        execute(UPSTREAM_0147.read_text(encoding="utf-8"))
        execute(UPSTREAM_0148.read_text(encoding="utf-8"))

    down_sql = ROLLBACK_0147.read_text(encoding="utf-8")
    down_drop_sql = make_0147_down_drop(down_sql)

    try:
        execute("SET search_path TO public")
        execute("SET client_min_messages TO NOTICE")

        # ------------------------------------------------------------------
        # (a) crash-before-commit scenarios
        # ------------------------------------------------------------------
        reset_base()
        apply_0147_and_0148()

        execute(
            """
            INSERT INTO durable_jobs (job_id, type, queue)
            VALUES ('pr1195-crash', 'test', 'pr1195-crash-queue');
            """
        )

        # a1: claim succeeds inside the transaction, then the simulated crash
        # aborts it before COMMIT.
        execute("BEGIN")
        try:
            crashed_claim_rows = query(
                CLAIM_SQL,
                {
                    "queue": "pr1195-crash-queue",
                    "claim_limit": 1,
                    "worker": "worker-claim-crash",
                },
            )
        except Exception:
            execute("ROLLBACK")
            raise
        execute("ROLLBACK")

        if len(crashed_claim_rows) != 1:
            fail("The setup claim did not return exactly one claimed job")

        check(
            """
            EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-crash'
                AND status = 'pending'
                AND lease_epoch = 0
                AND lease_expires_at IS NULL
                AND worker_id IS NULL
                AND started_at IS NULL
            )
            AND NOT EXISTS (
              SELECT 1 FROM job_runs WHERE job_id = 'pr1195-crash'
            )
            """,
            "a1: crash before claim commit left no claim artifacts",
        )

        # A fresh, single-statement claim commits implicitly in autocommit mode.
        live_claim_rows = query(
            CLAIM_SQL,
            {
                "queue": "pr1195-crash-queue",
                "claim_limit": 1,
                "worker": "worker-live",
            },
        )
        if len(live_claim_rows) != 1:
            fail("The fresh claim after rollback did not return exactly one job")

        check(
            """
            EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-crash'
                AND status = 'running'
                AND lease_epoch = 1
                AND worker_id = 'worker-live'
                AND lease_expires_at IS NOT NULL
            )
            AND (SELECT count(*) FROM job_runs
                 WHERE job_id = 'pr1195-crash') = 1
            AND EXISTS (
              SELECT 1
              FROM job_runs
              WHERE job_id = 'pr1195-crash'
                AND attempt_number = 1
                AND worker_id = 'worker-live'
                AND status = 'running'
                AND lease_epoch = 1
            )
            """,
            "a1: fresh claim committed lease_epoch 1 and exactly one job_runs row",
        )

        run_id = scalar(
            """
            SELECT id
            FROM job_runs
            WHERE job_id = 'pr1195-crash'
            """
        )
        if run_id is None:
            fail("Could not find the job_runs row created by the fresh claim")
        run_id = int(run_id)

        complete_params = {
            "job_id": "pr1195-crash",
            "worker": "worker-live",
            "lease_epoch": 1,
            "duration_ms": 1234,
            "run_id": run_id,
        }

        # a2: COMPLETE performs all three writes, then the simulated crash
        # aborts the transaction before the outbox/completion commit.
        execute("BEGIN")
        try:
            crashed_complete_rows = query(COMPLETE_SQL, complete_params)
        except Exception:
            execute("ROLLBACK")
            raise
        execute("ROLLBACK")

        if len(crashed_complete_rows) != 1:
            fail("The setup COMPLETE did not return exactly one owned job")

        check(
            f"""
            EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-crash'
                AND status = 'running'
                AND lease_epoch = 1
                AND worker_id = 'worker-live'
                AND completed_at IS NULL
                AND lease_expires_at IS NOT NULL
            )
            AND EXISTS (
              SELECT 1
              FROM job_runs
              WHERE id = {run_id}
                AND job_id = 'pr1195-crash'
                AND status = 'running'
                AND completed_at IS NULL
                AND duration_ms IS NULL
            )
            AND (SELECT count(*) FROM job_outbox) = 0
            """,
            "a2: crash before outbox commit rolled back completion atomically",
        )

        completed_rows = query(COMPLETE_SQL, complete_params)
        if len(completed_rows) != 1:
            fail("Normal COMPLETE did not return exactly one owned job")

        check(
            f"""
            EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-crash'
                AND status = 'completed'
                AND lease_epoch = 1
                AND worker_id = 'worker-live'
                AND completed_at IS NOT NULL
                AND lease_expires_at IS NULL
            )
            AND EXISTS (
              SELECT 1
              FROM job_runs
              WHERE id = {run_id}
                AND status = 'completed'
                AND completed_at IS NOT NULL
                AND duration_ms = 1234
            )
            AND (SELECT count(*) FROM job_outbox
                 WHERE job_id = 'pr1195-crash') = 1
            AND EXISTS (
              SELECT 1
              FROM job_outbox
              WHERE job_id = 'pr1195-crash'
                AND lease_epoch = 1
                AND event_type = 'completed'
                AND published_at IS NULL
                AND payload->>'run_id' = '{run_id}'
            )
            """,
            "a2: normal completion wrote exactly one terminal outbox event",
        )

        original_outbox_id = scalar(
            """
            SELECT id FROM job_outbox WHERE job_id = 'pr1195-crash'
            """
        )
        if original_outbox_id is None:
            fail("The committed terminal outbox row was not found")
        original_outbox_id = int(original_outbox_id)

        repeated_complete_rows = query(COMPLETE_SQL, complete_params)
        if repeated_complete_rows:
            fail("Repeated COMPLETE unexpectedly reclaimed the completed job")

        check(
            f"""
            (SELECT count(*) FROM job_outbox
             WHERE job_id = 'pr1195-crash') = 1
            AND EXISTS (
              SELECT 1
              FROM job_outbox
              WHERE id = {original_outbox_id}
                AND job_id = 'pr1195-crash'
                AND lease_epoch = 1
                AND event_type = 'completed'
            )
            AND (SELECT count(*) FROM job_runs
                 WHERE job_id = 'pr1195-crash') = 1
            AND EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-crash'
                AND status = 'completed'
            )
            """,
            "a2: repeated completion did not duplicate the outbox event",
        )

        # ------------------------------------------------------------------
        # (b) 0147 rollback and clean re-apply
        # ------------------------------------------------------------------
        reset_base()
        apply_0147_and_0148()

        execute(
            """
            INSERT INTO durable_jobs (job_id, type)
            VALUES ('pr1195-rollback', 'rollback-test');

            INSERT INTO job_runs
              (job_id, attempt_number, worker_id, status, lease_epoch)
            VALUES
              ('pr1195-rollback', 1, 'rollback-worker', 'running', 0);

            INSERT INTO job_outbox
              (job_id, lease_epoch, event_type, payload)
            VALUES
              ('pr1195-rollback', 0, 'completed',
               '{"source":"rollback-test"}'::jsonb);
            """
        )

        # b1: this is the sole intentionally failing execution. It is the
        # psycopg equivalent of scoped psql ON_ERROR_STOP=off; capture the
        # exception, clear the aborted explicit transaction, and verify it.
        execute(
            "SELECT set_config('szl.allow_drop_with_rows', 'off', false)"
        )
        rollback_error = None
        try:
            execute(down_sql)
        except psycopg.Error as exc:
            rollback_error = str(exc)
            execute("ROLLBACK")

        if rollback_error is None:
            fail("0147_down.sql unexpectedly succeeded with an unpublished row")
        if "ROLLBACK_BLOCKED: job_outbox has 1 unpublished rows" not in rollback_error:
            fail("0147_down.sql failed for the wrong reason: " + rollback_error)

        check(
            """
            to_regclass('public.job_outbox') IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM job_outbox
              WHERE job_id = 'pr1195-rollback'
                AND lease_epoch = 0
                AND event_type = 'completed'
                AND published_at IS NULL
            )
            AND EXISTS (
              SELECT 1
              FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'durable_jobs'
                AND column_name = 'lease_epoch'
            )
            """,
            "b1: unpublished outbox data blocked 0147 rollback and was preserved",
        )

        # b2: with no unpublished rows, run the actual destructive companion.
        execute(
            """
            UPDATE job_outbox
            SET published_at = NOW()
            WHERE job_id = 'pr1195-rollback'
              AND published_at IS NULL;
            """
        )
        execute(down_drop_sql)

        check(
            """
            to_regclass('public.job_outbox') IS NULL
            AND NOT EXISTS (
              SELECT 1
              FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'durable_jobs'
                AND column_name IN ('lease_epoch', 'lease_expires_at')
            )
            AND NOT EXISTS (
              SELECT 1
              FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'job_runs'
                AND column_name = 'lease_epoch'
            )
            AND EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-rollback'
                AND type = 'rollback-test'
            )
            AND EXISTS (
              SELECT 1
              FROM job_runs
              WHERE job_id = 'pr1195-rollback'
                AND worker_id = 'rollback-worker'
            )
            """,
            "b2: destructive rollback dropped 0147 objects and preserved base rows",
        )

        # IF EXISTS on every destructive statement makes the companion safe to
        # invoke a second time, even though all 0147 objects are already gone.
        execute(down_drop_sql)
        check(
            """
            to_regclass('public.job_outbox') IS NULL
            AND EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-rollback'
            )
            """,
            "b2: 0147_down_drop is safe to run twice",
        )

        # b3: clean re-apply against the preserved 0027 rows.
        apply_0147_and_0148()
        check(
            """
            to_regclass('public.job_outbox') IS NOT NULL
            AND EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-rollback'
                AND lease_epoch = 0
                AND lease_expires_at IS NULL
            )
            AND EXISTS (
              SELECT 1
              FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'job_runs'
                AND column_name = 'lease_epoch'
            )
            AND (
              SELECT count(*)
              FROM information_schema.columns
              WHERE table_schema = 'public'
                AND table_name = 'job_outbox'
                AND column_name IN (
                  'publish_claim', 'publish_claimed_at', 'publish_attempts'
                )
            ) = 3
            AND (SELECT count(*) FROM job_outbox) = 0
            """,
            "b3: clean re-apply restored schema and defaulted existing rows to 0",
        )

        # Sentinels prove that the second application does not reset existing
        # lease or 0148 publishing state.
        execute(
            """
            UPDATE durable_jobs
            SET lease_epoch = 7
            WHERE job_id = 'pr1195-rollback';

            INSERT INTO job_outbox
              (job_id, lease_epoch, event_type, payload,
               published_at, publish_claim, publish_claimed_at, publish_attempts)
            VALUES
              ('pr1195-rollback', 7, 'completed', '{}'::jsonb,
               NOW(), 'keep-claim', NOW(), 2);
            """
        )
        apply_0147_and_0148()

        check(
            """
            EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-rollback'
                AND lease_epoch = 7
            )
            AND (SELECT count(*) FROM job_outbox) = 1
            AND EXISTS (
              SELECT 1
              FROM job_outbox
              WHERE job_id = 'pr1195-rollback'
                AND lease_epoch = 7
                AND publish_claim = 'keep-claim'
                AND publish_claimed_at IS NOT NULL
                AND publish_attempts = 2
                AND published_at IS NOT NULL
            )
            """,
            "b3: applying 0147 and 0148 a second time was an idempotent no-op",
        )

        # The staged, non-destructive down script is also safe twice when no
        # unpublished rows exist; its commented DROPs must remain inert.
        execute(down_sql)
        execute(down_sql)
        check(
            """
            to_regclass('public.job_outbox') IS NOT NULL
            AND EXISTS (
              SELECT 1 FROM job_outbox WHERE job_id = 'pr1195-rollback'
            )
            AND EXISTS (
              SELECT 1
              FROM durable_jobs
              WHERE job_id = 'pr1195-rollback'
                AND lease_epoch = 7
            )
            """,
            "b3: staged 0147_down.sql is safe to run twice",
        )

        execute(
            """
            DO $done$
            BEGIN
              RAISE NOTICE 'PASS test_pr1195_crash_and_rollback: all scenarios';
            END
            $done$;
            """
        )
    finally:
        conn.close()


if __name__ == "__main__":
    main()
