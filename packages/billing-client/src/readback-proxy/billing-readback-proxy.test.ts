import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkRedirectUrl,
  createBillingProxyServer,
  handleBillingRequest,
  parseRedirectAllowlist,
  resolveBillingOrigin,
} from './billing-readback-proxy.ts';

const SESSION = 'Bearer szl_sess_' + 'a'.repeat(32);
const ORIGIN = 'https://billing.example.com';
const ALLOW = 'https://a-11-oy.com, https://platform.example.com';

function projection(overrides = {}) {
  return {
    schema_version: 'billing-account-readback/v1',
    as_of: 1798000000,
    account: { id: 'acct_1', state: 'reported' },
    subscription: {
      state: 'reported',
      current: {
        id: 'sub_1',
        status: 'active',
        billing_kind: 'subscription',
        current_period_start: 1,
        current_period_end: 1799000000,
      },
      all: [
        {
          id: 'sub_1',
          status: 'active',
          billing_kind: 'subscription',
          current_period_start: 1,
          current_period_end: 1799000000,
        },
      ],
    },
    invoices: {
      state: 'reported',
      items: [
        {
          id: 'in_1',
          status: 'paid',
          currency: 'usd',
          amount_due_micros: 2500000,
          amount_paid_micros: 2500000,
          amount_refunded_micros: 0,
          paid_at: 5,
          received_at: 1798000001,
          webhook_event_id: 'evt_1',
        },
      ],
    },
    ...overrides,
  };
}

function upstream(status, body, calls = []) {
  return async (url, init) => {
    calls.push({ url: String(url), init });
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  };
}

const config = (fetchImpl) => ({ billingOrigin: ORIGIN, redirectOrigins: ALLOW, fetchImpl });

test('account read forwards only the billing session and returns the canonical projection', async () => {
  const calls = [];
  const res = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/account?account_id=acct_1', authorization: SESSION },
    config(upstream(200, projection(), calls)),
  );
  assert.equal(res.status, 200);
  assert.equal(res.body.schema_version, 'billing-account-readback/v1');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ORIGIN + '/billing/account');
  assert.equal(calls[0].init.headers.authorization, SESSION);
  assert.equal(calls[0].init.redirect, 'error');
});

test('missing, platform, or cookie identity is 401 and never reaches billing', async () => {
  for (const authorization of [undefined, 'Bearer platform_token', 'Bearer szl_sess_short']) {
    const calls = [];
    const res = await handleBillingRequest(
      { method: 'GET', url: '/api/billing/account', authorization },
      config(upstream(200, projection(), calls)),
    );
    assert.equal(res.status, 401);
    assert.equal(calls.length, 0);
  }
});

test('query email is rejected as identity', async () => {
  const calls = [];
  const res = await handleBillingRequest(
    {
      method: 'GET',
      url: '/api/billing/stripe-invoices?email=a@example.com',
      authorization: SESSION,
    },
    config(upstream(200, projection(), calls)),
  );
  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'email_query_not_identity');
  assert.equal(calls.length, 0);
});

test('account throttle preserves only bounded delay and a generic response', async () => {
  for (const [input, expected] of [['12', '12'], ['Tue, 01 Jan 2030 00:00:00 GMT', '60']]) {
    const response = new Response('private upstream body', {
      status: 429,
      headers: { 'retry-after': input, 'set-cookie': 'private=value' },
    });
    const result = await handleBillingRequest(
      { method: 'GET', url: '/api/billing/account', authorization: SESSION },
      config(async () => response),
    );
    assert.equal(result.status, 429);
    assert.deepEqual(result.headers, {
      'cache-control': 'no-store',
      'content-type': 'application/json; charset=utf-8',
      'retry-after': expected,
    });
    assert.deepEqual(result.body, { error: 'rate_limited' });
    assert.equal(response.bodyUsed, true);
  }
});

