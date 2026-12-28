/** Display evidence only. A reported status never grants access or verifies settlement. */
export const CHECKOUT_WINDOW_MS = 60_000;
export const SNAPSHOT_TTL_MS = 60_000;
const SUB_STATUSES = new Set([
  'active', 'trialing', 'past_due', 'canceled', 'incomplete', 'incomplete_expired', 'unpaid', 'paused',
]);
// Local billing-account-readback/v1 rows use the ledger states from
// szl-billing migration 0004. They are not raw Stripe Invoice objects.
const INVOICE_STATUSES = new Set(['paid', 'payment_failed', 'partially_refunded', 'refunded']);
const ATTEMPT_STATES = new Set(['created', 'pending', 'paid', 'failed', 'canceled', 'expired']);
const record = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const identifier = (v: unknown): v is string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(v);
const nonnegative = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

export function checkoutReturn(url: URL) {
  const returns = url.searchParams.getAll('checkout');
  const ids = url.searchParams.getAll('checkout_attempt_id');
  const received = returns.length > 0;
  const attemptId = returns.length === 1 && returns[0] === 'success' &&
    ids.length === 1 && /^[A-Za-z0-9_-]{1,128}$/.test(ids[0]) ? ids[0] : null;
  return { received, attemptId };
}

function checkoutState(value: unknown, expected: string | null) {
  if (!expected || !record(value) || value.requested_id !== expected ||
      value.redirect_proves_payment !== false || typeof value.state !== 'string' ||
      !ATTEMPT_STATES.has(value.state)) return null;
  const a = value.attempt;
  if (!record(a) || a.state !== value.state || a.redirect_proves_payment !== false ||
      (a.id !== expected && a.stripe_checkout_session_id !== expected)) return null;
  return value.state;
}

export function checkoutPollInterval(deadline: number | null, now: number, state: string | null) {
  if (state !== 'created' && state !== 'pending') return false;
  return deadline !== null && deadline - now > 5000 ? 5000 : false;
}

function subscriptionView(value: unknown) {
  if (!record(value) || !Array.isArray(value.all)) return null;
  const current = value.current;
  if (value.all.length === 0) {
    return value.state === 'empty' && current === null ? { state: 'empty' as const, status: 'None' } : null;
  }
  if (value.state !== 'reported') return null;
  const rows = new Map<string, string>();
  let hasActive = false;
  for (const row of value.all) {
    if (!record(row) || !identifier(row.id) || rows.has(row.id) ||
        typeof row.status !== 'string' || !SUB_STATUSES.has(row.status)) return null;
    rows.set(row.id, row.status);
    if (row.status === 'active' || row.status === 'trialing') {
      if (hasActive) return null;
      hasActive = true;
    }
  }
  if (current === null) {
    // The service returns no current row when there is only inactive history.
    if (hasActive || [...rows.values()].some(s => s === 'past_due' || s === 'unpaid')) return null;
    return { state: 'history' as const, status: 'No current subscription' };
  }
  if (!record(current) || !identifier(current.id) || typeof current.status !== 'string' ||
      rows.get(current.id) !== current.status) return null;
  const active = current.status === 'active' || current.status === 'trialing';
  if (active !== hasActive || (!active && current.status !== 'past_due' && current.status !== 'unpaid')) return null;
  return { state: active ? 'current' as const : 'delinquent' as const, status: current.status };
}

function invoiceView(value: unknown, asOf: number) {
  if (!record(value) || !Array.isArray(value.items) || value.items.length > 100 ||
      value.state !== (value.items.length === 0 ? 'empty' : 'reported')) return null;
  const events = new Set<string>();
  const invoices: { amount: string; created: number; status: string }[] = [];
  for (const row of value.items) {
    if (!record(row) || !identifier(row.id) ||
        typeof row.status !== 'string' || !INVOICE_STATUSES.has(row.status) ||
        typeof row.currency !== 'string' || !/^[a-zA-Z]{3}$/.test(row.currency) ||
        !nonnegative(row.amount_paid_micros) || !nonnegative(row.amount_refunded_micros) ||
        row.amount_refunded_micros > row.amount_paid_micros ||
        !nonnegative(row.received_at) || row.received_at > asOf) return null;
    // A failed attempt followed by payment has two rows under one invoice id.
    const event = row.id + ':' + row.status;
    if (events.has(event)) return null;
    events.add(event);
    if (row.status === 'payment_failed' && row.amount_paid_micros !== 0) return null;
    if (row.status === 'refunded' && (row.amount_refunded_micros === 0 ||
        row.amount_refunded_micros !== row.amount_paid_micros)) return null;
    if (row.status === 'partially_refunded' && (row.amount_refunded_micros === 0 ||
        row.amount_refunded_micros >= row.amount_paid_micros)) return null;
    // Preserve exact units and distinguish historical amount from refunds.
    const amount = (micros: number) => {
      const digits = String(micros).padStart(7, '0');
      const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
      return digits.slice(0, -6) + '.' + fraction + ' ' + String(row.currency).toUpperCase();
    };
    const refund = row.amount_refunded_micros > 0 ? ' · Refunded ' + amount(row.amount_refunded_micros) : '';
    invoices.push({
      amount: row.status === 'payment_failed' ? 'Payment failed' : 'Paid ' + amount(row.amount_paid_micros) + refund,
      created: row.received_at,
      status: row.status,
    });
  }
  return invoices.slice(0, 10);
}

