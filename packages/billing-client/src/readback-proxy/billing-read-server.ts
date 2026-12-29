/**
 * Same-origin billing reads only. Authorize the platform identity on both calls.
 * A billing Worker credential must never reach the browser as a usable bearer.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { handleBillingRequest, resolveBillingOrigin } from './billing-readback-proxy.ts';

const SESSION = '/api/billing/read-session';
const ACCOUNT = '/api/billing/account';
const TICKET_PREFIX = 'szl_sess_read_';
const TTL = 120;
const HEX = /^[0-9a-f]{64}$/;
const ID = /^[a-zA-Z0-9_-]{1,256}$/;
const WORKER_TOKEN = /^szl_sess_[A-Za-z0-9_-]{43}$/;

type Binding = Readonly<{ userId: string; email: string; accountId: string }>;
export interface BillingReadConfig {
  appOrigin: string;
  authOrigin: string;
  billingOrigin: string;
  identityAssertionKey: string;
  readTicketKey: string;
  bindings: readonly Binding[];
  fetchImpl?: typeof fetch;
}

export function billingConfigFromEnv(env: NodeJS.ProcessEnv): BillingReadConfig {
  let bindings: Binding[] = [];
  try {
    bindings = JSON.parse(env.SZL_BILLING_BINDINGS_JSON ?? '[]');
  } catch {
    // Bad configuration disables the handler, without logging account data.
  }
  return {
    appOrigin: env.SZL_APP_ORIGIN ?? '',
    authOrigin: env.SZL_AUTH_ORIGIN ?? '',
    billingOrigin: env.SZL_BILLING_ORIGIN ?? '',
    identityAssertionKey: env.BILLING_IDENTITY_ASSERTION_KEY ?? '',
    readTicketKey: env.SZL_BILLING_READ_TICKET_KEY ?? '',
    bindings,
  };
}

function validConfig(c: BillingReadConfig): boolean {
  if (
    !c.appOrigin ||
    !c.authOrigin ||
    !c.billingOrigin ||
    typeof c.identityAssertionKey !== 'string' ||
    typeof c.readTicketKey !== 'string' ||
    c.identityAssertionKey.trim() !== c.identityAssertionKey ||
    c.readTicketKey.trim() !== c.readTicketKey ||
    c.identityAssertionKey.length < 32 ||
    c.readTicketKey.length < 32 ||
    c.identityAssertionKey === c.readTicketKey ||
    resolveBillingOrigin(c.authOrigin) !== c.authOrigin ||
    resolveBillingOrigin(c.billingOrigin) !== c.billingOrigin ||
    !Array.isArray(c.bindings) ||
    !c.bindings.length
  )
    return false;
  if (
    resolveBillingOrigin(c.appOrigin) !== c.appOrigin &&
    !/^http:\/\/(?:localhost|127\.0\.0\.1|\[::1\]):[1-9][0-9]{0,4}$/.test(c.appOrigin)
  )
    return false;
  const unique = new Set<string>();
  for (const b of c.bindings) {
    if (
      !b ||
      typeof b.userId !== 'string' ||
      !/^[1-9]\d{0,15}$/.test(b.userId) ||
      !Number.isSafeInteger(Number(b.userId)) ||
      typeof b.accountId !== 'string' ||
      !ID.test(b.accountId) ||
      typeof b.email !== 'string' ||
      b.email.length > 254 ||
      b.email !== b.email.toLowerCase() ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email) ||
      unique.has(b.userId)
    )
      return false;
    unique.add(b.userId);
  }
  return true;
}

function cookie(req: IncomingMessage, name: string): string | undefined {
  const values = (req.headers.cookie ?? '')
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.startsWith(`${name}=`));
  return values.length === 1 ? values[0].slice(name.length + 1) : undefined;
}

function sessionBackoff(res: ServerResponse, response: Response) {
  // Relay only a bounded decimal duration, never a provider body or timestamp.
  const value = response.headers.get('retry-after') ?? '';
  res.setHeader('retry-after', /^(?:[1-9]|[1-5][0-9]|60)$/.test(value) ? value : '60');
  return respond(res, 429);
}

function respond(res: ServerResponse, status: number, body?: unknown) {
  const code =
    status === 401
      ? 'invalid_session'
      : status === 403
        ? 'account_denied'
        : status === 404
          ? 'not_found'
          : status === 405
            ? 'method_not_allowed'
            : status === 400
              ? 'invalid_request'
              : status === 429
                ? 'rate_limited'
                : 'readback_unavailable';
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  res.end(JSON.stringify(body ?? { error: code }));
}

async function boundedJson(response: Response): Promise<Record<string, unknown>> {
  if (
    response.redirected ||
    (response.headers.has('age') && response.headers.get('age') !== '0') ||
    !response.body ||
    !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
  ) {
    throw new Error('Invalid upstream response');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 32_768) {
      void reader.cancel().catch(() => {});
      throw new Error('Oversize upstream response');
    }
    chunks.push(value);
  }
  const body = JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)));
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new Error('Invalid upstream response');
  return body;
}

const now = () => Math.floor(Date.now() / 1000);

function identityAssertion(b: Binding, key: string): string {
  const iat = now();
  const claims = {
    iss: 'szl-verified-identity',
    aud: 'szl-billing',
    // The same verified user shares a budget across every product origin.
    sub: createHmac('sha256', key).update('szl-billing-subject-v1:' + b.userId).digest('hex'),
    account_id: b.accountId,
    email: b.email,
    iat,
    exp: iat + 60,
    jti: randomBytes(24).toString('base64url'),
  };
  const data = `v1.${Buffer.from(JSON.stringify(claims)).toString('base64url')}`;
  return `${data}.${createHmac('sha256', key).update(data).digest('base64url')}`;
}

// Authenticated, opaque ticket. The platform cookie, origin and approved mapping
// are associated data, not browser-supplied claims. No process-local session map.
function ticketContext(c: BillingReadConfig, b: Binding, sid: string) {
  return {
    key: createHash('sha256').update(c.readTicketKey).digest(),
    aad: Buffer.from(
      JSON.stringify([
        'billing-read/v1',
        c.appOrigin,
        c.authOrigin,
        c.billingOrigin,
        sid,
        b.userId,
        b.accountId,
        b.email,
      ]),
    ),
  };
}

function seal(ctx: ReturnType<typeof ticketContext>, token: string, exp: number): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', ctx.key, iv);
  cipher.setAAD(ctx.aad);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify([exp, token])), cipher.final()]);
  return TICKET_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
}

function openTicket(
  ctx: ReturnType<typeof ticketContext>,
  auth: string | undefined,
): string | null {
  const prefix = `Bearer ${TICKET_PREFIX}`;
  if (!auth?.startsWith(prefix)) return null;
  const text = auth.slice(prefix.length);
  if (!/^[A-Za-z0-9_-]{60,480}$/.test(text)) return null;
  try {
    const bytes = Buffer.from(text, 'base64url');
    if (bytes.toString('base64url') !== text) return null;
    const cipher = createDecipheriv('aes-256-gcm', ctx.key, bytes.subarray(0, 12));
    cipher.setAAD(ctx.aad);
    cipher.setAuthTag(bytes.subarray(12, 28));
    const data = Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]);
    const [exp, token] = JSON.parse(data.toString('utf8'));
    if (
      !Number.isSafeInteger(exp) ||
      exp <= now() ||
      exp > now() + TTL ||
      typeof token !== 'string' ||
      !WORKER_TOKEN.test(token)
    )
      return null;
    return token;
  } catch {
    return null;
  }
}

// Called only after the proxy's schema and account checks. The Worker may
// return additional ledger history and internal metadata. Never echo it.
function displaySnapshot(value: unknown, selected: boolean) {
  type Row = Record<string, unknown>;
  const body = value as Row;
  const account = body.account as Row;
  const sub = body.subscription as Row;
  const invoices = body.invoices as Row;
  const subscription = ({ id, status }: Row) => ({ id, status });
  const asOf = body.as_of as number;
  if (asOf > now() + 5 || now() - asOf >= 60) throw new Error('Stale account snapshot');
  return {
    schema_version: body.schema_version,
    as_of: asOf,
    account: { id: account.id, state: account.state },
    subscription: {
      state: sub.state,
      current: sub.current ? subscription(sub.current as Row) : null,
      all: (sub.all as Row[]).map(subscription),
    },
    invoices: {
      state: invoices.state,
      items: (invoices.items as Row[]).map(
        ({ id, status, currency, amount_paid_micros, amount_refunded_micros, received_at }) => ({
          id,
          status,
          currency,
          amount_paid_micros,
          amount_refunded_micros,
          received_at,
        }),
      ),
    },
    ...(selected ? { checkout_attempt: body.checkout_attempt } : {}),
  };
}

export function createBillingReadHandler(c: BillingReadConfig) {
  const configured = validConfig(c);
  const doFetch = c.fetchImpl ?? fetch;
  return async function billingRead(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = req.url ?? '';
    const path = url.split('?')[0];
    if (path !== SESSION && path !== ACCOUNT) return respond(res, 404);
    const issue = path === SESSION;
    const method = issue ? 'POST' : 'GET';
    if (req.method !== method) {
      res.setHeader('allow', method);
      return respond(res, 405);
    }
    if (
      req.headers['transfer-encoding'] ||
      (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0') ||
      (issue
        ? url !== SESSION
        : url !== ACCOUNT &&
          !/^\/api\/billing\/account\?checkout_attempt_id=[A-Za-z0-9_-]{1,128}$/.test(url))
    ) {
      return respond(res, 400);
    }
    if (!configured) return respond(res, 503);

    const abort = new AbortController();
    const signal = AbortSignal.any([AbortSignal.timeout(7_000), abort.signal]);
    const disconnect = () => abort.abort();
    res.once('close', disconnect);
    try {
      if (
        req.headers.host !== new URL(c.appOrigin).host ||
        ((issue || req.headers.origin !== undefined) && req.headers.origin !== c.appOrigin) ||
        (req.headers['sec-fetch-site'] !== undefined &&
          req.headers['sec-fetch-site'] !== 'same-origin')
      ) {
        return respond(res, 403);
      }
      const sid = cookie(req, '__Host-sid');
      if (!sid || !HEX.test(sid)) return respond(res, 401);
      if (issue) {
        const csrf = cookie(req, 'csrf_token');
        const header = req.headers['x-csrf-token'];
        if (
          req.headers['x-szl-billing-read'] !== '1' ||
          req.headers.authorization ||
          !csrf ||
          !HEX.test(csrf) ||
          typeof header !== 'string' ||
          !HEX.test(header) ||
          !timingSafeEqual(Buffer.from(header), Buffer.from(csrf))
        )
          return respond(res, 403);
      } else if (!req.headers.authorization?.startsWith(`Bearer ${TICKET_PREFIX}`)) {
        return respond(res, 401);
      }

      // Forward only the canonical platform cookie to the configured auth origin.
      const auth = await doFetch(`${c.authOrigin}/api/auth/user`, {
        method: 'GET',
        headers: { cookie: `__Host-sid=${sid}`, accept: 'application/json' },
        redirect: 'error',
        cache: 'no-store',
        signal,
      });
      if (issue && auth.status === 429) return sessionBackoff(res, auth);
      if (auth.status !== 200) {
        return respond(res, [401, 403, 429].includes(auth.status) ? auth.status : 503);
      }
      const { user } = await boundedJson(auth);
      signal.throwIfAborted();
      if (user === null) return respond(res, 401);
      if (!user || typeof user !== 'object' || Array.isArray(user)) return respond(res, 503);
      const u = user as Record<string, unknown>;
      if (
        !Number.isSafeInteger(u.id) ||
        Number(u.id) <= 0 ||
        typeof u.displayName !== 'string' ||
        !Array.isArray(u.roles) ||
        !u.roles.every((role) => typeof role === 'string')
      )
        return respond(res, 503);
      const b = c.bindings.find((entry) => entry.userId === String(u.id));
      if (
        !b ||
        u.email !== b.email ||
        u.emailVerified === false ||
        u.isDemo === true ||
        u.disabled === true ||
        u.suspended === true
      )
        return respond(res, 403);
      const ctx = ticketContext(c, b, sid);

      if (issue) {
        signal.throwIfAborted();
        const response = await doFetch(`${c.billingOrigin}/billing/session`, {
          method: 'POST',
          redirect: 'error',
          cache: 'no-store',
          signal,
          headers: {
            'content-type': 'application/json',
            accept: 'application/json',
            'x-szl-identity-assertion': identityAssertion(b, c.identityAssertionKey),
          },
          body: JSON.stringify({ account_id: b.accountId, email: b.email }),
        });
        if (response.status === 429) return sessionBackoff(res, response);
        if (response.status !== 201) {
          return respond(res, [403, 404].includes(response.status) ? 403 : 503);
        }
        const { token, expires_at: expiry } = await boundedJson(response);
        signal.throwIfAborted();
        if (
          typeof token !== 'string' ||
          !WORKER_TOKEN.test(token) ||
          typeof expiry !== 'number' ||
          !Number.isSafeInteger(expiry) ||
          expiry <= now()
        )
          return respond(res, 503);
        const expiresAt = Math.min(now() + TTL, expiry);
        return respond(res, 200, {
          accountId: b.accountId,
          token: seal(ctx, token, expiresAt),
          expiresAt,
        });
      }

      const token = openTicket(ctx, req.headers.authorization);
      if (!token) return respond(res, 401);
      if (req.headers['x-szl-expected-account'] !== b.accountId) return respond(res, 403);
      signal.throwIfAborted();
      const result = await handleBillingRequest(
        {
          method: 'GET',
          url,
          authorization: `Bearer ${token}`,
          expectedAccount: b.accountId,
        },
        {
          billingOrigin: c.billingOrigin,
          redirectOrigins: undefined,
          fetchImpl: (target, init) => doFetch(target, { ...init, signal, cache: 'no-store' }),
        },
      );
      signal.throwIfAborted();
      return respond(
        res,
        result.status,
        result.status === 200 ? displaySnapshot(result.body, url !== ACCOUNT) : undefined,
      );
    } catch {
      if (!res.destroyed && !res.headersSent) respond(res, 503);
    } finally {
      res.removeListener('close', disconnect);
    }
  };
}
