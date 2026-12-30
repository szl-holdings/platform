import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

const connectionString = process.env.QUEUE_TEST_DATABASE_URL;
assert.ok(connectionString, 'Set QUEUE_TEST_DATABASE_URL to a disposable PostgreSQL database');

const requireFromDb = createRequire(new URL('../../lib/db/package.json', import.meta.url));
const { Client } = requireFromDb('pg');
const migration = await readFile(new URL('../../lib/db/drizzle/0027_durable_job_queue.sql', import.meta.url), 'utf8');
const fence = await readFile(new URL('../../lib/db/drizzle/0147_durable_job_lease_fence.sql', import.meta.url), 'utf8');
const publishClaim = await readFile(new URL('../../lib/db/drizzle/0148_job_outbox_publish_claim.sql', import.meta.url), 'utf8');

const modules = new Map([
  ['@szl-holdings/observability', 'export const serverTelemetry = { recordBusinessEvent() {} };'],
  ['./logger.js', 'export const logger = { debug() {}, info() {}, warn() {}, error() {} };'],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const source = modules.get(specifier);
    if (source) return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    assert.notEqual(specifier, '@szl-holdings/db', 'Queue must use the isolated test session');
    return nextResolve(specifier, context);
  },
});
const { DurableJobQueue } = await import('../../lib/forge-runtime/src/durable-job-queue.ts');

async function fixture(t) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  const schema = 'queue_fence_' + randomUUID().replaceAll('-', '');
  await client.query('CREATE SCHEMA ' + schema);
  await client.query('SET search_path TO ' + schema);
  await client.query(migration);
  await client.query(fence);
  await client.query(publishClaim);
  t.after(async () => {
    await client.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await client.end();
  });
  return { client, schema };
}

function attach(client, schema) {
  const queue = new DurableJobQueue();
  queue.pool = {
    query: async (text, values) => {
      await client.query('SET search_path TO ' + schema);
      return client.query(text, values);
    },
  };
  return queue;
}

test('claim assigns a fenced lease generation and expiry', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query("INSERT INTO durable_jobs (job_id, type, queue, status) VALUES ('job-claim', 'fence', 'default', 'pending')");
  let seen;
  queue.register('fence', async () => {
    const row = await client.query("SELECT status, worker_id, lease_epoch, lease_expires_at FROM durable_jobs WHERE job_id = 'job-claim'");
    seen = row.rows[0];
  });
  await queue.pollQueue('default');
  queue.isShuttingDown = true;
  await Promise.all(queue.activeJobs.values());
  assert.equal(seen.status, 'running');
  assert.equal(Number(seen.lease_epoch), 1);
  assert.ok(seen.lease_expires_at);
  assert.equal(seen.worker_id, queue.workerId);
  const done = await client.query("SELECT status FROM durable_jobs WHERE job_id = 'job-claim'");
  assert.equal(done.rows[0].status, 'completed');
  const outbox = await client.query("SELECT event_type, lease_epoch FROM job_outbox WHERE job_id = 'job-claim'");
  assert.equal(outbox.rows.length, 1);
  assert.equal(outbox.rows[0].event_type, 'completed');
  assert.equal(Number(outbox.rows[0].lease_epoch), 1);
});

test('startup recovery requeues only expired leases', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query(`INSERT INTO durable_jobs (job_id, type, queue, status, worker_id, lease_epoch, lease_expires_at)
    VALUES
      ('live', 'fence', 'default', 'running', 'worker-live', 3, NOW() + INTERVAL '5 minutes'),
      ('expired', 'fence', 'default', 'running', 'worker-old', 2, NOW() - INTERVAL '1 second'),
      ('legacy', 'fence', 'default', 'running', 'worker-legacy', 0, NULL)`);
  await queue.recoverStaleJobs();
  const rows = await client.query('SELECT job_id, status, worker_id, lease_epoch FROM durable_jobs ORDER BY job_id');
  const byId = Object.fromEntries(rows.rows.map((row) => [row.job_id, row]));
  assert.equal(byId.live.status, 'running');
  assert.equal(byId.live.worker_id, 'worker-live');
  assert.equal(Number(byId.live.lease_epoch), 3);
  assert.equal(byId.expired.status, 'pending');
  assert.equal(byId.expired.worker_id, null);
  assert.equal(byId.legacy.status, 'pending');
});

