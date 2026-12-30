/**
 * Platform billing readback proxy.
 *
 * The platform Express API (artifacts/api-server) was deleted on 2026-05-02
 * (3d6e07381), so nothing in this repository serves /api/billing/*. The
 * canonical billing service is szl-holdings/szl-billing, whose main branch
 * exposes one session-authenticated read: GET /billing/account
 * (schema billing-account-readback/v1).
 *
 * This module is the platform side of that contract:
 *   GET /api/billing/account              -> canonical projection, scoped attempt status on selection
 *   GET /api/billing/subscription-status  -> BillingAccount subscription shape
 *   GET /api/billing/stripe-invoices      -> BillingAccount invoice array
 *   GET /api/billing/invoices             -> alias of stripe-invoices
 *
 * Rules:
 *   - Identity is only a forwarded "Authorization: Bearer szl_sess_..." session.
 *     Cookies, platform tokens, and query email are never identity.
 *   - Only GET /api/billing/account can forward one bounded checkout_attempt_id.
 *   - Expected account selectors are local consistency checks, never identity.
 *     Reject ?email= and discard all other query data. A selector is never identity.
 *   - Preserve upstream 401/403/404 and sanitize 429 with a bounded delay.
 *     Other failures are 503, never a free plan or an empty invoice list.
 *   - Checkout and portal redirects are checked against BILLING_REDIRECT_ORIGINS
 *     before any upstream call. An unset or malformed allowlist fails closed.
 */

import http from 'node:http';

export const ACCOUNT_READBACK_SCHEMA = 'billing-account-readback/v1';

const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,256}$/;
const SESSION = /^Bearer szl_sess_[A-Za-z0-9_-]{16,512}$/;
const SUBSCRIPTION_STATUSES = new Set([
  'active',
  'trialing',
  'past_due',
  'canceled',
  'incomplete',
  'incomplete_expired',
  'unpaid',
  'paused',
]);
const ENTITLED_STATUSES = new Set(['active', 'trialing']);
const MAX_BODY_BYTES = 1_000_000;
const UPSTREAM_TIMEOUT_MS = 8_000;

const READ_ROUTES = new Map<string, 'account' | 'subscription' | 'invoices'>([
  ['/api/billing/account', 'account'],
  ['/api/billing/subscription-status', 'subscription'],
  ['/api/billing/stripe-invoices', 'invoices'],
  ['/api/billing/invoices', 'invoices'],
]);

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export interface BillingProxyConfig {
  /** Origin of szl-billing, for example https://billing.example.com. No path. */
  billingOrigin: string | undefined;
  /** Comma-separated https origins allowed for checkout and portal redirects. */
  redirectOrigins: string | undefined;
  fetchImpl?: typeof fetch;
}

export interface ProxyResult {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

function jsonResult(
  status: number,
  body: unknown,
  extra: Record<string, string> = {},
): ProxyResult {
  return {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...extra,
    },
    body,
  };
}

// Relay only decimal seconds, never a provider body, timestamp or other header.
export function billingRetryDelay(response: Response): string {
  const value = response.headers.get('retry-after') ?? '';
  void response.body?.cancel().catch(() => {});
  return /^(?:[1-9]|[1-5][0-9]|60)$/.test(value) ? value : '60';
}

function parseHttpsOrigin(value: string): string | null {
  if (value.length === 0 || value.length > 300 || /[\s\\]/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return null;
  if (url.origin !== value.replace(/\/$/, '')) return null;
  return url.origin;
}

/** Returns the configured billing origin, or null when it is missing or unsafe. */
export function resolveBillingOrigin(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  return parseHttpsOrigin(raw.trim());
}

export type AllowlistResult =
  | { ok: true; origins: Set<string> }
  | { ok: false; reason: 'redirect_allowlist_unconfigured' | 'redirect_allowlist_invalid' };

/** Parses BILLING_REDIRECT_ORIGINS. Every entry must be a bare https origin. */
export function parseRedirectAllowlist(raw: string | undefined): AllowlistResult {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { ok: false, reason: 'redirect_allowlist_unconfigured' };
  }
  const origins = new Set<string>();
  for (const part of raw.split(',')) {
    const item = part.trim();
    if (item === '') return { ok: false, reason: 'redirect_allowlist_invalid' };
    const origin = parseHttpsOrigin(item);
    if (origin === null) return { ok: false, reason: 'redirect_allowlist_invalid' };
    origins.add(origin);
  }
  return { ok: true, origins };
}