test('upstream 401, 403 and 404 stay distinct', async () => {
  for (const [status, error] of [
    [401, 'session_expired'],
    [403, 'account_mismatch'],
    [404, 'unknown_account'],
  ]) {
    const res = await handleBillingRequest(
      { method: 'GET', url: '/api/billing/account', authorization: SESSION },
      config(upstream(status, { error })),
    );
    assert.equal(res.status, status);
    assert.equal(res.body.error, error);
  }
});

test('upstream failure or malformed projection is 503, never an empty account', async () => {
  const failed = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/invoices', authorization: SESSION },
    config(upstream(500, { error: 'x' })),
  );
  assert.equal(failed.status, 503);
  const malformed = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/subscription-status', authorization: SESSION },
    config(upstream(200, { subscribed: true })),
  );
  assert.equal(malformed.status, 503);
  const contradictory = projection();
  contradictory.invoices = { state: 'empty', items: contradictory.invoices.items };
  const bad = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/account', authorization: SESSION },
    config(upstream(200, contradictory)),
  );
  assert.equal(bad.status, 503);
  const down = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/account', authorization: SESSION },
    config(async () => {
      throw new Error('offline');
    }),
  );
  assert.equal(down.status, 503);
});

test('subscription-status projects the BillingAccount shape', async () => {
  const res = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/subscription-status', authorization: SESSION },
    config(upstream(200, projection())),
  );
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.subscription, {
    id: 'sub_1',
    status: 'active',
    currentPeriodEnd: 1799000000,
  });
  assert.equal(res.body.subscribed, true);
  assert.equal(res.body.allSubscriptions.length, 1);

  const empty = projection({ subscription: { state: 'empty', current: null, all: [] } });
  const free = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/subscription-status', authorization: SESSION },
    config(upstream(200, empty)),
  );
  assert.deepEqual(
    [free.body.subscribed, free.body.subscription, free.body.allSubscriptions],
    [false, null, []],
  );

  const canceled = projection({
    subscription: {
      state: 'reported',
      current: null,
      all: [{ id: 'sub_old', status: 'canceled', current_period_end: null }],
    },
  });
  const past = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/subscription-status', authorization: SESSION },
    config(upstream(200, canceled)),
  );
  assert.equal(past.body.subscribed, false);
  assert.equal(past.body.subscription, null);
  assert.equal(past.body.allSubscriptions[0].status, 'canceled');
});

test('invoice routes return the BillingAccount array in cents', async () => {
  for (const path of ['/api/billing/stripe-invoices', '/api/billing/invoices']) {
    const res = await handleBillingRequest(
      { method: 'GET', url: path, authorization: SESSION },
      config(upstream(200, projection())),
    );
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, [
      { id: 'in_1', status: 'paid', currency: 'usd', amount_paid: 250, created: 5 },
    ]);
  }
  const empty = projection({ invoices: { state: 'empty', items: [] } });
  const none = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/invoices', authorization: SESSION },
    config(upstream(200, empty)),
  );
  assert.deepEqual(none.body, []);
});

test('invoice micros that are not whole cents are unavailable, not rounded', async () => {
  const odd = projection();
  odd.invoices.items[0].amount_paid_micros = 2500001;
  const res = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/invoices', authorization: SESSION },
    config(upstream(200, odd)),
  );
  assert.equal(res.status, 503);
});

test('non-GET reads are 405 and unknown billing paths are 404', async () => {
  const post = await handleBillingRequest(
    { method: 'POST', url: '/api/billing/account', authorization: SESSION },
    config(upstream(200, projection())),
  );
  assert.equal(post.status, 405);
  assert.equal(post.headers.allow, 'GET');
  const missing = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/unknown', authorization: SESSION },
    config(upstream(200, projection())),
  );
  assert.equal(missing.status, 404);
});

test('unconfigured billing origin fails closed', async () => {
  const res = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/account', authorization: SESSION },
    { billingOrigin: undefined, redirectOrigins: ALLOW, fetchImpl: upstream(200, projection()) },
  );
  assert.equal(res.status, 503);
  assert.equal(res.body.error, 'billing_origin_unconfigured');
  assert.equal(resolveBillingOrigin('http://billing.example.com'), null);
  assert.equal(resolveBillingOrigin('https://billing.example.com/path'), null);
  assert.equal(resolveBillingOrigin('https://billing.example.com'), ORIGIN);
});

