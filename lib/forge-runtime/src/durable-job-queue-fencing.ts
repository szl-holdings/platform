/**
 * Fencing and lease invariants for the durable job queue
 * (durable_jobs / job_runs, migration lib/db/drizzle/0027_durable_job_queue.sql).
 *
 * Invariant (EVOLVE US master adoption plan 2026-12-26, Section 2 adoption #7 /
 * Section 1 row 12; ten-test rehearsal plan TEST 6):
 *
 * 1. Fencing: every state-transition write against a running job is scoped to
 *    the claiming worker (worker_id) and the expected pre-state
 *    (status = 'running'), so a stale worker — one whose lease expired and
 *    whose job was reclaimed, or whose process restarted under a new
 *    worker id — can never commit a terminal or retry transition for an
 *    attempt it no longer owns ("stale workers cannot commit").
 * 2. Fail-closed: a fenced UPDATE that affects zero rows is a rejection,
 *    never a silent no-op. The stale attempt records the fence on its own
 *    job_runs row and touches no shared state (no completion event, no
 *    retry reset, no dead-letter insert, no publication).
 * 3. Leases: a running job's lease is its claim (worker_id) plus its
 *    heartbeat (last_heartbeat_at). Reclaim (lease sweeping) may only reset
 *    running jobs whose heartbeat is older than the lease timeout (or was
 *    never set), so a startup or periodic sweep never steals a live lease
 *    from a healthy worker. Bounded lease recovery is what lets a crashed
 *    worker's job be re-run without a second worker double-committing it.
 *
 * The fencing token is the claim identity: (job_id, worker_id) plus the
 * per-attempt job_runs.id (monotonic SERIAL). worker_id is unique per
 * DurableJobQueue instance (worker-<randomUUID>), so at any moment at most
 * one worker owns a job's running lease and only that worker's writes match
 * the fence. No schema change is required: the fence rides existing columns.
 *
 * This module is intentionally dependency-free (no database pool, no
 * workspace imports) so the invariant is unit-testable offline and the
 * invariant SQL is auditable in one place.
 */

/** Default lease timeout: heartbeat cadence is 15s, so a healthy worker
 * misses at least four beats before its lease may be reclaimed. */
export const DEFAULT_LEASE_TIMEOUT_MS = 60_000;

/** Minimum sane lease timeout: at least three 15s heartbeat beats. */
export const MIN_LEASE_TIMEOUT_MS = 45_000;

/** Cadence of the periodic lease sweep started by DurableJobQueue.start(). */
export const LEASE_SWEEP_INTERVAL_MS = 30_000;

export type FenceOutcome = 'committed' | 'fenced';

export interface ParameterizedSql {
  text: string;
  values: unknown[];
}

/**
 * Interpret the rowCount of a fenced UPDATE. Fail-closed: null (driver did
 * not report a count) and 0 (no row matched the fence) both mean the write
 * was rejected and the attempt is fenced.
 */
export function interpretFenceResult(rowCount: number | null | undefined): FenceOutcome {
  return typeof rowCount === 'number' && rowCount > 0 ? 'committed' : 'fenced';
}

/** Rejection message recorded on the fenced attempt's own job_runs row. */
export function fencedErrorMessage(jobId: string, workerId: string): string {
  return `fenced: worker ${workerId} no longer owns the lease on job ${jobId}`;
}

/** Terminal success transition; fenced by claim identity and running state. */
export function fencedCompleteJobUpdate(jobId: string, workerId: string): ParameterizedSql {
  return {
    text: [
      'UPDATE durable_jobs',
      "SET status = 'completed', completed_at = NOW(), updated_at = NOW()",
      "WHERE job_id = $1 AND worker_id = $2 AND status = 'running'",
    ].join(' '),
    values: [jobId, workerId],
  };
}

/** Run-row completion; guarded on the run's own running pre-state. */
export function fencedCompleteJobRunUpdate(runId: number, durationMs: number): ParameterizedSql {
  return {
    text: [
      'UPDATE job_runs',
      "SET status = 'completed', completed_at = NOW(), duration_ms = $1",
      "WHERE id = $2 AND status = 'running'",
    ].join(' '),
    values: [durationMs, runId],
  };
}

/** Failure record on the attempt's own run row (row identity is the scope). */
export function jobRunFailedUpdate(runId: number, durationMs: number, errorMsg: string): ParameterizedSql {
  return {
    text: [
      'UPDATE job_runs',
      "SET status = 'failed', completed_at = NOW(), duration_ms = $1, error = $2",
      'WHERE id = $3',
    ].join(' '),
    values: [durationMs, errorMsg, runId],
  };
}

/** In-flight heartbeat refresh; only the lease owner may keep a lease warm. */
export function fencedHeartbeatUpdate(jobId: string, workerId: string): ParameterizedSql {
  return {
    text: [
      'UPDATE durable_jobs',
      'SET last_heartbeat_at = NOW()',
      "WHERE job_id = $1 AND worker_id = $2 AND status = 'running'",
    ].join(' '),
    values: [jobId, workerId],
  };
}

/** Batch heartbeat refresh for one worker's active jobs only. */
export function fencedBatchHeartbeatUpdate(jobIds: string[], workerId: string): ParameterizedSql {
  return {
    text: [
      'UPDATE durable_jobs SET last_heartbeat_at = NOW()',
      "WHERE job_id = ANY($1::text[]) AND worker_id = $2 AND status = 'running'",
    ].join(' '),
    values: [jobIds, workerId],
  };
}

/** Retry transition (running -> pending with backoff); lease owner only. */
export function fencedRetryJobUpdate(
  jobId: string,
  workerId: string,
  newRetryCount: number,
  retryAt: Date,
  errorMsg: string,
): ParameterizedSql {
  return {
    text: [
      'UPDATE durable_jobs',
      "SET status = 'pending', retry_count = $1, scheduled_at = $2, error = $3,",
      'started_at = NULL, worker_id = NULL, updated_at = NOW()',
      "WHERE job_id = $4 AND worker_id = $5 AND status = 'running'",
    ].join(' '),
    values: [newRetryCount, retryAt, errorMsg, jobId, workerId],
  };
}

/** Dead-letter transition after retries are exhausted; lease owner only. */
export function fencedDeadLetterJobUpdate(
  jobId: string,
  workerId: string,
  errorMsg: string,
): ParameterizedSql {
  return {
    text: [
      'UPDATE durable_jobs',
      "SET status = 'dead_letter', completed_at = NOW(), error = $1, updated_at = NOW()",
      "WHERE job_id = $2 AND worker_id = $3 AND status = 'running'",
    ].join(' '),
    values: [errorMsg, jobId, workerId],
  };
}

/**
 * Lease sweep: reset only running jobs whose lease provably expired —
 * heartbeat older than the lease timeout, or never set (a pre-fencing
 * anomaly with no live lease to lose). Live leases are never stolen.
 */
export function leaseSweepUpdate(leaseTimeoutMs: number): ParameterizedSql {
  return {
    text: [
      'UPDATE durable_jobs',
      "SET status = 'pending', worker_id = NULL, started_at = NULL, updated_at = NOW()",
      "WHERE status = 'running'",
      'AND (last_heartbeat_at IS NULL',
      "OR last_heartbeat_at < NOW() - ($1::bigint * interval '1 millisecond'))",
    ].join(' '),
    values: [leaseTimeoutMs],
  };
}
