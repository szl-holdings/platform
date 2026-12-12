// Offline tests for reapply-restore-grants.mjs (#1126). No database needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MODEL,
  EXPECTED_FINGERPRINT,
  buildStatements,
  canonicalAcl,
  compareFingerprint,
  requiredConfirm,
  reapply,
} from './reapply-restore-grants.mjs';

test('reapply confirm must equal the effective hostname of RESTORE_TARGET_URL', async () => {
  assert.equal(requiredConfirm('postgresql://u@127.0.0.1:15435/scratch', '127.0.0.1'), '127.0.0.1');
  assert.throws(
    () => requiredConfirm('postgresql://u@127.0.0.1:15435/scratch', 'yes'),
    (e) => e instanceof Error && e.message.includes('(127.0.0.1)'),
  );
  assert.throws(
    () =>
      requiredConfirm('postgresql://u@127.0.0.1:15435/scratch?host=prod.example.com', '127.0.0.1'),
    (e) => e instanceof Error && e.message.includes('(prod.example.com)'),
  );
  await assert.rejects(reapply({ env: {} }), /RESTORE_TARGET_URL/);
});

test('canonicalAcl ignores ACL entry order', () => {
  assert.equal(canonicalAcl('{b=r/a,a=rw/a}'), canonicalAcl('{a=rw/a,b=r/a}'));
  assert.equal(canonicalAcl('(default)'), '(default)');
});

test('statements never touch extension objects and skip owned sequences', () => {
  const sql = buildStatements().join('\n');
  assert.match(sql, /deptype = 'e'/);
  assert.match(sql, /deptype in \('a','i'\)/);
  assert.doesNotMatch(sql, /drop /i);
  assert.doesNotMatch(sql, /alter role|create role/i);
  for (const r of [MODEL.owner, MODEL.app, MODEL.audit]) assert.ok(sql.includes(`"${r}"`));
});

test('expected fingerprint covers ownership, app/audit grants, default privileges and database ACL', () => {
  const kinds = new Set(EXPECTED_FINGERPRINT.map((e) => e[0]));
  for (const k of ['relation:r', 'relation:S', 'schema', 'type', 'default_acl:r', 'database'])
    assert.ok(kinds.has(k), k);
  const tables = EXPECTED_FINGERPRINT.find((e) => e[0] === 'relation:r');
  assert.equal(tables[2], 'platform_migrator');
  assert.match(tables[3], /platform_app=arwd\/platform_migrator/);
  assert.match(tables[3], /audit_ro=r\/platform_migrator/);
});

test('compareFingerprint passes on the model and fails on the pre-reapply state', () => {
  const good = EXPECTED_FINGERPRINT.map(([kind, schema, owner, acl]) => ({
    kind,
    schema,
    owner,
    acl,
    n: 1,
  }));
  assert.equal(compareFingerprint(good).ok, true);
  const bad = good.map((r) =>
    r.kind === 'relation:r' ? { ...r, owner: 'platform_owner', acl: '(default)' } : r,
  );
  const cmp = compareFingerprint(bad);
  assert.equal(cmp.ok, false);
  assert.ok(cmp.missing.some((m) => m.startsWith('relation:r|*|platform_migrator')));
});

test('compareFingerprint enforces optional expected counts (5th element) when present', () => {
  const expected = [
    [
      'relation:r',
      '*',
      'platform_migrator',
      '{platform_migrator=arwdDxtm/platform_migrator,platform_app=arwd/platform_migrator,audit_ro=r/platform_migrator}',
      5,
    ],
  ];
  const row = (n) => ({
    kind: 'relation:r',
    schema: 'public',
    owner: 'platform_migrator',
    acl: '{audit_ro=r/platform_migrator,platform_app=arwd/platform_migrator,platform_migrator=arwdDxtm/platform_migrator}',
    n,
  });
  assert.equal(compareFingerprint([row(5)], expected).ok, true);
  const cmp = compareFingerprint([row(3)], expected);
  assert.equal(cmp.ok, false);
  assert.equal(cmp.countMismatch.length, 1);
});
