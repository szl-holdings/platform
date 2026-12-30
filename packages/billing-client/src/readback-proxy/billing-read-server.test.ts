import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { billingConfigFromEnv, createBillingReadHandler } from './billing-read-server.ts';

const platform = 'https://app.example.test';
const auth = 'https://auth.example.test';
const billing = 'https://billing.example.test';
const session = '/api/billing/read-session';
const account = '/api/billing/account';
const sid = randomBytes(32).toString('hex');
const csrf = randomBytes(32).toString('hex');
const workerToken = `szl_sess_${randomBytes(32).toString('base64url')}`;
const identityAssertionKey = randomBytes(32).toString('hex');
const readTicketKey = randomBytes(32).toString('hex');
const binding = { userId: '42', accountId: 'acct_test', email: 'member@example.test' };
const user = { id: 42, email: binding.email, displayName: 'Synthetic', roles: [] };
const post = {
  host: 'app.example.test',
  origin: platform,
  'sec-fetch-site': 'same-origin',
  cookie: `__Host-sid=${sid}; csrf_token=${csrf}; ignore=extra`,
  'x-szl-billing-read': '1',
  'x-csrf-token': csrf,
};
const get = (token) => ({
  host: post.host,
  cookie: post.cookie,
  authorization: `Bearer ${token}`,
  'x-szl-expected-account': binding.accountId,
});
const seconds = () => Math.floor(Date.now() / 1000);
function fixture(overrides = {}) {
  const calls = [];
  const state = {
    login: () => Response.json({ user }),
    exchange: () =>
      Response.json({ token: workerToken, expires_at: seconds() + 3600 }, { status: 201 }),
    snapshot: () =>
      Response.json({
        schema_version: 'billing-account-readback/v1',
        as_of: seconds(),
        account: { id: 'acct_test', state: 'reported' },
        subscription: { state: 'empty', current: null, all: [] },
        invoices: { state: 'empty', items: [] },
        checkout: { history: ['private'] },
        internal: 'do not forward',
        checkout_attempt: {
          requested_id: 'selected',
          state: 'pending',
          redirect_proves_payment: false,
          attempt: {
            id: 'selected',
            state: 'pending',
            redirect_proves_payment: false,
            private: 'hidden',
          },
        },
      }),
  };
  const handler = createBillingReadHandler({
    appOrigin: platform,
    authOrigin: auth,
    billingOrigin: billing,
    identityAssertionKey,
    readTicketKey,
    bindings: [binding],
    fetchImpl: async (url, init) => {
      calls.push({ url, ...init });
      if (url === `${auth}/api/auth/user`) return state.login();
      if (url === `${billing}/billing/session`) return state.exchange();
      if (url.startsWith(`${billing}/billing/account`)) return state.snapshot();
      throw new Error('Unexpected upstream');
    },
    ...overrides,
  });
  async function request(method, url, headers) {
    const res = Object.assign(new EventEmitter(), {
      status: 0,
      headers: {},
      body: null,
      setHeader(k, v) {
        this.headers[k] = v;
      },
      writeHead(status, values) {
        this.status = status;
        Object.assign(this.headers, values);
      },
      end(data) {
        this.body = JSON.parse(data);
      },
    });
    await handler({ method, url, headers }, res);
    assert.match(res.headers['cache-control'], /no-store/);
    assert.ok(!JSON.stringify(res.body).includes(workerToken));
    return res;
  }
  return {
    calls,
    state,
    request,
    issue: () => request('POST', session, post),
    read: (token, extra = {}, path = account) => request('GET', path, { ...get(token), ...extra }),
  };
}

test('auth cookie is isolated, assertion matches Worker contract and ticket cannot be used as Worker bearer', async () => {
  const f = fixture();
  const res = await f.issue();
  assert.equal(res.status, 200);
  assert.deepEqual(Object.keys(res.body).sort(), ['accountId', 'expiresAt', 'token']);
  assert.equal(res.body.accountId, binding.accountId);
  assert.match(res.body.token, /^szl_sess_read_[A-Za-z0-9_-]{60,480}$/);
  assert.ok(res.body.expiresAt > seconds() && res.body.expiresAt <= seconds() + 120);
  const [login, exchange] = f.calls;
  assert.deepEqual(login.headers, { cookie: `__Host-sid=${sid}`, accept: 'application/json' });
  assert.equal(login.signal, exchange.signal);
  assert.equal(exchange.redirect, 'error');
  assert.equal(exchange.headers.cookie, undefined);
  assert.equal(exchange.headers.authorization, undefined);
  assert.deepEqual(JSON.parse(exchange.body), {
    account_id: binding.accountId,
    email: binding.email,
  });
  const [context, payload, signature] = exchange.headers['x-szl-identity-assertion'].split('.');
  assert.equal(context, 'v1');
  assert.equal(
    createHmac('sha256', identityAssertionKey).update(`v1.${payload}`).digest('base64url'),
    signature,
  );
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  assert.equal(claims.iss, 'szl-verified-identity');
  assert.equal(claims.aud, 'szl-billing');
  assert.equal(claims.account_id, binding.accountId);
  assert.equal(claims.email, binding.email);
  assert.equal(claims.exp - claims.iat, 60);
  assert.match(claims.jti, /^[a-zA-Z0-9_-]{16,96}$/);
  await f.issue();
  const next = f.calls[3].headers['x-szl-identity-assertion'].split('.')[1];
  assert.notEqual(JSON.parse(Buffer.from(next, 'base64url').toString()).jti, claims.jti);
});

