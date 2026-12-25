// Run with node --experimental-transform-types scripts/ci/durable-queue-enqueue.test.mjs.
// Always create a disposable, socket-only cluster. Never consult application DB settings.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

const { Pool } = createRequire(new URL('../../lib/db/package.json', import.meta.url))('pg');
const mocks = {
  '@szl-holdings/observability': 'export const serverTelemetry={recordBusinessEvent(){}}',
  './logger.js': 'export const logger={info(){},debug(){},warn(){},error(){}}',
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@szl-holdings/db') throw new Error('Application DB import forbidden');
    if (!Object.hasOwn(mocks, specifier)) return next(specifier, context);
    return { url: 'data:text/javascript,' + encodeURIComponent(mocks[specifier]), shortCircuit: true };
  },
});
const { DurableJobQueue } = await import('../../lib/forge-runtime/src/durable-job-queue.ts');
const bindir = execFileSync('pg_config', ['--bindir'], { encoding: 'utf8' }).trim();
const dir = mkdtempSync('/tmp/szl-queue-');
const data = join(dir, 'data');
const run = (name, args) => execFileSync(join(bindir, name), args, {
  env: { PATH: process.env.PATH, LC_ALL: 'C' },
  timeout: 30_000,
});
let started = false;
const pool = new Pool({
  host: dir, port: 5432, user: 'fixture', database: 'postgres',
  ssl: false, connectionTimeoutMillis: 3000, statement_timeout: 5000,
});
const queue = new DurableJobQueue();
queue.pool = pool;

before(async () => {
  run('initdb', ['-D', data, '-U', 'fixture', '--auth-local=trust', '--auth-host=reject']);
  run('pg_ctl', ['-D', data, '-l', join(dir, 'pg.log'), '-w', 'start',
    '-o', `-c listen_addresses='' -c unix_socket_directories=${dir} -p 5432`]);
  started = true;
  const migration = new URL('../../lib/db/drizzle/0027_durable_job_queue.sql', import.meta.url);
  await pool.query(readFileSync(migration, 'utf8'));
});

after(async () => {
  try {
    await pool.end();
  } finally {
    if (started) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
    rmSync(dir, { recursive: true, force: true });
    hooks.deregister();
  }
});

async function seed(id, status) {
  await pool.query('INSERT INTO durable_jobs (job_id, type, status) VALUES ($1, $2, $3)',
    [id, 'fixture', status]);
}
const child = (...dependsOn) => queue.enqueue('child', {}, { dependsOn });
const status = async job => (await queue.getJob(job.id)).status;

test('an absent prerequisite does not count as completed, even in a mixed list', async () => {
  await seed('ready', 'completed');
  const absent = await child('missing');
  const mixed = await child('ready', 'later');
  await Promise.all([queue.resolveWaitingJobs(), queue.resolveWaitingJobs()]);
  assert.equal(await status(absent), 'waiting');
  assert.equal(await status(mixed), 'waiting');
  await seed('later', 'completed');
  await queue.resolveWaitingJobs();
  assert.equal(await status(mixed), 'pending');
  assert.equal(await status(absent), 'waiting');
});

test('enqueue after the last completion event does not strand the child', async () => {
  await seed('finished-earlier', 'completed');
  const job = await child('finished-earlier');
  assert.equal(await status(job), 'pending');
  assert.equal(job.status, 'pending');
});

test('failed, cancelled and dead-lettered prerequisites cancel a late child', async () => {
  for (const state of ['failed', 'cancelled', 'dead_letter']) {
    await seed(state, state);
    const job = await child(state, 'missing');
    assert.equal(await status(job), 'cancelled');
    assert.equal(job.status, 'cancelled');
  }
});

test('active prerequisites block release and cancellation propagates', async () => {
  const parent = await child();
  const job = await child(parent.id);
  await queue.resolveWaitingJobs();
  assert.equal(await status(job), 'waiting');
  assert.equal(await queue.cancelJob(parent.id), true);
  assert.equal(await status(job), 'cancelled');
});

test('enqueue does not release unrelated waiting jobs', async () => {
  await seed('prior-complete', 'completed');
  const earlier = await child('arrives-later');
  await seed('arrives-later', 'completed');
  const events = [];
  queue.setPublishFn((topic, event, body) => events.push([topic, event, body.status]));
  try {
    await child('prior-complete');
    assert.deepEqual(events, [['job-queue', 'enqueued', 'pending']]);
    assert.equal(await status(earlier), 'waiting');
    await queue.resolveWaitingJobs();
    assert.equal(await status(earlier), 'pending');
  } finally {
    queue.setPublishFn(undefined);
  }
});

test('inserting a child preserves payload, options and scheduling', async () => {
  const scheduledAt = new Date('2027-01-03T12:00:00Z');
  const job = await queue.enqueue('task', { count: 3 }, {
    queue: 'low', priority: 'high', maxRetries: 7, retryDelayMs: 7300, scheduledAt,
    parentJobId: 'test-parent', dependsOn: ['missing'], metadata: { request: 3 },
  });
  assert.deepEqual(job.payload, { count: 3 });
  assert.equal(job.queue, 'low');
  assert.equal(job.priority, 30);
  assert.equal(job.maxRetries, 7);
  assert.equal(job.retryDelayMs, 7300);
  assert.deepEqual(job.scheduledAt, scheduledAt);
  assert.equal(job.parentJobId, 'test-parent');
  assert.deepEqual(job.dependsOn, ['missing']);
  assert.deepEqual(job.metadata, { request: 3 });
  assert.equal(job.status, 'waiting');
});