test('redirect allowlist fails closed and matches exact https origins', () => {
  assert.deepEqual(parseRedirectAllowlist(undefined), {
    ok: false,
    reason: 'redirect_allowlist_unconfigured',
  });
  assert.deepEqual(parseRedirectAllowlist('https://a-11-oy.com,'), {
    ok: false,
    reason: 'redirect_allowlist_invalid',
  });
  assert.deepEqual(parseRedirectAllowlist('https://a-11-oy.com/billing'), {
    ok: false,
    reason: 'redirect_allowlist_invalid',
  });
  assert.equal(
    checkRedirectUrl(ALLOW, 'https://a-11-oy.com/account/billing?checkout=success').ok,
    true,
  );
  assert.deepEqual(checkRedirectUrl(ALLOW, 'https://evil.example/account'), {
    ok: false,
    status: 400,
    error: 'redirect_not_allowed',
  });
  assert.deepEqual(checkRedirectUrl(ALLOW, 'https://a-11-oy.com.evil.example/'), {
    ok: false,
    status: 400,
    error: 'redirect_not_allowed',
  });
  assert.deepEqual(checkRedirectUrl(ALLOW, 'http://a-11-oy.com/'), {
    ok: false,
    status: 400,
    error: 'invalid_url',
  });
  assert.deepEqual(checkRedirectUrl(ALLOW, 'https://user@a-11-oy.com/'), {
    ok: false,
    status: 400,
    error: 'invalid_url',
  });
  assert.deepEqual(checkRedirectUrl('', 'https://a-11-oy.com/'), {
    ok: false,
    status: 503,
    error: 'redirect_allowlist_unconfigured',
  });
});

test('checkout and portal redirects are validated before any upstream call', async () => {
  const calls = [];
  const denied = await handleBillingRequest(
    {
      method: 'POST',
      url: '/api/billing/checkout',
      body: { success_url: 'https://evil.example/ok', cancel_url: 'https://a-11-oy.com/cancel' },
    },
    config(upstream(200, { url: 'https://checkout.stripe.com/x' }, calls)),
  );
  assert.equal(denied.status, 400);
  assert.equal(denied.body.error, 'redirect_not_allowed');
  assert.equal(calls.length, 0);

  const portal = await handleBillingRequest(
    {
      method: 'POST',
      url: '/api/billing/portal',
      authorization: SESSION,
      body: { return_url: 'https://platform.example.com/billing' },
    },
    config(upstream(200, { url: 'https://billing.stripe.com/p' }, calls)),
  );
  assert.equal(portal.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ORIGIN + '/billing/portal');

  const unconfigured = await handleBillingRequest(
    {
      method: 'POST',
      url: '/api/billing/subscribe',
      body: { success_url: 'https://a-11-oy.com/ok', cancel_url: 'https://a-11-oy.com/cancel' },
    },
    { billingOrigin: ORIGIN, redirectOrigins: undefined, fetchImpl: upstream(200, {}, calls) },
  );
  assert.equal(unconfigured.status, 503);
  assert.equal(unconfigured.body.error, 'redirect_allowlist_unconfigured');
  assert.equal(calls.length, 1);
});

const selected = {
  requested_id: 'req_1', state: 'pending', redirect_proves_payment: false,
  attempt: {
    id: 'req_1', stripe_checkout_session_id: 'other_private_id', last_event_id: 'hidden_event',
    state: 'pending', redirect_proves_payment: false,
  },
};

async function attemptRead(value, url = '/api/billing/account?checkout_attempt_id=req_1', auth = SESSION) {
  const calls = [];
  const result = await handleBillingRequest(
    { method: 'GET', url, authorization: auth },
    config(upstream(200, projection({
      checkout_attempt: value,
      checkout: { attempts: [selected.attempt] },
    }), calls)),
  );
  return { result, calls };
}

