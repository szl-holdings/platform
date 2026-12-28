import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { bindBillingReadSession, accountView, billingReadRequest, checkoutPollInterval, checkoutReturn, readError } from './billing-readback.ts';

const now = 1_800_000_000;
const sub = (status = 'active') => ({ id: 'sub_a', status });
const subscription = (current, all = [current]) => ({ state: 'reported', current, all });
const invoice = { id:'in_a', amount_paid_micros: 1234567, amount_refunded_micros: 50,
  status:'paid', currency:'usd', received_at:now };
const snapshot = {
  schema_version:'billing-account-readback/v1', as_of: now,
  account: {state:'reported', id:'acct_a'},
  subscription: subscription(sub()),
  invoices: {state:'reported', items:[invoice]},
};
const read = (overrides, expected = null) => accountView({...snapshot,...overrides}, expected, now * 1000);

test('reject stale, future, bad schema, missing account or malformed time', () => {
  for (const v of [null, {}, [], 1]) assert.equal(accountView(v,null,now*1000),null);
  for (const as_of of [now-60,now+6,now+0.1,0,NaN,'1']) assert.equal(read({as_of}),null);
  for (const v of [{schema_version:'v2'},{account:{}},{account:{state:'reported',id:''}}]) assert.equal(read(v),null);
  assert.equal(read({as_of:now-59}).subscription.state,'current');
});

test('only explicitly empty state yields no subscriptions', () => {
  const empty = {state:'empty',current:null,all:[]};
  assert.equal(read({subscription:empty}).subscription.state,'empty');
  for (const v of [null,{}, {...empty,current:sub()}, {...empty,all:[sub()]},subscription(null,[])])
    assert.equal(read({subscription:v}).subscription,null);
});

test('current, past due, and history are distinct', () => {
  for (const status of ['active','trialing','past_due','unpaid']) {
    const current = read({subscription:subscription(sub(status))}).subscription;
    assert.equal(current.status,status);
    assert.equal(current.state,['active','trialing'].includes(status)?'current':'delinquent');
  }
  for (const status of ['canceled','paused','incomplete','incomplete_expired']) {
    assert.equal(read({subscription:subscription(null,[sub(status)])}).subscription.state,'history');
  }
});

test('conflicting, missing or duplicated current rows and invalid statuses cannot qualify', () => {
  for (const v of [subscription(sub(),[]), subscription(sub(),[sub('canceled')]),
    subscription(sub(),[sub(),sub()]),subscription(null,[sub()]),subscription(sub('made_up')),
    subscription(sub('canceled')),subscription(sub(),[{...sub(),id:'other'}])])
    assert.equal(read({subscription:v}).subscription,null);
});

test('only explicitly empty invoices are empty, amounts and refunds preserve micros', () => {
  assert.deepEqual(read({invoices:{state:'empty',items:[]}}).invoices,[]);
  assert.equal(read({}).invoices[0].amount,'Paid 1.234567 USD · Refunded 0.00005 USD');
  for (const invoices of [null,{}, {state:'reported',items:[]}, {state:'empty',items:[invoice]},
    {state:'reported',items:[invoice,invoice]}]) assert.equal(read({invoices}).invoices,null);
});

test('malformed invoice isolates that panel, never leaks raw identity or URL', () => {
  for (const bad of [{id:''},{currency:'bad$'},{status:'invented'},{amount_paid_micros:-1},
    {amount_refunded_micros:9999999},{amount_paid_micros:1.2},{received_at:now+1}]) {
    const view=read({invoices:{state:'reported',items:[{...invoice,...bad}]}});
    assert.equal(view.invoices,null);
    assert.equal(view.subscription.state,'current');
  }
  assert.doesNotMatch(JSON.stringify(read({})),/acct_a|sub_a|in_a/);
});

test('attempt requires a single, well-formed selector; no identity from URL', () => {
  const parse = query => checkoutReturn(new URL('https://example.invalid/?'+query));
  assert.equal(parse('checkout=success&checkout_attempt_id=a_1').attemptId,'a_1');
  for (const q of ['checkout=cancel','checkout=success&checkout=success&checkout_attempt_id=a',
    'checkout=success&checkout_attempt_id=a&checkout_attempt_id=b','checkout_attempt_id=x',
    'checkout=success&checkout_attempt_id=%2Ffoo','checkout=success&email=x']) assert.equal(parse(q).attemptId,null);
});

