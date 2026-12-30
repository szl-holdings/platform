import test from 'node:test';
import assert from 'node:assert/strict';
import { bindBillingSession, billingReadRequest } from './billing-readback.ts';
import { exchangeBillingSession } from './platform-billing-session.ts';

const csrf = () => 'f'.repeat(64);
const ticket = () => ({
  accountId: 'acct_qa', token: `szl_sess_${'q'.repeat(48)}`,
  expiresAt: Math.floor(Date.now() / 1000) + 120,
});
const response = (value = ticket()) => Response.json(value, {
  headers: { 'cache-control': 'private, no-store' },
});
const exchange = request => exchangeBillingSession(new AbortController().signal, csrf, request);

test('the server alone selects the account and the ticket goes only to the same-origin read', async () => {
  const controller = new AbortController();
  const calls = [];
  const value = ticket();
  const result = await exchangeBillingSession(controller.signal, csrf, async (...args) => {
    calls.push(args);
    return response(value);
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/billing/read-session');
  assert.deepEqual(calls[0][1], {
    method: 'POST', mode: 'same-origin', credentials: 'same-origin',
    redirect: 'error', cache: 'no-store', referrer: '', referrerPolicy: 'strict-origin', signal: controller.signal,
    headers: { accept: 'application/json', 'x-szl-billing-read': '1', 'x-csrf-token': csrf() },
  });
  assert.equal(result.state, 'ready');
  assert.equal(result.expiresAtMs, value.expiresAt * 1000);
  assert.ok(!JSON.stringify(result).includes(value.token));
  const bound = bindBillingSession(value.accountId, result.session, new WeakSet());
  assert.ok(bound);
  const read = billingReadRequest(bound, null, new AbortController().signal);
  assert.equal(read.url, '/api/billing/account');
  assert.equal(read.init.credentials, 'same-origin');
  assert.equal(read.init.headers.authorization, `Bearer ${value.token}`);
  assert.equal(read.init.headers['x-szl-expected-account'], 'acct_qa');
  assert.equal(read.init.redirect, 'error');
  assert.equal(read.init.cache, 'no-store');
  controller.abort();
  assert.equal(bound.getToken(), null);
  assert.equal(billingReadRequest(bound, null, new AbortController().signal), null);
});

test('tickets stop working at the expiry boundary even if the UI timer was suspended', async t => {
  const value = ticket();
  const result = await exchange(async () => response(value));
  assert.equal(result.state, 'ready');
  t.mock.method(Date, 'now', () => value.expiresAt * 1000);
  assert.equal(result.session.getToken(), null);
});

test('bootstrap a missing CSRF cookie once and read back the cookie, never a body token', async () => {
  let cookie = null;
  const calls = [];
  const result = await exchangeBillingSession(new AbortController().signal, () => cookie, async (url, init) => {
    calls.push([url, init]);
    if (url === '/api/csrf-token') {
      cookie = csrf();
      return Response.json({csrfToken: 'forged'});
    }
    return response();
  });
  assert.equal(result.state, 'ready');
  assert.equal(calls.length, 2);
  assert.equal(calls[0][1].method, 'GET');
  assert.equal(calls[0][1].credentials, 'same-origin');
  assert.equal(calls[1][1].headers['x-csrf-token'], csrf());
});

test('missing, malformed or unreadable CSRF blocks POST', async () => {
  for (const read of [() => null, () => 'a'.repeat(63), () => 'x'.repeat(64),
    () => { throw new Error('cookie unavailable'); }]) {
    const calls = [];
    const result = await exchangeBillingSession(new AbortController().signal, read, async url => {
      calls.push(url);
      return Response.json({csrfToken: csrf()});
    });
    assert.equal(result.state, 'failed');
    assert.ok(calls.every(url => url === '/api/csrf-token'));
  }
});

test('revocation before, during bootstrap or during parse cannot reestablish a session', async () => {
  for (const stage of ['before', 'bootstrap', 'parse']) {
    const controller = new AbortController();
    if (stage === 'before') controller.abort();
    const calls = [];
    const result = await exchangeBillingSession(controller.signal, stage === 'bootstrap' ? () => null : csrf,
      async url => {
        calls.push(url);
        if (stage === 'bootstrap') controller.abort();
        const res = response();
        res.json = async () => { controller.abort(); return ticket(); };
        return res;
      });
    assert.equal(result.state, 'failed');
    assert.deepEqual(calls, stage === 'before' ? [] : [
      stage === 'bootstrap' ? '/api/csrf-token' : '/api/billing/read-session',
    ]);
  }
});

test('refuse malformed, extra, expired or implausibly long-lived fields', async () => {
  const now = Math.floor(Date.now() / 1000);
  for (const body of [null, [], {}, 'invalid', { ...ticket(), customer: 'untrusted' },
    ...['', 'a/b', 'a'.repeat(257), 1].map(accountId => ({ ...ticket(), accountId })),
    ...['', 'platform_session', 'szl_sess_short', null].map(token => ({ ...ticket(), token })),
    ...[now, now - 1, now + 301, now + 0.5, String(now + 120), null]
      .map(expiresAt => ({ ...ticket(), expiresAt }))]) {
    assert.equal((await exchange(async () => response(body))).state, 'failed');
  }
});

test('reject cacheable, redirected, malformed and non-JSON success responses', async () => {
  const redirected = response();
  Object.defineProperty(redirected, 'redirected', { value: true });
  for (const res of [Response.json(ticket()), redirected,
    Response.json(ticket(), {headers: {'cache-control': 'no-storex'}}),
    new Response(JSON.stringify(ticket()), {headers: {'cache-control':'no-store'}}),
    new Response('{', {headers: {'cache-control':'no-store','content-type':'application/json'}})]) {
    assert.equal((await exchange(async () => res)).state, 'failed');
  }
});

test('propagate only failure status without credentials or response body', async () => {
  for (const status of [401, 403, 404, 429, 503]) {
    const result = await exchange(async () => new Response('private upstream details', {status}));
    assert.deepEqual(result, {state:'failed', status});
  }
  const result = await exchange(async () => { throw new Error('private upstream details'); });
  assert.deepEqual(result, {state:'failed', status:undefined});
});

test('provider binding preserves ticket isolation across logout and account changes', async () => {
  const issued = await exchange(async () => response());
  const revoked = new WeakSet();
  assert.equal(bindBillingSession('acct_b', issued.session, revoked), undefined);
  const bound = bindBillingSession('acct_qa', issued.session, revoked);
  assert.equal(bound.transport, 'platform');
  revoked.add(issued.session);
  assert.equal(bound.getToken(), null);
  assert.equal(bindBillingSession('acct_qa', issued.session, revoked), undefined);
  const direct = bindBillingSession('acct_qa', { ...issued.session, transport: undefined }, revoked);
  assert.equal(billingReadRequest(direct, null, new AbortController().signal).init.credentials, 'omit');
});

test('only integer seconds from 1 to 60 are used for session retry', async () => {
  for (const [input, expected] of [['1', 1], ['30', 30], ['60', 60], ['0'], ['61'], ['01'],
    ['+3'], ['1.5'], ['1e1'], ['0x20'], ['2, 3'], ['Tue, 01 Jan 2030 00:00:00 GMT']]) {
    const result = await exchange(async () => new Response('ignore', {
      status: 429, headers: { 'retry-after': input },
    }));
    assert.equal(result.state, 'failed');
    assert.equal(result.retryAfter, expected);
    assert.equal(result.status, 429);
  }
  assert.deepEqual(await exchange(async () => new Response('ignore', {
    status: 503, headers: { 'retry-after': '20' },
  })), { state: 'failed', status: 503 });
});

test('CSRF bootstrap returns only a bounded 429 delay and never starts a POST on failure', async () => {
  for (const [status, delay, expected] of [[429, '2', 2], [429, '60', 60], [429, '61'], [429, '1, 2'],
    [429, '0'], [429, '02'], [429, '2.0'], [429, '+2'], [429, 'Sun, 06 Nov 1994 08:49:37 GMT'],
    [503, '2']]) {
    const calls = [];
    const result = await exchangeBillingSession(new AbortController().signal, () => null, async (url, init) => {
      calls.push([url, init.method]);
      return new Response('private upstream detail', { status, headers: { 'retry-after': delay } });
    });
    assert.deepEqual(calls, [['/api/csrf-token', 'GET']]);
    assert.deepEqual(result, expected === undefined
      ? { state: 'failed', status }
      : { state: 'failed', status, retryAfter: expected });
  }
});
