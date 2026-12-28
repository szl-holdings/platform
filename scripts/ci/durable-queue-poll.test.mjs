import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const logger = 'data:text/javascript,' + encodeURIComponent('export const logger={info(){},debug(){},warn(){},error(){}}');
const telemetry = 'data:text/javascript,' + encodeURIComponent('export const serverTelemetry={recordBusinessEvent(){}}');
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === '@szl-holdings/observability') return {url: telemetry, shortCircuit:true};
  if (specifier === './logger.js') return {url: logger, shortCircuit:true};
  if (specifier === '@szl-holdings/db') throw new Error('Real DB access forbidden');
  return nextResolve(specifier, context);
}});
const { DurableJobQueue } = await import(pathToFileURL(resolve(process.argv[2] ?? 'lib/forge-runtime/src/durable-job-queue.ts')));
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return {promise,resolve}; };
const tick = () => new Promise(r=>setImmediate(r));

test('overlapping polls cannot claim two batches against one free slot', async () => {
  const q = new DurableJobQueue();
  q.configureQueue('synthetic', {concurrency:1});
  const release = deferred(), finish = deferred();
  const claimed = [];
  const invoked = [];
  q.register('fixture', async job => { invoked.push(job.id); await finish.promise; });
  q.pool = { async query(sql, values) {
    if (sql.includes('WITH claimed AS')) {
      const id = 'fixture-' + (claimed.length + 1);
      claimed.push({id, limit:values[1]});
      await release.promise;
      return {rows:[{job_id:id,type:'fixture',queue:'synthetic',payload:{},status:'running',scheduled_at:'2026-01-01',created_at:'2026-01-01'}],rowCount:1};
    }
    if (sql.includes('INSERT INTO job_runs')) return {rows:[{id:claimed.length}],rowCount:1};
    return {rows:[],rowCount:0};
  }};
  const p1 = q.pollQueue('synthetic');
  await tick();
  const p2 = q.pollQueue('synthetic');
  await tick();
  // Always release the deferred fixture, even when reproducing the baseline bug.
  release.resolve();
  await Promise.all([p1,p2]);
  const recorded = {claimed:[...claimed],invoked:[...invoked],active:q.activeJobs.size};
  q.isShuttingDown = true;
  finish.resolve();
  await Promise.allSettled(q.activeJobs.values());
  assert.deepEqual(recorded, {claimed:[{id:'fixture-1',limit:1}],invoked:['fixture-1'],active:1});
});
test('separate queues stay independent', async () => {
  const q = new DurableJobQueue();
  const release = deferred(), seen=[];
  q.pool = { async query(sql,values) {
    seen.push(values[0]); await release.promise; return {rows:[],rowCount:0};
  }};
  const a=q.pollQueue('a'), b=q.pollQueue('b');
  await tick();
  release.resolve();
  await Promise.all([a,b]);
  assert.deepEqual(seen.sort(),['a','b']);
});
test('failed database claim does not permanently lock a queue', async () => {
  const q=new DurableJobQueue(); let attempts=0;
  q.pool={async query() {
    if (++attempts===1) throw new Error('fixture DB unavailable');
    return {rows:[],rowCount:0};
  }};
  await q.pollQueue('synthetic'); await q.pollQueue('synthetic');
  assert.equal(attempts,2);
});
test('shutdown and full capacity do not query', async () => {
  const q=new DurableJobQueue(); let attempts=0;
  q.configureQueue('synthetic',{concurrency:1});
  q.pool={async query(){attempts++;return {rows:[],rowCount:0}}};
  q.queueConcurrency.set('synthetic',1);
  await q.pollQueue('synthetic');
  q.queueConcurrency.set('synthetic',0); q.isShuttingDown=true;
  await q.pollQueue('synthetic');
  assert.equal(attempts,0);
});
