import { createHash, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { EvidenceEntrySchema, type EvidenceEntry } from './types.js';
import type { LedgerStore } from './store.js';

interface PgQueryResult {
  rows: Array<Record<string, unknown>>;
  rowCount?: number | null;
}

interface PgClientLike {
  query(sql: string, params?: unknown[]): Promise<PgQueryResult>;
  release(): void;
}

interface PgPoolLike {
  connect(): Promise<PgClientLike>;
  end(): Promise<void>;
}

const require = createRequire(import.meta.url);
const CHAIN_LOCK_KEY = 'aef_evidence_ledger';
const LEDGER_VERIFY_PAGE_SIZE = 256;
const LEDGER_CACHE_LIMIT = 1000;
const LEDGER_MAX_BATCH_SIZE = 256;
const LEDGER_MAX_TOTAL_ROWS = 100_000;
const LEDGER_MAX_TENANT_ROWS = 10_000;
const LEDGER_STARTUP_VERIFY_LIMIT = LEDGER_MAX_TOTAL_ROWS;

export type EvidenceLedgerCapacityScope = 'total' | 'tenant';

export class EvidenceLedgerCapacityError extends Error {
  readonly code = 'EVIDENCE_LEDGER_CAPACITY_EXHAUSTED' as const;

  constructor(
    readonly scope: EvidenceLedgerCapacityScope,
    readonly limit: number,
    message: string,
  ) {
    super(message);
    this.name = 'EvidenceLedgerCapacityError';
  }
}

function createPool(connectionString: string): PgPoolLike {
  let pg: { Pool: new (config: { connectionString: string }) => PgPoolLike };
  try {
    pg = require('pg') as typeof pg;
  } catch {
    throw new Error(
      "The 'pg' package is required for the production AEF evidence ledger. " +
        'Install the optional Postgres dependency before enabling production routes.',
    );
  }
  return new pg.Pool({ connectionString });
}

function canonicalize(value: unknown): string {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalize).join(',')}]`;
  const object = value as Record<string, unknown>;
  return `{${Object.keys(object)
    .sort()
    .filter((key) => object[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${canonicalize(object[key])}`)
    .join(',')}}`;
}

function digestEntry(entry: EvidenceEntry): string {
  return createHash('sha256').update(canonicalize(entry), 'utf8').digest('hex');
}

// Compare the persisted JSON before accepting a schema-normalized entry.
// Defaults and stripped fields must not hide drift in a restored record.
function matchesStoredEntry(row: Record<string, unknown>, entry: EvidenceEntry): boolean {
  return (
    row.entry_id === entry.entryId &&
    row.request_id === entry.requestId &&
    row.tenant_id === entry.tenantId &&
    canonicalize(row.entry_json) === canonicalize(entry)
  );
}

function matchesQuery(entry: EvidenceEntry, options: Parameters<LedgerStore['query']>[0]): boolean {
  if (options.requestId !== undefined && entry.requestId !== options.requestId) return false;
  if (options.tenantId !== undefined && entry.tenantId !== options.tenantId) return false;
  if (options.profileId !== undefined && entry.profileId !== options.profileId) return false;
  if (options.sourceId !== undefined && entry.sourceId !== options.sourceId) return false;
  if (options.policyAllow !== undefined && entry.policyAllow !== options.policyAllow) return false;
  if (options.after !== undefined && entry.requestedAt < options.after) return false;
  if (options.before !== undefined && entry.requestedAt > options.before) return false;
  return true;
}

/**
 * Postgres-backed AEF evidence ledger.
 *
 * appendAsync is the production write path. It serializes the chain, records
 * the canonical entry digest, and refuses an entry-id collision with different
 * bytes. Synchronous query methods expose the current-process cache for legacy
 * callers. Durable reads belong in the operational audit query path.
 */
export class PostgresLedgerStore implements LedgerStore {
  private readonly pool: PgPoolLike;
  private readonly cache = new Map<string, EvidenceEntry>();
  private readonly insertOrder: string[] = [];

  constructor(connectionString: string, pool?: PgPoolLike) {
    this.pool = pool ?? createPool(connectionString);
  }

  append(_entry: EvidenceEntry): never {
    throw new Error('PostgresLedgerStore requires appendDurable()');
  }

  async appendAsync(entry: EvidenceEntry): Promise<void> {
    await this.appendBatchAsync([entry]);
  }

  async appendBatchAsync(entries: EvidenceEntry[]): Promise<void> {
    const parsedEntries = entries.map((entry) => EvidenceEntrySchema.parse(entry));
    if (parsedEntries.length === 0) return;
    if (parsedEntries.length > LEDGER_MAX_BATCH_SIZE) {
      throw new Error(`Evidence ledger batches are limited to ${LEDGER_MAX_BATCH_SIZE} entries`);
    }
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [CHAIN_LOCK_KEY]);
      // The transaction advisory lock above serializes writers, including an empty ledger.
      // A row lock would also require UPDATE, which the append-only runtime must lack.
      const previous = await client.query(
        'SELECT entry_sha256 FROM aef_evidence_ledger ORDER BY ledger_sequence DESC LIMIT 1',
      );
      const previousDigest = previous.rows[0]?.entry_sha256
        ? String(previous.rows[0].entry_sha256)
        : null;
      const nextSequence = await client.query(
        'SELECT COALESCE(MAX(ledger_sequence), 0) + 1 AS next_sequence FROM aef_evidence_ledger',
      );
      const totalCount = await client.query(
        `SELECT COUNT(*)::bigint AS ledger_count
           FROM aef_evidence_ledger AS ledger
          WHERE NOT EXISTS (
            SELECT 1
              FROM aef_evidence_ledger_archive AS archive
             WHERE archive.tenant_id = ledger.tenant_id
               AND ledger.ledger_sequence BETWEEN archive.first_ledger_sequence AND archive.last_ledger_sequence
               AND archive.retention_until > now()
          )`,
      );
      // Capacity must project only entries this batch will actually insert: entries whose
      // entry_id is already present (or duplicated within this batch) are no-ops under
      // ON CONFLICT (entry_id) DO NOTHING, so an idempotent retry must not be refused early.
      const batchEntryIds = parsedEntries.map((entry) => entry.entryId);
      const presentIds = await client.query(
        'SELECT entry_id FROM aef_evidence_ledger WHERE entry_id = ANY($1::text[])',
        [batchEntryIds],
      );
      const alreadyPresent = new Set(presentIds.rows.map((row) => String(row.entry_id)));
      const projectedNewEntries = new Map<string, string>();
      for (const parsedEntry of parsedEntries) {
        if (
          !alreadyPresent.has(parsedEntry.entryId) &&
          !projectedNewEntries.has(parsedEntry.entryId)
        ) {
          projectedNewEntries.set(parsedEntry.entryId, parsedEntry.tenantId);
        }
      }
      const projectedTotal =
        Number(totalCount.rows[0]?.ledger_count ?? 0) + projectedNewEntries.size;
      if (projectedTotal > LEDGER_MAX_TOTAL_ROWS) {
        throw new EvidenceLedgerCapacityError(
          'total',
          LEDGER_MAX_TOTAL_ROWS,
          `Evidence ledger total budget exhausted at ${LEDGER_MAX_TOTAL_ROWS} rows; archive and verify a checkpoint before raising the budget`,
        );
      }
      const tenantIds = [...new Set(parsedEntries.map((entry) => entry.tenantId))];
      const tenantCounts = await client.query(
        `SELECT tenant_id, COUNT(*)::bigint AS tenant_count
           FROM aef_evidence_ledger AS ledger
          WHERE ledger.tenant_id = ANY($1::text[])
            AND NOT EXISTS (
              SELECT 1
                FROM aef_evidence_ledger_archive AS archive
               WHERE archive.tenant_id = ledger.tenant_id
                 AND ledger.ledger_sequence BETWEEN archive.first_ledger_sequence AND archive.last_ledger_sequence
                 AND archive.retention_until > now()
            )
          GROUP BY tenant_id`,
        [tenantIds],
      );
      const existingTenantCounts = new Map(
        tenantCounts.rows.map((row) => [String(row.tenant_id), Number(row.tenant_count ?? 0)]),
      );
      const pendingByTenant = new Map<string, number>();
      for (const projectedTenantId of projectedNewEntries.values()) {
        pendingByTenant.set(projectedTenantId, (pendingByTenant.get(projectedTenantId) ?? 0) + 1);
      }
      for (const tenantId of pendingByTenant.keys()) {
        const pendingCount = pendingByTenant.get(tenantId) ?? 0;
        const projectedTenantCount = (existingTenantCounts.get(tenantId) ?? 0) + pendingCount;
        if (projectedTenantCount > LEDGER_MAX_TENANT_ROWS) {
          throw new EvidenceLedgerCapacityError(
            'tenant',
            LEDGER_MAX_TENANT_ROWS,
            `Evidence ledger tenant budget exhausted for ${tenantId} at ${LEDGER_MAX_TENANT_ROWS} rows; archive and verify a tenant checkpoint before raising the budget`,
          );
        }
      }
      let sequence = Number(nextSequence.rows[0]?.next_sequence ?? 1);
      let chainHead = previousDigest;
      for (const parsedEntry of parsedEntries) {
        const entryDigest = digestEntry(parsedEntry);
        const inserted = await client.query(
          `INSERT INTO aef_evidence_ledger
             (ledger_sequence, entry_id, request_id, tenant_id, entry_json, entry_sha256, previous_sha256)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
           ON CONFLICT (entry_id) DO NOTHING
           RETURNING entry_id`,
          [
            sequence,
            parsedEntry.entryId,
            parsedEntry.requestId,
            parsedEntry.tenantId,
            JSON.stringify(parsedEntry),
            entryDigest,
            chainHead,
          ],
        );
        if ((inserted.rowCount ?? 0) === 0) {
          const existing = await client.query(
            `SELECT entry_id, request_id, tenant_id, entry_json, entry_sha256
               FROM aef_evidence_ledger WHERE entry_id = $1`,
            [parsedEntry.entryId],
          );
          const stored = existing.rows[0];
          if (!stored || stored.entry_sha256 !== entryDigest) {
            throw new Error(`Evidence ledger entry collision: ${parsedEntry.entryId}`);
          }
          if (!matchesStoredEntry(stored, parsedEntry)) {
            throw new Error('AEF evidence ledger replay does not match the stored record');
          }
          continue;
        }
        chainHead = entryDigest;
        sequence += 1;
      }
      await client.query('COMMIT');
      for (const parsedEntry of parsedEntries) {
        this.cacheEntry(parsedEntry);
      }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  get(entryId: string): EvidenceEntry | undefined {
    return this.cache.get(entryId);
  }

  query(options: Parameters<LedgerStore['query']>[0]): EvidenceEntry[] {
    const { limit = 100, offset = 0 } = options;
    return this.insertOrder
      .map((id) => this.cache.get(id))
      .filter(
        (entry): entry is EvidenceEntry => entry !== undefined && matchesQuery(entry, options),
      )
      .slice(offset, offset + limit);
  }

  count(): number {
    return this.cache.size;
  }

  private cacheEntry(entry: EvidenceEntry): void {
    if (this.cache.has(entry.entryId)) {
      this.cache.set(entry.entryId, entry);
      return;
    }
    while (this.insertOrder.length >= LEDGER_CACHE_LIMIT) {
      const evictedId = this.insertOrder.shift();
      if (evictedId !== undefined) this.cache.delete(evictedId);
    }
    this.insertOrder.push(entry.entryId);
    this.cache.set(entry.entryId, entry);
  }

  clear(): never {
    throw new Error('PostgresLedgerStore is append-only');
  }

  async probe(): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [CHAIN_LOCK_KEY]);
      const result = await client.query(
        `SELECT 1
           FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name IN ('aef_evidence_ledger', 'aef_evidence_ledger_archive')`,
      );
      if ((result.rowCount ?? 0) !== 2) {
        throw new Error(
          'AEF evidence ledger migration is incomplete. Apply packages/db-migrations/sql/0002_aef_evidence_ledger.sql and packages/db-migrations/sql/0004_aef_evidence_ledger_archive.sql',
        );
      }
      // Capacity is replenished by archiving, which removes rows from the
      // archive-excluded count while the physical chain stays append-only. The
      // startup hold must project the same archive-excluded count the append
      // path enforces, or restarts would hold EVALUATION_HOLD forever once the
      // physical chain grows past the verification limit despite replenished
      // capacity.
      const countResult = await client.query(
        `SELECT COUNT(*)::bigint AS ledger_count
           FROM aef_evidence_ledger AS ledger
          WHERE NOT EXISTS (
            SELECT 1
              FROM aef_evidence_ledger_archive AS archive
             WHERE archive.tenant_id = ledger.tenant_id
               AND ledger.ledger_sequence BETWEEN archive.first_ledger_sequence AND archive.last_ledger_sequence
               AND archive.retention_until > now()
          )`,
      );
      const physicalCountResult = await client.query(
        'SELECT COUNT(*)::bigint AS physical_count FROM aef_evidence_ledger',
      );
      const ledgerCount = Number(countResult.rows[0]?.ledger_count ?? 0);
      const physicalCount = Number(physicalCountResult.rows[0]?.physical_count ?? 0);
      if (
        !Number.isSafeInteger(ledgerCount) ||
        ledgerCount < 0 ||
        !Number.isSafeInteger(physicalCount) ||
        physicalCount < 0
      ) {
        throw new Error('AEF evidence ledger row count is outside the supported range');
      }
      if (ledgerCount > LEDGER_STARTUP_VERIFY_LIMIT) {
        throw new Error(
          `AEF evidence ledger exceeds the bounded startup verification limit of ${LEDGER_STARTUP_VERIFY_LIMIT} rows; run a checkpointed verification before production admission`,
        );
      }
      const verifiedEntries: EvidenceEntry[] = [];
      let previousDigest: string | null = null;
      let expectedSequence = 1;
      let lastSequence = 0;
      while (lastSequence < physicalCount) {
        const rows = await client.query(
          `SELECT ledger_sequence, entry_id, request_id, tenant_id, entry_json,
                  entry_sha256, previous_sha256
             FROM aef_evidence_ledger
            WHERE ledger_sequence > $1
            ORDER BY ledger_sequence ASC
            LIMIT $2`,
          [lastSequence, LEDGER_VERIFY_PAGE_SIZE],
        );
        if (rows.rows.length === 0) {
          throw new Error('AEF evidence ledger row count does not match its sequence');
        }
        for (const row of rows.rows) {
          if (Number(row.ledger_sequence) !== expectedSequence) {
            throw new Error('AEF evidence ledger sequence is not contiguous');
          }
          const parsed = EvidenceEntrySchema.parse(row.entry_json);
          const entryDigest = digestEntry(parsed);
          const storedDigest = String(row.entry_sha256 ?? '');
          const storedPrevious = row.previous_sha256 == null ? null : String(row.previous_sha256);
          if (
            !matchesStoredEntry(row, parsed) ||
            entryDigest !== storedDigest ||
            storedPrevious !== previousDigest
          ) {
            throw new Error(
              `AEF evidence ledger digest chain verification failed at sequence ${expectedSequence}`,
            );
          }
          if (verifiedEntries.length === LEDGER_CACHE_LIMIT) verifiedEntries.shift();
          verifiedEntries.push(parsed);
          previousDigest = entryDigest;
          expectedSequence += 1;
        }
        lastSequence = expectedSequence - 1;
      }
      if (expectedSequence - 1 !== physicalCount) {
        throw new Error('AEF evidence ledger row count does not match its sequence');
      }
      const nextSequence = await client.query(
        'SELECT COALESCE(MAX(ledger_sequence), 0) + 1 AS next_sequence FROM aef_evidence_ledger',
      );
      await client.query(
        `INSERT INTO aef_evidence_ledger
           (ledger_sequence, entry_id, request_id, tenant_id, entry_json, entry_sha256, previous_sha256)
         VALUES ($1, $2, $3, $4, '{}'::jsonb, $5, NULL)`,
        [
          Number(nextSequence.rows[0]?.next_sequence ?? 1),
          `aef-ledger-probe-${randomUUID()}`,
          'aef-ledger-probe',
          'aef-ledger-probe',
          '0'.repeat(64),
        ],
      );
      await client.query('ROLLBACK');
      this.cache.clear();
      this.insertOrder.length = 0;
      for (const entry of verifiedEntries) {
        this.cacheEntry(entry);
      }
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}

export function createPostgresLedgerStore(
  connectionString = process.env.DATABASE_URL,
): PostgresLedgerStore {
  if (!connectionString?.trim()) {
    throw new Error('DATABASE_URL is required for the production AEF evidence ledger');
  }
  return new PostgresLedgerStore(connectionString.trim());
}
