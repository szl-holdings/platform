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
import {
  defaultEvidenceLedgerStore,
  EvidencePayloadCorruptError,
} from '@szl-holdings/evidence-ledger';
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
// Release-sign writes tags as GITHUB_REF_NAME of the tag push (v…), so a
// release tag is 'v' followed by at least one non-whitespace character.
const TAG_NAME = /^v\S+$/;
// release-sign emits datetime.now(timezone.utc).isoformat(timespec='seconds')
// with +00:00 replaced by Z — accept exactly that shape, then require it to
// parse as a real calendar date (rejects month 13, hour 25, …).
const MANIFEST_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

type ManifestValidation = { ok: true; manifest: ReleaseManifest } | { ok: false; reason: string };

/**
 * Validate a candidate release manifest against the schema release-sign.yml
 * actually emits (szl.release-manifest/v1). Every field is checked against
 * the writer's real output format — not merely for "is a non-empty string" —
 * so contradictory or degenerate identities cannot reach HTTP 200.
 */
function validateReleaseManifest(value: unknown): ManifestValidation {
  if (typeof value !== 'object' || value === null) {
    return { ok: false, reason: 'manifest is not a JSON object' };
  }
  const candidate = value as Record<string, unknown>;
  if (candidate.schema !== RELEASE_MANIFEST_SCHEMA) {
    return { ok: false, reason: `schema is not ${RELEASE_MANIFEST_SCHEMA}` };
  }
  if (typeof candidate.repo !== 'string' || candidate.repo.trim().length === 0) {
    return { ok: false, reason: 'repo is missing, empty, or whitespace-only' };
  }
  if (typeof candidate.tag !== 'string' || !TAG_NAME.test(candidate.tag)) {
    return { ok: false, reason: 'tag is missing or not a non-empty v-prefixed release tag' };
  }
  if (typeof candidate.head_sha !== 'string' || !SHA_40.test(candidate.head_sha)) {
    return {
      ok: false,
      reason: 'head_sha is missing or not a 40-character lowercase hex commit id',
    };
  }
  if (
    typeof candidate.generated_at_utc !== 'string' ||
    !MANIFEST_TIMESTAMP.test(candidate.generated_at_utc) ||
    Number.isNaN(Date.parse(candidate.generated_at_utc))
  ) {
    return {
      ok: false,
      reason:
        'generated_at_utc is missing or not a valid ISO-8601 UTC timestamp (YYYY-MM-DDTHH:MM:SSZ)',
    };
  }
  return {
    ok: true,
    manifest: {
      schema: RELEASE_MANIFEST_SCHEMA,
      repo: candidate.repo,
      tag: candidate.tag,
      head_sha: candidate.head_sha,
      generated_at_utc: candidate.generated_at_utc,
    },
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
    const validation = validateReleaseManifest(parsed);
    if (!validation.ok) {
      return {
        state: 'invalid',
        reason: `manifest does not satisfy schema szl.release-manifest/v1: ${validation.reason}`,
      };
    }
    return { state: 'configured', manifest: validation.manifest };
  } catch (error) {
    return {
      state: 'invalid',
      reason: `manifest could not be read or parsed: ${error instanceof Error ? error.name : 'unknown error'}`,
    };
  }
}

export const versionRouter: Router = Router();

// Rate-limit errors carry the same RFC 9457 problem+json contract as every
// other error these endpoints produce (type/title/status/detail/code), not a
// bespoke body shape.
function rateLimitProblemResponse(res: Response, windowSeconds: number): void {
  res.setHeader('Retry-After', String(windowSeconds));
  res.status(429).type(PROBLEM_MEDIA_TYPE).json({
    type: 'tag:szl-holdings,2026:problems/RATE_LIMITED',
    title: 'Too many requests',
    status: 429,
    detail: 'Too many requests; retry after the rate-limit window resets.',
    code: 'RATE_LIMITED',
  });
}