/** Validates one redirect URL against the allowlist. */
export function checkRedirectUrl(
  raw: string | undefined,
  candidate: unknown,
): { ok: true } | { ok: false; status: number; error: string } {
  const allowlist = parseRedirectAllowlist(raw);
  if (!allowlist.ok) return { ok: false, status: 503, error: allowlist.reason };
  if (
    typeof candidate !== 'string' ||
    candidate.length === 0 ||
    candidate.length > 2000 ||
    /[\s\\]/.test(candidate)
  ) {
    return { ok: false, status: 400, error: 'invalid_url' };
  }
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, status: 400, error: 'invalid_url' };
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
    return { ok: false, status: 400, error: 'invalid_url' };
  }
  if (!allowlist.origins.has(url.origin)) {
    return { ok: false, status: 400, error: 'redirect_not_allowed' };
  }
  return { ok: true };
}

const REDIRECT_FIELDS: Record<string, string[]> = {
  '/api/billing/checkout': ['success_url', 'cancel_url'],
  '/api/billing/subscribe': ['success_url', 'cancel_url'],
  '/api/billing/portal': ['return_url'],
};

function validSubscription(value: unknown): value is Json {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.status === 'string' &&
    SUBSCRIPTION_STATUSES.has(value.status)
  );
}

/** Validates the canonical upstream projection. Returns null when malformed. */
export function validateAccountProjection(value: unknown): Json | null {
  if (!isRecord(value) || value.schema_version !== ACCOUNT_READBACK_SCHEMA) return null;
  if (!Number.isSafeInteger(value.as_of) || (value.as_of as number) < 0) return null;
  if (!isRecord(value.account) || value.account.state !== 'reported' ||
      typeof value.account.id !== 'string' || !ACCOUNT_ID.test(value.account.id)) return null;
  const sub = value.subscription;
  if (!isRecord(sub) || (sub.state !== 'empty' && sub.state !== 'reported')) return null;
  if (!Array.isArray(sub.all) || !sub.all.every(validSubscription)) return null;
  if (sub.state === 'empty' && (sub.all.length !== 0 || sub.current !== null)) return null;
  if (sub.state === 'reported' && sub.all.length === 0) return null;
  const unique = new Set(sub.all.map(row => row.id));
  if (unique.size !== sub.all.length) return null;
  const live = sub.all.filter(row => ENTITLED_STATUSES.has(row.status as string));
  if (live.length > 1) return null;
  // The upstream prioritises a unique active/trialing row, then the first
  // delinquent row in server order. Inactive history alone has no current row.
  const expected = live[0] ?? sub.all.find(row => row.status === 'past_due' || row.status === 'unpaid');
  if (expected) {
    if (!validSubscription(sub.current) || sub.current.id !== expected.id ||
        sub.current.status !== expected.status ||
        sub.current.current_period_end !== expected.current_period_end) return null;
  } else if (sub.current !== null) return null;
  const inv = value.invoices;
  if (!isRecord(inv) || (inv.state !== 'empty' && inv.state !== 'reported')) return null;
  if (!Array.isArray(inv.items) || inv.items.length > 100) return null;
  if (inv.state === 'empty' && inv.items.length !== 0) return null;
  if (inv.state === 'reported' && inv.items.length === 0) return null;
  // The billing ledger has a unique index on (stripe_invoice_id, status).
  // One payment failure and a later successful collection may share an id.
  const invoiceEvents = new Set<string>();
  for (const item of inv.items) {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id.length === 0) return null;
    if (typeof item.status !== 'string' || !['paid', 'payment_failed', 'refunded', 'partially_refunded'].includes(item.status)) return null;
    const event = JSON.stringify([item.id, item.status]);
    if (invoiceEvents.has(event)) return null;
    invoiceEvents.add(event);
    if (typeof item.currency !== 'string' || !/^[a-zA-Z]{3}$/.test(item.currency)) return null;
    if (!Number.isSafeInteger(item.amount_paid_micros) || (item.amount_paid_micros as number) < 0)
      return null;
    const paid = item.amount_paid_micros as number;
    const refund = item.amount_refunded_micros;
    if (typeof refund !== 'number' || !Number.isSafeInteger(refund) || refund < 0 || refund > paid) return null;
    if (item.status === 'payment_failed' && paid !== 0) return null;
    if (item.status === 'refunded' && (refund === 0 || refund !== paid)) return null;
    if (item.status === 'partially_refunded' && (refund === 0 || refund >= paid)) return null;
    if (item.paid_at != null && (!Number.isSafeInteger(item.paid_at) || (item.paid_at as number) < 0)) return null;
    if (!Number.isSafeInteger(item.received_at) || (item.received_at as number) < 0) return null;
  }
  return value;
}

function periodEnd(row: Json): { currentPeriodEnd?: number } {
  return Number.isSafeInteger(row.current_period_end)
    ? { currentPeriodEnd: row.current_period_end as number }
    : {};
}