test('forward only the exact account selector with the authenticated session', async () => {
  const { result, calls } = await attemptRead(selected,
    '/api/billing/account?account_id=acct_1&checkout_attempt_id=req_1&extra=drop');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, ORIGIN + '/billing/account?checkout_attempt_id=req_1');
  assert.equal(calls[0].init.headers.authorization, SESSION);
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(result.status, 200);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.deepEqual(result.body.checkout_attempt.attempt, {
    id: 'req_1', state: 'pending', redirect_proves_payment: false,
  });
  assert.equal('checkout' in result.body, false);
  assert.doesNotMatch(JSON.stringify(result.body), /other_private_id|hidden_event/);
});

test('a provider session selector exposes only the previously supplied identifier', async () => {
  const { result } = await attemptRead({
    ...selected, attempt: { ...selected.attempt, id: 'private_id', stripe_checkout_session_id: 'req_1' },
  });
  assert.deepEqual(result.body.checkout_attempt.attempt, {
    stripe_checkout_session_id: 'req_1', state: 'pending', redirect_proves_payment: false,
  });
  assert.doesNotMatch(JSON.stringify(result.body), /private_id|hidden_event/);
});

test('no session or invalid selector never calls the upstream', async () => {
  for (const auth of ['', 'Bearer platform_token']) {
    const { result, calls } = await attemptRead(selected, undefined, auth);
    assert.equal(result.status, 401);
    assert.equal(calls.length, 0);
  }
  for (const url of ['/api/billing/invoices?checkout_attempt_id=req_1',
    '/api/billing/subscription-status?checkout_attempt_id=req_1',
    ...['', '%2F', 'x%20y', 'x%0A', 'x'.repeat(129), 'a&checkout_attempt_id=b', 'req_1&email=x']
      .map(value => '/api/billing/account?checkout_attempt_id=' + value)]) {
    const { result, calls } = await attemptRead(selected, url);
    assert.equal(result.status, 400);
    assert.equal(calls.length, 0);
  }
});

test('missing, unbound and contradictory attempts never reveal a status or fallback history', async () => {
  for (const value of [undefined, null, {...selected, requested_id: 'different'},
    {...selected, state: 'paid'}, {...selected, redirect_proves_payment: true},
    {...selected, attempt: {...selected.attempt, id:'different'}},
    {...selected, attempt: {...selected.attempt, redirect_proves_payment:true}},
    {...selected, state:'unavailable', reason:'other_account'}]) {
    const { result } = await attemptRead(value);
    assert.deepEqual(result.body.checkout_attempt, {
      requested_id: 'req_1', state: 'unavailable', redirect_proves_payment: false,
    });
    assert.doesNotMatch(JSON.stringify(result.body), /other_private_id|hidden_event|other_account/);
  }
});

test('account selectors only constrain the bearer result and never choose a different tenant', async () => {
  const request = { method: 'GET', url: '/api/billing/account', authorization: SESSION };
  for (const override of [
    { expectedAccount: 'acct_other' },
    { url: '/api/billing/account?account_id=acct_other' },
    { url: '/api/billing/invoices?account_id=acct_other' },
  ]) {
    const calls = [];
    const res = await handleBillingRequest({ ...request, ...override }, config(upstream(200, projection(), calls)));
    assert.equal(res.status, 403);
    assert.deepEqual(res.body, { error: 'account_mismatch' });
    assert.equal(calls[0].url, ORIGIN + '/billing/account');
    assert.deepEqual(Object.keys(calls[0].init.headers).sort(), ['accept', 'authorization']);
  }
  for (const override of [
    { expectedAccount: 'acct_other', url: '/api/billing/account?account_id=acct_1' },
    { url: '/api/billing/account?account_id=a&account_id=b' },
    { expectedAccount: 'bad id' },
  ]) {
    const calls = [];
    const res = await handleBillingRequest({ ...request, ...override }, config(upstream(200, projection(), calls)));
    assert.equal(res.status, 400);
    assert.equal(calls.length, 0);
  }
});