test('stale worker heartbeat and completion are rejected after a newer lease', async (t) => {
  const { client, schema } = await fixture(t);
  const workerA = attach(client, schema);
  const workerB = attach(client, schema);
  await client.query("INSERT INTO durable_jobs (job_id, type, queue, status) VALUES ('job-race', 'fence', 'race', 'pending')");

  let releaseA;
  const held = new Promise((resolve) => { releaseA = resolve; });
  let aHeartbeat;
  let aStarted;
  const started = new Promise((resolve) => { aStarted = resolve; });
  workerA.register('fence', async (_job, ctx) => {
    aHeartbeat = ctx.heartbeat;
    aStarted();
    await held;
  });
  workerB.register('fence', async () => {});

  const runA = workerA.pollQueue('race');
  await started;
  const claimedA = await client.query("SELECT lease_epoch, worker_id FROM durable_jobs WHERE job_id = 'job-race'");
  assert.equal(Number(claimedA.rows[0].lease_epoch), 1);
  const epochA = workerA.leaseEpochs.get('job-race');
  assert.equal(epochA, 1);

  await client.query("UPDATE durable_jobs SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE job_id = 'job-race'");
  await workerB.recoverStaleJobs();
  await workerB.pollQueue('race');
  await Promise.all(workerB.activeJobs.values());

  const afterB = await client.query("SELECT status, worker_id, lease_epoch FROM durable_jobs WHERE job_id = 'job-race'");
  assert.equal(afterB.rows[0].status, 'completed');
  assert.equal(Number(afterB.rows[0].lease_epoch), 2);
  assert.equal(afterB.rows[0].worker_id, workerB.workerId);

  await assert.rejects(aHeartbeat(), /Durable job lease lost/);
  const afterHeartbeat = await client.query("SELECT status, worker_id, lease_epoch FROM durable_jobs WHERE job_id = 'job-race'");
  assert.equal(afterHeartbeat.rows[0].status, 'completed');
  assert.equal(afterHeartbeat.rows[0].worker_id, workerB.workerId);
  assert.equal(Number(afterHeartbeat.rows[0].lease_epoch), 2);

  releaseA();
  await runA;
  await Promise.all(workerA.activeJobs.values());
  await delay(20);

  const final = await client.query("SELECT status, worker_id, lease_epoch FROM durable_jobs WHERE job_id = 'job-race'");
  assert.equal(final.rows[0].status, 'completed');
  assert.equal(final.rows[0].worker_id, workerB.workerId);
  assert.equal(Number(final.rows[0].lease_epoch), 2);
  const outbox = await client.query("SELECT lease_epoch, event_type FROM job_outbox WHERE job_id = 'job-race' ORDER BY lease_epoch");
  assert.deepEqual(outbox.rows.map((row) => [Number(row.lease_epoch), row.event_type]), [[2, 'completed']]);
});

test('stale failure and dead-letter cannot overwrite a newer lease', async (t) => {
  const { client, schema } = await fixture(t);
  const workerA = attach(client, schema);
  await client.query("INSERT INTO durable_jobs (job_id, type, queue, status, max_retries) VALUES ('job-fail', 'fence', 'failq', 'pending', 0)");

  let releaseA;
  const held = new Promise((resolve) => { releaseA = resolve; });
  let aStarted;
  const started = new Promise((resolve) => { aStarted = resolve; });
  workerA.register('fence', async () => {
    aStarted();
    await held;
    throw new Error('late failure');
  });

  const runA = workerA.pollQueue('failq');
  await started;
  await client.query(`UPDATE durable_jobs
    SET worker_id = 'worker-b', lease_epoch = 2, lease_expires_at = NOW() + INTERVAL '5 minutes', status = 'running'
    WHERE job_id = 'job-fail'`);
  releaseA();
  await runA;
  await Promise.all(workerA.activeJobs.values());

  const row = await client.query("SELECT status, worker_id, lease_epoch FROM durable_jobs WHERE job_id = 'job-fail'");
  assert.equal(row.rows[0].status, 'running');
  assert.equal(row.rows[0].worker_id, 'worker-b');
  assert.equal(Number(row.rows[0].lease_epoch), 2);
  const dlq = await client.query("SELECT COUNT(*)::int AS n FROM dead_letter_queue WHERE original_job_id = 'job-fail'");
  assert.equal(dlq.rows[0].n, 0);
  const outbox = await client.query("SELECT COUNT(*)::int AS n FROM job_outbox WHERE job_id = 'job-fail'");
  assert.equal(outbox.rows[0].n, 0);
});