/** BillingAccount subscription shape. Entitlement requires an active or trialing current row. */
export function subscriptionView(projection: Json): Json {
  const sub = projection.subscription as Json;
  const all = sub.all as Json[];
  const current = sub.current as Json | null;
  const entitled = current !== null && ENTITLED_STATUSES.has(current.status as string);
  return {
    schema_version: ACCOUNT_READBACK_SCHEMA,
    as_of: projection.as_of,
    state: sub.state,
    subscribed: entitled,
    subscription:
      current === null ? null : { id: current.id, status: current.status, ...periodEnd(current) },
    allSubscriptions: all.map((row) => ({ id: row.id, status: row.status, ...periodEnd(row) })),
  };
}

/**
 * BillingAccount invoice array. amount_paid is whole cents; micros that are not
 * a whole number of cents make the read unavailable rather than rounded.
 */
export function invoiceView(projection: Json): unknown[] | null {
  const items = (projection.invoices as Json).items as Json[];
  const out: unknown[] = [];
  for (const row of items) {
    const micros = row.amount_paid_micros as number;
    if (micros % 10_000 !== 0) return null;
    out.push({
      id: row.id,
      status: row.status,
      currency: row.currency,
      amount_paid: micros / 10_000,
      created: row.paid_at ?? row.received_at,
    });
  }
  return out;
}

function sessionHeader(authorization: string | undefined): string | null {
  if (typeof authorization !== 'string') return null;
  const value = authorization.trim();
  return SESSION.test(value) ? value : null;
}

async function readUpstreamJson(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('upstream_body_missing');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0;
  let text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > MAX_BODY_BYTES) throw new Error('upstream_body_too_large');
      text += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

const ATTEMPT_STATES = new Set(['created', 'pending', 'paid', 'failed', 'canceled', 'expired']);

/** The upstream session is authoritative. Do not search or expose the entire
 * history, provider IDs or event metadata to answer a selected status read. */
function selectedAccountView(projection: Json, requested: string): Json {
  const selected = projection.checkout_attempt;
  const view = { ...projection };
  delete view.checkout;
  view.checkout_attempt = {
    requested_id: requested,
    state: 'unavailable',
    redirect_proves_payment: false,
  };
  if (!isRecord(selected) || selected.requested_id !== requested ||
      selected.redirect_proves_payment !== false || typeof selected.state !== 'string' ||
      !ATTEMPT_STATES.has(selected.state)) return view;
  const row = selected.attempt;
  if (!isRecord(row) || row.state !== selected.state || row.redirect_proves_payment !== false)
    return view;
  const match = row.id === requested ? 'id'
    : row.stripe_checkout_session_id === requested ? 'stripe_checkout_session_id' : null;
  if (!match) return view;
  view.checkout_attempt = {
    requested_id: requested,
    state: selected.state,
    redirect_proves_payment: false,
    attempt: { [match]: requested, state: selected.state, redirect_proves_payment: false },
  };
  return view;
}

