// Tests for backup-encrypted.mjs + restore-drill.mjs (gap G2).
// Offline tests always run. The round-trip test needs SZL_DB_TEST_ADMIN_URL
// (a THROWAWAY server where scratch databases may be created/dropped) and the
// `age` / `age-keygen` binaries; it generates a one-off key in a temp dir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { libpqEnv, requireEnv, backup } from './backup-encrypted.mjs';
import { restoreDrill, requiredRestoreDrillConfirm } from './restore-drill.mjs';
import { isolatedDbEnv } from './test-env.mjs';
import { migrationDatabaseUrl } from './migration-url.mjs';

const ADMIN_URL = process.env.SZL_DB_TEST_ADMIN_URL;
const hasAge = spawnSync('age', ['--version']).status === 0;

test('libpqEnv keeps the password out of argv and rejects unknown params', () => {
  const e = libpqEnv('postgresql://u%40x:p%2Fw@db.example:6543/app?sslmode=require');
  assert.deepEqual(e, { PGHOST: 'db.example', PGPORT: '6543', PGUSER: 'u@x', PGPASSWORD: 'p/w', PGDATABASE: 'app', PGSSLMODE: 'require' });
  assert.throws(() => libpqEnv('postgresql://h/db?sslkey=/etc/x'), /unsupported connection parameter/);
  assert.throws(() => libpqEnv('mysql://h/db'), /postgres/);
});

test('backup refuses to run without an age recipient (no unencrypted mode)', () => {
  assert.throws(() => requireEnv({ DATABASE_URL: 'postgresql://h/db' }), /BACKUP_AGE_RECIPIENT/);
  assert.throws(() => requireEnv({ DATABASE_URL: 'postgresql://h/db', BACKUP_AGE_RECIPIENT: 'not-a-key' }), /age X25519/);
});

test('restore drill confirm must equal the admin URL hostname, not a generic token', async () => {
  assert.equal(requiredRestoreDrillConfirm('postgresql://u@127.0.0.1:55432/postgres', '127.0.0.1'), '127.0.0.1');
  assert.throws(() => requiredRestoreDrillConfirm('postgresql://u@127.0.0.1:55432/postgres', 'throwaway'), /127\.0\.0\.1/);
  // a host query parameter overrides the URL hostname for libpq/pg_restore; confirm must match the effective host
  assert.throws(() => requiredRestoreDrillConfirm('postgresql://u@127.0.0.1:55432/postgres?host=prod.example.com', '127.0.0.1'), (e) => e instanceof Error && e.message.includes('(prod.example.com)'));
  assert.equal(requiredRestoreDrillConfirm('postgresql://u@127.0.0.1:55432/postgres?host=scratch.local', 'scratch.local'), 'scratch.local');
  assert.throws(() => requiredRestoreDrillConfirm('postgresql://u@127.0.0.1:55432/postgres?host=a,b', 'a,b'), /exactly one host/);
  await assert.rejects(restoreDrill({ manifestPath: '/nonexistent.json', env: {} }), /RESTORE_ADMIN_URL/);
  await assert.rejects(
    restoreDrill({
      manifestPath: '/nonexistent.json',
      env: { RESTORE_ADMIN_URL: 'postgresql://u@scratch.example:5432/postgres', RESTORE_DRILL_CONFIRM: 'throwaway' },
    }),
    /scratch\.example/,
  );
});

