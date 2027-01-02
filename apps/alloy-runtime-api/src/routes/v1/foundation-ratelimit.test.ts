/**
 * Rate-limit contract tests for the payload-04 foundation surface.
 *
 * The rate limiters are constructed at module load from
 * VERSION_RATE_LIMIT_MAX / FOUNDATION_RATE_LIMIT_MAX, so this file sets a
 * tiny limit BEFORE importing the router (vitest gives each test file a
 * fresh module graph) and drives the endpoints past it. The throttled
 * response must carry the same RFC 9457 problem+json contract as every
 * other error these endpoints produce — not a bespoke body shape.
 */
import type { AddressInfo } from 'node:net';
import { type Server, request } from 'node:http';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.VERSION_RATE_LIMIT_MAX = '3';
process.env.FOUNDATION_RATE_LIMIT_MAX = '3';
process.env.ALLOY_API_KEY = 'rate-limit-test-secret';
delete process.env.ALLOY_API_TENANT_ID;

// Imported AFTER the env above so the limiters pick up the test limits.
const { createRouter } = await import('../../router.js');

interface HttpResult {
  status: number;
  contentType: string | undefined;
  retryAfter: string | undefined;
  json: Record<string, unknown> | null;
}

let server: Server;
let baseUrl: string;

function httpJson(path: string, headers: Record<string, string> = {}): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const req = request(`${baseUrl}${path}`, { method: 'GET', headers }, (res) => {
      let data = '';
      res.on('data', (chunk: Buffer) => {
        data += chunk.toString('utf8');
      });
      res.on('end', () => {
        let json: Record<string, unknown> | null = null;
        try {
          json = JSON.parse(data) as Record<string, unknown>;
        } catch {
          json = null;
        }
        resolve({
          status: res.statusCode ?? 0,
          contentType: res.headers['content-type'],
          retryAfter:
            typeof res.headers['retry-after'] === 'string' ? res.headers['retry-after'] : undefined,
          json,
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  const app = express();
  app.use(createRouter());
  server = app.listen(0);
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterAll(async () => {
  server.close();
});

function expectThrottle(results: HttpResult[], expectFirstThreeOk: number): HttpResult {
  for (let i = 0; i < expectFirstThreeOk; i += 1) {
    expect(results[i]?.status).toBe(200);
  }
  const throttled = results[expectFirstThreeOk];
  if (!throttled) throw new Error('throttled response missing');
  expect(throttled.status).toBe(429);
  expect(throttled.contentType).toContain('application/problem+json');
  expect(throttled.json?.['type']).toBe('tag:szl-holdings,2026:problems/RATE_LIMITED');
  expect(throttled.json?.['title']).toBe('Too many requests');
  expect(throttled.json?.['status']).toBe(429);
  expect(throttled.json?.['code']).toBe('RATE_LIMITED');
  expect(typeof throttled.json?.['detail']).toBe('string');
  expect(throttled.retryAfter).toBeDefined();
  return throttled;
}

describe('rate limiting on the foundation surface', () => {
  it('throttles the public version endpoint with an RFC 9457 problem+json body', async () => {
    const results: HttpResult[] = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await httpJson('/api/v1/version'));
    }
    expectThrottle(results, 3);
  });

  it('throttles the authorized capabilities endpoint with the same problem+json contract', async () => {
    const AUTH = { 'x-api-key': 'rate-limit-test-secret', 'x-tenant-id': 'rate-limit-test-tenant' };
    const results: HttpResult[] = [];
    for (let i = 0; i < 4; i += 1) {
      results.push(await httpJson('/api/v1/capabilities', AUTH));
    }
    expectThrottle(results, 3);
  });
});
