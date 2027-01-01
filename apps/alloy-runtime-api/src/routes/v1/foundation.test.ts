/**
 * Contract tests for the payload-04 section-2 foundation endpoints.
 *
 * These boot a real Express app mounting the production router (same
 * pattern as health.routes.test.ts) and assert the fail-closed
 * behaviors the payload requires: honest problem+json errors, 503 (never
 * fake success) when required dependencies are unavailable, checked-only
 * capabilities, and authorization at the protected boundary.
 *
 * The durable-queue reader's configured path needs a live PostgreSQL;
 * CI runs these tests without DATABASE_URL, so the contract exercised
 * here is the honest unconfigured path (503 DURABLE_QUEUE_NOT_CONFIGURED)
 * plus the evidence ledger's exact by-id lookup against a fresh
 * in-memory store.
 */
import type { AddressInfo } from 'node:net';
import { type Server, request } from 'node:http';
import { defaultEvidenceLedgerStore, InMemoryEvidenceLedgerStore } from '@szl-holdings/evidence-ledger';
import type { LedgerEntry } from '@szl-holdings/shared-contracts';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRouter } from '../../router.js';

let server: Server;
let baseUrl: string;

function httpJson(
  method: 'GET' | 'POST',
  path: string,
  headers: Record<string, string> = {},
  body?: string,
): Promise<{ status: number; contentType: string | undefined; retryAfter: string | undefined; json: any }> {
  return new Promise((resolve, reject) => {
    const req = request(
      `${baseUrl}${path}`,
      { method, headers },
      (res) => {
        let data = '';
        res.on('data', (chunk: Buffer) => {
          data += chunk.toString('utf8');
        });
        res.on('end', () => {
          let json: any = null;
          try {
            json = JSON.parse(data);
          } catch {
            json = null;
          }
          resolve({
            status: res.statusCode ?? 0,
            contentType: res.headers['content-type'],
            retryAfter: typeof res.headers['retry-after'] === 'string' ? res.headers['retry-after'] : undefined,
            json,
          });
        });
      },
    );
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

const AUTH = { 'x-api-key': 'foundation-test-secret', 'x-tenant-id': 'foundation-test-tenant' };

const SEED_ENTRY: LedgerEntry = {
  entryId: 'le_foundation_test_000001',
  traceId: 'tr_foundation_test_1',
  entityType: 'foundation-test',
  entityId: 'foundation-test-entity',
  action: 'verified',
  envelope: {
    traceId: 'tr_foundation_test_1',
    sources: [],
    toolCalls: [],
    confidence: 'high',
    freshness: 'fresh',
    generatedAt: '2026-12-26T00:00:00.000Z',
  },
  immutable: true,
  timestamp: '2026-12-26T00:00:00.000Z',
};

const savedApiKey = process.env.ALLOY_API_KEY;
const savedTenantId = process.env.ALLOY_API_TENANT_ID;

beforeAll(async () => {
  // apiKeyGuard fails closed with 401 while ALLOY_API_KEY is unset, so the
  // authenticated contract cases need a configured key for this suite.
  process.env.ALLOY_API_KEY = 'foundation-test-secret';
  delete process.env.ALLOY_API_TENANT_ID;
  defaultEvidenceLedgerStore.setBackend(new InMemoryEvidenceLedgerStore());
  defaultEvidenceLedgerStore.save(SEED_ENTRY);

  const app = express();
  app.use(createRouter());
  server = app.listen(0);
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.close();
  if (savedApiKey === undefined) delete process.env.ALLOY_API_KEY;
  else process.env.ALLOY_API_KEY = savedApiKey;
  if (savedTenantId === undefined) delete process.env.ALLOY_API_TENANT_ID;
  else process.env.ALLOY_API_TENANT_ID = savedTenantId;
});

describe('GET /api/v1/version', () => {
  it('reports the build identity honestly without a manifest and needs no credentials', async () => {
    const saved: Record<string, string | undefined> = {};
    for (const key of ['RELEASE_MANIFEST_JSON', 'RELEASE_MANIFEST_PATH', 'COMMIT_SHA', 'BUILD_VERSION', 'GIT_SHA', 'SOURCE_COMMIT', 'GITHUB_SHA']) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
    try {
      const res = await httpJson('GET', '/api/v1/version');
      expect(res.status).toBe(200);
      expect(res.json.service).toBe('alloy-runtime-api');
      expect(typeof res.json.version).toBe('string');
      // Honest fallback per src/health.ts: never a fabricated SHA.
      expect(res.json.gitSha).toBe('unknown');
      expect(res.json.releaseManifest.state).toBe('not_configured');
      expect(typeof res.json.releaseManifest.reason).toBe('string');
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  it('reports a wired szl.release-manifest/v1 release manifest', async () => {
    const saved = process.env.RELEASE_MANIFEST_JSON;
    process.env.RELEASE_MANIFEST_JSON = JSON.stringify({
      schema: 'szl.release-manifest/v1',
      repo: 'szl-holdings/platform',
      tag: 'v0.0.3',
      head_sha: '84f017042d24f8c680caf6a85d7f5f1e9c7e1788',
      generated_at_utc: '2026-12-26T00:00:00Z',
    });
    try {
      const res = await httpJson('GET', '/api/v1/version');
      expect(res.status).toBe(200);
      expect(res.json.releaseManifest.state).toBe('configured');
      expect(res.json.releaseManifest.headSha).toBe('84f017042d24f8c680caf6a85d7f5f1e9c7e1788');
      expect(res.json.releaseManifest.tag).toBe('v0.0.3');
    } finally {
      if (saved === undefined) delete process.env.RELEASE_MANIFEST_JSON;
      else process.env.RELEASE_MANIFEST_JSON = saved;
    }
  });

  it('fails closed with a problem+json 503 when a configured manifest is invalid', async () => {
    const saved = process.env.RELEASE_MANIFEST_JSON;
    process.env.RELEASE_MANIFEST_JSON = JSON.stringify({ schema: 'not-the-manifest-schema' });
    try {
      const res = await httpJson('GET', '/api/v1/version');
      expect(res.status).toBe(503);
      expect(res.contentType).toContain('application/problem+json');
      expect(res.json.code).toBe('RELEASE_MANIFEST_INVALID');
      expect(res.json.status).toBe(503);
      expect(res.retryAfter).toBe('60');
    } finally {
      if (saved === undefined) delete process.env.RELEASE_MANIFEST_JSON;
      else process.env.RELEASE_MANIFEST_JSON = saved;
    }
  });
});

describe('authorization at the protected boundary', () => {
  it('rejects missing credentials on capabilities, jobs, and evidence', async () => {
    for (const path of ['/api/v1/capabilities', '/api/v1/jobs/job-1', '/api/v1/evidence/le_1']) {
      const res = await httpJson('GET', path);
      expect(res.status).toBe(401);
      expect(res.json.code).toBe('INVALID_API_KEY');
    }
  });
});

describe('GET /api/v1/jobs/:id', () => {
  it('returns an honest 503 problem+json when the durable queue is not configured', async () => {
    const saved = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const res = await httpJson('GET', '/api/v1/jobs/job-1', AUTH);
      expect(res.status).toBe(503);
      expect(res.contentType).toContain('application/problem+json');
      expect(res.json.code).toBe('DURABLE_QUEUE_NOT_CONFIGURED');
      expect(res.json.status).toBe(503);
      expect(typeof res.json.detail).toBe('string');
      expect(res.retryAfter).toBe('60');
      // Fail-closed: no fabricated job body alongside the problem.
      expect(res.json).not.toHaveProperty('status_field_of_a_job');
      expect(res.json.jobId).toBe('job-1');
    } finally {
      if (saved !== undefined) process.env.DATABASE_URL = saved;
    }
  });
});

describe('GET /api/v1/evidence/:id', () => {
  it('returns the exact ledger entry with honest store durability', async () => {
    const res = await httpJson('GET', `/api/v1/evidence/${SEED_ENTRY.entryId}`, AUTH);
    expect(res.status).toBe(200);
    expect(res.json.entryId).toBe(SEED_ENTRY.entryId);
    expect(res.json.traceId).toBe(SEED_ENTRY.traceId);
    expect(res.json.immutable).toBe(true);
    expect(res.json.store.backend).toBe('in-memory');
    expect(res.json.store.durability).toBe('volatile-restart-loses-entries');
  });

  it('returns a problem+json 404 for an unknown evidence id', async () => {
    const res = await httpJson('GET', '/api/v1/evidence/le_does_not_exist', AUTH);
    expect(res.status).toBe(404);
    expect(res.contentType).toContain('application/problem+json');
    expect(res.json.code).toBe('EVIDENCE_NOT_FOUND');
    expect(res.json.status).toBe(404);
  });
});

describe('GET /api/v1/capabilities', () => {
  it('reports only checked capabilities and marks the durable queue read unavailable without DATABASE_URL', async () => {
    const saved = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    try {
      const res = await httpJson('GET', '/api/v1/capabilities', AUTH);
      expect(res.status).toBe(200);
      expect(res.json.environment).toBe('development');
      const byId = new Map<string, any>(res.json.capabilities.map((c: any) => [c.id, c]));
      expect(byId.get('durable-jobs-read').available).toBe(false);
      expect(typeof byId.get('durable-jobs-read').reason).toBe('string');
      expect(byId.get('evidence-ledger-read').available).toBe(true);
      for (const capability of res.json.capabilities) {
        // Checked-capable doctrine: every entry carries a check basis and
        // an unavailable entry carries a reason.
        expect(typeof capability.basis).toBe('string');
        if (capability.available !== true) expect(typeof capability.reason).toBe('string');
      }
    } finally {
      if (saved !== undefined) process.env.DATABASE_URL = saved;
    }
  });

  it('holds the foundation surface in production with the shared runtime hold', async () => {
    const saved: Record<string, string | undefined> = {};
    for (const key of ['ALLOY_RUNTIME_ENV', 'ALLOY_API_KEY', 'ALLOY_API_TENANT_ID']) {
      saved[key] = process.env[key];
    }
    try {
      process.env.ALLOY_RUNTIME_ENV = 'production';
      process.env.ALLOY_API_KEY = 'foundation-test-secret';
      process.env.ALLOY_API_TENANT_ID = 'foundation-test-tenant';
      const res = await httpJson('GET', '/api/v1/capabilities', {
        'x-api-key': 'foundation-test-secret',
        'x-tenant-id': 'foundation-test-tenant',
      });
      expect(res.status).toBe(503);
      expect(res.json.code).toBe('PRODUCTION_CAPABILITY_UNAVAILABLE');
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