test('read rechecks platform login, calls only account endpoint and exposes only requested checkout evidence', async () => {
  const f = fixture();
  const { body } = await f.issue();
  const res = await f.read(body.token, {}, `${account}?checkout_attempt_id=selected`);
  assert.equal(res.status, 200);
  assert.deepEqual(
    f.calls.map((c) => c.method),
    ['GET', 'POST', 'GET', 'GET'],
  );
  const upstream = f.calls[3];
  assert.equal(upstream.url, `${billing}/billing/account?checkout_attempt_id=selected`);
  assert.equal(upstream.headers.authorization, `Bearer ${workerToken}`);
  assert.equal(upstream.headers.cookie, undefined);
  assert.equal(upstream.signal, f.calls[2].signal);
  assert.equal(res.body.internal, undefined);
  assert.equal(res.body.checkout, undefined);
  assert.equal(res.body.checkout_attempt.attempt.private, undefined);
  assert.equal(res.body.checkout_attempt.redirect_proves_payment, false);
  assert.equal((await f.read(body.token)).body.checkout_attempt, undefined);
});

test('bad origin, site, CSRF, cookie and body fail before any upstream call', async () => {
  const f = fixture();
  for (const [fields, status] of [
    [{ host: 'wrong.test' }, 403],
    [{ origin: undefined }, 403],
    [{ origin: auth }, 403],
    [{ 'sec-fetch-site': 'cross-site' }, 403],
    [{ 'x-csrf-token': undefined }, 403],
    [{ 'x-csrf-token': 'f'.repeat(64) }, 403],
    [{ 'x-szl-billing-read': undefined }, 403],
    [{ cookie: `${post.cookie}; csrf_token=${csrf}` }, 403],
    [{ cookie: undefined }, 401],
    [{ cookie: `${post.cookie}; __Host-sid=${sid}` }, 401],
    [{ cookie: `sid=${sid}` }, 401],
    [{ authorization: `Bearer ${workerToken}` }, 403],
    [{ 'content-length': '1' }, 400],
    [{ 'transfer-encoding': 'chunked' }, 400],
  ])
    assert.equal((await f.request('POST', session, { ...post, ...fields })).status, status);
  assert.equal(f.calls.length, 0);
});

test('unknown routes, aliases, wrong verbs and account or email selectors are never forwarded', async () => {
  const f = fixture();
  for (const [path, method, status] of [
    [`${session}?email=me`, 'POST', 400],
    [session, 'GET', 405],
    [account, 'POST', 405],
    [account, 'HEAD', 405],
    ['/api/billing/checkout', 'POST', 404],
    [`${account}/`, 'GET', 404],
    [`${account}?account_id=acct_test`, 'GET', 400],
    [`${account}?email=me`, 'GET', 400],
    [`${account}?checkout_attempt_id=a&checkout_attempt_id=b`, 'GET', 400],
  ])
    assert.equal((await f.request(method, path, post)).status, status);
  assert.equal(f.calls.length, 0);
});

test('absent, ambiguous or unsafe configuration always fails closed', async () => {
  for (const config of [
    billingConfigFromEnv({ SZL_BILLING_BINDINGS_JSON: 'broken' }),
    { bindings: [] },
    { bindings: [binding, binding] },
    { readTicketKey: identityAssertionKey },
    { authOrigin: 'http://unsafe.example.test' },
    { billingOrigin: `${billing}/redirect` },
    { identityAssertionKey: 'short' },
    { appOrigin: 'http://unsafe.example.test' },
  ]) {
    const f = fixture(config);
    assert.equal((await f.issue()).status, 503);
    assert.equal(f.calls.length, 0);
  }
});

