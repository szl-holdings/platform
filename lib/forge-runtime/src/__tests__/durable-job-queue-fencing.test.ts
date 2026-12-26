import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'vitest';
import {
  DEFAULT_LEASE_TIMEOUT_MS,
  LEASE_SWEEP_INTERVAL_MS,
  MIN_LEASE_TIMEOUT_MS,
  fencedBatchHeartbeatUpdate,
  fencedCompleteJobRunUpdate,
  fencedCompleteJobUpdate,
  fencedDeadLetterJobUpdate,
  fencedErrorMessage,
  fencedHeartbeatUpdate,
  fencedRetryJobUpdate,
  interpretFenceResult,
  jobRunFailedUpdate,
  leaseSweepUpdate,
} from '../durable-job-queue-fencing.js';

const here = dirname(fileURLToPath(import.meta.url));
const queueSource = readFileSync(join(here, '..', 'durable-job-queue.ts'), 'utf8');

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe('durable job queue fencing module', () => {
  it('treats only a positive rowCount as committed (fail-closed)', () => {
    assert.equal(interpretFenceResult(1), 'committed');
    assert.equal(interpretFenceResult(3), 'committed');
    assert.equal(interpretFenceResult(0), 'fenced');
    assert.equal(interpretFenceResult(null), 'fenced');
    assert.equal(interpretFenceResult(undefined), 'fenced');
  });

  it('scopes the job completion transition to the claiming worker and running pre-state', () => {
    const q = fencedCompleteJobUpdate('job-1', 'worker-a');
    assert.ok(q.text.includes("SET status = 'completed'"));
    assert.ok(q.text.includes("WHERE job_id = $1 AND worker_id = $2 AND status = 'running'"));
    assert.deepEqual(q.values, ['job-1', 'worker-a']);
  });

  it("guards run completion on the run's own running pre-state", () => {
    const q = fencedCompleteJobRunUpdate(7, 120);
    assert.ok(q.text.includes("SET status = 'completed'"));
    assert.ok(q.text.includes("WHERE id = $2 AND status = 'running'"));
    assert.deepEqual(q.values, [120, 7]);
  });

  it('scopes in-flight heartbeats to the lease owner', () => {
    const q = fencedHeartbeatUpdate('job-1', 'worker-a');
    assert.ok(q.text.includes('SET last_heartbeat_at = NOW()'));
    assert.ok(q.text.includes("WHERE job_id = $1 AND worker_id = $2 AND status = 'running'"));
    assert.deepEqual(q.values, ['job-1', 'worker-a']);
  });

  it('scopes batch heartbeats to one worker active jobs only', () => {
    const q = fencedBatchHeartbeatUpdate(['job-1', 'job-2'], 'worker-a');
    assert.ok(q.text.includes('job_id = ANY($1::text[])'));
    assert.ok(q.text.includes("AND worker_id = $2 AND status = 'running'"));
    assert.deepEqual(q.values, [['job-1', 'job-2'], 'worker-a']);
  });

  it('scopes the retry transition to the lease owner', () => {
    const retryAt = new Date('2026-12-26T17:30:00.000Z');
    const q = fencedRetryJobUpdate('job-1', 'worker-a', 2, retryAt, 'boom');
    assert.ok(q.text.includes("SET status = 'pending', retry_count = $1, scheduled_at = $2, error = $3,"));
    assert.ok(q.text.includes('started_at = NULL, worker_id = NULL'));
    assert.ok(q.text.includes("WHERE job_id = $4 AND worker_id = $5 AND status = 'running'"));
    assert.deepEqual(q.values, [2, retryAt, 'boom', 'job-1', 'worker-a']);
  });

  it('scopes the dead-letter transition to the lease owner', () => {
    const q = fencedDeadLetterJobUpdate('job-1', 'worker-a', 'boom');
    assert.ok(q.text.includes("SET status = 'dead_letter'"));
    assert.ok(q.text.includes("WHERE job_id = $2 AND worker_id = $3 AND status = 'running'"));
    assert.deepEqual(q.values, ['boom', 'job-1', 'worker-a']);
  });

  it('records failures on the attempt own run row without touching shared state', () => {
    const q = jobRunFailedUpdate(9, 250, 'boom');
    assert.ok(q.text.includes("SET status = 'failed'"));
    assert.ok(q.text.includes('error = $2'));
    assert.ok(q.text.includes('WHERE id = $3'));
    assert.deepEqual(q.values, [250, 'boom', 9]);
  });

  it('sweeps only expired or never-heartbeat running leases', () => {
    const q = leaseSweepUpdate(60_000);
    assert.ok(q.text.includes("SET status = 'pending', worker_id = NULL, started_at = NULL"));
    assert.ok(q.text.includes("WHERE status = 'running'"));
    assert.ok(q.text.includes('last_heartbeat_at IS NULL'));
    assert.ok(q.text.includes("OR last_heartbeat_at < NOW() - ($1::bigint * interval '1 millisecond')"));
    // The reclaim stays conditional: the lease predicate must gate the sweep.
    assert.ok(q.text.includes("WHERE status = 'running' AND"));
    assert.deepEqual(q.values, [60_000]);
  });

  it('keeps lease constants heartbeat-safe', () => {
    // Heartbeat cadence in DurableJobQueue.updateHeartbeats is 15s.
    assert.ok(MIN_LEASE_TIMEOUT_MS >= 3 * 15_000);
    assert.ok(DEFAULT_LEASE_TIMEOUT_MS >= MIN_LEASE_TIMEOUT_MS);
    assert.ok(LEASE_SWEEP_INTERVAL_MS <= DEFAULT_LEASE_TIMEOUT_MS);
  });

  it('names the worker and job in fence rejection messages', () => {
    const msg = fencedErrorMessage('job-1', 'worker-a');
    assert.ok(msg.includes('job-1'));
    assert.ok(msg.includes('worker-a'));
  });
});

