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
export const CHECKOUT_POLL_MS = 5000;
export const CHECKOUT_WINDOW_MS = 60000;
export function checkoutPollInterval(deadline: number | null, now: number): number | false {
  return deadline !== null && now < deadline ? Math.min(CHECKOUT_POLL_MS, deadline - now) : false;
}