test('unverified, wrong account and malformed login evidence never create Worker sessions', async () => {
  for (const [login, expected] of [
    [null, 401],
    [{ ...user, id: 87 }, 403],
    [{ ...user, email: null }, 403],
    [{ ...user, email: 'other@example.test' }, 403],
    [{ ...user, emailVerified: false }, 403],
    [{ ...user, isDemo: true }, 403],
    [{ ...user, disabled: true }, 403],
    [{ ...user, id: '42' }, 503],
    [{ ...user, displayName: undefined }, 503],
  ]) {
    const f = fixture();
    f.state.login = () => Response.json({ user: login });
    assert.equal(
      (await f.request('POST', session, { ...post, 'x-user-id': '42', 'x-email': binding.email }))
        .status,
      expected,
    );
    assert.equal(f.calls.length, 1);
  }
});

test('authentication outages, redirects, oversized replies and timeout deny session issuance', async () => {
  const f = fixture();
  for (const [login, status] of [
    [() => Response.json({}, { status: 401 }), 401],
    [() => Response.redirect(`${auth}/login`), 503],
    [() => Response.json({ user, extra: 'x'.repeat(33000) }), 503],
    [
      () => {
        throw new DOMException('Timeout', 'TimeoutError');
      },
      503,
    ],
  ]) {
    f.state.login = login;
    assert.equal((await f.issue()).status, status);
  }
  assert.ok(f.calls.every((c) => c.url === `${auth}/api/auth/user`));
});

test('invalid, expired and failed Worker exchanges return no credentials', async () => {
  const f = fixture();
  for (const [status, body, expected] of [
    [201, { token: workerToken, expires_at: seconds() - 1 }, 503],
    [201, { token: 'invalid', expires_at: seconds() + 60 }, 503],
    [401, { error: 'invalid_identity_assertion' }, 503],
    [404, {}, 403],
    [429, {}, 429],
  ]) {
    f.state.exchange = () => Response.json(body, { status });
    const response = await f.issue();
    assert.equal(response.status, expected);
    assert.equal(response.body.token, undefined);
  }
});

test('tampering, cookie switch, revoked login and wrong account never read the ledger', async () => {
  const f = fixture();
  const { body } = await f.issue();
  const token = body.token;
  assert.equal((await f.read(workerToken)).status, 401);
  assert.equal((await f.read(`${token}X`)).status, 401);
  assert.equal(
    (await f.read(token, { cookie: `__Host-sid=${randomBytes(32).toString('hex')}` })).status,
    401,
  );
  assert.equal((await f.read(token, { 'x-szl-expected-account': 'other' })).status, 403);
  f.state.login = () => Response.json({ user: null });
  assert.equal((await f.read(token)).status, 401);
  assert.equal(f.calls.filter((c) => new URL(c.url).origin === billing).length, 1);
});

test('expired tickets require a fresh exchange even when login still works', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const f = fixture();
  const { body } = await f.issue();
  t.mock.timers.tick(120000);
  assert.equal((await f.read(body.token)).status, 401);
  assert.equal(f.calls.filter((c) => new URL(c.url).origin === billing).length, 1);
});

test('stale or cross-account upstream snapshots and outage responses are withheld', async () => {
  const f = fixture();
  const { body } = await f.issue();
  const sample = await f.state.snapshot().json();
  for (const [patch, expected] of [
    [{ as_of: seconds() - 61 }, 503],
    [{ as_of: seconds() + 90 }, 503],
    [{ account: { id: 'acct_elsewhere', state: 'reported' } }, 403],
    [{ subscription: null }, 503],
  ]) {
    f.state.snapshot = () => Response.json({ ...sample, ...patch });
    assert.equal((await f.read(body.token)).status, expected);
  }
  f.state.snapshot = () => Response.json({ error: 'unavailable' }, { status: 503 });
  assert.equal((await f.read(body.token)).status, 503);
});

test('an otherwise valid user and cookie cannot carry tickets across identity, account or origin changes', async () => {
  const f = fixture();
  const { body } = await f.issue();
  const otherUser = { ...user, id: 43, email: 'second@example.test' };
  const second = { userId: '43', email: otherUser.email, accountId: 'acct_second' };
  const g = fixture({ bindings: [binding, second] });
  g.state.login = () => Response.json({ user: otherUser });
  assert.equal(
    (await g.read(body.token, { 'x-szl-expected-account': second.accountId })).status,
    401,
  );
  assert.equal(g.calls.length, 1);
  const changed = fixture({ bindings: [{ ...binding, accountId: second.accountId }] });
  assert.equal(
    (await changed.read(body.token, { 'x-szl-expected-account': second.accountId })).status,
    401,
  );
  assert.equal(changed.calls.length, 1);
  const other = fixture({ appOrigin: 'https://other.example.test' });
  assert.equal((await other.read(body.token, { host: 'other.example.test' })).status, 401);
  assert.equal(other.calls.length, 1);
});

