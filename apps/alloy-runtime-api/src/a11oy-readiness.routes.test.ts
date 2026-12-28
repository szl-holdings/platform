import { afterEach, describe, expect, it } from 'vitest';
import {
  buildA11oyMcpReadinessPayload,
  buildA11oyReadinessPayload,
} from './routes/a11oy-readiness.js';

const ENV_KEYS = ['NODE_ENV', 'ALLOY_RUNTIME_ENV', 'COMMIT_SHA', 'BUILD_SHA', 'SOURCE_COMMIT', 'GIT_SHA', 'GITHUB_SHA'] as const;
const savedEnv = new Map<string, string | undefined>();

function setTestEnvironment(overrides: Record<string, string | undefined>) {
  for (const key of ENV_KEYS) {
    if (!savedEnv.has(key)) savedEnv.set(key, process.env[key]);
    const value = overrides[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = savedEnv.get(key);
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  savedEnv.clear();
});

describe('source-bound A11oy readiness adapters', () => {
  it('returns healthy only with explicit service and source revisions', () => {
    setTestEnvironment({
      NODE_ENV: 'test',
      ALLOY_RUNTIME_ENV: undefined,
      COMMIT_SHA: 'service-sha',
      SOURCE_COMMIT: 'source-sha',
      BUILD_SHA: undefined,
      GIT_SHA: undefined,
      GITHUB_SHA: undefined,
    });

    const result = buildA11oyReadinessPayload(new Date('2026-12-12T01:00:00Z'));

    expect(result.ok).toBe(true);
    expect(result.data.status).toBe('healthy');
    expect(result.data.observed_at_utc).toBe('2026-12-12T01:00:00.000Z');
    expect(result.data.service_revision).toBe('service-sha');
    expect(result.data.source_revision).toBe('source-sha');
    expect(result.data.readinessScore).toBeNull();
    expect(result.data.verticals.total).toBeNull();
  });

  it('returns unknown when revision evidence is missing', () => {
    setTestEnvironment({
      NODE_ENV: 'test',
      ALLOY_RUNTIME_ENV: undefined,
      COMMIT_SHA: undefined,
      BUILD_SHA: undefined,
      SOURCE_COMMIT: undefined,
      GIT_SHA: undefined,
      GITHUB_SHA: undefined,
    });

    const result = buildA11oyReadinessPayload(new Date('2026-12-12T01:00:00Z'));

    expect(result.data.status).toBe('unknown');
    expect(result.data.errors).toEqual(
      expect.arrayContaining(['service revision unavailable', 'source revision unavailable']),
    );
  });

  it('keeps MCP readiness unavailable when the gateway is outside this runtime', () => {
    setTestEnvironment({
      NODE_ENV: 'test',
      ALLOY_RUNTIME_ENV: undefined,
      COMMIT_SHA: 'service-sha',
      SOURCE_COMMIT: 'source-sha',
      BUILD_SHA: undefined,
      GIT_SHA: undefined,
      GITHUB_SHA: undefined,
    });

    const result = buildA11oyMcpReadinessPayload(new Date('2026-12-12T01:00:00Z'));

    expect(result.data.status).toBe('unavailable');
    expect(result.data.protocolVersion).toBeNull();
    expect(result.data.readiness.score).toBeNull();
    expect(result.data.errors).toContain(
      'MCP readiness is owned by substrate-mcp-gateway and is unavailable from alloy-runtime-api',
    );
  });
});
