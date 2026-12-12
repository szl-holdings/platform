import { describe, expect, it } from 'vitest';
import { normalizeMcpReadinessPayload, normalizeReadinessPayload } from './ControlTower';

describe('Control Tower source-bound readiness contract', () => {
  it('does not treat a legacy fallback payload as verified evidence', () => {
    const result = normalizeReadinessPayload({
      ok: true,
      data: {
        readinessScore: 82,
        readinessLabel: 'partial',
        verticals: { total: 12, live: 7, stub: 5 },
      },
    });

    expect(result).toMatchObject({
      status: 'unknown',
      readinessScore: 82,
      verticals: { total: 12, live: 7, stub: 5 },
    });
  });

  it('accepts a readiness payload only when source and service evidence are present', () => {
    const result = normalizeReadinessPayload({
      ok: true,
      data: {
        status: 'healthy',
        observed_at_utc: '2026-12-11T23:00:00Z',
        service_revision: 'service-sha',
        source_revision: 'source-sha',
        readinessScore: 96,
        readinessLabel: 'ready',
      },
    });

    expect(result).toMatchObject({
      status: 'healthy',
      observedAt: '2026-12-11T23:00:00Z',
      serviceRevision: 'service-sha',
      sourceRevision: 'source-sha',
      readinessScore: 96,
    });
  });

  it('preserves degraded state from a source-bound response', () => {
    const result = normalizeMcpReadinessPayload({
      ok: true,
      data: {
        status: 'degraded',
        observedAt: '2026-12-11T23:00:00Z',
        serviceRevision: 'service-sha',
        sourceRevision: 'source-sha',
        gatewayStatus: 'degraded',
        readiness: { score: 72, label: 'partial', notes: ['one dependency is unavailable'] },
      },
    });

    expect(result).toMatchObject({
      status: 'degraded',
      gatewayStatus: 'degraded',
      readiness: { score: 72, label: 'partial', notes: ['one dependency is unavailable'] },
    });
  });

  it('keeps protocol metadata source-bound', () => {
    const result = normalizeMcpReadinessPayload({
      ok: true,
      data: {
        status: 'healthy',
        observedAt: '2026-12-11T23:00:00Z',
        serviceRevision: 'service-sha',
        sourceRevision: 'source-sha',
        protocolVersion: '2025-11-25',
        readiness: { score: 96, label: 'ready', notes: [] },
      },
    });

    expect(result?.protocolVersion).toBe('2025-11-25');
  });

  it('rejects an unsuccessful envelope', () => {
    expect(normalizeReadinessPayload({ ok: false, error: 'upstream unavailable' })).toBeNull();
    expect(normalizeMcpReadinessPayload({ ok: false, error: 'upstream unavailable' })).toBeNull();
  });
});
