// Durable queue: expired-attempt closure, idempotent redrive, poll-lane
// reservation, and the transactional outbox publisher. Requires a disposable
// PostgreSQL database in QUEUE_TEST_DATABASE_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire, registerHooks } from 'node:module';
import { test } from 'node:test';

const connectionString = process.env.QUEUE_TEST_DATABASE_URL;
assert.ok(connectionString, 'Set QUEUE_TEST_DATABASE_URL to a disposable PostgreSQL database');

const requireFromDb = createRequire(new URL('../../lib/db/package.json', import.meta.url));
const { Client } = requireFromDb('pg');
const migration = await readFile(
  new URL('../../lib/db/drizzle/0027_durable_job_queue.sql', import.meta.url),
  'utf8',
);
const fence = await readFile(
  new URL('../../lib/db/drizzle/0147_durable_job_lease_fence.sql', import.meta.url),
  'utf8',
);
const publishClaim = await readFile(
  new URL('../../lib/db/drizzle/0148_job_outbox_publish_claim.sql', import.meta.url),
  'utf8',
);

const modules = new Map([
  ['@szl-holdings/observability', 'export const serverTelemetry = { recordBusinessEvent() {} };'],
  ['./logger.js', 'export const logger = { debug() {}, info() {}, warn() {}, error() {} };'],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const source = modules.get(specifier);
    if (source)
      return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    assert.notEqual(specifier, '@szl-holdings/db', 'Queue must use the isolated test session');
    return nextResolve(specifier, context);
  },
});
const { DurableJobQueue } = await import('../../lib/forge-runtime/src/durable-job-queue.ts');
const { publishJobOutbox } = await import('../../lib/forge-runtime/src/durable-job-queue.ts');

async function connect() {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  return client;
}

async function fixture(t) {
  const client = await connect();
  const schema = 'queue_outbox_' + randomUUID().replaceAll('-', '');
  await client.query('CREATE SCHEMA ' + schema);
  await client.query('SET search_path TO ' + schema);
  await client.query(migration);
  await client.query(fence);
  await client.query(publishClaim);
  const extra = [];
  t.after(async () => {
    for (const c of extra) await c.end();
    await client.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE');
    await client.end();
  });
  return {
    client,
    schema,
    async peer() {
      const c = await connect();
      await c.query('SET search_path TO ' + schema);
      extra.push(c);
      return c;
    },
  };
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

async function runOne(queue, queueName) {
  await queue.pollQueue(queueName);
  queue.isShuttingDown = true;
  await Promise.all(queue.activeJobs.values());
}

test('recovery closes the expired attempt and leaves a live attempt running', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query(`INSERT INTO durable_jobs (job_id, type, queue, status, worker_id, lease_epoch, lease_expires_at)
    VALUES
      ('live', 'fence', 'default', 'running', 'worker-live', 3, NOW() + INTERVAL '5 minutes'),
      ('expired', 'fence', 'default', 'running', 'worker-old', 2, NOW() - INTERVAL '1 second')`);
  await client.query(`INSERT INTO job_runs (job_id, attempt_number, worker_id, status, lease_epoch)
    VALUES ('live', 1, 'worker-live', 'running', 3), ('expired', 1, 'worker-old', 'running', 2)`);
  await queue.recoverStaleJobs();
  const runs = await client.query('SELECT job_id, status, error FROM job_runs ORDER BY job_id');
  const byId = Object.fromEntries(runs.rows.map((r) => [r.job_id, r]));
  assert.equal(byId.live.status, 'running');
  assert.equal(byId.expired.status, 'failed');
  assert.match(byId.expired.error, /lease expired/);
  const jobs = await client.query('SELECT job_id, status FROM durable_jobs ORDER BY job_id');
  assert.deepEqual(
    jobs.rows.map((r) => [r.job_id, r.status]),
    [
      ['expired', 'pending'],
      ['live', 'running'],
    ],
  );
});

test('redrive of one dead-letter row is idempotent and resolves it once', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query(`INSERT INTO durable_jobs (job_id, type, queue, status, payload, depends_on)
    VALUES ('orig', 'replay', 'default', 'dead_letter', '{"n":1}', '[]')`);
  await client.query(`INSERT INTO dead_letter_queue (original_job_id, type, queue, payload, error)
    VALUES ('orig', 'replay', 'default', '{"n":1}', 'boom')`);
  const first = await queue.replayDeadLetterJob('orig');
  const second = await queue.replayDeadLetterJob('orig');
  assert.equal(first.id, second.id);
  assert.match(first.id, /^redrive-\d+-orig$/);
  assert.equal(first.status, 'pending');
  const jobs = await client.query(
    "SELECT COUNT(*)::int AS n FROM durable_jobs WHERE job_id LIKE 'redrive-%'",
  );
  assert.equal(jobs.rows[0].n, 1);
  const dlq = await client.query(
    "SELECT resolved_at, resolution FROM dead_letter_queue WHERE original_job_id = 'orig'",
  );
  assert.ok(dlq.rows[0].resolved_at);
  assert.equal(dlq.rows[0].resolution, 'replayed as ' + first.id);
});

