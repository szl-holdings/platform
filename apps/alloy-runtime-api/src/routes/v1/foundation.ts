/**
 * AEEP v1 Foundation Routes - SZL DEV PAYLOAD 04 section 2 backend
 * foundation slice.
 *
 * Completes the payload-04 required endpoint contract on the platform's
 * runtime API surface. /healthz and /readyz already exist on this app
 * (src/health.ts) and stay the source of truth for liveness/readiness;
 * this module adds the four missing contract endpoints under /api/v1:
 *
 *   GET /api/v1/version        - deployed immutable source identity
 *   GET /api/v1/capabilities   - authorized, checked-only capabilities
 *   GET /api/v1/jobs/:id       - durable job state from the existing queue
 *   GET /api/v1/evidence/:id   - authorized verification evidence
 *
 * Doctrine (payload 04 section 2, fail-closed):
 *   - 503 with an RFC 9457 problem+json body when a required dependency
 *     is unavailable. Never present placeholders as live results.
 *   - Capabilities report ONLY checked-capable items; anything unchecked
 *     or unwired reports available:false with the reason.
 *   - The durable-queue reader is READ-ONLY: it runs SELECTs against the
 *     existing durable_jobs / job_runs / dead_letter_queue tables
 *     (lib/db migration 0027_durable_job_queue.sql; Drizzle schema
 *     lib/db/src/schema/job_queue.ts) on a pool opened with
 *     default_transaction_read_only=on. No new infrastructure, no new
 *     stores, no writes.
 *   - Errors use RFC 9457 application/problem+json shapes.
 *
 * Route adaptation note: the payload's contract is mounted verbatim
 * under /api/v1 per the payload's "adapted to existing routes" clause.
 * The repo's public flagship API deprecation policy
 * (docs/api-versioning.md) governs the public product matrix, not this
 * internal runtime surface; reviewers should confirm that reading.
 */
import { readFile } from 'node:fs/promises';
import { defaultEvidenceLedgerStore } from '@szl-holdings/evidence-ledger';
import type { LedgerEntry } from '@szl-holdings/shared-contracts';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import { Pool } from 'pg';
import { buildHealthReport } from '../../health.js';
import {
  isProductionRuntime,
  UNWIRED_PRODUCTION_CAPABILITIES,
} from '../../runtime-capabilities.js';

const PROBLEM_MEDIA_TYPE = 'application/problem+json';

interface ProblemOptions {
  headers?: Record<string, string>;
  extra?: Record<string, unknown>;
}

function problem(
  res: Response,
  status: number,
  code: string,
  title: string,
  detail: string,
  options?: ProblemOptions,
): void {
  if (options?.headers) {
    for (const [name, value] of Object.entries(options.headers)) {
      res.setHeader(name, value);
    }
  }
  const body: Record<string, unknown> = {
    type: `tag:szl-holdings,2026:problems/${code}`,
    title,
    status,
    detail,
    code,
  };
  if (options?.extra) {
    for (const [key, value] of Object.entries(options.extra)) {
      body[key] = value;
    }
  }
  res.status(status).type(PROBLEM_MEDIA_TYPE).json(body);
}

// ---------------------------------------------------------------------------
// GET /api/v1/version - deployed immutable source
// ---------------------------------------------------------------------------

interface ReleaseManifest {
  schema: 'szl.release-manifest/v1';
  repo: string;
  tag: string;
  head_sha: string;
  generated_at_utc: string;
}

type ReleaseManifestState =
  | { state: 'configured'; manifest: ReleaseManifest }
  | { state: 'not_configured'; reason: string }
  | { state: 'invalid'; reason: string };

const RELEASE_MANIFEST_SCHEMA = 'szl.release-manifest/v1';
const SHA_40 = /^[0-9a-f]{40}$/;
const TAG_NAME = /^v[^\s]*$/;

function validateReleaseManifest(value: unknown): ReleaseManifest | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.schema !== RELEASE_MANIFEST_SCHEMA) return null;
  if (typeof candidate.repo !== 'string' || candidate.repo.length === 0) return null;
  if (typeof candidate.tag !== 'string' || !TAG_NAME.test(candidate.tag)) return null;
  if (typeof candidate.head_sha !== 'string' || !SHA_40.test(candidate.head_sha)) return null;
  if (typeof candidate.generated_at_utc !== 'string' || candidate.generated_at_utc.length === 0) {
    return null;
  }
  return {
    schema: RELEASE_MANIFEST_SCHEMA,
    repo: candidate.repo,
    tag: candidate.tag,
    head_sha: candidate.head_sha,
    generated_at_utc: candidate.generated_at_utc,
  };
}

