import type { BillingHostSession } from './billing-readback';

export type BillingExchange =
  | { state: 'failed'; status?: number; retryAfter?: number }
  | { state: 'ready'; session: BillingHostSession; expiresAtMs: number };

const failed = (status?: number): BillingExchange => ({ state: 'failed', status });

export function billingRetryAfter(response: Response): number | undefined {
  const seconds = response.headers.get('retry-after') ?? '';
  return /^(?:[1-9]|[1-5][0-9]|60)$/.test(seconds) ? Number(seconds) : undefined;
}

// Only the same-origin server selects the billing account. A platform login
// cookie is never converted to a bearer by the browser.
export async function exchangeBillingSession(
  signal: AbortSignal,
  readCsrf: () => string | null,
  request: typeof fetch = fetch,
): Promise<BillingExchange> {
  const options: RequestInit = {
    mode: 'same-origin', credentials: 'same-origin', redirect: 'error',
    cache: 'no-store', referrerPolicy: 'no-referrer', signal,
  };
  try {
    if (signal.aborted) return failed();
    let csrf = readCsrf();
    if (!csrf) {
      const seed = await request('/api/csrf-token', { ...options, method: 'GET' });
      if (!seed.ok || signal.aborted) return failed(seed.status);
      csrf = readCsrf();
    }
    if (!csrf || !/^[a-f0-9]{64}$/.test(csrf)) return failed(403);
    const response = await request('/api/billing/read-session', {
      ...options, method: 'POST',
      headers: { accept: 'application/json', 'x-szl-billing-read': '1', 'x-csrf-token': csrf },
    });
    if (signal.aborted) return failed();
    if (response.status === 429) {
      const retryAfter = billingRetryAfter(response);
      if (retryAfter !== undefined) return { state: 'failed', status: 429, retryAfter };
    }
    if (response.status !== 200) return failed(response.status);
    if (response.redirected ||
        !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '') ||
        !response.headers.get('cache-control')?.split(',').some(d => d.trim().toLowerCase() === 'no-store')) {
      return failed();
    }
    const body: unknown = await response.json();
    if (signal.aborted || !body || typeof body !== 'object' ||
        Array.isArray(body) || Object.keys(body).length !== 3) return failed();
    const { accountId, token, expiresAt } = body as Record<string, unknown>;
    const now = Date.now();
    if (typeof accountId !== 'string' || !/^[A-Za-z0-9_-]{1,256}$/.test(accountId) ||
        typeof token !== 'string' || !/^szl_sess_[A-Za-z0-9_-]{16,512}$/.test(token) ||
        typeof expiresAt !== 'number' || !Number.isSafeInteger(expiresAt) ||
        expiresAt * 1000 <= now || expiresAt * 1000 > now + 300_000) return failed();
    const expiresAtMs = expiresAt * 1000;
    const session: BillingHostSession = {
      accountId, expiresAtSeconds: expiresAt, transport: 'platform',
      getToken: () => !signal.aborted && Date.now() < expiresAtMs ? token : null,
    };
    return { state: 'ready', session, expiresAtMs };
  } catch {
    // Never surface an upstream body, exception, or credential to the user.
    return failed();
  }
}