test('concurrent redrives converge on one replay job', async (t) => {
  const { client, schema, peer } = await fixture(t);
  const other = await peer();
  const a = attach(client, schema);
  const b = attach(other, schema);
  await client.query(`INSERT INTO durable_jobs (job_id, type, queue, status, depends_on)
    VALUES ('orig2', 'replay', 'default', 'dead_letter', '[]')`);
  await client.query(`INSERT INTO dead_letter_queue (original_job_id, type, queue, payload, error)
    VALUES ('orig2', 'replay', 'default', '{}', 'boom')`);
  const [ra, rb] = await Promise.all([
    a.replayDeadLetterJob('orig2'),
    b.replayDeadLetterJob('orig2'),
  ]);
  assert.equal(ra.id, rb.id);
  const jobs = await client.query(
    "SELECT COUNT(*)::int AS n FROM durable_jobs WHERE job_id LIKE 'redrive-%'",
  );
  assert.equal(jobs.rows[0].n, 1);
});

test('redrive keeps dependency admission: a waiting parent leaves the replay waiting', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query(`INSERT INTO durable_jobs (job_id, type, queue, status, depends_on) VALUES
    ('parent', 'replay', 'default', 'pending', '[]'),
    ('child', 'replay', 'default', 'dead_letter', '["parent"]')`);
  await client.query(`INSERT INTO dead_letter_queue (original_job_id, type, queue, payload, error)
    VALUES ('child', 'replay', 'default', '{}', 'boom')`);
  const replay = await queue.replayDeadLetterJob('child');
  assert.equal(replay.status, 'waiting');
});

test('overlapping polls of one queue do not exceed local capacity', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  queue.configureQueue('slow', { concurrency: 1, pollIntervalMs: 60_000 });
  for (let i = 0; i < 3; i++) {
    await client.query(
      "INSERT INTO durable_jobs (job_id, type, queue, status) VALUES ($1, 'slowjob', 'slow', 'pending')",
      ['s' + i],
    );
  }
  let started = 0;
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  queue.register('slowjob', async () => {
    started += 1;
    await held;
  });
  const inner = queue.pool.query;
  queue.pool.query = async (text, values) => {
    if (text.includes('claimed')) await new Promise((r) => setTimeout(r, 50));
    return inner(text, values);
  };
  await Promise.all([queue.pollQueue('slow'), queue.pollQueue('slow'), queue.pollQueue('slow')]);
  const running = await client.query(
    "SELECT COUNT(*)::int AS n FROM durable_jobs WHERE status = 'running'",
  );
  assert.equal(running.rows[0].n, 1);
  assert.equal(started, 1);
  release();
  queue.isShuttingDown = true;
  await Promise.all(queue.activeJobs.values());
});

test('outbox publisher delivers completion once and marks it published', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query(
    "INSERT INTO durable_jobs (job_id, type, queue, status) VALUES ('done', 'ok', 'default', 'pending')",
  );
  queue.register('ok', async () => ({ ok: true }));
  await runOne(queue, 'default');

  const delivered = [];
  queue.setOutboxSink(async (event) => {
    delivered.push(event);
  });
  const first = await queue.publishOutbox();
  assert.deepEqual(first, { claimed: 1, published: 1, failed: 0 });
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].jobId, 'done');
  assert.equal(delivered[0].eventType, 'completed');
  assert.equal(delivered[0].leaseEpoch, 1);
  const second = await queue.publishOutbox();
  assert.deepEqual(second, { claimed: 0, published: 0, failed: 0 });
  assert.equal(delivered.length, 1);
  const row = await client.query(
    "SELECT published_at, publish_claim, publish_attempts FROM job_outbox WHERE job_id = 'done'",
  );
  assert.ok(row.rows[0].published_at);
  assert.equal(row.rows[0].publish_claim, null);
  assert.equal(row.rows[0].publish_attempts, 1);
});