test('reclaim on the same worker leaves the newer run and outbox intact', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  queue.configureQueue('same', { concurrency: 2 });
  await client.query("INSERT INTO durable_jobs (job_id, type, queue) VALUES ('reclaim', 'fence', 'same')");
  const attempts = [];
  queue.register('fence', async (_job, ctx) => {
    const hold = Promise.withResolvers();
    attempts.push({ release: hold.resolve, ctx });
    await hold.promise;
  });
  await queue.pollQueue('same');
  const [old] = queue.activeJobs.values();
  await client.query("UPDATE durable_jobs SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE job_id = 'reclaim'");
  await queue.recoverStaleJobs();
  await queue.pollQueue('same');
  queue.isShuttingDown = true;
  const all = [...queue.activeJobs.values()];
  try {
    assert.equal(attempts.length, 2);
    // A stale heartbeat must leave the replacement's timestamp untouched.
    await client.query("UPDATE durable_jobs SET last_heartbeat_at = NULL WHERE job_id = 'reclaim'");
    await assert.rejects(attempts[0].ctx.heartbeat(), /Durable job lease lost/);
    const after = await client.query("SELECT last_heartbeat_at FROM durable_jobs WHERE job_id = 'reclaim'");
    assert.equal(after.rows[0].last_heartbeat_at, null);
    attempts[0].release();
    await old;
    assert.equal(queue.activeJobs.size, 1);
    await queue.updateHeartbeats();
    const renewed = await client.query("SELECT status, last_heartbeat_at, lease_epoch FROM durable_jobs WHERE job_id = 'reclaim'");
    assert.equal(renewed.rows[0].status, 'running');
    assert.equal(renewed.rows[0].lease_epoch, 2);
    assert.ok(renewed.rows[0].last_heartbeat_at);
    assert.equal((await client.query("SELECT * FROM job_outbox WHERE job_id = 'reclaim'")).rowCount, 0);
  } finally {
    for (const attempt of attempts) attempt.release();
    await Promise.all(all);
  }
  const runs = await client.query("SELECT id, status, lease_epoch FROM job_runs WHERE job_id = 'reclaim' ORDER BY lease_epoch");
  assert.deepEqual(runs.rows.map(r => [r.status, r.lease_epoch]), [['failed', 1], ['completed', 2]]);
  const events = await client.query("SELECT lease_epoch, event_type, payload FROM job_outbox WHERE job_id = 'reclaim'");
  assert.deepEqual(events.rows, [{ lease_epoch: 2, event_type: 'completed', payload: { run_id: runs.rows[1].id } }]);
});

test('only the current attempt can spawn a child before the next heartbeat', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  queue.configureQueue('parents', { concurrency: 2 });
  const attempts = [];
  const published = [];
  queue.setPublishFn((_channel, event, data) => {
    if (event === 'enqueued') published.push(data.id);
  });
  queue.register('parent', async (_job, ctx) => {
    const hold = Promise.withResolvers();
    attempts.push({ ctx, release: hold.resolve });
    await hold.promise;
  });
  await client.query("INSERT INTO durable_jobs (job_id, type, queue) VALUES ('p', 'parent', 'parents')");
  await queue.pollQueue('parents');
  try {
    await client.query("UPDATE durable_jobs SET lease_expires_at = NOW() - INTERVAL '1 second' WHERE job_id = 'p'");
    await queue.recoverStaleJobs();
    await queue.pollQueue('parents');
    assert.equal(attempts.length, 2);
    await assert.rejects(attempts[0].ctx.spawnChild('stale', {}), /Durable job lease lost/);
    await assert.rejects(attempts[0].ctx.heartbeat(), /Durable job lease lost/);
    assert.equal(queue.leaseEpochs.get('p'), 2);
    const child = await attempts[1].ctx.spawnChild('valid', { n: 1 }, {
      parentJobId: 'unrelated', dependsOn: ['p'], queue: 'children',
    });
    assert.equal(child.parentJobId, 'p');
    assert.equal(child.status, 'waiting');
    assert.deepEqual(published, [child.id]);
    const rows = await client.query("SELECT job_id, parent_job_id FROM durable_jobs WHERE job_id <> 'p'");
    assert.deepEqual(rows.rows, [{ job_id: child.id, parent_job_id: 'p' }]);
  } finally {
    queue.isShuttingDown = true;
    for (const attempt of attempts) attempt.release();
    await Promise.all(queue.activeJobs.values());
  }
  // A retained context cannot submit after completion either.
  await assert.rejects(attempts[1].ctx.spawnChild('late', {}), /Durable job lease lost/);
  assert.equal(published.length, 1);
});

