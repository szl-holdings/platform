#!/usr/bin/env node
/**
 * verify-preview-parent.mjs: guard for .github/workflows/db-preview-branch.yml (issue #1127).
 *
 * Preview branches are copy-on-write children of NEON_PREVIEW_PARENT_BRANCH_ID. That parent must be
 * the synthetic, schema-only `preview-base`, never the production/default branch. Three checks:
 *
 *   branch   (stdin: Neon API branch JSON)   the parent is in this project, is named `preview-base`
 *                                            (override: PREVIEW_PARENT_NAME), and is neither the
 *                                            default nor the primary branch.
 *   lineage  (stdin: Neon API branch JSON)   an existing preview branch really descends from PARENT.
 *   rows     (DATABASE_URL_DIRECT)           tripwire on the fresh preview branch: total rows outside the
 *                                            migration trackers must stay under PREVIEW_MAX_ROWS
 *                                            (default 1000). Migration seed rows are a few hundred; a
 *                                            production copy is far above this and fails closed.
 *
 * Exit 0 only if every check passes. Messages never include connection strings.
 */
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const TRACKER_TABLES = new Set(['drizzle.__drizzle_migrations', 'public.__manual_migrations']);
export const DEFAULT_MAX_ROWS = 1000;

export function checkParentBranch(branch, { projectId, expectedName = 'preview-base' } = {}) {
  const errors = [];
  if (!branch || typeof branch !== 'object') return ['parent branch lookup returned no branch'];
  if (projectId && branch.project_id && branch.project_id !== projectId) errors.push('parent branch belongs to a different project');
  if (branch.name !== expectedName) errors.push(`parent branch is named "${branch.name}", expected "${expectedName}"`);
  if (branch.default === true) errors.push('parent branch is the project default branch (production), refusing');
  if (branch.primary === true) errors.push('parent branch is the primary branch (production), refusing');
  return errors;
}

export function checkLineage(child, parentId) {
  if (!child || typeof child !== 'object') return ['preview branch lookup returned no branch'];
  return child.parent_id === parentId ? [] : ['existing preview branch does not descend from the configured parent, refusing to reuse it'];
}

export function checkRowTripwire(rowCounts, max = DEFAULT_MAX_ROWS) {
  let total = 0;
  for (const [table, n] of Object.entries(rowCounts)) if (!TRACKER_TABLES.has(table)) total += Number(n);
  return total > max ? [`preview branch holds ${total} rows outside the migration trackers (limit ${max}); it is not a schema-only copy`] : [];
}

async function countRows(url) {
  const { default: pg } = await import('pg');
  const client = new pg.Client({ connectionString: url, options: '-c default_transaction_read_only=on' });
  await client.connect();
  try {
    const { rows: tables } = await client.query(`select n.nspname as schema, c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r','p') and n.nspname not in ('pg_catalog','information_schema') and n.nspname not like 'pg_toast%' order by 1, 2`);
    const counts = {};
    for (const t of tables) {
      const id = `${pg.escapeIdentifier(t.schema)}.${pg.escapeIdentifier(t.name)}`;
      counts[`${t.schema}.${t.name}`] = Number((await client.query(`select count(*) as n from ${id}`)).rows[0].n);
    }
    return counts;
  } finally {
    await client.end();
  }
}

function readStdinJson() {
  const raw = fs.readFileSync(0, 'utf8');
  const parsed = JSON.parse(raw);
  return parsed && typeof parsed === 'object' && 'branch' in parsed ? parsed.branch : parsed;
}

async function main() {
  const mode = process.argv[2];
  let errors;
  if (mode === 'branch') {
    errors = checkParentBranch(readStdinJson(), { projectId: process.env.NEON_PROJECT_ID, expectedName: process.env.PREVIEW_PARENT_NAME || 'preview-base' });
  } else if (mode === 'lineage') {
    errors = checkLineage(readStdinJson(), process.env.PARENT);
  } else if (mode === 'rows') {
    const { migrationDatabaseUrl } = await import('./migration-url.mjs');
    errors = checkRowTripwire(await countRows(migrationDatabaseUrl(process.env)), Number(process.env.PREVIEW_MAX_ROWS) || DEFAULT_MAX_ROWS);
  } else {
    console.error('usage: verify-preview-parent.mjs branch|lineage|rows');
    process.exit(2);
  }
  for (const e of errors) console.error(`[verify-preview-parent] ${e}`);
  if (errors.length) process.exit(1);
  console.log(`[verify-preview-parent] ${mode}: ok`);
}

if (import.meta.url === `file://${process.argv[1]}` || (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])) await main();
