/**
 * Source-bound A11oy readiness adapters.
 *
 * These routes expose only evidence produced by the runtime API. They never
 * manufacture readiness scores, vertical counts, gateway health, or proof
 * claims when the backing source is absent.
 */
import { Router, type IRouter } from 'express';
import { buildHealthReport, buildReadinessReport } from '../health.js';
import { isProductionRuntime } from '../runtime-capabilities.js';

export type EvidenceState = 'healthy' | 'degraded' | 'unavailable' | 'stale' | 'unknown';

interface RevisionEvidence {
  serviceRevision: string | null;
  sourceRevision: string | null;
}

function readRevision(keys: string[]): string | null {
  for (const key of keys) {
    const value = process.env[key]?.trim();
    if (value) return value;
  }
  return null;
}

function readRevisionEvidence(): RevisionEvidence {
  return {
    serviceRevision: readRevision(['COMMIT_SHA', 'BUILD_SHA']),
    sourceRevision: readRevision(['SOURCE_COMMIT', 'GIT_SHA', 'GITHUB_SHA']),
  };
}

function stateForReadiness(
  ready: boolean,
  revisions: RevisionEvidence,
): EvidenceState {
  if (!revisions.serviceRevision || !revisions.sourceRevision) return 'unknown';
  if (ready) return 'healthy';
  return isProductionRuntime() ? 'unavailable' : 'degraded';
}

function baseErrors(revisions: RevisionEvidence): string[] {
  const errors: string[] = [];
  if (!revisions.serviceRevision) errors.push('service revision unavailable');
  if (!revisions.sourceRevision) errors.push('source revision unavailable');
  return errors;
}

export function buildA11oyReadinessPayload(now: Date = new Date()) {
  const report = buildReadinessReport(now);
  const revisions = readRevisionEvidence();
  const status = stateForReadiness(report.ready, revisions);
  const errors = [
    ...baseErrors(revisions),
    ...report.dependencies
      .filter((dependency) => !dependency.ready)
      .map((dependency) => `${dependency.name}: ${dependency.detail}`),
  ];

  return {
    ok: true,
    data: {
      status,
      observedAt: report.checkedAt,
      observed_at_utc: report.checkedAt,
      serviceRevision: revisions.serviceRevision,
      service_revision: revisions.serviceRevision,
      sourceRevision: revisions.sourceRevision,
      source_revision: revisions.sourceRevision,
      errors,
      readinessScore: null,
      readinessLabel: status === 'healthy' ? 'ready' : status,
      verticals: { total: null, live: null, stub: null },
      fabricLayers: { total: null, healthy: null, degraded: null },
      proofChain: { available: null, packetCount: null, lastWrite: null },
      storage: { mode: null, healthy: null },
      mcpGateway: { reachable: null, protocolVersion: null },
      dependencies: report.dependencies,
      runtime: buildHealthReport(now),
    },
  };
}

export function buildA11oyMcpReadinessPayload(now: Date = new Date()) {
  const revisions = readRevisionEvidence();
  const errors = [
    ...baseErrors(revisions),
    'MCP readiness is owned by substrate-mcp-gateway and is unavailable from alloy-runtime-api',
  ];

  return {
    ok: true,
    data: {
      status: revisions.serviceRevision && revisions.sourceRevision ? 'unavailable' : 'unknown',
      observedAt: now.toISOString(),
      observed_at_utc: now.toISOString(),
      serviceRevision: revisions.serviceRevision,
      service_revision: revisions.serviceRevision,
      sourceRevision: revisions.sourceRevision,
      source_revision: revisions.sourceRevision,
      errors,
      gatewayStatus: null,
      workflowCount: null,
      authMode: null,
      writeGateStatus: null,
      approvalInboxDepth: null,
      blockedCallCount: null,
      evidenceChainAvailable: null,
      averageLatencyMs: null,
      protocolVersion: null,
      readiness: { score: null, label: null, notes: [] },
    },
  };
}

export const a11oyReadinessRouter: IRouter = Router();

a11oyReadinessRouter.get('/readiness', (_req, res) => {
  return res.json(buildA11oyReadinessPayload());
});

a11oyReadinessRouter.get('/mcp/readiness', (_req, res) => {
  return res.json(buildA11oyMcpReadinessPayload());
});
