import { serverTelemetry } from '@szl-holdings/observability';
import { randomUUID } from 'node:crypto';
import type { WsPublishFn } from './job-queue.js';
import { logger } from './logger.js';

/**
 * Job status lifecycle:
 *   pending    → ready to be claimed (new jobs, retried jobs after backoff)
 *   waiting    → blocked on dependency job(s) completing
 *   running    → claimed by a worker, handler executing
 *   completed  → handler finished successfully (terminal)
 *   cancelled  → cancelled before execution (terminal)
 *   dead_letter → exhausted all retries; payload preserved for replay (terminal)
 *
 * The "failed" status is reserved in the enum for intermediate use during
 * retry-eligibility checks only. Production jobs move from running → pending
 * (with backoff) until maxRetries is exhausted, then → dead_letter. Use
 * dead_letter for terminal failure visibility and DLQ dashboard queries.
 */
export type JobStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'failed'
  | 'dead_letter'
  | 'cancelled'
  | 'waiting';
export type JobPriority = 'critical' | 'high' | 'normal' | 'low';

const PRIORITY_VALUES: Record<JobPriority, number> = {
  critical: 10,
  high: 30,
  normal: 50,
  low: 80,
};

export interface DurableJobOptions {
  queue?: string;
  priority?: JobPriority;
  maxRetries?: number;
  retryDelayMs?: number;
  scheduledAt?: Date;
  parentJobId?: string;
  dependsOn?: string[];
  metadata?: Record<string, unknown>;
}

export interface DurableJob<T = unknown> {
  id: string;
  type: string;
  queue: string;
  priority: number;
  payload: T;
  status: JobStatus;
  retryCount: number;
  maxRetries: number;
  retryDelayMs: number;
  scheduledAt: Date;
  startedAt?: Date;
  completedAt?: Date;
  error?: string;
  parentJobId?: string;
  dependsOn: string[];
  metadata: Record<string, unknown>;
  createdAt: Date;
}

type JobHandler<T = unknown> = (job: DurableJob<T>, ctx: JobExecutionContext) => Promise<void>;

export interface JobExecutionContext {
  spawnChild: <T>(type: string, payload: T, opts?: DurableJobOptions) => Promise<DurableJob<T>>;
  log: (msg: string, data?: Record<string, unknown>) => void;
  /** Await before further work. A rejected renewal means this attempt must stop. */
  heartbeat: () => Promise<void>;
}

export interface QueueConfig {
  concurrency: number;
  pollIntervalMs?: number;
}

