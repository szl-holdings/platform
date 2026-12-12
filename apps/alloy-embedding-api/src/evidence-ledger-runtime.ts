import { isProductionRuntime } from '@workspace/aef-contracts';
import {
  createPostgresLedgerStore,
  defaultLedgerStore,
  EvidenceLedgerCapacityError,
  type EvidenceEntry,
} from '@workspace/aef-evidence-ledger';
import type { NextFunction, Request, Response } from 'express';
import { logger } from './middleware/logger.js';

export const EVIDENCE_LEDGER_HOLD_CODE = 'EVIDENCE_LEDGER_DURABILITY_REQUIRED';

export interface EvidenceLedgerRuntimeAdmission {
  ready: boolean;
  promotionState: 'DEVELOPMENT' | 'EVALUATION_HOLD';
  backend: 'in-memory' | 'postgres';
  durable: boolean;
  tamperEvident: boolean;
  detail: string;
  blockers: readonly string[];
}

const EVIDENCE_LEDGER_BLOCKERS = [
  'the default evidence ledger is process-local',
  'entries are not hash-chained or independently integrity-verified',
  'no durable production ledger backend is configured and probed',
] as const;

let productionLedgerReady = false;

/**
 * Production admission is granted only after the Postgres backend has probed
 * the forward-only ledger migration. Development keeps the process-local store.
 */
export function resolveEvidenceLedgerRuntimeAdmission(
  env: NodeJS.ProcessEnv = process.env,
): EvidenceLedgerRuntimeAdmission {
  const production = isProductionRuntime(env, ['AEF_ENV']);
  const durable = production && productionLedgerReady;
  return {
    ready: !production || durable,
    promotionState: production && !durable ? 'EVALUATION_HOLD' : 'DEVELOPMENT',
    backend: durable ? 'postgres' : 'in-memory',
    durable,
    tamperEvident: durable,
    detail:
      production && !durable
        ? 'Production evidence writes are held until a durable tamper-evident ledger exists'
        : durable
          ? 'Postgres evidence ledger is initialized and probed'
          : 'Development-only process-local evidence ledger',
    blockers: durable ? [] : EVIDENCE_LEDGER_BLOCKERS,
  };
}

export async function initializeEvidenceLedgerRuntime(
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (!isProductionRuntime(env, ['AEF_ENV'])) return;
  let backend: ReturnType<typeof createPostgresLedgerStore> | undefined;
  try {
    backend = createPostgresLedgerStore(env.DATABASE_URL);
    await backend.probe();
    defaultLedgerStore.setBackend(backend);
    productionLedgerReady = true;
  } catch (error) {
    await backend?.close().catch(() => undefined);
    const detail = error instanceof Error ? error.message : String(error);
    logger.warn(
      { error: detail },
      'Evidence ledger backend unavailable; production evidence writes remain held in EVALUATION_HOLD',
    );
  }
}

export async function appendEvidenceLedgerEntries(entries: EvidenceEntry[]): Promise<void> {
  if (defaultLedgerStore.appendBatchAsync) {
    await defaultLedgerStore.appendBatchAsync(entries);
    return;
  }
  for (const entry of entries) await defaultLedgerStore.appendAsync(entry);
}

export async function appendEvidenceLedgerEntry(entry: EvidenceEntry): Promise<void> {
  await appendEvidenceLedgerEntries([entry]);
}

export function respondToEvidenceLedgerCapacity(
  error: unknown,
  res: Response,
  traceId?: string,
): boolean {
  if (!(error instanceof EvidenceLedgerCapacityError) || res.headersSent) return false;
  res.status(429).json({
    error: 'Evidence ledger capacity is temporarily exhausted',
    code: error.code,
    scope: error.scope,
    limit: error.limit,
    retryable: true,
    detail: 'An operator must verify an archive checkpoint before capacity is replenished',
    ...(traceId ? { traceId } : {}),
  });
  return true;
}

/** Fail before inference/retrieval so a held request mints no evidence IDs. */
export function evidenceLedgerRuntimeAdmission(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  const admission = resolveEvidenceLedgerRuntimeAdmission();
  if (admission.ready) {
    next();
    return;
  }
  res.status(503).json({
    error: admission.detail,
    code: EVIDENCE_LEDGER_HOLD_CODE,
    promotionState: admission.promotionState,
    durable: admission.durable,
    tamperEvident: admission.tamperEvident,
    blockers: admission.blockers,
  });
}
