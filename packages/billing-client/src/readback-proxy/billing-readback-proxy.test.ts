import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkRedirectUrl,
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
    { method: 'GET', url: '/api/billing/account?account_id=acct_other', authorization: SESSION },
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
      { id: 'in_1', status: 'paid', currency: 'usd', amount_paid: 250, created: 1798000001 },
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