// Rate-limit every version route (IP-scoped, defence-in-depth on top of
// apiKeyGuard) so the identity endpoint cannot be driven into resource
// exhaustion. Matches the ouroboros/atelier router-level convention.
const versionRateLimit = rateLimit({
  windowMs: Number(process.env.VERSION_RATE_LIMIT_WINDOW_MS ?? 60_000),
  limit: Number(process.env.VERSION_RATE_LIMIT_MAX ?? 120),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (_req: Request, res: Response, _next, options) => {
    rateLimitProblemResponse(res, Math.ceil(options.windowMs / 1000));
  },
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
  if (
    manifestState.state === 'configured' &&
    SHA_40.test(health.gitSha) &&
    manifestState.manifest.head_sha !== health.gitSha
  ) {
    // Fail closed: the manifest and the deployed build claim different
    // immutable sources. Serving either as-is would fabricate provenance.
    problem(
      res,
      503,
      'RELEASE_IDENTITY_MISMATCH',
      'Release identity contradicts the deployed build',
      `The configured release manifest declares head_sha ${manifestState.manifest.head_sha}, but this process was built from ${health.gitSha}.`,
      {
        headers: { 'Retry-After': '60' },
        extra: {
          evidenceState: 'UNAVAILABLE',
          manifestHeadSha: manifestState.manifest.head_sha,
          buildGitSha: health.gitSha,
        },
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
  handler: (_req: Request, res: Response, _next, options) => {
    rateLimitProblemResponse(res, Math.ceil(options.windowMs / 1000));
  },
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
    if (error instanceof EvidencePayloadCorruptError) {
      // The stored payload failed runtime validation: this is corruption,
      // not absence. Report it as such — never as a clean 404.
      problem(
        res,
        503,
        'EVIDENCE_RECORD_CORRUPT',
        'Evidence record is corrupt',
        `The stored evidence payload for entry ${entryId} failed runtime validation: ${error.reason}.`,
        {
          headers: { 'Retry-After': '30' },
          extra: { evidenceState: 'UNAVAILABLE', entryId },
        },
      );
      return;
    }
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

// The route groups this service is expected to mount under the v1 API, with
// the live mount path each group is served from. The array names WHAT to
// check; availability below is derived from the assembled Express stack at
// request time — never from the array itself.
const EXPECTED_ROUTE_GROUPS = [
  { group: 'tasks', probe: '/v1/tasks' },
  { group: 'memory', probe: '/v1/memory' },
  { group: 'workflows', probe: '/v1/workflows' },
  { group: 'search', probe: '/v1/search' },
  { group: 'embeddings', probe: '/v1' },
  { group: 'index', probe: '/v1/index' },
  { group: 'evals', probe: '/v1/evals' },
  { group: 'ouroboros', probe: '/v1/ouroboros' },
  { group: 'lutar', probe: '/v1/ouroboros' },
  { group: 'atelier', probe: '/api/a11oy/v1/atelier' },
] as const;

interface CapabilityReport {
  id: string;
  available: boolean;
  checkedAt: string;
  basis: string;
  reason?: string;
}

/**
 * Collect a live mount-path matcher for every layer in the assembled Express
 * router stack (app routers and nested sub-routers). A route group is
 * reported available only when a layer matching its mount path is actually
 * present in this process — a real check, never a config-presence
 * assertion. Express 5 layers carry compiled path-to-regexp `matchers`;
 * Express 4 layers carry a `regexp` instead, so both shapes are honored.
 */
function collectMountedRouteMatchers(app: unknown): Array<(probe: string) => boolean> {
  const matchers: Array<(probe: string) => boolean> = [];
  const visited = new Set<unknown>();
  const walk = (node: unknown): void => {
    if (!node || (typeof node !== 'object' && typeof node !== 'function')) return;
    if (visited.has(node)) return;
    visited.add(node);
    const stack = (node as { stack?: unknown }).stack;
    if (!Array.isArray(stack)) return;
    for (const layer of stack) {
      const record = layer as { matchers?: unknown; regexp?: unknown; handle?: unknown };
      if (Array.isArray(record.matchers)) {
        const compiled = record.matchers as unknown[];
        matchers.push((probe: string) =>
          compiled.some((matcher) => {
            try {
              const result = (matcher as (path: string) => unknown)(probe);
              return result !== false && result !== null && result !== undefined;
            } catch {
              return false;
            }
          }),
        );
      } else if (record.regexp instanceof RegExp) {
        const regexp = record.regexp;
        matchers.push((probe: string) => {
          try {
            return regexp.test(probe);
          } catch {
            return false;
          }
        });
      }
      walk(record.handle);
    }
  };
  const appRecord = app as { router?: unknown; _router?: unknown };
  walk(appRecord.router ?? appRecord._router);
  return matchers;
}

async function checkDurableJobsRead(checkedAt: string): Promise<CapabilityReport> {
  const pool = getDurableQueuePool();
  if (!pool) {
    return {
      id: 'durable-jobs-read',
      available: false,
      checkedAt,
      basis: 'database-connectivity-check',
      reason: 'DATABASE_URL is not configured, so the durable job queue cannot be read',
    };
  }
  try {
    await pool.query('SELECT 1 AS ok');
    return {
      id: 'durable-jobs-read',
      available: true,
      checkedAt,
      basis: 'database-connectivity-check',
    };
  } catch (error) {
    await resetDurableQueuePool();
    return {
      id: 'durable-jobs-read',
      available: false,
      checkedAt,
      basis: 'database-connectivity-check',
      reason: `live database check failed: ${error instanceof Error ? error.name : 'unknown error'}`,
    };
  }
}

async function checkEvidenceLedgerRead(checkedAt: string): Promise<CapabilityReport> {
  try {
    // Probe read against the active backend on an id no writer can produce:
    // a clean miss proves the read path executes; a hit or a throw proves it
    // does not. This is a check, not an unconditional assertion.
    const probe = await defaultEvidenceLedgerStore.getById('__foundation_capability_probe__');
    if (probe !== null) {
      return {
        id: 'evidence-ledger-read',
        available: false,
        checkedAt,
        basis: 'evidence-ledger-probe-read',
        reason: 'the probe id returned a record, so the ledger read path failed its sanity check',
      };
    }
    return {
      id: 'evidence-ledger-read',
      available: true,
      checkedAt,
      basis: 'evidence-ledger-probe-read',
    };
  } catch (error) {
    return {
      id: 'evidence-ledger-read',
      available: false,
      checkedAt,
      basis: 'evidence-ledger-probe-read',
      reason: `ledger probe read failed: ${error instanceof Error ? error.name : 'unknown error'}`,
    };
  }
}

foundationRouter.get('/capabilities', async (req: Request, res: Response): Promise<void> => {
  const production = isProductionRuntime();
  const checkedAt = new Date().toISOString();
  const capabilities: CapabilityReport[] = [];

  const mountMatchers = collectMountedRouteMatchers(req.app);
  for (const { group, probe } of EXPECTED_ROUTE_GROUPS) {
    const mounted = mountMatchers.some((matches) => matches(probe));
    capabilities.push({
      id: `route-group:${group}`,
      available: mounted,
      checkedAt,
      basis: 'router-stack-mount-check',
      ...(mounted ? {} : { reason: `route group ${group} is not mounted in this process` }),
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

  capabilities.push(await checkDurableJobsRead(checkedAt));
  capabilities.push(await checkEvidenceLedgerRead(checkedAt));

  const store = evidenceStoreDurability();
  res.status(200).json({
    service: 'alloy-runtime-api',
    environment: production ? 'production' : 'development',
    checkedAt,
    evidenceStore: store,
    capabilities,
  });
});
