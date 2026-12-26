/** UI evidence only: no redirect or cached error grants entitlement. */
export type Readback = 'demo' | 'pending' | 'unavailable' | 'free' | 'reported';
const records = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const statuses = new Set(['active', 'trialing', 'past_due', 'canceled', 'incomplete', 'incomplete_expired', 'unpaid', 'paused']);
function subscription(value: unknown): boolean {
  return records(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.status === 'string' && statuses.has(value.status);
}
export function subscriptionReadback(data: unknown, pending: boolean, failed: boolean, demo: boolean): Readback {
  if (demo) return 'demo';
  if (failed) return 'unavailable';
  if (pending) return 'pending';
  if (!records(data) || !Array.isArray(data.allSubscriptions) ||
      !data.allSubscriptions.every(subscription)) return 'unavailable';
  if (data.subscribed === false && data.subscription === null &&
      data.allSubscriptions.length === 0) return 'free';
  if (data.subscribed === true && subscription(data.subscription)) return 'reported';
  return 'unavailable';
}
export function invoiceReadback(data: unknown, pending: boolean, failed: boolean, demo: boolean): 'demo' | 'pending' | 'unavailable' | 'reported' {
  if (demo) return 'demo';
  if (failed) return 'unavailable';
  if (pending) return 'pending';
  if (!Array.isArray(data) || !data.every(v => records(v) &&
      typeof v.id === 'string' && typeof v.status === 'string' &&
      Number.isSafeInteger(v.amount_paid) && typeof v.currency === 'string' &&
      /^[a-zA-Z]{3}$/.test(v.currency) && typeof v.created === 'number' &&
      Number.isSafeInteger(v.created) && v.created >= 0 && v.created <= 8640000000000)) return 'unavailable';
  return 'reported';
}

const ENTITLED_STATUSES = new Set(['active', 'trialing']);

/** Entitlement follows a reported, recognised status only; it is never granted by a redirect. */
export type Entitlement = 'entitled' | 'payment_due' | 'not_entitled' | 'unknown';

export function subscriptionEntitlement(data: unknown, readback: Readback): Entitlement {
  if (readback === 'free') return 'not_entitled';
  if (readback !== 'reported') return 'unknown';
  if (!records(data) || !records(data.subscription)) return 'unknown';
  const status = data.subscription.status;
  if (typeof status !== 'string') return 'unknown';
  if (ENTITLED_STATUSES.has(status)) return 'entitled';
  if (status === 'past_due') return 'payment_due';
  return 'not_entitled';
}

export const CHECKOUT_POLL_MS = 5000;
export const CHECKOUT_WINDOW_MS = 60000;
export function checkoutPollInterval(deadline: number | null, now: number): number | false {
  return deadline !== null && now < deadline ? Math.min(CHECKOUT_POLL_MS, deadline - now) : false;
}