test('a paid or failed status requires matching server-selected attempt and redirect denial', () => {
  const attempt = {id:'a',state:'paid',redirect_proves_payment:false};
  const source = {requested_id:'a',state:'paid',attempt,redirect_proves_payment:false};
  const status = selection => read({checkout_attempt:selection},'a').attempt;
  assert.equal(status(source),'paid');
  for (const bad of [{requested_id:'x'},{state:'failed'},{redirect_proves_payment:true},
    {attempt:{...attempt,id:'b'}},{attempt:{...attempt,redirect_proves_payment:true}}]) assert.equal(status({...source,...bad}),null);
  assert.equal(read({checkout_attempt:source}).attempt,null);
});

test('poll only pending attempts; stop before deadline or on any terminal state', () => {
  for(const state of ['created','pending']) {
    assert.equal(checkoutPollInterval(60000,0,state),5000);
    for(const at of [55000,59999,60000,70000]) assert.equal(checkoutPollInterval(60000,at,state),false);
  }
  for(const state of ['paid','failed','canceled','expired',null]) assert.equal(checkoutPollInterval(60000,0,state),false);
  assert.equal(checkoutPollInterval(null,0,'pending'),false);
});

test('auth and service errors have distinct messages', () => {
  assert.equal(new Set([401,403,404,429,503,undefined].map(readError)).size,6);
});

test('an unconfigured host does not ask the user to sign in or retry', async () => {
  assert.equal(readError('unconfigured'), 'Billing information is unavailable in this app.');
  assert.match(readError(401), /Sign in again/);
  const src = await readFile(new URL('./BillingAccount.tsx', import.meta.url), 'utf8');
  const missing = src.indexOf('if (!session) {');
  const request = src.indexOf('billingReadRequest(session,');
  assert.ok(missing !== -1 && missing < request);
  assert.match(src.slice(missing, request), /reason: readError\('unconfigured'\), retry: false \}\);\s*return;/);
  assert.equal(billingReadRequest(undefined, null, new AbortController().signal), null);
});

test('component reads one snapshot and keeps redirects neutral', async () => {
  const src=await readFile(new URL('./BillingAccount.tsx',import.meta.url),'utf8');
  assert.match(src,/This redirect does not confirm payment/);
  assert.doesNotMatch(src,/Payment successful!|Your subscription is now active|\?email=|\/api\/billing\/account/);
  assert.match(src,/if \(demo \|\| !checkout \|\| revoked.current === session\) return/);
  assert.match(src,/billingReadRequest\(session, attempt, controller.signal\)/);
  assert.match(src,/accountView\(data, attempt, Date.now\(\), session.accountId\)/);
  assert.doesNotMatch(src,/apiFetch|localStorage|sessionStorage|method: 'POST'/);
  assert.match(src,/result.owner !== session/);
  assert.match(src,/onAuthCleared\(revoke\)/);
});

test('account mismatch or two simultaneous current subscriptions cannot qualify', () => {
  assert.equal(accountView(snapshot, null, now * 1000, 'acct_b'), null);
  assert.equal(accountView(snapshot, null, now * 1000, 'acct_a').subscription.state, 'current');
  const ambiguous = subscription(sub(), [sub(), { id: 'sub_b', status: 'trialing' }]);
  assert.equal(read({ subscription: ambiguous }).subscription, null);
});

test('billing requests use a dedicated bearer and fixed same-origin endpoint without cookies or redirects', () => {
  const token = 'szl_sess_' + 's'.repeat(32);
  const session = { accountId: 'acct_a', getToken: () => token };
  const controller = new AbortController();
  const { url, init } = billingReadRequest(session, 'try_1', controller.signal);
  assert.equal(url, '/api/billing/account?checkout_attempt_id=try_1');
  assert.equal(init.headers.authorization, 'Bearer ' + token);
  assert.equal(init.headers['x-szl-expected-account'], 'acct_a');
  assert.equal(init.method, 'GET');
  assert.equal(init.mode, 'same-origin');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.redirect, 'error');
  assert.equal(init.credentials, 'omit');
  assert.equal(init.referrerPolicy, 'no-referrer');
  assert.equal(init.signal, controller.signal);
  assert.equal(billingReadRequest(session, null, controller.signal).url, '/api/billing/account');
  controller.abort();
  assert.equal(billingReadRequest(session, null, controller.signal), null);
});

test('invalid session, platform credentials and malformed selectors never create a request', () => {
  const signal = new AbortController().signal;
  assert.equal(billingReadRequest(undefined, null, signal), null);
  for (const token of [null, 'platform_token', 'szl_sess_short', 'szl_sess_' + 's'.repeat(32) + '\n']) {
    assert.equal(billingReadRequest({ accountId: 'acct_1', getToken: () => token }, null, signal), null);
  }
  const session = { accountId: 'acct_1', getToken: () => assert.fail('should not access token') };
  for (const attempt of ['foo?bar', 'x'.repeat(129), '../', '']) {
    assert.equal(billingReadRequest(session, attempt, signal), null);
  }
  assert.equal(billingReadRequest({ ...session, accountId: 'bad id' }, null, signal), null);
});