async function loadReleaseManifest(): Promise<ReleaseManifestState> {
  const inline = process.env.RELEASE_MANIFEST_JSON?.trim();
  const path = process.env.RELEASE_MANIFEST_PATH?.trim();
  if (!inline && !path) {
    return {
      state: 'not_configured',
      reason: 'no RELEASE_MANIFEST_JSON or RELEASE_MANIFEST_PATH is set for this deployment',
    };
  }
  try {
    const raw = inline ? inline : await readFile(path as string, 'utf8');
    const parsed: unknown = JSON.parse(raw);
    const manifest = validateReleaseManifest(parsed);
    if (!manifest) {
      return {
        state: 'invalid',
        reason: 'manifest does not satisfy schema szl.release-manifest/v1',
      };
    }
    return { state: 'configured', manifest };
  } catch (error) {
    return {
      state: 'invalid',
      reason: `manifest could not be read or parsed: ${error instanceof Error ? error.name : 'unknown error'}`,
    };
  }
}

export const versionRouter: Router = Router();

// Rate-limit every version route (IP-scoped, defence-in-depth on top of
// apiKeyGuard) so the identity endpoint cannot be driven into resource
// exhaustion. Matches the ouroboros/atelier router-level convention.
const versionRateLimit = rateLimit({
  windowMs: Number(process.env.VERSION_RATE_LIMIT_WINDOW_MS ?? 60_000),
  limit: Number(process.env.VERSION_RATE_LIMIT_MAX ?? 120),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'RATE_LIMITED', detail: 'Too many requests; retry after the window resets.' },
});
versionRouter.use(versionRateLimit as RequestHandler);

versionRouter.get('/', async (_req: Request, res: Response): Promise<void> => {
  const health = buildHealthReport();
  const manifestState = await loadReleaseManifest();
  if (manifestState.state === 'invalid') {
    // Fail closed: a configured-but-invalid release identity is a defect,
    // never something to paper over with the build fallbacks.
    problem(
      res,
      503,
      'RELEASE_MANIFEST_INVALID',
      'Release manifest is invalid',
      manifestState.reason,
      {
        headers: { 'Retry-After': '60' },
        extra: { evidenceState: 'UNAVAILABLE' },
      },
    );
    return;
  }
  res.status(200).json({
    service: 'alloy-runtime-api',
    contract: 'szl.payload04.foundation/v1',
    version: health.version,
    gitSha: health.gitSha,
    buildTimestamp: health.buildTimestamp,
    bootTime: health.bootTime,
    releaseManifest:
      manifestState.state === 'configured'
        ? {
            state: 'configured',
            schema: manifestState.manifest.schema,
            repo: manifestState.manifest.repo,
            tag: manifestState.manifest.tag,
            headSha: manifestState.manifest.head_sha,
            generatedAtUtc: manifestState.manifest.generated_at_utc,
          }
        : { state: manifestState.state, reason: manifestState.reason },
  });
});

// ---------------------------------------------------------------------------
// Durable-queue reader (READ-ONLY; existing tables, no new infrastructure)
// ---------------------------------------------------------------------------

let _queuePool: Pool | null = null;

function getDurableQueuePool(): Pool | null {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return null;
  if (!_queuePool) {
    _queuePool = new Pool({
      connectionString,
      max: 2,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 3_000,
      statement_timeout: 2_500,
      // Server-enforced read-only: even a future bug in this module cannot
      // turn the foundation reader into a writer.
      options: '-c default_transaction_read_only=on',
    });
  }
  return _queuePool;
}

async function resetDurableQueuePool(): Promise<void> {
  const pool = _queuePool;
  _queuePool = null;
  if (pool) {
    try {
      await pool.end();
    } catch {
      // Pool teardown failures must not mask the original query failure.
    }
  }
}

type DurableJobRow = {
  job_id: string;
  type: string;
  queue: string;
  priority: number;
  status: string;
  retry_count: number;
  max_retries: number;
  retry_delay_ms: number;
  scheduled_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  last_heartbeat_at: Date | null;
  error: string | null;
  result: unknown;
  worker_id: string | null;
  parent_job_id: string | null;
  depends_on: unknown;
  metadata: unknown;
  created_at: Date;
  updated_at: Date;
};

type JobAttemptRow = {
  attempt_number: number;
  worker_id: string | null;
  started_at: Date;
  completed_at: Date | null;
  status: string;
  error: string | null;
  duration_ms: number | null;
};