export async function handleBillingRequest(
  input: { method: string; url: string; authorization?: string; expectedAccount?: string; body?: unknown },
  config: BillingProxyConfig,
): Promise<ProxyResult> {
  let url: URL;
  try {
    url = new URL(input.url, 'http://platform.invalid');
  } catch {
    return jsonResult(400, { error: 'invalid_url' });
  }
  const path = url.pathname;

  const redirectFields = REDIRECT_FIELDS[path];
  if (redirectFields) {
    if (input.method !== 'POST') {
      return jsonResult(405, { error: 'method_not_allowed' }, { allow: 'POST' });
    }
    if (!isRecord(input.body)) return jsonResult(400, { error: 'invalid_json' });
    for (const field of redirectFields) {
      const verdict = checkRedirectUrl(config.redirectOrigins, input.body[field]);
      if (!verdict.ok) return jsonResult(verdict.status, { error: verdict.error });
    }
    return forwardPost(path.replace(/^\/api/, ''), input, config);
  }

  const view = READ_ROUTES.get(path);
  if (!view) return jsonResult(404, { error: 'not_found' });
  if (input.method !== 'GET')
    return jsonResult(405, { error: 'method_not_allowed' }, { allow: 'GET' });
  if (url.searchParams.has('email')) return jsonResult(400, { error: 'email_query_not_identity' });

  const session = sessionHeader(input.authorization);
  if (session === null) return jsonResult(401, { error: 'invalid_session' });

  const accounts = url.searchParams.getAll('account_id');
  const expectedAccount = input.expectedAccount ?? accounts[0];
  if (accounts.length > 1 || (expectedAccount !== undefined && !ACCOUNT_ID.test(expectedAccount)) ||
      (accounts.length === 1 && accounts[0] !== expectedAccount)) {
    return jsonResult(400, { error: 'invalid_account_selector' });
  }
  const selectors = url.searchParams.getAll('checkout_attempt_id');
  if (selectors.length && (view !== 'account' || selectors.length !== 1 ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(selectors[0]))) {
    return jsonResult(400, { error: 'invalid_checkout_attempt_id' });
  }
  const selector = selectors[0];
  const origin = resolveBillingOrigin(config.billingOrigin);
  if (origin === null) {
    return jsonResult(503, {
      error: 'billing_origin_unconfigured',
      schema_version: ACCOUNT_READBACK_SCHEMA,
    });
  }

  const doFetch = config.fetchImpl ?? fetch;
  let response: Response;
  try {
    const endpoint = new URL('/billing/account', origin);
    if (selector) endpoint.searchParams.set('checkout_attempt_id', selector);
    response = await doFetch(endpoint.href, {
      method: 'GET',
      headers: { authorization: session, accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return jsonResult(503, {
      error: 'readback_unavailable',
      schema_version: ACCOUNT_READBACK_SCHEMA,
    });
  }

  if (response.status === 429) {
    return jsonResult(429, { error: 'rate_limited' }, { 'retry-after': billingRetryDelay(response) });
  }
  if ([401, 403, 404].includes(response.status)) {
    let code =
      response.status === 401
        ? 'invalid_session'
        : response.status === 403
          ? 'account_mismatch'
          : 'unknown_account';
    try {
      const body = await readUpstreamJson(response);
      if (isRecord(body) && typeof body.error === 'string' && /^[a-z_]{1,64}$/.test(body.error))
        code = body.error;
    } catch {
      // keep the status-derived code
    }
    return jsonResult(response.status, { error: code });
  }
  if (response.status !== 200) {
    return jsonResult(503, {
      error: 'readback_unavailable',
      schema_version: ACCOUNT_READBACK_SCHEMA,
    });
  }

  let projection: Json | null = null;
  try {
    projection = validateAccountProjection(await readUpstreamJson(response));
  } catch {
    projection = null;
  }
  if (projection === null) {
    return jsonResult(503, {
      error: 'readback_unavailable',
      schema_version: ACCOUNT_READBACK_SCHEMA,
    });
  }

  if (expectedAccount !== undefined && (projection.account as Json).id !== expectedAccount) {
    return jsonResult(403, { error: 'account_mismatch' });
  }
  if (view === 'account') {
    return jsonResult(200, selector ? selectedAccountView(projection, selector) : projection);
  }
  if (view === 'subscription') return jsonResult(200, subscriptionView(projection));
  const invoices = invoiceView(projection);
  if (invoices === null) {
    return jsonResult(503, {
      error: 'readback_unavailable',
      schema_version: ACCOUNT_READBACK_SCHEMA,
    });
  }
  return jsonResult(200, invoices);
}

async function forwardPost(
  upstreamPath: string,
  input: { authorization?: string; body?: unknown },
  config: BillingProxyConfig,
): Promise<ProxyResult> {
  const origin = resolveBillingOrigin(config.billingOrigin);
  if (origin === null) return jsonResult(503, { error: 'billing_origin_unconfigured' });
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  };
  const session = sessionHeader(input.authorization);
  if (session !== null) headers.authorization = session;
  const doFetch = config.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(origin + upstreamPath, {
      method: 'POST',
      headers,
      body: JSON.stringify(input.body),
      redirect: 'error',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return jsonResult(503, { error: 'billing_unavailable' });
  }
  try {
    return jsonResult(response.status, await readUpstreamJson(response));
  } catch {
    return jsonResult(503, { error: 'billing_unavailable' });
  }
}

async function readBody(req: http.IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 64 * 1024) throw new Error('body_too_large');
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return undefined;
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export function createBillingProxyServer(config: BillingProxyConfig): http.Server {
  return http.createServer(async (req, res) => {
    let body: unknown;
    try {
      if (req.method === 'POST') body = await readBody(req);
    } catch {
      res.writeHead(400, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(JSON.stringify({ error: 'invalid_json' }));
      return;
    }
    const expectedAccount = req.headers['x-szl-expected-account'];
    const result = await handleBillingRequest(
      {
        method: req.method ?? 'GET',
        url: req.url ?? '/',
        expectedAccount: Array.isArray(expectedAccount) ? '' : expectedAccount,
        authorization:
          typeof req.headers.authorization === 'string' ? req.headers.authorization : undefined,
        body,
      },
      config,
    );
    res.writeHead(result.status, result.headers);
    res.end(JSON.stringify(result.body));
  });
}

const entry = process.argv[1] ?? '';
if (entry.endsWith('billing-readback-proxy.ts') || entry.endsWith('billing-readback-proxy.js')) {
  const port = Number(process.env.PORT ?? '8080');
  const server = createBillingProxyServer({
    billingOrigin: process.env.SZL_BILLING_ORIGIN,
    redirectOrigins: process.env.BILLING_REDIRECT_ORIGINS,
  });
  server.listen(port, '0.0.0.0');
}
