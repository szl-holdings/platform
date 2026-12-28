import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';
import { setImmediate as nextTurn, setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

const connectionString = process.env.QUEUE_TEST_DATABASE_URL;
assert.ok(connectionString, 'Set QUEUE_TEST_DATABASE_URL to a disposable PostgreSQL database');

const requireFromDb = createRequire(new URL('../../lib/db/package.json', import.meta.url));
const { Client } = requireFromDb('pg');
const migration = await readFile(
  new URL('../../lib/db/drizzle/0027_durable_job_queue.sql', import.meta.url),
  'utf8',
);

// Keep runtime SQL and handler execution intact while isolating process-wide logging and telemetry.
const modules = new Map([
  ['@szl-holdings/observability', 'export const serverTelemetry = { recordBusinessEvent() {} };'],
  ['./logger.js', 'export const logger = { debug() {}, info() {}, warn() {}, error() {} };'],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const source = modules.get(specifier);
    if (source) {
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    }
    assert.notEqual(specifier, '@szl-holdings/db', 'Queue must use the isolated test session');
    return nextResolve(specifier, context);
  },
});
const { DurableJobQueue } = await import('../../lib/forge-runtime/src/durable-job-queue.ts');

async function fixture(t) {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  t.after(async () => {
    try {
      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
  });
  const schema = 'queue_test_' + randomUUID().replaceAll('-', '');
  await client.query('BEGIN');
  await client.query('CREATE SCHEMA ' + schema);
  await client.query('SET LOCAL search_path TO ' + schema);
  await client.query(migration);
  await client.query(await readFile(new URL('../../lib/db/drizzle/0147_durable_job_lease_fence.sql', import.meta.url), 'utf8'));
  await client.query(await readFile(new URL('../../lib/db/drizzle/0148_job_outbox_publish_claim.sql', import.meta.url), 'utf8'));
  const queue = new DurableJobQueue();
  queue.pool = client;
  return { client, queue };
}

async function seed(client, id, status, dependencies = [], queue = 'children') {
  await client.query(
    'INSERT INTO durable_jobs (job_id, type, queue, status, depends_on) VALUES ($1,$2,$3,$4,$5)',
    [id, 'fixture', queue, status, JSON.stringify(dependencies)],
  );
}

async function statusOf(client, id) {
  const result = await client.query('SELECT status FROM durable_jobs WHERE job_id = $1', [id]);
  return result.rows[0].status;
}

async function pollOnce(queue, name) {
  await queue.pollQueue(name);
  // Drain the real handler and prevent its automatic next poll from leaking into the next assertion.
  queue.isShuttingDown = true;
  try {
    await Promise.all(queue.activeJobs.values());
    await nextTurn();
  } finally {
    queue.isShuttingDown = false;
  }
}

test('resolving waits requires every referenced job and gives terminal failures precedence', async (t) => {
  const { client, queue } = await fixture(t);
  await seed(client, 'done', 'completed');
  await seed(client, 'busy', 'running');
  const cases = [
    ['ready', ['done', 'done'], 'pending'],
    ['missing', ['absent'], 'waiting'],
    ['mixed', ['done', 'absent'], 'waiting'],
    ['active', ['busy', 'done'], 'waiting'],
  ];
  for (const failed of ['failed', 'dead_letter', 'cancelled']) {
    await seed(client, failed, failed);
    cases.push(['after-' + failed, ['absent', failed], 'cancelled']);
  }
  for (const [id, deps] of cases) await seed(client, id, 'waiting', deps);
  await queue.resolveWaitingJobs();
  for (const [id, , expected] of cases) assert.equal(await statusOf(client, id), expected, id);
});

test('a late parent must actually complete before the child handler runs', async (t) => {
  const { client, queue } = await fixture(t);
  const calls = [];
  queue.register('fixture', async (job) => { calls.push(job.id); });
  const child = await queue.enqueue('fixture', {}, {
    queue: 'children', dependsOn: ['late-parent'], scheduledAt: new Date(0),
  });
  await queue.resolveWaitingJobs();
  await pollOnce(queue, 'children');
  assert.deepEqual(calls, []);
  await seed(client, 'late-parent', 'pending', [], 'parents');
  await queue.resolveWaitingJobs();
  await pollOnce(queue, 'children');
  assert.deepEqual(calls, []);
  await pollOnce(queue, 'parents');
  await pollOnce(queue, 'children');
  assert.deepEqual(calls, ['late-parent', child.id]);
  assert.equal(await statusOf(client, child.id), 'completed');
});

test('ordinary polling advances an idle queue with already-completed parents', async (t) => {
  const { client, queue } = await fixture(t);
  const calls = [];
  queue.register('fixture', async (job) => { calls.push(job.id); });
  await seed(client, 'already-done', 'completed', [], 'parents');
  const child = await queue.enqueue('fixture', {}, {
    queue: 'children', dependsOn: ['already-done'], scheduledAt: new Date(0),
  });
  await pollOnce(queue, 'children');
  assert.deepEqual(calls, [child.id]);
  assert.equal(await statusOf(client, child.id), 'completed');
});

test('the running worker propagates cancellation to idle descendants on its heartbeat', async (t) => {
  const { client, queue } = await fixture(t);
  t.mock.timers.enable({ apis: ['setInterval'] });
  // No polling queues or active handlers. Only the worker's actual heartbeat timer fires.
  queue.queueConfigs.clear();
  await queue.start();
  try {
    await seed(client, 'root', 'pending', [], 'parents');
    await seed(client, 'child', 'waiting', ['root']);
    await seed(client, 'grandchild', 'waiting', ['child']);
    assert.equal(await queue.cancelJob('root'), true);
    t.mock.timers.tick(15_000);
    const deadline = Date.now() + 1500;
    while (await statusOf(client, 'grandchild') !== 'cancelled' && Date.now() < deadline) {
      await delay(10);
    }
    assert.equal(await statusOf(client, 'child'), 'cancelled');
    assert.equal(await statusOf(client, 'grandchild'), 'cancelled');
    assert.equal((await client.query('SELECT id FROM job_runs')).rowCount, 0);
  } finally {
    await queue.shutdown();
  }
});

test('legacy pending jobs cannot bypass a missing or failed dependency at claim time', async (t) => {
  const { client, queue } = await fixture(t);
  const calls = [];
  queue.register('fixture', async (job) => { calls.push(job.id); });
  await seed(client, 'failed-parent', 'dead_letter');
  await seed(client, 'legacy-missing', 'pending', ['missing-parent']);
  await seed(client, 'legacy-failed', 'pending', ['failed-parent']);
  await seed(client, 'independent', 'pending');
  await pollOnce(queue, 'children');
  assert.deepEqual(calls, ['independent']);
  const runs = await client.query('SELECT job_id FROM job_runs');
  assert.deepEqual(runs.rows, [{ job_id: 'independent' }]);
});

test('malformed JSON dependencies cannot run or stall unrelated valid jobs', async (t) => {
  const { client, queue } = await fixture(t);
  const calls = [];
  queue.register('fixture', async (job) => { calls.push(job.id); });
  await seed(client, '7', 'completed');
  await seed(client, '\t', 'completed');
  const malformed = [null, 'not-an-array', {}, [7], [null], [''], ['\t']];
  for (const [i, value] of malformed.entries()) {
    await seed(client, 'bad-wait-' + i, 'waiting', value);
    await seed(client, 'bad-pending-' + i, 'pending', value);
  }
  await seed(client, 'healthy', 'waiting', ['7']);
  await queue.resolveWaitingJobs();
  await pollOnce(queue, 'children');
  assert.deepEqual(calls, ['healthy']);
  assert.equal(await statusOf(client, 'healthy'), 'completed');
});

test('enqueue rejects malformed dependency input before persisting a job', async (t) => {
  const { client, queue } = await fixture(t);
  for (const dependsOn of [null, 'not-an-array', {}, Array(1), [7], [''], ['   '], ['\t']]) {
    await assert.rejects(() => queue.enqueue('fixture', {}, { dependsOn }));
  }
  const jobs = await client.query('SELECT count(*)::int AS count FROM durable_jobs');
  assert.equal(jobs.rows[0].count, 0);
});

test('dead-letter replay preserves dependency IDs and refuses an orphaned entry', async (t) => {
  const { client, queue } = await fixture(t);
  await seed(client, 'original', 'dead_letter', ['absent']);
  for (const id of ['original', 'orphan']) {
    await client.query(
      'INSERT INTO dead_letter_queue (original_job_id,type,queue,error) VALUES ($1,$2,$3,$4)',
      [id, 'fixture', 'children', 'fixture failure'],
    );
  }
  const replay = await queue.replayDeadLetterJob('original');
  assert.deepEqual(replay.dependsOn, ['absent']);
  await queue.resolveWaitingJobs();
  assert.equal(await statusOf(client, replay.id), 'waiting');
  await assert.rejects(() => queue.replayDeadLetterJob('orphan'));
  const orphan = await client.query(
    'SELECT resolved_at FROM dead_letter_queue WHERE original_job_id = $1', ['orphan'],
  );
  assert.equal(orphan.rows[0].resolved_at, null);
  const count = await client.query('SELECT count(*)::int AS count FROM durable_jobs');
  assert.equal(count.rows[0].count, 2);
});