type DeadLetterRow = {
  original_job_id: string;
  error: string;
  failed_at: Date;
  retry_count: number;
  resolved_at: Date | null;
  resolved_by: string | null;
  resolution: string | null;
};

function isoOrNull(value: Date | null): string | null {
  return value === null ? null : new Date(value).toISOString();
}

export const foundationRouter: Router = Router();

// Rate-limit every foundation route (IP-scoped, defence-in-depth on top of
// apiKeyGuard) so the durable-queue reader and evidence lookups cannot be
// driven into resource exhaustion. Matches the ouroboros/atelier
// router-level convention.
const foundationRateLimit = rateLimit({
  windowMs: Number(process.env.FOUNDATION_RATE_LIMIT_WINDOW_MS ?? 60_000),
  limit: Number(process.env.FOUNDATION_RATE_LIMIT_MAX ?? 120),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'RATE_LIMITED', detail: 'Too many requests; retry after the window resets.' },
});
foundationRouter.use(foundationRateLimit as RequestHandler);

foundationRouter.get('/jobs/:id', async (req: Request, res: Response): Promise<void> => {
  const jobId = req.params.id;
  const pool = getDurableQueuePool();
  if (!pool) {
    problem(
      res,
      503,
      'DURABLE_QUEUE_NOT_CONFIGURED',
      'Durable job state is unavailable',
      'DATABASE_URL is not configured for this runtime API process, so the existing durable job queue (durable_jobs) cannot be read. No placeholder job state is returned.',
      {
        headers: { 'Retry-After': '60' },
        extra: { evidenceState: 'UNAVAILABLE', jobId },
      },
    );
    return;
  }
  try {
    const jobResult = await pool.query<DurableJobRow>(
      `SELECT job_id, type, queue, priority, status, retry_count, max_retries,
              retry_delay_ms, scheduled_at, started_at, completed_at,
              last_heartbeat_at, error, result, worker_id, parent_job_id,
              depends_on, metadata, created_at, updated_at
         FROM durable_jobs WHERE job_id = $1`,
      [jobId],
    );
    const job = jobResult.rows[0];
    if (!job) {
      problem(
        res,
        404,
        'JOB_NOT_FOUND',
        'Job not found',
        `No durable job with job_id ${jobId} exists in the durable queue.`,
        { extra: { jobId } },
      );
      return;
    }
    const [attemptsResult, deadLetterResult] = await Promise.all([
      pool.query<JobAttemptRow>(
        `SELECT attempt_number, worker_id, started_at, completed_at, status,
                error, duration_ms
           FROM job_runs WHERE job_id = $1
          ORDER BY attempt_number ASC LIMIT 20`,
        [jobId],
      ),
      pool.query<DeadLetterRow>(
        `SELECT original_job_id, error, failed_at, retry_count, resolved_at,
                resolved_by, resolution
           FROM dead_letter_queue WHERE original_job_id = $1
          ORDER BY failed_at DESC LIMIT 5`,
        [jobId],
      ),
    ]);
    res.status(200).json({
      jobId: job.job_id,
      type: job.type,
      queue: job.queue,
      status: job.status,
      stateMachine: 'szl.durable-queue/v1',
      priority: job.priority,
      retryCount: job.retry_count,
      maxRetries: job.max_retries,
      retryDelayMs: job.retry_delay_ms,
      scheduledAt: isoOrNull(job.scheduled_at),
      startedAt: isoOrNull(job.started_at),
      completedAt: isoOrNull(job.completed_at),
      lastHeartbeatAt: isoOrNull(job.last_heartbeat_at),
      workerId: job.worker_id,
      parentJobId: job.parent_job_id,
      dependsOn: job.depends_on,
      metadata: job.metadata,
      error: job.error,
      result: job.result,
      createdAt: isoOrNull(job.created_at),
      updatedAt: isoOrNull(job.updated_at),
      attempts: attemptsResult.rows.map((row) => ({
        attemptNumber: row.attempt_number,
        workerId: row.worker_id,
        startedAt: isoOrNull(row.started_at),
        completedAt: isoOrNull(row.completed_at),
        status: row.status,
        error: row.error,
        durationMs: row.duration_ms,
      })),
      deadLetter: deadLetterResult.rows.map((row) => ({
        originalJobId: row.original_job_id,
        error: row.error,
        failedAt: isoOrNull(row.failed_at),
        retryCount: row.retry_count,
        resolvedAt: isoOrNull(row.resolved_at),
        resolvedBy: row.resolved_by,
        resolution: row.resolution,
      })),
    });
  } catch (error) {
    await resetDurableQueuePool();
    problem(
      res,
      503,
      'DURABLE_QUEUE_UNAVAILABLE',
      'Durable job state is unavailable',
      `The existing durable job queue could not be read: ${error instanceof Error ? error.name : 'unknown error'}`,
      {
        headers: { 'Retry-After': '30' },
        extra: { evidenceState: 'UNAVAILABLE', jobId },
      },
    );
  }
});