export type AnyPool = {
  query: (
    text: string,
    values?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
};

const DEFAULT_QUEUE_CONFIGS: Record<string, QueueConfig> = {
  critical: { concurrency: 10, pollIntervalMs: 500 },
  high: { concurrency: 8, pollIntervalMs: 1000 },
  default: { concurrency: 5, pollIntervalMs: 2000 },
  low: { concurrency: 2, pollIntervalMs: 5000 },
  agents: { concurrency: 3, pollIntervalMs: 2000 },
};

// Both the resolver and the final claim use the same parent set. A malformed
// legacy row must neither run nor abort the scan for other jobs.
const DEPENDENCY_ROWS = `jsonb_array_elements(
  CASE WHEN jsonb_typeof(child.depends_on) = 'array' THEN child.depends_on ELSE '[]'::jsonb END
) AS requirement(value)`;

const DEPENDENCIES_COMPLETE = `jsonb_typeof(child.depends_on) = 'array'
  AND NOT EXISTS (
    SELECT 1 FROM ${DEPENDENCY_ROWS}
    LEFT JOIN durable_jobs AS parent ON parent.job_id = (requirement.value #>> '{}')
    WHERE jsonb_typeof(requirement.value) <> 'string'
       OR (requirement.value #>> '{}') ~ '^[[:space:]]*$'
       OR parent.status IS DISTINCT FROM 'completed'
  )`;

const DEPENDENCY_FAILED = `EXISTS (
  SELECT 1 FROM ${DEPENDENCY_ROWS}
  JOIN durable_jobs AS parent ON parent.job_id = (requirement.value #>> '{}')
  WHERE jsonb_typeof(requirement.value) = 'string'
    AND parent.status IN ('dead_letter', 'failed', 'cancelled')
)`;

// NOW() is fixed at transaction start. A plain UPDATE predicate can also run
// before a row-lock wait. Lock the exact attempt first, then sample wall time.
// Only parameter positions are interpolated. The values remain bound by pg.
function lockAttempt(first: 1 | 2 | 4): string {
  return `SELECT job_id, lease_expires_at FROM durable_jobs
    WHERE job_id = $${first} AND status = 'running'
      AND worker_id = $${first + 1} AND lease_epoch = $${first + 2}
    FOR UPDATE`;
}

function liveAttemptId(first: 1 | 2 | 4): string {
  return `(WITH locked AS MATERIALIZED (${lockAttempt(first)})
    SELECT job_id FROM locked WHERE lease_expires_at > clock_timestamp())`;
}

// Use the same post-lock timestamp for expiry, the heartbeat and its new TTL.
function renewLockedAttempts(lockQuery: string): string {
  return `WITH locked AS MATERIALIZED (${lockQuery}), checked AS MATERIALIZED (
    SELECT job_id, lease_expires_at, clock_timestamp() AS checked_at FROM locked
  )
  UPDATE durable_jobs AS job
  SET last_heartbeat_at = checked.checked_at,
      lease_expires_at = checked.checked_at + INTERVAL '60 seconds'
  FROM checked
  WHERE job.job_id = checked.job_id AND checked.lease_expires_at > checked.checked_at`;
}

const RENEW_ATTEMPT = renewLockedAttempts(lockAttempt(1));
const RENEW_ACTIVE_ATTEMPTS = renewLockedAttempts(`SELECT job.job_id, job.lease_expires_at
  FROM unnest($1::text[], $2::int[]) AS lease(job_id, lease_epoch)
  JOIN durable_jobs AS job ON job.job_id = lease.job_id AND job.lease_epoch = lease.lease_epoch
  WHERE job.status = 'running' AND job.worker_id = $3
  ORDER BY job.job_id FOR UPDATE OF job`);

function validateDependencies(value: unknown): asserts value is string[] {
  if (
    !Array.isArray(value) ||
    Array.from(value).some((id) => typeof id !== 'string' || !id.trim())
  ) {
    throw new TypeError('Job dependencies must be an array of nonempty job IDs');
  }
}

export interface JobOutboxEvent {
  id: number;
  jobId: string;
  leaseEpoch: number;
  eventType: string;
  payload: Record<string, unknown>;
  createdAt: Date;
  publishAttempts: number;
}

/** Delivers one outbox event. Throwing (or rejecting) leaves the event unpublished for retry. */
export type JobOutboxSink = (event: JobOutboxEvent) => Promise<void> | void;

export interface PublishOutboxOptions {
  /** Maximum rows claimed per pass. Default 50. */
  batchSize?: number;
  /** Seconds before an unfinished claim can be taken by another publisher. Default 60. */
  claimTimeoutSeconds?: number;
}

export interface PublishOutboxResult {
  claimed: number;
  published: number;
  failed: number;
}

/**
 * Drain unpublished job_outbox rows to a sink, at least once.
 *
 * One statement claims a batch: unpublished rows whose claim is absent or older
 * than the claim timeout, locked with FOR UPDATE SKIP LOCKED so concurrent
 * publishers take disjoint batches. Each delivered event is marked published
 * only while this publisher still holds its claim. A sink failure releases the
 * claim immediately so the next pass retries it. A crash after delivery but
 * before the mark causes redelivery after the claim expires, so sinks must be
 * idempotent on (jobId, leaseEpoch, eventType).
 */
export async function publishJobOutbox(
  pool: AnyPool,
  sink: JobOutboxSink,
  options: PublishOutboxOptions = {},
): Promise<PublishOutboxResult> {
  const batchSize = Math.max(1, Math.min(Math.floor(options.batchSize ?? 50), 1000));
  const claimTimeout = Math.max(1, Math.floor(options.claimTimeoutSeconds ?? 60));
  const claim = randomUUID();

  const claimed = await pool.query(
    'WITH candidate AS (' +
      ' SELECT id FROM job_outbox' +
      ' WHERE published_at IS NULL' +
      " AND (publish_claimed_at IS NULL OR publish_claimed_at <= NOW() - ($3::int * INTERVAL '1 second'))" +
      ' ORDER BY id' +
      ' LIMIT $2' +
      ' FOR UPDATE SKIP LOCKED' +
      ' )' +
      ' UPDATE job_outbox AS o' +
      ' SET publish_claim = $1, publish_claimed_at = NOW(), publish_attempts = o.publish_attempts + 1' +
      ' FROM candidate WHERE o.id = candidate.id' +
      ' RETURNING o.id, o.job_id, o.lease_epoch, o.event_type, o.payload, o.created_at, o.publish_attempts',
    [claim, batchSize, claimTimeout],
  );

  const rows = [...claimed.rows].sort((a, b) => Number(a.id) - Number(b.id));
  let published = 0;
  let failed = 0;
  for (const row of rows) {
    const payloadRaw = row.payload;
    const payload =
      typeof payloadRaw === 'string'
        ? (JSON.parse(payloadRaw) as Record<string, unknown>)
        : ((payloadRaw ?? {}) as Record<string, unknown>);
    const event: JobOutboxEvent = {
      id: Number(row.id),
      jobId: String(row.job_id),
      leaseEpoch: Number(row.lease_epoch),
      eventType: String(row.event_type),
      payload,
      createdAt: row.created_at instanceof Date ? row.created_at : new Date(String(row.created_at)),
      publishAttempts: Number(row.publish_attempts),
    };
    try {
      await sink(event);
    } catch {
      failed += 1;
      await pool.query(
        'UPDATE job_outbox SET publish_claim = NULL, publish_claimed_at = NULL' +
          ' WHERE id = $1 AND publish_claim = $2 AND published_at IS NULL',
        [event.id, claim],
      );
      continue;
    }
    const marked = await pool.query(
      'UPDATE job_outbox SET published_at = NOW(), publish_claim = NULL, publish_claimed_at = NULL' +
        ' WHERE id = $1 AND publish_claim = $2 AND published_at IS NULL RETURNING id',
      [event.id, claim],
    );
    if (marked.rows.length > 0) published += 1;
  }
  return { claimed: rows.length, published, failed };
}

export class DurableJobQueue {
  private handlers = new Map<string, JobHandler>();
  private pool: AnyPool | null = null;
  private workerId: string;
  private isRunning = false;
  private isShuttingDown = false;
  // The same worker can reclaim a job while its expired handler is still unwinding.
  // Keep every run visible to shutdown, even when two runs share the job ID.
  private activeJobs = new Map<number, Promise<void>>();
  private pollTimers: ReturnType<typeof setInterval>[] = [];
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private publishFn?: WsPublishFn;
  private queueConfigs: Map<string, QueueConfig>;
  private queueConcurrency = new Map<string, number>();
  private leaseEpochs = new Map<string, number>();
  private pollingQueues = new Set<string>();
  private outboxSink?: JobOutboxSink;
  private outboxPublishing = false;

  constructor() {
    this.workerId = `worker-${randomUUID().slice(0, 8)}`;
    this.queueConfigs = new Map(Object.entries(DEFAULT_QUEUE_CONFIGS));
  }

  private async getPool(): Promise<AnyPool> {
    if (!this.pool) {
      const dbModule = await import('@szl-holdings/db');
      this.pool = dbModule.pool as unknown as AnyPool;
    }
    return this.pool;
  }

  setPublishFn(fn: WsPublishFn): void {
    this.publishFn = fn;
  }

  configureQueue(name: string, config: QueueConfig): void {
    this.queueConfigs.set(name, config);
  }

  register<T>(type: string, handler: JobHandler<T>): void {
    this.handlers.set(type, handler as JobHandler);
    logger.debug({ type }, 'DurableJobQueue: handler registered');
  }

  async enqueue<T>(
    type: string,
    payload: T,
    options: DurableJobOptions = {},
  ): Promise<DurableJob<T>> {
    return this.insertJob(await this.getPool(), type, payload, options);
  }

  private async insertJob<T>(
    pool: AnyPool,
    type: string,
    payload: T,
    options: DurableJobOptions,
    lease?: { epoch: number; lost: () => never },
  ): Promise<DurableJob<T>> {
    const jobId = `${type}-${Date.now()}-${randomUUID().slice(0, 8)}`;
    const queue = options.queue ?? 'default';
    const priorityStr = options.priority ?? 'normal';
    const priorityValue = PRIORITY_VALUES[priorityStr] ?? 50;
    const maxRetries = options.maxRetries ?? 3;
    const retryDelayMs = options.retryDelayMs ?? 1000;
    const scheduledAt = options.scheduledAt ?? new Date();
    const dependsOn = options.dependsOn === undefined ? [] : options.dependsOn;
    validateDependencies(dependsOn);

    // A handler may outlive a lease before its next heartbeat. Lock the
    // exact claim and check wall time *after* any lock wait. Ordinary enqueue
    // accepts a parent ID as metadata without requiring a running parent.
    const owner = lease
      ? `, owner AS MATERIALIZED (
           SELECT lease_expires_at FROM durable_jobs
           WHERE job_id = $9 AND status = 'running'
             AND worker_id = $12 AND lease_epoch = $13
           FOR UPDATE
         )`
      : '';
    const result = await pool.query(
      `WITH initial AS (
         SELECT CASE WHEN ${DEPENDENCY_FAILED} THEN 'cancelled'
                     WHEN ${DEPENDENCIES_COMPLETE} THEN 'pending'
                     ELSE 'waiting' END AS status
         FROM (SELECT $10::jsonb AS depends_on) AS child
       )${owner}
       INSERT INTO durable_jobs
         (job_id, type, queue, priority, payload, status, max_retries, retry_delay_ms,
          scheduled_at, parent_job_id, depends_on, metadata, error, created_at, updated_at)
       SELECT $1, $2, $3, $4, $5, initial.status, $6, $7, $8, $9, $10, $11,
              CASE WHEN initial.status = 'cancelled' THEN 'dependency failed or dead-lettered' END,
              NOW(), NOW()
       FROM initial
       ${lease ? 'CROSS JOIN owner WHERE owner.lease_expires_at > clock_timestamp()' : ''}
       RETURNING *`,
      [
        jobId,
        type,
        queue,
        priorityValue,
        JSON.stringify(payload),
        maxRetries,
        retryDelayMs,
        scheduledAt,
        options.parentJobId ?? null,
        JSON.stringify(dependsOn),
        JSON.stringify(options.metadata ?? {}),
        ...(lease ? [this.workerId, lease.epoch] : []),
      ],
    );

    if (lease && (result.rowCount !== 1 || !result.rows[0])) lease.lost();
    const job = this.rawRowToJob<T>(result.rows[0]!);

    logger.debug({ jobId, type, queue, priority: priorityStr }, 'DurableJobQueue: job enqueued');

    this.publishFn?.('job-queue', 'enqueued', { id: jobId, type, queue, status: job.status });

    if (this.isRunning) {
      setImmediate(() => this.pollQueue(queue));
    }

    return job;
  }

  async start(): Promise<void> {
    if (this.isRunning || this.isShuttingDown) return;
    this.isRunning = true;

    await this.recoverStaleJobs();
    if (this.isShuttingDown) return;
    await this.resolveWaitingJobs();
    if (this.isShuttingDown) return;

    for (const [queueName, config] of this.queueConfigs) {
      const intervalMs = config.pollIntervalMs ?? 2000;
      const timer = setInterval(() => {
        if (!this.isShuttingDown) {
          this.pollQueue(queueName).catch((err) => {
            logger.warn({ err, queue: queueName }, 'DurableJobQueue: poll error');
          });
        }
      }, intervalMs);
      this.pollTimers.push(timer);
    }

    this.heartbeatTimer = setInterval(() => {
      // Reconcile cancellation chains even when no other job finishes.
      void this.resolveWaitingJobs();
      this.updateHeartbeats().catch((err) => {
        logger.warn({ err }, 'DurableJobQueue: heartbeat update failed');
      });
      // A worker that died without a restart of this process still loses its
      // lease; reclaim only expired leases, never a live one.
      this.recoverStaleJobs().catch((err) => {
        logger.warn({ err }, 'DurableJobQueue: periodic lease recovery failed');
      });
      this.drainOutbox().catch((err) => {
        logger.warn({ err }, 'DurableJobQueue: outbox publish failed');
      });
    }, 15_000);

    logger.info(
      { workerId: this.workerId, queues: [...this.queueConfigs.keys()] },
      'DurableJobQueue: started',
    );
  }

  private async recoverStaleJobs(): Promise<void> {
    try {
      const pool = await this.getPool();

      // Recover only leases that have expired. A live worker keeps its lease
      // by heartbeat; reclaiming every running row would steal in-flight work.
      const result = await pool.query(
        `WITH expired AS (
           UPDATE durable_jobs
           SET status = 'pending', worker_id = NULL, started_at = NULL,
               lease_expires_at = NULL, updated_at = NOW()
           WHERE status = 'running'
             AND (lease_expires_at IS NULL OR lease_expires_at <= NOW())
           RETURNING job_id, lease_epoch
         ), closed AS (
           UPDATE job_runs AS run
           SET status = 'failed', completed_at = NOW(),
               error = COALESCE(run.error, 'lease expired before the attempt finished')
           FROM expired
           WHERE run.job_id = expired.job_id
             AND run.status = 'running'
             AND (run.lease_epoch IS NULL OR run.lease_epoch = expired.lease_epoch)
           RETURNING run.id
         )
         SELECT job_id FROM expired`,
      );

      const recovered = result.rows.length;
      if (recovered > 0) {
        logger.info({ recovered }, 'DurableJobQueue: recovered orphaned running jobs on startup');
      }
    } catch (err) {
      logger.warn({ err }, 'DurableJobQueue: stale job recovery failed (non-fatal)');
    }
  }

  private async resolveWaitingJobs(): Promise<void> {
    try {
      const pool = await this.getPool();

      await pool.query(
        `UPDATE durable_jobs AS child SET status = 'pending', updated_at = NOW()
         WHERE child.status = 'waiting' AND ${DEPENDENCIES_COMPLETE}`,
      );

      await pool.query(
        `UPDATE durable_jobs AS child
         SET status = 'cancelled',
             error = 'dependency failed or dead-lettered',
             updated_at = NOW()
         WHERE child.status IN ('waiting', 'pending')
           AND child.depends_on <> '[]'::jsonb
           AND ${DEPENDENCY_FAILED}`,
      );
    } catch (err) {
      logger.warn({ err }, 'DurableJobQueue: waiting job resolution failed (non-fatal)');
    }
  }

  private async pollQueue(queueName: string): Promise<void> {
    if (this.isShuttingDown || this.pollingQueues.has(queueName)) return;

    const config = this.queueConfigs.get(queueName) ?? DEFAULT_QUEUE_CONFIGS.default!;
    const currentConcurrency = this.queueConcurrency.get(queueName) ?? 0;

    if (currentConcurrency >= config.concurrency) return;

    const slots = config.concurrency - currentConcurrency;

    // Reserve the poll lane before awaiting the database (#1179). Interval ticks and
    // enqueue/completion callbacks must not claim the same local capacity.
    this.pollingQueues.add(queueName);
    try {
      const pool = await this.getPool();
      if (this.isShuttingDown) return;

      // One statement on one connection. A rejected attempt insert rolls back the whole
      // claim, and the job_id join pairs each handler with its own returned attempt ID.
      const result = await pool.query(
        `WITH claimed AS (
           SELECT child.job_id FROM durable_jobs AS child
           WHERE child.queue = $1
             AND child.status IN ('pending', 'waiting')
             AND child.scheduled_at <= NOW()
             AND ${DEPENDENCIES_COMPLETE}
           ORDER BY child.priority, child.scheduled_at, child.job_id
           LIMIT $2
           FOR UPDATE SKIP LOCKED
         ), started AS (
           UPDATE durable_jobs AS job
             SET status = 'running',
                 started_at = NOW(),
                 worker_id = $3,
                 last_heartbeat_at = NOW(),
                 lease_epoch = job.lease_epoch + 1,
                 lease_expires_at = NOW() + INTERVAL '60 seconds',
                 updated_at = NOW()
           FROM claimed
           WHERE job.job_id = claimed.job_id
           RETURNING job.*
         ), attempts AS (
           INSERT INTO job_runs (job_id, attempt_number, worker_id, started_at, status, lease_epoch)
           SELECT job_id, retry_count + 1, worker_id, started_at, 'running', lease_epoch FROM started
           RETURNING job_id, id
         )
         SELECT started.*, attempts.id AS run_id
         FROM started JOIN attempts USING (job_id)
         ORDER BY started.priority, started.scheduled_at, started.job_id`,
        [queueName, slots, this.workerId],
      );

      for (const row of result.rows) {
        // Shutdown may have started during the claim or inside a previous
        // handler. Never start new work after the drain began. Unstarted runs
        // have no heartbeat and are reclaimed by the existing expiry sweep.
        if (this.isShuttingDown) {
          logger.warn({ queue: queueName }, 'DurableJobQueue: leaving undispatched leases to expire');
          break;
        }
        const job = this.rawRowToJob(row);
        const runId = row.run_id as number;
        // An attempt owns the epoch returned with its run, never a later one.
        const epoch = Number(row.lease_epoch);
        this.leaseEpochs.set(job.id, epoch);

        this.queueConcurrency.set(queueName, (this.queueConcurrency.get(queueName) ?? 0) + 1);

        const execution = this.executeJob(job, runId, epoch, pool)
          .catch((err: unknown) => {
            // Only handler errors may select retry or dead-letter. An unacknowledged
            // terminal statement may have committed. Never guess its outcome here.
            logger.error(
              { jobId: job.id, runId, epoch, errorType: err instanceof Error ? err.name : 'unknown' },
              'DurableJobQueue: finalization error; any uncommitted run recovers on lease expiry',
            );
          })
          .finally(() => {
            this.queueConcurrency.set(
              queueName,
              Math.max(0, (this.queueConcurrency.get(queueName) ?? 1) - 1),
            );
            this.activeJobs.delete(runId);
            if (this.leaseEpochs.get(job.id) === epoch) this.leaseEpochs.delete(job.id);
            if (!this.isShuttingDown) {
              setImmediate(() => this.pollQueue(queueName));
            }
          });

        this.activeJobs.set(runId, execution);
      }
    } catch (err) {
      logger.warn({ err, queue: queueName }, 'DurableJobQueue: poll failed');
    } finally {
      this.pollingQueues.delete(queueName);
    }
  }

  private async executeJob(
    job: DurableJob,
    runId: number,
    epoch: number,
    pool: AnyPool,
  ): Promise<void> {
    const handler = this.handlers.get(job.type);
    const start = Date.now();

    if (!handler) {
      await this.handleFailure(
        job,
        runId,
        epoch,
        pool,
        new Error(`No handler registered for job type: ${job.type}`),
        start,
      );
      return;
    }

    // Once this attempt loses its lease, even a handler that catches the
    // rejection cannot report success or schedule a retry for the new owner.
    const parentJobId = job.id;
    let leaseLost = false;
    const loseLease = (): never => {
      leaseLost = true;
      if (this.leaseEpochs.get(parentJobId) === epoch) this.leaseEpochs.delete(parentJobId);
      logger.warn({ jobId: parentJobId, runId, epoch }, 'DurableJobQueue: could not confirm ownership');
      throw new Error('Durable job lease lost');
    };
    const ctx: JobExecutionContext = {
      spawnChild: async <T>(type: string, payload: T, opts?: DurableJobOptions) => {
        if (leaseLost) throw new Error('Durable job lease lost');
        return this.insertJob(pool, type, payload, { ...opts, parentJobId }, { epoch, lost: loseLease });
      },
      log: (msg: string, data?: Record<string, unknown>) => {
        logger.info({ jobId: job.id, jobType: job.type, ...data }, `[job] ${msg}`);
      },
      heartbeat: async () => {
        if (leaseLost) throw new Error('Durable job lease lost');
        try {
          const renewed = await pool.query(RENEW_ATTEMPT, [job.id, this.workerId, epoch]);
          if (renewed.rowCount === 1) return;
        } catch {
          // A rejected query may have committed without returning its acknowledgement.
          // Leave recovery to lease expiry, just as for a zero-row renewal.
        }
        loseLease();
      },
    };

    try {
      await handler(job, ctx);
      if (leaseLost) return;
    } catch (err) {
      if (leaseLost) return;
      await this.handleFailure(job, runId, epoch, pool, err, start);
      return;
    }

    const durationMs = Date.now() - start;

    const completed = await pool.query(
      `WITH owned AS (
         UPDATE durable_jobs
         SET status = 'completed', completed_at = NOW(), updated_at = NOW(), lease_expires_at = NULL
         WHERE job_id = ${liveAttemptId(1)}
         RETURNING job_id, lease_epoch
       ), finished AS (
         UPDATE job_runs
         SET status = 'completed', completed_at = NOW(), duration_ms = $4
         WHERE id = $5 AND EXISTS (SELECT 1 FROM owned)
         RETURNING id
       ),
       queued AS (
       INSERT INTO job_outbox (job_id, lease_epoch, event_type, payload)
       SELECT job_id, lease_epoch, 'completed', jsonb_build_object('run_id', $5::bigint)
       FROM owned
       ON CONFLICT (job_id, lease_epoch, event_type) DO NOTHING
       RETURNING id
     )
     SELECT job_id FROM owned`,
      [job.id, this.workerId, epoch, durationMs, runId],
    );
    if (completed.rows.length === 0) {
      logger.warn(
        { jobId: job.id, workerId: this.workerId, epoch },
        'DurableJobQueue: stale completion rejected by lease fence',
      );
      return;
    }

    logger.debug({ jobId: job.id, type: job.type, durationMs }, 'DurableJobQueue: job completed');

    serverTelemetry.recordBusinessEvent({
      type: 'job_completed',
      domain: job.type,
      durationMs,
      success: true,
      metadata: { jobId: job.id, queue: job.queue },
    });

    this.publishFn?.('job-queue', 'completed', { id: job.id, type: job.type, durationMs });

    await this.resolveWaitingJobs();
  }

  private async handleFailure(
    job: DurableJob,
    runId: number,
    epoch: number,
    pool: AnyPool,
    err: unknown,
    startMs: number,
  ): Promise<void> {
    const durationMs = Date.now() - startMs;
    const errorMsg = err instanceof Error ? err.message : String(err);
    const newRetryCount = job.retryCount + 1;

    if (newRetryCount <= job.maxRetries) {
      const backoffMs = Math.min(job.retryDelayMs * 2 ** (newRetryCount - 1), 300_000);
      const retryAt = new Date(Date.now() + backoffMs);

      const retried = await pool.query(
        `WITH owned AS (
           UPDATE durable_jobs
           SET status = 'pending', retry_count = $1, scheduled_at = $2, error = $3,
               started_at = NULL, worker_id = NULL, lease_expires_at = NULL, updated_at = NOW()
           WHERE job_id = ${liveAttemptId(4)}
           RETURNING job_id, lease_epoch
         ), finished AS (
           UPDATE job_runs
           SET status = 'failed', completed_at = NOW(), duration_ms = $7, error = $3
           WHERE id = $8 AND EXISTS (SELECT 1 FROM owned)
           RETURNING id
         ),
         queued AS (
         INSERT INTO job_outbox (job_id, lease_epoch, event_type, payload)
         SELECT job_id, lease_epoch, 'retry', jsonb_build_object('run_id', $8::bigint)
         FROM owned
         ON CONFLICT (job_id, lease_epoch, event_type) DO NOTHING
         RETURNING id
       )
       SELECT job_id FROM owned`,
        [newRetryCount, retryAt, errorMsg, job.id, this.workerId, epoch, durationMs, runId],
      );
      if (retried.rows.length === 0) {
        logger.warn(
          { jobId: job.id, workerId: this.workerId, epoch },
          'DurableJobQueue: stale failure rejected by lease fence',
        );
        return;
      }

      logger.warn(
        { jobId: job.id, type: job.type, attempt: newRetryCount, backoffMs, err },
        'DurableJobQueue: job failed, retrying',
      );

      serverTelemetry.recordBusinessEvent({
        type: 'job_retry',
        domain: job.type,
        success: false,
        metadata: { jobId: job.id, attempt: newRetryCount, error: errorMsg },
      });
    } else {
      const dead = await pool.query(
        `WITH owned AS (
           UPDATE durable_jobs
           SET status = 'dead_letter', completed_at = NOW(), error = $1, lease_expires_at = NULL, updated_at = NOW()
           WHERE job_id = ${liveAttemptId(2)}
           RETURNING job_id, lease_epoch
         ), finished AS (
           UPDATE job_runs
           SET status = 'failed', completed_at = NOW(), duration_ms = $5, error = $1
           WHERE id = $6 AND EXISTS (SELECT 1 FROM owned)
           RETURNING id
         ), buried AS (
           INSERT INTO dead_letter_queue
             (original_job_id, type, queue, payload, error, retry_count, max_retries, failed_at, first_failed_at)
           SELECT $2, $7, $8, $9::jsonb, $1, $10, $11, NOW(), NOW()
           FROM owned
           RETURNING id
         ),
         queued AS (
         INSERT INTO job_outbox (job_id, lease_epoch, event_type, payload)
         SELECT job_id, lease_epoch, 'dead_letter', jsonb_build_object('run_id', $6::bigint)
         FROM owned
         ON CONFLICT (job_id, lease_epoch, event_type) DO NOTHING
         RETURNING id
       )
       SELECT job_id FROM owned`,
        [
          errorMsg,
          job.id,
          this.workerId,
          epoch,
          durationMs,
          runId,
          job.type,
          job.queue,
          JSON.stringify(job.payload),
          newRetryCount - 1,
          job.maxRetries,
        ],
      );
      if (dead.rows.length === 0) {
        logger.warn(
          { jobId: job.id, workerId: this.workerId, epoch },
          'DurableJobQueue: stale dead-letter rejected by lease fence',
        );
        return;
      }

      logger.error(
        { jobId: job.id, type: job.type, err },
        'DurableJobQueue: job dead-lettered after max retries',
      );

      serverTelemetry.recordBusinessEvent({
        type: 'job_failed',
        domain: job.type,
        success: false,
        metadata: {
          jobId: job.id,
          error: errorMsg,
          retries: newRetryCount - 1,
          deadLettered: true,
        },
      });

      this.publishFn?.('job-queue', 'dead_letter', { id: job.id, type: job.type, error: errorMsg });

      await this.resolveWaitingJobs();
    }
  }

  private async updateHeartbeats(): Promise<void> {
    if (this.activeJobs.size === 0) return;
    const pool = await this.getPool();
    // Bulk renewal only needs the latest local claim per job.
    const activeIds = [...this.leaseEpochs.keys()];
    if (activeIds.length === 0) return;

    await pool.query(
      RENEW_ACTIVE_ATTEMPTS,
      [activeIds, activeIds.map((id) => this.leaseEpochs.get(id) ?? -1), this.workerId],
    );
  }

  async getStats(): Promise<{
    pending: number;
    running: number;
    completed: number;
    failed: number;
    deadLetter: number;
    waiting: number;
    byQueue: Record<string, { pending: number; running: number }>;
    byType: Record<
      string,
      { total: number; completed: number; failed: number; avgDurationMs: number }
    >;
    throughputPerMinute: number;
    failureRate: number;
  }> {
    const pool = await this.getPool();

    const [statusResult, queueResult, typeResult, throughputResult] = await Promise.all([
      pool.query(`SELECT status, COUNT(*) as count FROM durable_jobs GROUP BY status`),
      pool.query(
        `SELECT queue, status, COUNT(*) as count FROM durable_jobs
         WHERE status IN ('pending', 'running') GROUP BY queue, status`,
      ),
      pool.query(
        `SELECT type,
                COUNT(*) as total,
                SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) as completed,
                SUM(CASE WHEN status IN ('failed', 'dead_letter') THEN 1 ELSE 0 END) as failed,
                AVG(EXTRACT(EPOCH FROM (completed_at - started_at)) * 1000) FILTER (WHERE completed_at IS NOT NULL AND started_at IS NOT NULL) as avg_duration_ms
         FROM durable_jobs
         WHERE created_at > NOW() - INTERVAL '24 hours'
         GROUP BY type
         ORDER BY total DESC LIMIT 50`,
      ),
      pool.query(
        `SELECT COUNT(*) as count FROM durable_jobs
         WHERE status = 'completed' AND completed_at > NOW() - INTERVAL '1 minute'`,
      ),
    ]);

    const statusMap: Record<string, number> = {};
    for (const row of statusResult.rows) {
      statusMap[row.status as string] = parseInt(row.count as string, 10);
    }

    const byQueue: Record<string, { pending: number; running: number }> = {};
    for (const row of queueResult.rows) {
      const q = row.queue as string;
      if (!byQueue[q]) byQueue[q] = { pending: 0, running: 0 };
      const st = row.status as 'pending' | 'running';
      byQueue[q]![st] = parseInt(row.count as string, 10);
    }

    const byType: Record<
      string,
      { total: number; completed: number; failed: number; avgDurationMs: number }
    > = {};
    for (const row of typeResult.rows) {
      byType[row.type as string] = {
        total: parseInt(row.total as string, 10),
        completed: parseInt(row.completed as string, 10),
        failed: parseInt(row.failed as string, 10),
        avgDurationMs: parseFloat((row.avg_duration_ms as string | null) ?? '0'),
      };
    }

    const total24h = Object.values(byType).reduce((s, t) => s + t.total, 0);
    const failed24h = Object.values(byType).reduce((s, t) => s + t.failed, 0);
    const failureRate = total24h > 0 ? (failed24h / total24h) * 100 : 0;

    return {
      pending: statusMap.pending ?? 0,
      running: statusMap.running ?? 0,
      completed: statusMap.completed ?? 0,
      failed: statusMap.failed ?? 0,
      deadLetter: statusMap.dead_letter ?? 0,
      waiting: statusMap.waiting ?? 0,
      byQueue,
      byType,
      throughputPerMinute: parseInt(
        (throughputResult.rows[0]?.count as string | undefined) ?? '0',
        10,
      ),
      failureRate,
    };
  }

  async getRecentJobs(
    limit = 20,
    filter?: { status?: JobStatus; type?: string; queue?: string },
  ): Promise<DurableJob[]> {
    const pool = await this.getPool();

    let query = `SELECT * FROM durable_jobs WHERE 1=1`;
    const params: unknown[] = [];
    let pIdx = 1;

    if (filter?.status) {
      query += ` AND status = $${pIdx++}`;
      params.push(filter.status);
    }
    if (filter?.type) {
      query += ` AND type = $${pIdx++}`;
      params.push(filter.type);
    }
    if (filter?.queue) {
      query += ` AND queue = $${pIdx++}`;
      params.push(filter.queue);
    }

    query += ` ORDER BY created_at DESC LIMIT $${pIdx}`;
    params.push(limit);

    const result = await pool.query(query, params);
    return result.rows.map((r) => this.rawRowToJob(r));
  }

  async getDeadLetterQueue(limit = 50): Promise<unknown[]> {
    const pool = await this.getPool();
    const result = await pool.query(
      `SELECT * FROM dead_letter_queue ORDER BY failed_at DESC LIMIT $1`,
      [limit],
    );
    return result.rows;
  }

  /**
   * Idempotent redrive. The replay job ID is derived from the dead-letter row, so
   * repeated or concurrent redrives of the same entry converge on one job. The
   * insert, its dependency state and the dead-letter resolution commit together.
   */
  async replayDeadLetterJob(originalJobId: string): Promise<DurableJob> {
    const pool = await this.getPool();
    const result = await pool.query(
      `SELECT dlq.id AS dlq_id, dlq.*, original.depends_on AS original_dependencies
       FROM dead_letter_queue AS dlq
       LEFT JOIN durable_jobs AS original ON original.job_id = dlq.original_job_id
       WHERE dlq.original_job_id = $1
       ORDER BY dlq.id DESC LIMIT 1`,
      [originalJobId],
    );
    if (result.rows.length === 0) {
      throw new Error(`Dead letter job not found: ${originalJobId}`);
    }
    const dlq = result.rows[0]!;
    const dependencies = dlq.original_dependencies;
    validateDependencies(dependencies);
    const replayJobId = `redrive-${dlq.dlq_id}-${originalJobId}`;

    const inserted = await pool.query(
      `WITH initial AS (
         SELECT CASE WHEN ${DEPENDENCY_FAILED} THEN 'cancelled'
                     WHEN ${DEPENDENCIES_COMPLETE} THEN 'pending'
                     ELSE 'waiting' END AS status
         FROM (SELECT $9::jsonb AS depends_on) AS child
       ), replay AS (
         INSERT INTO durable_jobs
           (job_id, type, queue, priority, payload, status, max_retries, retry_delay_ms,
            scheduled_at, depends_on, metadata, error, created_at, updated_at)
         SELECT $1, $2, $3, 50, $4::jsonb, initial.status, $5, 1000,
                NOW(), $9::jsonb, $6::jsonb,
                CASE WHEN initial.status = 'cancelled' THEN 'dependency failed or dead-lettered' END,
                NOW(), NOW()
         FROM initial
         ON CONFLICT (job_id) DO NOTHING
         RETURNING *
       ), resolved AS (
         UPDATE dead_letter_queue
         SET resolved_at = COALESCE(resolved_at, NOW()),
             resolution = COALESCE(resolution, $7)
         WHERE id = $8
         RETURNING id
       )
       SELECT * FROM replay`,
      [
        replayJobId,
        dlq.type,
        dlq.queue,
        typeof dlq.payload === 'string' ? dlq.payload : JSON.stringify(dlq.payload ?? {}),
        dlq.max_retries,
        JSON.stringify({ replayedFrom: originalJobId, deadLetterId: dlq.dlq_id }),
        `replayed as ${replayJobId}`,
        dlq.dlq_id,
        JSON.stringify(dependencies),
      ],
    );

    let row = inserted.rows[0];
    if (!row) {
      const existing = await pool.query(`SELECT * FROM durable_jobs WHERE job_id = $1`, [
        replayJobId,
      ]);
      if (existing.rows.length === 0) {
        throw new Error(`Dead letter redrive did not persist: ${originalJobId}`);
      }
      row = existing.rows[0]!;
    }
    const newJob = this.rawRowToJob(row);

    if (inserted.rows.length > 0) {
      this.publishFn?.('job-queue', 'enqueued', {
        id: newJob.id,
        type: newJob.type,
        queue: newJob.queue,
        status: newJob.status,
      });
    }
    if (this.isRunning) {
      setImmediate(() => this.pollQueue(newJob.queue));
    }
    return newJob;
  }

  async cancelJob(jobId: string): Promise<boolean> {
    const pool = await this.getPool();
    const result = await pool.query(
      `UPDATE durable_jobs SET status = 'cancelled', updated_at = NOW()
       WHERE job_id = $1 AND status IN ('pending', 'waiting')`,
      [jobId],
    );
    const cancelled = (result.rowCount ?? 0) > 0;
    if (cancelled) {
      await this.resolveWaitingJobs();
    }
    return cancelled;
  }

  async getJob(jobId: string): Promise<DurableJob | null> {
    const pool = await this.getPool();
    const result = await pool.query(`SELECT * FROM durable_jobs WHERE job_id = $1`, [jobId]);
    if (result.rows.length === 0) return null;
    return this.rawRowToJob(result.rows[0]!);
  }

  /**
   * Register the durable outbox sink. When set, the heartbeat tick publishes
   * unpublished job_outbox rows to it. Without a sink, rows stay unpublished.
   */
  setOutboxSink(sink: JobOutboxSink | undefined): void {
    this.outboxSink = sink;
  }

  /** Publish one batch of unpublished outbox events. No sink means nothing is published. */
  async publishOutbox(options: PublishOutboxOptions = {}): Promise<PublishOutboxResult> {
    if (!this.outboxSink) return { claimed: 0, published: 0, failed: 0 };
    const pool = await this.getPool();
    return publishJobOutbox(pool, this.outboxSink, options);
  }

  private async drainOutbox(): Promise<void> {
    if (!this.outboxSink || this.outboxPublishing || this.isShuttingDown) return;
    this.outboxPublishing = true;
    try {
      await this.publishOutbox();
    } finally {
      this.outboxPublishing = false;
    }
  }

  async shutdown(): Promise<void> {
    this.isShuttingDown = true;

    for (const timer of this.pollTimers) clearInterval(timer);
    this.pollTimers.length = 0;

    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }

    const maxWaitMs = 30_000;
    const start = Date.now();

    while (this.activeJobs.size > 0 && Date.now() - start < maxWaitMs) {
      logger.info({ remaining: this.activeJobs.size }, 'DurableJobQueue: draining active jobs...');
      await Promise.race([
        Promise.allSettled(this.activeJobs.values()),
        new Promise<void>((r) => setTimeout(r, 1000)),
      ]);
    }

    if (this.activeJobs.size > 0) {
      logger.warn(
        { remaining: this.activeJobs.size },
        'DurableJobQueue: shutdown with remaining jobs — they will be recovered on next startup',
      );
    }

    logger.info('DurableJobQueue: shutdown complete');
  }

  private rawRowToJob<T = unknown>(row: Record<string, unknown>): DurableJob<T> {
    const id = (row.job_id ?? row.jobId) as string;
    const payloadRaw = row.payload;
    const payload =
      typeof payloadRaw === 'string' ? (JSON.parse(payloadRaw) as T) : (payloadRaw as T);
    const dependsOnRaw = row.depends_on ?? row.dependsOn;
    const dependsOn = Array.isArray(dependsOnRaw)
      ? (dependsOnRaw as string[])
      : typeof dependsOnRaw === 'string'
        ? (JSON.parse(dependsOnRaw) as string[])
        : [];
    const metaRaw = row.metadata;
    const metadata =
      typeof metaRaw === 'string'
        ? (JSON.parse(metaRaw) as Record<string, unknown>)
        : ((metaRaw as Record<string, unknown> | null) ?? {});

    return {
      id,
      type: row.type as string,
      queue: (row.queue as string | null) ?? 'default',
      priority: (row.priority as number | null) ?? 50,
      payload,
      status: row.status as JobStatus,
      retryCount: (row.retry_count as number | null) ?? (row.retryCount as number | null) ?? 0,
      maxRetries: (row.max_retries as number | null) ?? (row.maxRetries as number | null) ?? 3,
      retryDelayMs:
        (row.retry_delay_ms as number | null) ?? (row.retryDelayMs as number | null) ?? 1000,
      scheduledAt: new Date((row.scheduled_at ?? row.scheduledAt) as string),
      startedAt: row.started_at ? new Date(row.started_at as string) : undefined,
      completedAt: row.completed_at ? new Date(row.completed_at as string) : undefined,
      error: (row.error as string | null) ?? undefined,
      parentJobId:
        (row.parent_job_id as string | null) ?? (row.parentJobId as string | null) ?? undefined,
      dependsOn,
      metadata,
      createdAt: new Date((row.created_at ?? row.createdAt) as string),
    };
  }
}

