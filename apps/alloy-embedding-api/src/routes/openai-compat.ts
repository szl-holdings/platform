import { randomUUID } from 'node:crypto';
import { OpenAIEmbedRequestSchema } from '@workspace/aef-contracts';
import { PolicyEngine } from '@workspace/aef-policy-guard';
import { embedTextsWithReceipt } from '@workspace/alloy-embed-worker';
import { type IRouter, type Request, type RequestHandler, type Response, Router } from 'express';
import {
  appendEvidenceLedgerEntries,
  evidenceLedgerRuntimeAdmission,
  respondToEvidenceLedgerCapacity,
} from '../evidence-ledger-runtime.js';
import { logger } from '../middleware/logger.js';
import { errorBudgetCounter } from '../middleware/prometheus.js';
import { enforceTenantRequestConsistency } from '../middleware/tenant.js';
import { getProfile } from '../profiles/default.js';
import { EmbedderConfigurationError, getEmbedderSelection } from '../retrieval-store.js';

export const openaiCompatRouter: IRouter = Router();
const policyEngine = new PolicyEngine();
const MAX_OPENAI_INPUTS = 256;
openaiCompatRouter.use(enforceTenantRequestConsistency as RequestHandler);
openaiCompatRouter.use(evidenceLedgerRuntimeAdmission as RequestHandler);

openaiCompatRouter.post('/v1/openai/embeddings', (async (req: Request, res: Response) => {
  const parseResult = OpenAIEmbedRequestSchema.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({
      error: { message: 'Invalid request', type: 'invalid_request_error', code: 'invalid_request' },
    });
    return;
  }

  const body = parseResult.data;
  const traceId = req.traceId;
  const texts = Array.isArray(body.input) ? body.input : [body.input];
  if (texts.length > MAX_OPENAI_INPUTS) {
    res.status(413).json({
      error: {
        message: `At most ${MAX_OPENAI_INPUTS} inputs are supported per request`,
        type: 'invalid_request_error',
        code: 'input_cardinality_exceeded',
      },
    });
    return;
  }
  let profile: ReturnType<typeof getProfile>;
  try {
    profile = getProfile(req.profileId);
  } catch (error) {
    res.status(400).json({
      error: {
        message: 'Profile not found',
        type: 'invalid_request_error',
        code: 'profile_not_found',
      },
      detail: String(error),
    });
    return;
  }
  const requestId = randomUUID();
  const policyDecision = policyEngine.evaluate({
    requestId,
    tenantId: req.tenantId,
    profileId: profile.profileId,
    hasProvenance: false,
    metadata: body.user ? { user: body.user } : undefined,
  });
  if (!policyDecision.allow) {
    errorBudgetCounter.inc({ kind: 'policy_denied', tenant_id: req.tenantId });
    res.status(403).json({
      error: { message: 'Request blocked by policy', type: 'policy_error', code: 'policy_denied' },
      reasons: policyDecision.reasons,
      traceId,
      requestId,
    });
    return;
  }

  let embedder;
  try {
    embedder = getEmbedderSelection();
  } catch (error) {
    if (error instanceof EmbedderConfigurationError) {
      res.status(503).json({
        error: {
          message: 'Embedding backend is not configured',
          type: 'upstream_error',
          code: error.code,
        },
      });
      return;
    }
    throw error;
  }

  const requestedModel = body.model === 'aef-default' ? embedder.model : body.model;
  if (requestedModel !== embedder.model) {
    res.status(409).json({
      error: {
        message: 'Requested model is not admitted',
        type: 'invalid_request_error',
        code: 'model_not_admitted',
      },
    });
    return;
  }

  const expectedDimensions = Number(process.env.VECTOR_DIM ?? (embedder.isReal ? 1024 : 384));
  if (body.dimensions !== undefined && body.dimensions !== expectedDimensions) {
    res.status(400).json({
      error: {
        message: `Requested dimensions must equal the admitted width ${expectedDimensions}`,
        type: 'invalid_request_error',
        code: 'dimensions_not_admitted',
      },
    });
    return;
  }
  if (body.encoding_format !== 'float') {
    res.status(400).json({
      error: {
        message: 'Only float embeddings are supported',
        type: 'invalid_request_error',
        code: 'encoding_format_not_supported',
      },
    });
    return;
  }

  let result;
  try {
    result = await embedTextsWithReceipt(texts, {
      backendId: embedder.backendId,
      model: embedder.model,
      pooling: 'mean',
      normalize: true,
    });
  } catch (error) {
    errorBudgetCounter.inc({ kind: 'embed_error', tenant_id: req.tenantId ?? 'unknown' });
    logger.error({ traceId, error: String(error) }, 'OpenAI-compatible embed failed');
    res.status(502).json({
      error: {
        message: 'Embedding backend unavailable',
        type: 'upstream_error',
        code: 'backend_unavailable',
      },
    });
    return;
  }

  const totalTokens =
    result.tokenCounts?.reduce((sum, count) => sum + count, 0) ??
    texts.reduce((sum, text) => sum + Math.ceil(text.length / 4), 0);
  const requestedAt = new Date().toISOString();
  const completedAt = new Date().toISOString();
  const execution = result.execution ?? {
    backendId: embedder.backendId,
    modelId: result.model,
    modelRevision: embedder.modelRevision,
    artifactSetDigest: embedder.artifactSetDigest,
    processorRevision: undefined,
    runtimeId: undefined,
    runtimeVersion: undefined,
    dimensions: expectedDimensions,
    normalized: true,
    promotionState: embedder.promotionState,
  };
  const evidenceEntries = texts.map((_text, index) => ({
    entryId: randomUUID(),
    requestId,
    tenantId: req.tenantId ?? 'unknown',
    profileId: profile.profileId,
    profileVersion: profile.version,
    chunkId: `openai-compat-${requestId}-${index}`,
    sourceId: 'openai-compat-embed-request',
    boostApplied: false,
    finalScore: 1,
    policyAllow: policyDecision.allow,
    policyReasons: policyDecision.reasons,
    redactedFields: policyDecision.redactions,
    backendId: execution.backendId,
    modelId: execution.modelId,
    modelRevision: execution.modelRevision,
    artifactSetDigest: execution.artifactSetDigest,
    processorRevision: execution.processorRevision,
    runtimeId: execution.runtimeId,
    runtimeVersion: execution.runtimeVersion,
    dimensions: execution.dimensions,
    normalized: execution.normalized,
    promotionState: execution.promotionState,
    requestedAt,
    completedAt,
  }));
  try {
    await appendEvidenceLedgerEntries(evidenceEntries);
  } catch (error) {
    if (respondToEvidenceLedgerCapacity(error, res, traceId)) return;
    throw error;
  }

  res.status(200).json({
    object: 'list',
    data: result.vectors.map((embedding, index) => ({ object: 'embedding', embedding, index })),
    model: result.model,
    usage: { prompt_tokens: totalTokens, total_tokens: totalTokens },
    'x-aef-trace-id': traceId,
    'x-aef-request-id': requestId,
    'x-aef-execution': execution,
  });

  logger.info(
    {
      traceId,
      inputCount: texts.length,
      backendId: result.execution?.backendId ?? embedder.backendId,
      modelRevision: result.execution?.modelRevision ?? embedder.modelRevision,
    },
    'openai-compatible embed completed',
  );
}) as unknown as RequestHandler);