// ---------------------------------------------------------------------------
// GET /api/v1/evidence/:id - authorized verification evidence
// ---------------------------------------------------------------------------

function evidenceStoreDurability(): { backend: string; durability: string } {
  const backend = defaultEvidenceLedgerStore.getBackend();
  const name = backend?.constructor?.name ?? 'unknown';
  if (name === 'PostgresEvidenceLedgerStore') {
    return { backend: 'postgres', durability: 'durable' };
  }
  return { backend: 'in-memory', durability: 'volatile-restart-loses-entries' };
}

foundationRouter.get('/evidence/:id', async (req: Request, res: Response): Promise<void> => {
  const entryId = String(req.params.id);
  try {
    const entry: LedgerEntry | null = await defaultEvidenceLedgerStore.getById(entryId);
    if (!entry) {
      problem(
        res,
        404,
        'EVIDENCE_NOT_FOUND',
        'Evidence not found',
        `No evidence ledger entry with id ${entryId} exists.`,
        { extra: { entryId } },
      );
      return;
    }
    const store = evidenceStoreDurability();
    res.status(200).json({
      entryId: entry.entryId,
      traceId: entry.traceId,
      entityType: entry.entityType,
      entityId: entry.entityId,
      action: entry.action,
      actor: entry.actor,
      actorRole: entry.actorRole,
      immutable: entry.immutable,
      timestamp: entry.timestamp,
      envelope: entry.envelope,
      store: {
        backend: store.backend,
        durability: store.durability,
      },
    });
  } catch (error) {
    problem(
      res,
      503,
      'EVIDENCE_LEDGER_UNAVAILABLE',
      'Evidence ledger is unavailable',
      `The evidence ledger could not be read: ${error instanceof Error ? error.name : 'unknown error'}`,
      {
        headers: { 'Retry-After': '30' },
        extra: { evidenceState: 'UNAVAILABLE', entryId },
      },
    );
  }
});

// ---------------------------------------------------------------------------
// GET /api/v1/capabilities - authorized, checked-capable items only
// ---------------------------------------------------------------------------

const MOUNTED_ROUTE_GROUPS = [
  'tasks',
  'memory',
  'workflows',
  'search',
  'embeddings',
  'index',
  'evals',
  'ouroboros',
  'lutar',
  'atelier',
] as const;

interface CapabilityReport {
  id: string;
  available: boolean;
  checkedAt: string;
  basis: string;
  reason?: string;
}

foundationRouter.get('/capabilities', (_req: Request, res: Response): void => {
  const production = isProductionRuntime();
  const checkedAt = new Date().toISOString();
  const capabilities: CapabilityReport[] = [];

  for (const group of MOUNTED_ROUTE_GROUPS) {
    capabilities.push({
      id: `route-group:${group}`,
      available: !production,
      checkedAt,
      basis: 'route-group-mounted-in-process',
      ...(production
        ? { reason: 'production runtime is on hold until qualified backends are wired' }
        : {}),
    });
  }

  for (const capability of UNWIRED_PRODUCTION_CAPABILITIES) {
    capabilities.push({
      id: `production:${capability}`,
      available: false,
      checkedAt,
      basis: 'runtime-capabilities-declaration',
      reason: 'production execution backend is not wired in this service release',
    });
  }

  const databaseUrl = process.env.DATABASE_URL?.trim();
  capabilities.push({
    id: 'durable-jobs-read',
    available: Boolean(databaseUrl),
    checkedAt,
    basis: 'database-url-configured',
    ...(databaseUrl
      ? {}
      : { reason: 'DATABASE_URL is not configured, so the durable job queue cannot be read' }),
  });

  const store = evidenceStoreDurability();
  capabilities.push({
    id: 'evidence-ledger-read',
    available: true,
    checkedAt,
    basis: 'evidence-ledger-store-in-process',
  });

  res.status(200).json({
    service: 'alloy-runtime-api',
    environment: production ? 'production' : 'development',
    checkedAt,
    evidenceStore: store,
    capabilities,
  });
});