describe('durable job queue wiring (source contract)', () => {
  it('routes every claim-scoped write through the fencing module', () => {
    assert.ok(queueSource.includes('./durable-job-queue-fencing.js'));
    assert.ok(queueSource.includes('fencedCompleteJobUpdate('));
    assert.ok(queueSource.includes('fencedCompleteJobRunUpdate('));
    assert.ok(queueSource.includes('fencedHeartbeatUpdate('));
    assert.ok(queueSource.includes('fencedBatchHeartbeatUpdate('));
    assert.ok(queueSource.includes('fencedRetryJobUpdate('));
    assert.ok(queueSource.includes('fencedDeadLetterJobUpdate('));
    assert.ok(queueSource.includes('leaseSweepUpdate('));
    assert.ok(queueSource.includes('jobRunFailedUpdate('));
  });

  it('checks the fence fail-closed at every transition site', () => {
    // heartbeat, completion, retry, dead-letter: four fenced write sites.
    assert.ok(countOccurrences(queueSource, 'interpretFenceResult(') >= 4);
  });

  it('records fenced attempts instead of silently dropping them', () => {
    // One definition plus at least the completion, retry and dead-letter
    // call sites.
    assert.ok(countOccurrences(queueSource, 'recordFencedAttempt') >= 4);
  });

  it('contains no unfenced claim-scoped transition SQL', () => {
    // Legacy unfenced statements that allowed a stale worker to complete,
    // reset, dead-letter or heartbeat a job it no longer owned.
    assert.ok(
      !queueSource.includes("SET status = 'completed', completed_at = NOW(), updated_at = NOW() WHERE job_id = $1"),
    );
    assert.ok(!queueSource.includes('SET last_heartbeat_at = NOW() WHERE job_id = $1'));
    assert.ok(!queueSource.includes("WHERE job_id = ANY($1::text[]) AND status = 'running'"));
    assert.ok(!queueSource.includes('WHERE job_id = $4'));
    assert.ok(
      !queueSource.includes(
        "SET status = 'dead_letter', completed_at = NOW(), error = $1, updated_at = NOW() WHERE job_id = $2",
      ),
    );
    assert.ok(!queueSource.includes('worker_id = NULL, started_at = NULL'));
    assert.ok(!queueSource.includes('started_at = NULL, worker_id = NULL'));
    assert.ok(!queueSource.includes('duration_ms = $1 WHERE id = $2'));
    assert.ok(!queueSource.includes('error = $2 WHERE id = $3'));
  });

  it('runs the lease sweep periodically and stops it on shutdown', () => {
    assert.ok(countOccurrences(queueSource, 'LEASE_SWEEP_INTERVAL_MS') >= 2);
    assert.ok(countOccurrences(queueSource, 'leaseSweepTimer') >= 3);
    assert.ok(queueSource.includes('clearInterval(this.leaseSweepTimer)'));
  });
});
