import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const origin = 'https://platform.test';
const workerPath = (app) => new URL('../../../artifacts/' + app + '/public/sw.js', import.meta.url);
// Counsel and Sentra register a URL but currently ship no public worker.
// Exercise either automatically if it is added. The other three must exist.
const apps = [
  'terra',
  'carlota-jo',
  'vessels',
  ...['counsel', 'sentra'].filter((name) => existsSync(workerPath(name))),
];

// Execute the deployed classic worker's fetch listener. No browser, network,
// credentials, persistent caches or third-party test packages are needed.
function worker(app) {
  const calls = { cache: [], network: [] };
  const responses = new Map();
  const listeners = new Map();
  const cache = {
    async match(request) {
      calls.cache.push('match');
      return responses.get(request.url)?.clone();
    },
    async put(request, response) {
      calls.cache.push('put');
      responses.set(request.url, response);
    },
  };
  const state = { online: false, headers: {} };
  const source = readFileSync(workerPath(app), 'utf8');
  runInNewContext(source, {
    URL,
    Response,
    self: {
      location: { origin },
      addEventListener(type, listener) {
        listeners.set(type, listener);
      },
    },
    caches: {
      async open() {
        calls.cache.push('open');
        return cache;
      },
    },
    async fetch(request, options) {
      calls.network.push(options?.cache ?? request.cache);
      if (!state.online) throw new TypeError('offline');
      const response = new Response('network', { headers: state.headers });
      Object.defineProperty(response, 'url', { value: state.redirectTo ?? request.url });
      return response;
    },
  });
  function dispatch(path, init) {
    const request = new Request(origin + path, init);
    let response;
    listeners.get('fetch')({
      request,
      respondWith(value) {
        assert.equal(response, undefined);
        response = value;
      },
    });
    return response;
  }
  function seed(path, directive = 'public') {
    responses.set(
      origin + path,
      new Response('previous', { headers: { 'Cache-Control': directive } }),
    );
  }
  return { calls, state, dispatch, seed };
}

for (const app of apps) {
  for (const [path, options] of [
    ['/api/billing/account?checkout_attempt_id=example'],
    ['/api/billing'],
    ['/api/auth/user'],
    ['/api/csrf-token?renew=1'],
    ['/' + app + '/api/billing/account'],
    ['/api/%62illing/account'],
    ['/api//AUTH/user'],
    ['/api/public/data', { cache: 'no-store' }],
    ['/api/public/data', { headers: { 'Cache-Control': 'private, No-Store' } }],
    ['/api/vessels/fleets', { headers: { Authorization: 'fixture' } }],
    ['/assets/private.json', { headers: { Authorization: 'fixture' } }],
    ['/assets/private.css', { cache: 'no-store' }],
  ]) {
    test(app + ' network only ' + path + ' ' + JSON.stringify(options ?? {}), async () => {
      const { calls, state, dispatch, seed } = worker(app);
      seed(path);
      await assert.rejects(dispatch(path, options), /offline/);
      state.online = true;
      assert.equal(await (await dispatch(path, options)).text(), 'network');
      assert.deepEqual(calls.network, ['no-store', 'no-store']);
      assert.deepEqual(calls.cache, []);
    });
  }

  for (const path of ['/api/public/data', '/assets/app.js']) {
    test(app + ' rejects old and new no-store entries at ' + path, async () => {
      const { calls, state, dispatch, seed } = worker(app);
      seed(path, 'private, no-store');
      assert.equal((await dispatch(path)).status, 503);
      state.online = true;
      state.headers = { 'Cache-Control': 'private, No-Store' };
      assert.equal(await (await dispatch(path)).text(), 'network');
      assert.ok(!calls.cache.includes('put'));
      state.online = false;
      assert.equal((await dispatch(path)).status, 503);
    });
  }

  test(app + ' excludes redirects to billing from cache writes', async () => {
    const { state, dispatch, calls } = worker(app);
    state.online = true;
    state.redirectTo = origin + '/api/billing/account';
    assert.equal(await (await dispatch('/api/public/data')).text(), 'network');
    assert.ok(!calls.cache.includes('put'));
  });

  test(app + ' leaves non-GET handling to the browser', () => {
    const { calls, dispatch } = worker(app);
    assert.equal(dispatch('/api/billing/read-session', { method: 'POST' }), undefined);
    assert.deepEqual(calls, { cache: [], network: [] });
  });

  for (const path of ['/assets/app.css', '/api/public/data', '/api/vessels/fleets']) {
    test(app + ' preserves offline support at ' + path, async () => {
      const { calls, state, dispatch } = worker(app);
      state.online = true;
      assert.equal(await (await dispatch(path)).text(), 'network');
      assert.ok(calls.cache.includes('put'));
      state.online = false;
      assert.equal(await (await dispatch(path)).text(), 'network');
      assert.ok(calls.cache.includes('match'));
    });
  }
}