test('cached auth and exchange responses are rejected before ticket issuance', async () => {
  const f = fixture();
  f.state.login = () => Response.json({ user }, { headers: { age: '10' } });
  assert.equal((await f.issue()).status, 503);
  assert.equal(f.calls.length, 1);
  f.state.login = () => Response.json({ user });
  f.state.exchange = () =>
    Response.json(
      { token: workerToken, expires_at: seconds() + 60 },
      { status: 201, headers: { age: '1' } },
    );
  assert.equal((await f.issue()).status, 503);
  assert.equal(f.calls.length, 3);
});

test('the configured environment enables only verified mappings and independently scoped keys', async () => {
  const config = billingConfigFromEnv({
    SZL_APP_ORIGIN: platform,
    SZL_AUTH_ORIGIN: auth,
    SZL_BILLING_ORIGIN: billing,
    BILLING_IDENTITY_ASSERTION_KEY: identityAssertionKey,
    SZL_BILLING_READ_TICKET_KEY: readTicketKey,
    SZL_BILLING_BINDINGS_JSON: JSON.stringify([binding]),
  });
  const f = fixture(config);
  const { body } = await f.issue();
  assert.equal((await f.read(body.token)).status, 200);
  const rotated = fixture({ ...config, readTicketKey: randomBytes(32).toString('hex') });
  assert.equal((await rotated.read(body.token)).status, 401);
  assert.equal(rotated.calls.length, 1);
});

test('signed subject follows the verified user across origins, accounts and new sessions', async () => {
  const subject = async (id, host, accountId) => {
    const f = fixture({
      appOrigin: 'https://' + host,
      bindings: [{ ...binding, userId: String(id), accountId }],
    });
    f.state.login = () => Response.json({ user: { ...user, id } });
    const res = await f.request('POST', session, {
      ...post, host, origin: 'https://' + host, 'x-user-id': '999',
    });
    assert.equal(res.status, 200);
    const proof = f.calls[1].headers['x-szl-identity-assertion'];
    const { sub } = JSON.parse(Buffer.from(proof.split('.')[1], 'base64url').toString());
    assert.match(sub, /^[0-9a-f]{64}$/);
    assert.ok(!JSON.stringify(res.body).includes(sub));
    assert.equal(sub, createHmac('sha256', identityAssertionKey)
      .update('szl-billing-subject-v1:' + id).digest('hex'));
    return sub;
  };
  const one = await subject(42, post.host, 'acct_a');
  assert.equal(one, await subject(42, 'other.example.test', 'acct_b'));
  assert.notEqual(one, await subject(43, post.host, 'acct_a'));
});

test('account reads preserve bounded 429 delays from login and the Worker without retrying', async () => {
  for (const stage of ['login', 'snapshot']) {
    for (const [input, expected] of [['1', '1'], ['27', '27'], ['60', '60'], ['3, 7', '60'],
      ['999', '60'], ['2e1', '60'], ['0', '60'], ['01', '60'], [null, '60']]) {
      const f = fixture();
      const issued = await f.issue();
      assert.equal(issued.status, 200);
      f.state[stage] = () => new Response('private detail', {
        status: 429,
        headers: { 'set-cookie': 'private=detail', ...(input ? { 'retry-after': input } : {}) },
      });
      const res = await f.read(issued.body.token, {}, `${account}?checkout_attempt_id=selected`);
      assert.equal(res.status, 429);
      assert.equal(res.headers['retry-after'], expected);
      assert.equal(res.headers['set-cookie'], undefined);
      assert.deepEqual(res.body, { error: 'rate_limited' });
      assert.equal(f.calls.length, stage === 'login' ? 3 : 4);
    }
  }
});

test('only bounded delays can leave a 429 and exchange never retries automatically', async () => {
  for (const stage of ['login', 'exchange']) {
    for (const [input, expected] of [['1', '1'], ['30', '30'], ['60', '60'], ['1.5', '60'],
      ['2e1', '60'], ['+2', '60'], ['0', '60'], ['61', '60'], ['01', '60'], ['2, 3', '60'], [null, '60']]) {
      const f = fixture();
      f.state[stage] = () => new Response('private data', {
        status: 429, headers: input ? { 'retry-after': input } : {},
      });
      const res = await f.issue();
      assert.equal(res.status, 429);
      assert.equal(res.headers['retry-after'], expected);
      assert.deepEqual(res.body, { error: 'rate_limited' });
      assert.equal(f.calls.length, stage === 'login' ? 1 : 2);
    }
  }
});
