import { RERANK_IMPLEMENTATION_ID } from '@workspace/aef-contracts';
import {
  type OrchestratorRuntimeAdmission,
  resolveOrchestratorRuntimeAdmission,
} from '@workspace/alloy-ingestion-orchestrator';
import type { RequestHandler } from 'express';
import { resolveEvidenceLedgerRuntimeAdmission } from './evidence-ledger-runtime.js';
import { isAefRuntimeReady } from './readiness-runtime.js';
import { buildRerankerReadinessReport, type RerankerReadinessReport } from './rerank-runtime.js';
import {
  buildEmbeddingReadinessReport,
  buildRetrievalStoreAdmissionReport,
  type EmbeddingReadinessReport,
} from './retrieval-store.js';

export interface AefReadinessHandlerOptions {
  env?: NodeJS.ProcessEnv;
  probeEmbedding?: () => Promise<EmbeddingReadinessReport>;
  probeReranker?: () => Promise<RerankerReadinessReport>;
}

function heldEmbeddingReport(): EmbeddingReadinessReport {
  return {
    ready: false,
    backendId: 'not-probed',
    model: 'not-probed',
    detail: 'Inference probe suppressed while a static production admission is held',
  };
}

function heldRerankerReport(): RerankerReadinessReport {
  return {
    ready: false,
    enabled: false,
    model: RERANK_IMPLEMENTATION_ID,
    detail: 'Rerank probe suppressed while a static production admission is held',
  };
}

const READINESS_PROBE_CACHE_TTL_MS = 30_000;

/**
 * /readyz is an unauthenticated Kubernetes probe registered before auth, so
 * requests must not fan out into external inference on every poll. Probe
 * results are cached for a short TTL and concurrent requests share a single
 * in-flight probe; failures are never cached.
 */
export function cachedProbe<T>(
  probe: () => Promise<T>,
  ttlMs: number = READINESS_PROBE_CACHE_TTL_MS,
): () => Promise<T> {
  let cached: { value: T; expiresAt: number } | undefined;
  let inFlight: Promise<T> | undefined;
  return () => {
    if (cached && cached.expiresAt > Date.now()) return Promise.resolve(cached.value);
    inFlight ??= probe()
      .then((value) => {
        cached = { value, expiresAt: Date.now() + ttlMs };
        return value;
      })
      .finally(() => {
        inFlight = undefined;
      });
    return inFlight;
  };
}

/**
 * Build the public readiness handler without allowing a known static HOLD to
 * trigger external inference. Ledger/workflow/retrieval admission is pure and
 * evaluated first; backend probes run only when every static boundary admits
 * the process.
 */
export function createAefReadinessHandler(
  options: AefReadinessHandlerOptions = {},
): RequestHandler {
  const env = options.env ?? process.env;
  const probeEmbedding = cachedProbe(options.probeEmbedding ?? buildEmbeddingReadinessReport);
  const probeReranker = cachedProbe(options.probeReranker ?? buildRerankerReadinessReport);

  return async (_req, res): Promise<void> => {
    const retrieval = buildRetrievalStoreAdmissionReport(env);
    const evidenceLedger = resolveEvidenceLedgerRuntimeAdmission(env);
    const statefulWorkflows: OrchestratorRuntimeAdmission =
      resolveOrchestratorRuntimeAdmission(env);
    const staticAdmissionReady =
      retrieval.admitted && evidenceLedger.ready && statefulWorkflows.ready;

    const [embedding, reranker] = staticAdmissionReady
      ? await Promise.all([probeEmbedding(), probeReranker()])
      : [heldEmbeddingReport(), heldRerankerReport()];
    const ready = isAefRuntimeReady({
      embedding,
      reranker,
      retrieval,
      evidenceLedger,
      statefulWorkflows,
    });

    res.status(ready ? 200 : 503).json({
      ready,
      service: 'alloy-embedding-api',
      checkedAt: new Date().toISOString(),
      embedding,
      reranker,
      retrieval,
      evidenceLedger,
      statefulWorkflows,
    });
  };
}