test('account projection rejects contradictory status, period, duplicate active or missing account', async () => {
  const original = projection().subscription;
  const changed = [
    { account: null }, { account: { id: '', state: 'reported' } },
    { subscription: { ...original, current: { ...original.current, status: 'trialing' } } },
    { subscription: { ...original, current: { ...original.current, current_period_end: 4 } } },
    { subscription: { ...original, all: [original.current, { ...original.current, id: 'sub_2' }] } },
    { subscription: { ...original, current: null } },
  ];
  for (const diff of changed) {
    const res = await handleBillingRequest(
      { method: 'GET', url: '/api/billing/account', authorization: SESSION },
      config(upstream(200, projection(diff))),
    );
    assert.equal(res.status, 503);
  }
});

test('the upstream byte limit stops a UTF-8 stream before it can finish', async () => {
  let cancelled = false;
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('é'.repeat(500001)));
    },
    cancel() { cancelled = true; },
  });
  const res = await handleBillingRequest(
    { method: 'GET', url: '/api/billing/account', authorization: SESSION },
    config(async () => new Response(stream)),
  );
  assert.equal(res.status, 503);
  assert.ok(cancelled);
});

test('the browser session contract reaches the proxy over loopback without sharing account state', async t => {
  const { accountView, billingReadRequest } = await import('../../../../lib/shared-ui/src/billing/billing-readback.ts');
  const calls = [];
  const snapshot = projection();
  snapshot.as_of = Math.floor(Date.now()/1000);
  snapshot.invoices.items[0].received_at = snapshot.as_of;
  snapshot.checkout_attempt = selected;
  const server = createBillingProxyServer(config(upstream(200, snapshot, calls)));
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = accountId => billingReadRequest(
    { accountId, getToken: () => SESSION.slice(7) }, 'req_1', new AbortController().signal,
  );
  const a = request('acct_1');
  const b = request('acct_2');
  const [ok, refused] = await Promise.all([fetch(base + a.url, a.init), fetch(base + b.url, b.init)]);
  assert.equal(ok.status, 200);
  const view = accountView(await ok.json(), 'req_1', Date.now(), 'acct_1');
  assert.equal(view.attempt, 'pending');
  assert.equal(view.subscription.state, 'current');
  assert.equal(view.invoices[0].amount, 'Paid 2.50 USD');
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), { error: 'account_mismatch' });
  assert.equal(calls.length, 2);
  for (const { url, init } of calls) {
    assert.equal(url, ORIGIN + '/billing/account?checkout_attempt_id=req_1');
    assert.equal(init.headers.authorization, SESSION);
    assert.equal(init.redirect, 'error');
  }
});

test('invoice identity and refund consistency match the signed-in ledger projection', async () => {
  const paid = projection().invoices.items[0];
  const failed = { ...paid, status: 'payment_failed', amount_paid_micros: 0, paid_at: null, webhook_event_id: 'evt_2' };
  const read = (...items) => handleBillingRequest(
    { method: 'GET', url: '/api/billing/account', authorization: SESSION },
    config(upstream(200, projection({ invoices: { state: 'reported', items } }))),
  );
  for (const event of [
    paid,
    { ...paid, status: 'partially_refunded', amount_refunded_micros: 1 },
    { ...paid, status: 'refunded', amount_refunded_micros: paid.amount_paid_micros },
  ]) {
    const res = await read(event, failed);
    assert.equal(res.status, 200);
    assert.equal(res.body.invoices.items.length, 2);
  }
  assert.equal((await read(failed, failed)).status, 503);
  assert.equal((await read({ ...failed, amount_paid_micros: 1 })).status, 503);
  assert.equal((await read({ ...paid, status: 'refunded' })).status, 503);
  assert.equal((await read({ ...paid, status: 'partially_refunded' })).status, 503);
});
