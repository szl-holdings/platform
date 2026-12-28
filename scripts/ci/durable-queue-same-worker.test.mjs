import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

// Run the production poll/dispatch/cleanup code. The pool records the actual
// generation bound to each query. No live DB, timers or network are needed.
const stubs = new Map([
  ['@szl-holdings/observability', 'export const serverTelemetry = { recordBusinessEvent() {} };'],
  ['./logger.js', 'export const logger = { debug() {}, info() {}, warn() {}, error() {} };'],
]);
registerHooks({
  resolve(specifier, context, nextResolve) {
    const source = stubs.get(specifier);
    if (source) return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
    assert.notEqual(specifier, '@szl-holdings/db', 'No live pool in a handler isolation test');
    return nextResolve(specifier, context);
  },
});
const { DurableJobQueue } = await import('../../lib/forge-runtime/src/durable-job-queue.ts');

for (const outcome of ['completed', 'retry', 'dead_letter']) {
  test('old ' + outcome + ' handler cannot borrow a reclaimed lease on the same worker', async () => {
    const queue = new DurableJobQueue();
    queue.configureQueue('race', { concurrency: 2 });
    let epoch = 0;
    const calls = [];
    const attempts = [];
    queue.pool = {
      async query(sql, values) {
        if (sql.includes('WITH claimed AS')) {
          // Model two successful claims separated by expiry and recovery.
          epoch++;
          assert.ok(epoch <= 2);
          return { rows: [{
            job_id: 'same', type: 'fixture', queue: 'race', payload: {}, status: 'running',
            max_retries: outcome === 'dead_letter' ? 0 : 1, retry_count: 0,
            created_at: new Date(), scheduled_at: new Date(), run_id: 100 + epoch, lease_epoch: epoch,
          }], rowCount: 1 };
        }
        if (sql.includes('FROM unnest')) {
          calls.push(['timer', values[0], values[1]]);
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('lease_epoch = $')) {
          const bound = values[Number(sql.match(/lease_epoch = \$(\d+)/)[1]) - 1];
          const kind = sql.includes('WITH owned')
            ? sql.match(/SELECT job_id, lease_epoch, '([^']+)'/)[1] : 'heartbeat';
          calls.push([kind, bound]);
          return bound === epoch ? { rows: [{ job_id: 'same' }], rowCount: 1 } : { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      },
    };
    queue.register('fixture', async (_job, ctx) => {
      const hold = Promise.withResolvers();
      const original = attempts.length === 0;
      attempts.push({ ctx, release: hold.resolve });
      await hold.promise;
      if (original && outcome !== 'completed') throw new Error('stale failure');
    });
    await queue.pollQueue('race');
    const [old] = queue.activeJobs.values();
    await queue.pollQueue('race');
    queue.isShuttingDown = true; // suppress callback polling after resolution
    const tracked = queue.activeJobs.size;
    const all = [...queue.activeJobs.values()];
    attempts[0].release();
    await old;
    const survivors = queue.activeJobs.size;
    await queue.updateHeartbeats();
    await attempts[1].ctx.heartbeat();
    attempts[1].release();
    await Promise.all(all);
    assert.deepEqual(calls, [
      [outcome, 1], ['timer', ['same'], [2]], ['heartbeat', 2], ['completed', 2],
    ]);
    assert.equal(tracked, 2);
    assert.equal(survivors, 1);
    assert.equal(queue.activeJobs.size, 0);
    assert.equal(queue.leaseEpochs.size, 0);
    assert.equal(queue.queueConcurrency.get('race'), 0);
  });
}

for (const outcome of [0, null, 2, 'caught rejection', 'uncaught rejection']) {
  const bubble = outcome === 0 || outcome === 'uncaught rejection';
  test('unconfirmed explicit heartbeat stops the attempt (' + outcome + ')', async () => {
    const queue = new DurableJobQueue();
    const statements = [];
    const errors = [];
    let childEnqueued = false;
    queue.enqueue = async () => { childEnqueued = true; };
    let continued = false;
    queue.pool = {
      async query(sql) {
        if (sql.includes('WITH claimed AS')) return { rows: [claimedJob(1)], rowCount: 1 };
        statements.push(sql);
        if (typeof outcome === 'string') throw new Error('lost acknowledgement');
        return { rows: [], rowCount: outcome };
      },
    };
    queue.register('fixture', async (_job, ctx) => {
      try {
        await ctx.heartbeat();
        continued = true;
      } catch (err) {
        errors.push(err.message);
        await queue.updateHeartbeats();
        if (bubble) throw err;
        // A handler catching lease loss cannot restore ownership by trying again.
        try { await ctx.spawnChild('child', {}); } catch (lost) { errors.push(lost.message); }
        try { await ctx.heartbeat(); } catch (again) { errors.push(again.message); }
      }
    });
    await queue.pollQueue('race');
    queue.isShuttingDown = true;
    await Promise.all(queue.activeJobs.values());
    assert.equal(continued, false);
    assert.equal(childEnqueued, false);
    assert.deepEqual(errors, Array(bubble ? 1 : 3).fill('Durable job lease lost'));
    assert.equal(statements.length, 1, 'no completion, retry or outbox write after lease loss');
    assert.match(statements[0], /SET last_heartbeat_at/);
    assert.equal(queue.activeJobs.size, 0);
    assert.equal(queue.queueConcurrency.get('race'), 0);
  });
}

function claimedJob(runId) {
  return {
    job_id: 'job-' + runId, type: 'fixture', queue: 'race', payload: {}, status: 'running',
    max_retries: 0, retry_count: 0, created_at: new Date(), scheduled_at: new Date(),
    run_id: runId, lease_epoch: 1,
  };
}

test('shutdown during pool acquisition prevents submitting a claim', async () => {
  const queue = new DurableJobQueue();
  const acquired = Promise.withResolvers();
  queue.getPool = () => acquired.promise;
  const poll = queue.pollQueue('race');
  await queue.shutdown();
  let queries = 0;
  acquired.resolve({ query: async () => { queries++; return { rows: [], rowCount: 0 }; } });
  await poll;
  assert.equal(queries, 0);
  assert.equal(queue.pollingQueues.size, 0);
});

test('a claim returned after shutdown cannot dispatch or heartbeat new handlers', async () => {
  const queue = new DurableJobQueue();
  const requested = Promise.withResolvers();
  const result = Promise.withResolvers();
  const queries = [];
  queue.pool = {
    async query(sql) {
      queries.push(sql);
      if (sql.includes('WITH claimed AS')) {
        requested.resolve();
        return result.promise;
      }
      return { rows: [], rowCount: 0 };
    },
  };
  const calls = [];
  queue.register('fixture', async (job) => { calls.push(job.id); });
  const poll = queue.pollQueue('race');
  await requested.promise;
  await queue.shutdown();
  result.resolve({ rows: [claimedJob(10), claimedJob(11)], rowCount: 2 });
  await poll;
  await Promise.all(queue.activeJobs.values());
  assert.deepEqual(calls, []);
  assert.equal(queries.length, 1);
  assert.equal(queue.activeJobs.size, 0);
  assert.equal(queue.leaseEpochs.size, 0);
  assert.equal(queue.pollingQueues.size, 0);
});

test('shutdown inside the first handler stops dispatch of the rest of a claimed batch', async () => {
  const queue = new DurableJobQueue();
  queue.pool = {
    async query(sql) {
      if (sql.includes('WITH claimed AS')) return { rows: [claimedJob(1), claimedJob(2)], rowCount: 2 };
      return { rows: [], rowCount: 0 };
    },
  };
  const calls = [];
  queue.register('fixture', async (job) => {
    calls.push(job.id);
    if (calls.length === 1) await queue.shutdown();
  });
  await queue.pollQueue('race');
  await Promise.all(queue.activeJobs.values());
  assert.deepEqual(calls, ['job-1']);
  assert.equal(queue.queueConcurrency.get('race'), 0);
});

for (const stage of ['recoverStaleJobs', 'resolveWaitingJobs']) {
  test('shutdown during ' + stage + ' leaves no worker timers behind', async (t) => {
    t.mock.timers.enable({ apis: ['setInterval'] });
    const queue = new DurableJobQueue();
    const entered = Promise.withResolvers();
    const blocked = Promise.withResolvers();
    queue.recoverStaleJobs = queue.resolveWaitingJobs = async () => {};
    queue[stage] = async () => { entered.resolve(); await blocked.promise; };
    const starting = queue.start();
    await entered.promise;
    await queue.shutdown();
    blocked.resolve();
    await starting;
    assert.equal(queue.pollTimers.length, 0);
    assert.equal(queue.heartbeatTimer, null);
  });
}
