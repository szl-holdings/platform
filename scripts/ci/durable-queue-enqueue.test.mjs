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
// pg-pool can resolve end() once clients leave its list, before their
// sockets finish closing. Wait for every fixture client before pg_ctl stop.
const disconnected = [];
pool.on('connect', client => {
  disconnected.push(new Promise(resolve => client.once('end', resolve)));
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
  await pool.query(readFileSync(new URL('../../lib/db/drizzle/0147_durable_job_lease_fence.sql', import.meta.url), 'utf8'));
  await pool.query(readFileSync(new URL('../../lib/db/drizzle/0148_job_outbox_publish_claim.sql', import.meta.url), 'utf8'));
});

after(async () => {
  try {
    await pool.end();
    await Promise.all(disconnected);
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

async function pollBatch(name, db = pool, concurrency = 2) {
  const worker = new DurableJobQueue();
  worker.pool = db;
  worker.configureQueue(name, { concurrency });
  const handled = [];
  worker.register('fixture', async job => { handled.push(job.id); });
  await worker.pollQueue(name);
  worker.isShuttingDown = true;
  await Promise.all(worker.activeJobs.values());
  return handled;
}

async function batchState(name, db = pool) {
  const result = await db.query(
    `SELECT j.job_id, j.status, r.status AS run_status, r.attempt_number,
            j.worker_id = r.worker_id AND j.started_at = r.started_at AS paired
       FROM durable_jobs j LEFT JOIN job_runs r USING (job_id)
      WHERE j.queue = $1 ORDER BY j.job_id`, [name]);
  return result.rows.map(row => Object.values(row));
}

test('one rejected attempt rolls back every claim in the batch before any handler runs', async () => {
  await pool.query(`INSERT INTO durable_jobs (job_id, type, queue, priority, retry_count)
    VALUES ('batch-a','fixture','atomic',1,0), ('batch-b','fixture','atomic',2,2)`);
  await pool.query(`ALTER TABLE job_runs ADD CONSTRAINT reject_second CHECK (job_id <> 'batch-b')`);
  const errors = [];
  const fault = { async query(...args) {
    try { return await pool.query(...args); } catch (error) {
      errors.push(error.constraint);
      throw error;
    }
  } };
  try {
    const calls = await pollBatch('atomic', fault);
    assert.deepEqual(errors, ['reject_second']);
    assert.deepEqual(await batchState('atomic'), [
      ['batch-a', 'pending', null, null, null],
      ['batch-b', 'pending', null, null, null],
    ]);
    assert.deepEqual(calls, []);
  } finally {
    await pool.query('ALTER TABLE job_runs DROP CONSTRAINT reject_second');
  }
  assert.deepEqual(await pollBatch('atomic'), ['batch-a', 'batch-b']);
  assert.deepEqual(await batchState('atomic'), [
    ['batch-a', 'completed', 'completed', 1, true],
    ['batch-b', 'completed', 'completed', 3, true],
  ]);
});

test('another connection skips the in-flight pair and can claim it after rollback', async () => {
  await pool.query(`INSERT INTO durable_jobs (job_id, type, queue, priority)
    VALUES ('race-a','fixture','race',1), ('race-b','fixture','race',2)`);
  const first = await pool.connect();
  let uncommitted, competing;
  try {
    await first.query('BEGIN');
    // Hold the first statement open in a transaction, then lose the connection's result.
    const held = { async query(...args) {
      await first.query(...args);
      uncommitted = await batchState('race', first);
      competing = await pollBatch('race', pool, 1);
      throw new Error('injected abort before commit');
    } };
    assert.deepEqual(await pollBatch('race', held, 1), []);
  } finally {
    await first.query('ROLLBACK');
    first.release();
  }
  assert.deepEqual(uncommitted, [
    ['race-a', 'running', 'running', 1, true],
    ['race-b', 'pending', null, null, null],
  ]);
  assert.deepEqual(competing, ['race-b']);
  assert.deepEqual(await pollBatch('race'), ['race-a']);
  assert.deepEqual(await batchState('race'), [
    ['race-a', 'completed', 'completed', 1, true],
    ['race-b', 'completed', 'completed', 1, true],
  ]);
});

test('lost acknowledgement leaves one committed pair and does not dispatch an unseen claim', async () => {
  await pool.query(`INSERT INTO durable_jobs (job_id, type, queue)
    VALUES ('uncertain','fixture','lost-response')`);
  const lost = { async query(...args) {
    await pool.query(...args);
    throw new Error('injected loss after auto-commit');
  } };
  assert.deepEqual(await pollBatch('lost-response', lost), []);
  assert.deepEqual(await pollBatch('lost-response'), []);
  // A subsequent recovery policy must reconcile this pair. A poll cannot infer completion.
  assert.deepEqual(await batchState('lost-response'), [
    ['uncertain', 'running', 'running', 1, true],
  ]);
});