test('isolatedDbEnv drops an ambient DATABASE_URL_DIRECT so tests cannot aim at it', () => {
  const ambient = {
    DATABASE_URL_DIRECT: 'postgresql://app:secret@prod.example/should-not-be-used',
    PATH: '/usr/bin',
  };
  const leaky = { ...ambient, DATABASE_URL: 'postgresql://app:secret@scratch.example/fixture' };
  assert.equal(migrationDatabaseUrl(leaky), 'postgresql://app:secret@prod.example/should-not-be-used');
  const isolated = isolatedDbEnv({ DATABASE_URL: 'postgresql://app:secret@scratch.example/fixture' }, ambient);
  assert.equal(isolated.DATABASE_URL_DIRECT, undefined);
  assert.equal(migrationDatabaseUrl(isolated), 'postgresql://app:secret@scratch.example/fixture');
  const pinned = isolatedDbEnv({
    DATABASE_URL: 'postgresql://app:secret@scratch.example/fixture',
    DATABASE_URL_DIRECT: 'postgresql://app:secret@scratch.example/fixture',
  }, ambient);
  assert.equal(migrationDatabaseUrl(pinned), 'postgresql://app:secret@scratch.example/fixture');
});

test('encrypted backup -> restore drill round trip, and tamper detection', { skip: (!ADMIN_URL && 'SZL_DB_TEST_ADMIN_URL not set') || (!hasAge && 'age not installed'), timeout: 300_000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'szl-backup-test-'));
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query('DROP DATABASE IF EXISTS szl_backup_src_test');
  await admin.query('CREATE DATABASE szl_backup_src_test');
  const src = new URL(ADMIN_URL); src.pathname = '/szl_backup_src_test';
  try {
    const c = new pg.Client({ connectionString: src.toString() });
    await c.connect();
    await c.query(`CREATE SCHEMA drizzle; CREATE TABLE drizzle.__drizzle_migrations (id serial primary key, hash text not null, created_at bigint);
      CREATE TABLE public.__manual_migrations (filename text primary key, checksum text not null);
      CREATE TABLE public.users (id serial primary key, email text not null);
      INSERT INTO drizzle.__drizzle_migrations (hash, created_at) VALUES ('h', 1);
      CREATE TABLE public.valid_desc (id bigint GENERATED BY DEFAULT AS IDENTITY (INCREMENT BY -2) PRIMARY KEY);
      INSERT INTO public.valid_desc DEFAULT VALUES;
      CREATE TABLE public.valid_cycle (id integer GENERATED BY DEFAULT AS IDENTITY (MINVALUE 1 MAXVALUE 3 CYCLE) PRIMARY KEY);
      SELECT setval('public.valid_cycle_id_seq', 3, true);
      CREATE TABLE public.valid_high (id bigserial PRIMARY KEY);
      INSERT INTO public.valid_high VALUES (9007199254740993);
      SELECT setval('public.valid_high_id_seq', 9007199254740993, true);
      INSERT INTO public.users (email) SELECT 'synthetic' || g || '@example.invalid' FROM generate_series(1, 250) g;`);
    await c.end();
    const key = path.join(dir, 'key.txt');
    assert.equal(spawnSync('age-keygen', ['-o', key]).status, 0);
    const recipient = spawnSync('age-keygen', ['-y', key], { encoding: 'utf8' }).stdout.trim();
    const { manifestPath, encPath, manifest } = await backup(isolatedDbEnv({
      DATABASE_URL: src.toString(),
      DATABASE_URL_DIRECT: src.toString(),
      BACKUP_AGE_RECIPIENT: recipient,
      BACKUP_OUT_DIR: dir,
    }));
    assert.equal(manifest.row_counts['public.users'], 250);
    assert.ok(fs.readFileSync(encPath).subarray(0, 21).toString() === 'age-encryption.org/v1', 'artifact is age-encrypted');
    assert.ok(!fs.readFileSync(encPath).includes('example.invalid'), 'no plaintext rows in artifact');

    const env = isolatedDbEnv({
      RESTORE_ADMIN_URL: ADMIN_URL,
      BACKUP_AGE_IDENTITY_FILE: key,
      RESTORE_DRILL_CONFIRM: new URL(ADMIN_URL).hostname,
    });
    const ok = await restoreDrill({ manifestPath, env });
    assert.equal(ok.ok, true, JSON.stringify(ok.checks.filter((x) => !x.ok)));

    // Exercise the real pg_dump/pg_restore path. The following sequences restore
    // faithfully, but each would return a duplicate key or fail on nextval.
    const lagging = new pg.Client({ connectionString: src.toString() });
    await lagging.connect();
    try {
      await lagging.query(`
        CREATE TABLE public.high_ids (id bigserial PRIMARY KEY);
        INSERT INTO public.high_ids VALUES (9007199254740993);
        SELECT setval('public.high_ids_id_seq', 9007199254740992, true);
        CREATE TABLE public.uncalled_ids (id serial PRIMARY KEY);
        INSERT INTO public.uncalled_ids VALUES (1);
        CREATE TABLE public.desc_ids (id bigint GENERATED BY DEFAULT AS IDENTITY (INCREMENT BY -1) PRIMARY KEY);
        INSERT INTO public.desc_ids VALUES (-2);
        SELECT setval('public.desc_ids_id_seq', -1, true);
        CREATE TABLE public.narrow_high (id smallserial PRIMARY KEY);
        ALTER SEQUENCE public.narrow_high_id_seq AS bigint;
        INSERT INTO public.narrow_high VALUES (32767);
        SELECT setval('public.narrow_high_id_seq', 32767, true);
        CREATE TABLE public.narrow_low (id smallint PRIMARY KEY);
        CREATE SEQUENCE public.narrow_low_id_seq AS bigint INCREMENT BY -1 MINVALUE -1000000 OWNED BY public.narrow_low.id;
        ALTER TABLE public.narrow_low ALTER COLUMN id SET DEFAULT nextval('public.narrow_low_id_seq');
        INSERT INTO public.narrow_low VALUES (-32768);
        SELECT setval('public.narrow_low_id_seq', -32768, true);
        CREATE TABLE public.rounded_key (id numeric(4,-1) PRIMARY KEY);
        CREATE SEQUENCE public.rounded_key_id_seq OWNED BY public.rounded_key.id;
        ALTER TABLE public.rounded_key ALTER COLUMN id SET DEFAULT nextval('public.rounded_key_id_seq');
        INSERT INTO public.rounded_key VALUES (10);
        SELECT setval('public.rounded_key_id_seq', 10, true);
        CREATE TABLE public.exhausted_ids (id integer GENERATED BY DEFAULT AS IDENTITY (MAXVALUE 2) PRIMARY KEY);
        SELECT setval('public.exhausted_ids_id_seq', 2, true);
      `);
    } finally {
      await lagging.end();
    }
    const stale = await backup(isolatedDbEnv({
      DATABASE_URL_DIRECT: src.toString(), BACKUP_AGE_RECIPIENT: recipient,
      BACKUP_OUT_DIR: path.join(dir, 'lagging-sequences'),
    }));
    const staleResult = await restoreDrill({ manifestPath: stale.manifestPath, env });
    const failures = staleResult.checks.filter((check) => !check.ok);
    assert.deepEqual(failures.map((check) => check.name), ['sequences ahead of data']);
    for (const name of ['high_ids', 'uncalled_ids', 'desc_ids', 'exhausted_ids', 'narrow_high', 'narrow_low', 'rounded_key']) {
      assert.ok(failures[0].detail.includes(name + '_id_seq'), failures[0].detail);
    }
    assert.match(failures[0].detail, /narrow_low_id_seq: next -32769/);
    assert.match(failures[0].detail, /narrow_high_id_seq: next 32768/);

    const buf = fs.readFileSync(encPath); buf[buf.length - 10] ^= 0xff; fs.writeFileSync(encPath, buf);
    const bad = await restoreDrill({ manifestPath, env });
    assert.equal(bad.ok, false);
    const left = await admin.query("select count(*)::int n from pg_database where datname like 'restore_drill_%'");
    assert.equal(left.rows[0].n, 0, 'scratch databases are dropped');
  } finally {
    await admin.query('DROP DATABASE IF EXISTS szl_backup_src_test WITH (FORCE)');
    await admin.end();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
