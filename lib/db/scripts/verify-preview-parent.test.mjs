import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkParentBranch, checkLineage, checkRowTripwire } from './verify-preview-parent.mjs';

const good = { id: 'br-a', name: 'preview-base', project_id: 'p1', default: false, primary: false };

test('schema-only preview-base parent passes', () => {
  assert.deepEqual(checkParentBranch(good, { projectId: 'p1' }), []);
});

test('default or primary (production) branch is refused even if renamed', () => {
  assert.equal(checkParentBranch({ ...good, default: true }, { projectId: 'p1' }).length, 1);
  assert.equal(checkParentBranch({ ...good, primary: true }, { projectId: 'p1' }).length, 1);
  assert.ok(checkParentBranch({ ...good, name: 'main', default: true, primary: true }, { projectId: 'p1' }).length >= 3);
});

test('wrong name, wrong project and missing branch fail closed', () => {
  assert.match(checkParentBranch({ ...good, name: 'main' }, { projectId: 'p1' })[0], /expected "preview-base"/);
  assert.match(checkParentBranch(good, { projectId: 'other' })[0], /different project/);
  assert.equal(checkParentBranch(undefined).length, 1);
  assert.equal(checkParentBranch({ ...good, name: 'seed' }, { expectedName: 'seed' }).length, 0);
});

test('an existing preview branch must descend from the configured parent', () => {
  assert.deepEqual(checkLineage({ parent_id: 'br-a' }, 'br-a'), []);
  assert.equal(checkLineage({ parent_id: 'br-prod' }, 'br-a').length, 1);
  assert.equal(checkLineage(null, 'br-a').length, 1);
});

test('row tripwire ignores trackers and fails on production-sized data', () => {
  const seed = { 'drizzle.__drizzle_migrations': 148, 'public.__manual_migrations': 63, 'public.feature_flags': 10, 'public.organizations': 1 };
  assert.deepEqual(checkRowTripwire(seed), []);
  assert.equal(checkRowTripwire({ ...seed, 'public.invoices': 50000 }).length, 1);
  assert.equal(checkRowTripwire({ 'public.t': 11 }, 10).length, 1);
  assert.deepEqual(checkRowTripwire({ 'public.t': 10 }, 10), []);
});