export function accountView(
  value: unknown, expectedAttempt: string | null, now: number, expectedAccount?: string,
) {
  if (!record(value) || value.schema_version !== 'billing-account-readback/v1' ||
      !record(value.account) || !identifier(value.account.id) || value.account.state !== 'reported' ||
      (expectedAccount !== undefined && value.account.id !== expectedAccount) ||
      !nonnegative(value.as_of) || !Number.isFinite(now)) return null;
  const asOf = value.as_of * 1000;
  if (asOf > now + 5_000 || now - asOf >= SNAPSHOT_TTL_MS) return null;
  return {
    asOf,
    subscription: subscriptionView(value.subscription),
    invoices: invoiceView(value.invoices, value.as_of),
    attempt: checkoutState(value.checkout_attempt, expectedAttempt),
  };
}

export function readError(status?: number | 'unconfigured') {
  switch (status) {
    case 'unconfigured': return 'Billing information is unavailable in this app.';
    case 401: return 'Sign in again to read billing information.';
    case 403: return 'Access to this billing account was denied.';
    case 404: return 'The billing account or read route could not be found.';
    case 429: return 'The billing service is rate limited. Try again later.';
    case 503: return 'The billing service is temporarily unavailable.';
    default: return 'No current billing information could be confirmed.';
  }
}

/** Issued by the host's authenticated account flow. Replace the object at sign-out
 * or account change. The short-lived credential stays out of URLs and cache keys. */
export type BillingReadSession = Readonly<{
  invalidate?: () => void;
  accountId: string;
  getToken: () => string | null;
}>;

const SESSION_TOKEN = /^szl_sess_[A-Za-z0-9_-]{16,512}$/;

export function billingReadRequest(
  session: BillingReadSession | undefined,
  attempt: string | null,
  signal: AbortSignal,
) {
  if (!session || !identifier(session.accountId) || signal.aborted) return null;
  if (attempt !== null && !/^[A-Za-z0-9_-]{1,128}$/.test(attempt)) return null;
  const token = session.getToken();
  if (typeof token !== 'string' || !SESSION_TOKEN.test(token)) return null;
  const url = '/api/billing/account' + (attempt ? '?checkout_attempt_id=' + encodeURIComponent(attempt) : '');
  const init: RequestInit = {
    method: 'GET',
    mode: 'same-origin',
    redirect: 'error',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal,
    headers: {
      authorization: 'Bearer ' + token,
      'x-szl-expected-account': session.accountId,
      accept: 'application/json',
    },
  };
  return { url, init };
}

export type BillingHostSession = Readonly<{
  current: () => BillingReadSession | undefined;
  subscribe: (notify: () => void) => () => void;
  revoke: () => void;
}>;

/**
 * Consume the response of the trusted host's successful account exchange.
 * The expected account is a local consistency check. The Worker authenticates
 * each read. Never put the exchange body in React state or browser storage.
 */
export function bindBillingReadSession(
  accountId: string,
  issued: unknown,
  onRevoke: (revoke: () => void) => () => void,
): BillingHostSession | null {
  if (!identifier(accountId) || !record(issued) ||
      ('account_id' in issued && issued.account_id !== accountId) ||
      !nonnegative(issued.expires_at) || typeof issued.token !== 'string' ||
      !SESSION_TOKEN.test(issued.token)) return null;
  const deadline = issued.expires_at * 1000;
  const remaining = deadline - Date.now();
  // The account session lifetime in szl-billing is one hour.
  if (remaining <= 0 || remaining > 3_600_000) return null;

  let token: string | null = issued.token;
  const listeners = new Set<() => void>();
  const revoke = () => {
    if (token === null) return;
    token = null;
    clearTimeout(expiry);
    detach();
    const pending = [...listeners];
    listeners.clear();
    for (const notify of pending) notify();
  };
  const expiry = setTimeout(revoke, remaining);
  let detach: () => void = () => {};
  detach = onRevoke(revoke);
  if (token === null) detach();

  const getToken = () => Date.now() < deadline ? token : null;
  const session = Object.freeze({ accountId, getToken, invalidate: revoke });
  const current = () => getToken() === null ? undefined : session;
  return Object.freeze({
    current,
    revoke,
    subscribe(notify: () => void) {
      if (current()) listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  });
}