test('invoice history keeps failures distinct from later payments and refunds', () => {
  const failed = { ...invoice, status: 'payment_failed', amount_paid_micros: 0, amount_refunded_micros: 0 };
  const history = (...items) => read({ invoices: { state: 'reported', items } }).invoices;
  const partial = { ...invoice, status: 'partially_refunded' };
  const full = { ...invoice, status: 'refunded', amount_refunded_micros: invoice.amount_paid_micros };
  for (const row of [invoice, partial, full]) {
    const result = history(row, failed);
    assert.equal(result.length, 2);
    assert.equal(result[0].status, row.status);
    assert.equal(result[1].amount, 'Payment failed');
  }
  assert.equal(history(full)[0].amount, 'Paid 1.234567 USD · Refunded 1.234567 USD');
  assert.equal(history(partial)[0].amount, 'Paid 1.234567 USD · Refunded 0.00005 USD');
  assert.equal(history(failed, failed), null);
  assert.equal(history({ ...failed, amount_paid_micros: 1 }), null);
  assert.equal(history({ ...full, amount_refunded_micros: 5 }), null);
  assert.equal(history({ ...partial, amount_refunded_micros: 0 }), null);
  assert.equal(history({ ...full, status: 'partially_refunded' }), null);
});

function exchange(seconds = 300) {
  return { token: 'szl_sess_' + crypto.randomUUID(), expires_at: Math.floor(Date.now() / 1000) + seconds };
}
const ignoreLogout = () => () => {};

test('host rejects malformed, inconsistent, expired or excessive session grants before binding', () => {
  const grant = exchange();
  for (const bad of [null, [], {}, exchange(0), exchange(-1), exchange(3601),
    { ...grant, expires_at: '3600' }, { ...grant, expires_at: Infinity },
    { ...grant, account_id: 'other' }, { ...grant, token: crypto.randomUUID() }]) {
    assert.equal(bindBillingReadSession('acct_a', bad, () => assert.fail('unexpected binding')), null);
  }
  assert.equal(bindBillingReadSession('bad account', grant, ignoreLogout), null);
});

test('host exposes a stable, read-only view without serializing the bearer', () => {
  const grant = exchange();
  const host = bindBillingReadSession('acct_a', grant, ignoreLogout);
  try {
    const view = host.current();
    assert.equal(view, host.current());
    assert.equal(JSON.stringify(host), '{}');
    assert.deepEqual(JSON.parse(JSON.stringify(view)), { accountId: 'acct_a' });
    assert.ok(Object.isFrozen(host) && Object.isFrozen(view));
    const request = billingReadRequest(view, null, new AbortController().signal);
    assert.equal(request.init.headers['x-szl-expected-account'], 'acct_a');
    assert.equal(request.init.headers.authorization, 'Bearer ' + grant.token);
    assert.equal(request.url, '/api/billing/account');
  } finally {
    host.revoke();
  }
});

test('revocation clears stale readers between mounts and leaves an unrelated session alone', () => {
  let logout, detached = 0, events = 0;
  const a = bindBillingReadSession('acct_a', exchange(), fn => {
    logout = fn;
    return () => { detached++; };
  });
  const b = bindBillingReadSession('acct_b', exchange(), ignoreLogout);
  try {
    const old = a.current();
    a.subscribe(() => assert.fail('unmounted'))();
    a.subscribe(() => { events++; });
    logout();
    a.revoke();
    old.invalidate();
    assert.equal(detached, 1);
    assert.equal(events, 1);
    assert.equal(a.current(), undefined);
    assert.equal(old.getToken(), null);
    assert.equal(billingReadRequest(old, null, new AbortController().signal), null);
    assert.equal(b.current().accountId, 'acct_b');
    b.current().invalidate();
    assert.equal(b.current(), undefined);
  } finally {
    a.revoke();
    b.revoke();
  }
});

test('expiry clears subscribed account snapshots and denies held references', t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: now * 1000 });
  const host = bindBillingReadSession('acct_a', exchange(2), ignoreLogout);
  const old = host.current();
  let events = 0;
  host.subscribe(() => { events++; });
  t.mock.timers.tick(1999);
  assert.equal(host.current(), old);
  t.mock.timers.tick(1);
  assert.equal(host.current(), undefined);
  assert.equal(old.getToken(), null);
  assert.equal(events, 1);
});
