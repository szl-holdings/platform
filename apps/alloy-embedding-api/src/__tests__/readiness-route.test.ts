import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cachedProbe, createAefReadinessHandler } from '../readiness-handler.js';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('public readiness route', () => {
  it('does not invoke embedding or rerank backends while production admissions are held', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('RUNTIME_MODE', 'production');
    const probeEmbedding = vi.fn();
    const probeReranker = vi.fn();
    const app = express();
    app.get('/readyz', createAefReadinessHandler({ probeEmbedding, probeReranker }));

    const response = await request(app).get('/readyz');

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      ready: false,
      embedding: { ready: false, backendId: 'not-probed' },
      reranker: { ready: false, enabled: false },
      evidenceLedger: { ready: false, promotionState: 'EVALUATION_HOLD' },
      statefulWorkflows: { ready: false, promotionState: 'EVALUATION_HOLD' },
    });
    expect(response.body.embedding).not.toHaveProperty('execution');
    expect(response.body.reranker).not.toHaveProperty('execution');
    expect(probeEmbedding).not.toHaveBeenCalled();
    expect(probeReranker).not.toHaveBeenCalled();
  });
});

describe('cachedProbe', () => {
  it('coalesces concurrent probes and caches results within the TTL', async () => {
    const probe = vi.fn(async () => 'probed');
    const cached = cachedProbe(probe, 60_000);
    const [a, b] = await Promise.all([cached(), cached()]);
    expect(a).toBe('probed');
    expect(b).toBe('probed');
    expect(probe).toHaveBeenCalledTimes(1);
    await cached();
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it('does not cache probe failures', async () => {
    let fail = true;
    const probe = vi.fn(async () => {
      if (fail) throw new Error('backend down');
      return 'probed';
    });
    const cached = cachedProbe(probe, 60_000);
    await expect(cached()).rejects.toThrow('backend down');
    fail = false;
    await expect(cached()).resolves.toBe('probed');
    expect(probe).toHaveBeenCalledTimes(2);
  });
});