export const durableJobQueue = new DurableJobQueue();

export interface JobChainStep {
  type: string;
  payload?: Record<string, unknown>;
  condition?: (prevResult: Record<string, unknown> | undefined) => boolean;
  opts?: DurableJobOptions;
}

export class JobChain {
  private steps: JobChainStep[] = [];

  constructor(private readonly queue: DurableJobQueue) {}

  step(type: string, payload?: Record<string, unknown>, opts?: DurableJobOptions): this {
    this.steps.push({ type, payload, opts });
    return this;
  }

  branch(
    type: string,
    condition: (prevResult: Record<string, unknown> | undefined) => boolean,
    payload?: Record<string, unknown>,
    opts?: DurableJobOptions,
  ): this {
    this.steps.push({ type, payload, condition, opts });
    return this;
  }

  async execute(): Promise<DurableJob[]> {
    const jobs: DurableJob[] = [];
    let prevResult: Record<string, unknown> | undefined;

    for (const step of this.steps) {
      if (step.condition && !step.condition(prevResult)) {
        continue;
      }
      const prev = jobs.at(-1);
      const job = await this.queue.enqueue(step.type, step.payload ?? {}, {
        ...step.opts,
        dependsOn: prev ? [prev.id, ...(step.opts?.dependsOn ?? [])] : step.opts?.dependsOn,
      });
      jobs.push(job);
      prevResult = { jobId: job.id, type: job.type };
    }

    return jobs;
  }
}