test('child admission uses wall time even when transaction time predates expiry', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  const hold = Promise.withResolvers();
  let attempt;
  queue.register('parent', async (_job, ctx) => {
    attempt = ctx;
    await hold.promise;
  });
  await client.query("INSERT INTO durable_jobs (job_id, type, queue) VALUES ('p', 'parent', 'parents')");
  await queue.pollQueue('parents');
  queue.isShuttingDown = true;
  try {
    await client.query('BEGIN');
    await client.query("UPDATE durable_jobs SET lease_expires_at = NOW() + INTERVAL '1 millisecond' WHERE job_id = 'p'");
    await client.query('SELECT pg_sleep(0.02)');
    await assert.rejects(attempt.spawnChild('expired', {}), /Durable job lease lost/);
    assert.equal(queue.leaseEpochs.has('p'), false);
    assert.equal((await client.query("SELECT 1 FROM durable_jobs WHERE parent_job_id = 'p'")).rowCount, 0);
  } finally {
    await client.query('ROLLBACK');
    hold.resolve();
    await Promise.all(queue.activeJobs.values());
  }
});

for (const operation of ['heartbeat', 'timer', 'completed', 'retry', 'dead_letter']) {
  test(operation + ' cannot use a lease that expires while waiting for the job lock', async (t) => {
    const { client, schema } = await fixture(t);
    const queue = attach(client, schema);
    const hold = Promise.withResolvers();
    let context;
    queue.register('wait', async (_job, ctx) => {
      context = ctx;
      await hold.promise;
      if (operation === 'retry' || operation === 'dead_letter') throw new Error('fixture failure');
    });
    await client.query("INSERT INTO durable_jobs (job_id, type, max_retries) VALUES ('lease', 'wait', $1)",
      [operation === 'dead_letter' ? 0 : 1]);
    await queue.pollQueue('default');
    queue.isShuttingDown = true;
    const [execution] = queue.activeJobs.values();
    assert.ok(context);
    // A caught SQL failure must not masquerade as a zero-row rejection.
    const query = queue.pool.query;
    const counts = [];
    queue.pool.query = async (sql, params) => {
      const result = await query(sql, params);
      counts.push(result.rowCount);
      return result;
    };
    const blocker = new Client({ connectionString, connectionTimeoutMillis: 5000 });
    let renewal;
    try {
      await blocker.connect();
      await blocker.query('SET search_path TO ' + schema);
      const { rows: [{ pid }] } = await client.query('SELECT pg_backend_pid() AS pid');
      await client.query(`UPDATE durable_jobs SET last_heartbeat_at = NULL,
        lease_expires_at = clock_timestamp() + INTERVAL '1 second'`);
      await blocker.query('BEGIN');
      await blocker.query('SELECT job_id FROM durable_jobs FOR UPDATE');
      if (operation === 'heartbeat') renewal = assert.rejects(context.heartbeat(), /Durable job lease lost/);
      else if (operation === 'timer') renewal = queue.updateHeartbeats();
      else hold.resolve();

      // Observe a real wait while the lease is live. No competing row update
      // should force PostgreSQL to re-evaluate an early predicate for us.
      for (;;) {
        const { rows: [row] } = await blocker.query(`SELECT
          pg_backend_pid() = ANY(pg_blocking_pids($1)) AS waiting,
          lease_expires_at > clock_timestamp() AS live FROM durable_jobs`, [pid]);
        assert.ok(row.live, 'worker must block before expiry');
        if (row.waiting) break;
        await delay(5);
      }
      await blocker.query("SELECT pg_sleep_until(lease_expires_at + INTERVAL '10 milliseconds') FROM durable_jobs");
    } finally {
      await blocker.end(); // release the lock even when an assertion fails
      try {
        await renewal;
      } finally {
        hold.resolve();
        await execution;
      }
    }
    assert.equal(counts[0], 0);
    const { rows } = await client.query(`SELECT job.status, run.status AS run_status,
      job.last_heartbeat_at, job.lease_expires_at <= clock_timestamp() AS expired,
      (SELECT count(*)::int FROM job_outbox) AS events,
      (SELECT count(*)::int FROM dead_letter_queue) AS letters
      FROM durable_jobs job JOIN job_runs run USING (job_id)`);
    assert.deepEqual(rows, [{ status: 'running', run_status: 'running', last_heartbeat_at: null,
      expired: true, events: 0, letters: 0 }]);
  });
}