test('a failing sink leaves the event unpublished and the next pass retries it', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query(`INSERT INTO job_outbox (job_id, lease_epoch, event_type, payload)
    VALUES ('retry-me', 1, 'completed', '{}')`);
  let calls = 0;
  queue.setOutboxSink(() => {
    calls += 1;
    if (calls === 1) throw new Error('sink down');
  });
  const failed = await queue.publishOutbox();
  assert.deepEqual(failed, { claimed: 1, published: 0, failed: 1 });
  let row = await client.query(
    "SELECT published_at, publish_claim, publish_claimed_at FROM job_outbox WHERE job_id = 'retry-me'",
  );
  assert.equal(row.rows[0].published_at, null);
  assert.equal(row.rows[0].publish_claim, null);
  const retried = await queue.publishOutbox();
  assert.deepEqual(retried, { claimed: 1, published: 1, failed: 0 });
  row = await client.query(
    "SELECT published_at, publish_attempts FROM job_outbox WHERE job_id = 'retry-me'",
  );
  assert.ok(row.rows[0].published_at);
  assert.equal(row.rows[0].publish_attempts, 2);
});

test('without a sink nothing is claimed or marked published', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query(
    `INSERT INTO job_outbox (job_id, lease_epoch, event_type) VALUES ('held', 1, 'dead_letter')`,
  );
  assert.deepEqual(await queue.publishOutbox(), { claimed: 0, published: 0, failed: 0 });
  const row = await client.query(
    "SELECT published_at, publish_attempts FROM job_outbox WHERE job_id = 'held'",
  );
  assert.equal(row.rows[0].published_at, null);
  assert.equal(row.rows[0].publish_attempts, 0);
});

test('concurrent publishers claim disjoint batches', async (t) => {
  const { client, schema, peer } = await fixture(t);
  const other = await peer();
  for (let i = 0; i < 20; i++) {
    await client.query(
      'INSERT INTO job_outbox (job_id, lease_epoch, event_type) VALUES ($1, 1, $2)',
      ['j' + i, 'completed'],
    );
  }
  const seenA = [];
  const seenB = [];
  const slow = (seen) => async (event) => {
    seen.push(event.id);
    await new Promise((r) => setTimeout(r, 10));
  };
  const poolFor = (c) => ({ query: (text, values) => c.query(text, values) });
  const [a, b] = await Promise.all([
    publishJobOutbox(poolFor(client), slow(seenA), { batchSize: 20 }),
    publishJobOutbox(poolFor(other), slow(seenB), { batchSize: 20 }),
  ]);
  const all = [...seenA, ...seenB];
  assert.equal(new Set(all).size, all.length, 'an event was delivered by both publishers');
  assert.equal(a.published + b.published, all.length);
  const unpublished = await client.query(
    'SELECT COUNT(*)::int AS n FROM job_outbox WHERE published_at IS NULL',
  );
  if (unpublished.rows[0].n > 0) {
    await publishJobOutbox(poolFor(client), slow(seenA), { batchSize: 20 });
  }
  const left = await client.query(
    'SELECT COUNT(*)::int AS n FROM job_outbox WHERE published_at IS NULL',
  );
  assert.equal(left.rows[0].n, 0);
});

test('an abandoned claim is redelivered only after the claim timeout', async (t) => {
  const { client, schema } = await fixture(t);
  await client.query(`INSERT INTO job_outbox (job_id, lease_epoch, event_type, publish_claim, publish_claimed_at)
    VALUES ('abandoned', 1, 'completed', 'dead-publisher', NOW()),
           ('stale-claim', 1, 'completed', 'dead-publisher', NOW() - INTERVAL '5 minutes')`);
  const seen = [];
  const pool = { query: (text, values) => client.query(text, values) };
  const result = await publishJobOutbox(
    pool,
    (e) => {
      seen.push(e.jobId);
    },
    { claimTimeoutSeconds: 60 },
  );
  assert.equal(result.published, 1);
  assert.deepEqual(seen, ['stale-claim']);
});

test('dead-letter writes one outbox event in the terminal statement', async (t) => {
  const { client, schema } = await fixture(t);
  const queue = attach(client, schema);
  await client.query(
    "INSERT INTO durable_jobs (job_id, type, queue, status, max_retries) VALUES ('dead', 'bad', 'deadq', 'pending', 0)",
  );
  queue.register('bad', async () => {
    throw new Error('nope');
  });
  await runOne(queue, 'deadq');
  const job = await client.query("SELECT status FROM durable_jobs WHERE job_id = 'dead'");
  assert.equal(job.rows[0].status, 'dead_letter');
  const outbox = await client.query("SELECT event_type FROM job_outbox WHERE job_id = 'dead'");
  assert.deepEqual(
    outbox.rows.map((r) => r.event_type),
    ['dead_letter'],
  );
  const delivered = [];
  queue.setOutboxSink((e) => {
    delivered.push(e.eventType);
  });
  await queue.publishOutbox();
  assert.deepEqual(delivered, ['dead_letter']);
});
