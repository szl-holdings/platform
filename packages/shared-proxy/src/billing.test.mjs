import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { resolveSharedProxyConfig } from './index.ts';

test('an enabled read service requires a dedicated, valid port', () => {
  assert.equal(resolveSharedProxyConfig({}).billingReadPort, undefined);
  for (const port of ['', '1', '80', '8080', '9090', '6000', '21130', '5000', '9091x', '65536']) {
    assert.throws(() => resolveSharedProxyConfig({ SZL_BILLING_READ_PORT: port }));
  }
  assert.equal(resolveSharedProxyConfig({ SZL_BILLING_READ_PORT: '19362' }).billingReadPort, 19362);
});

test('billing stays on the read listener, preserves the caller host and never forwards a tenant key', {
  timeout: 15000,
}, async (t) => {
  const calls = [];
  const backend = createServer((req, res) => {
    calls.push({ url: req.url, headers: req.headers, method: req.method });
    res.writeHead(200, { 'cache-control': 'no-store' });
    res.end('{}');
  });
  backend.listen(0, '127.0.0.1');
  await once(backend, 'listening');
  t.after(() => {
    backend.closeAllConnections();
    backend.close();
  });
  const reserve = createServer();
  reserve.listen(0, '127.0.0.1');
  await once(reserve, 'listening');
  const port = reserve.address().port;
  await new Promise((resolve) => reserve.close(resolve));
  const config = {
    SHARED_PROXY_BIND_HOST: '127.0.0.1',
    SHARED_PROXY_PORT: String(port),
    SZL_BILLING_READ_PORT: String(backend.address().port),
  };
  const entry = new URL('./index.ts', import.meta.url).href;
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `import {sharedProxyPlugin} from ${JSON.stringify(entry)};
    await sharedProxyPlugin(${JSON.stringify(config)}).configureServer();
    process.send('ready');`,
    ],
    { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] },
  );
  t.after(() => {
    if (child.exitCode === null) child.kill();
  });
  await once(child, 'message');
  const origin = 'http://127.0.0.1:' + port;
  const post = {
    method: 'POST',
    headers: {
      origin,
      'x-szl-billing-read': '1',
      'x-tenant-id': 'untrusted',
      'x-forwarded-host': 'foreign.invalid',
      'x-api-key': 'untrusted',
    },
  };
  const first = await fetch(origin + '/api/billing/read-session', post);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get('cache-control'), 'no-store');
  assert.equal(calls[0].headers.host, '127.0.0.1:' + port);
  assert.equal(calls[0].headers.origin, origin);
  assert.equal(calls[0].headers['x-szl-billing-read'], '1');
  for (const key of ['x-tenant-id', 'x-forwarded-host', 'x-api-key'])
    assert.equal(calls[0].headers[key], undefined);
  const read = '/api/billing/account?checkout_attempt_id=attempt_1';
  assert.equal((await fetch(origin + read)).status, 200);
  assert.equal(calls[1].url, read);
  assert.equal((await fetch(origin + read, post)).status, 405);
  assert.equal((await fetch(origin + '/api/billing/read-session')).status, 405);
  for (const path of ['checkout', 'portal', 'account/', 'subscription-status', 'invoices']) {
    assert.equal((await fetch(origin + '/api/billing/' + path, post)).status, 404);
  }
  assert.equal(calls.length, 2);
  await new Promise((resolve) => backend.close(resolve));
  const down = await fetch(origin + read);
  assert.equal(down.status, 503);
  assert.equal(down.headers.get('cache-control'), 'no-store');
});
