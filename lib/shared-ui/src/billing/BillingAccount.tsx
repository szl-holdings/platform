import {
  AlertCircle,
  ArrowRight,
  CreditCard,
  FileText,
  FlaskConical,
  RefreshCw,
  Zap,
} from 'lucide-react';
import * as React from 'react';
import { onAuthCleared } from '../api-fetch';
import { cn } from '../utils';
import { SESSION_REVOCATION_EVENT } from '../session-revocation';
import {
  accountView,
  type BillingReadSession,
  type BillingHostSession,
  bindBillingReadSession,
  billingReadRequest,
  checkoutPollInterval,
  checkoutReturn,
  CHECKOUT_WINDOW_MS,
  readError,
  SNAPSHOT_TTL_MS,
} from './billing-readback';

function isBillingDemoMode(): boolean {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    return env?.VITE_BILLING_DEMO_MODE === 'true' || env?.VITE_BILLING_DEMO_MODE === true;
  } catch {
    return false;
  }
}

type Snapshot = NonNullable<ReturnType<typeof accountView>>;
type Readback = { state: 'pending' | 'demo' }
  | { state: 'unavailable'; reason: string; retry: boolean }
  | { state: 'reported'; value: Snapshot; owner: BillingReadSession };

// Billing snapshots stay local to this mount. Never retain a complete account
// projection, session data, or a previous customer's invoices in a shared cache.
function useBillingReadback(demo: boolean, session: BillingReadSession | undefined) {
  const [result, setResult] = React.useState<Readback>({ state: demo ? 'demo' : 'pending' });
  const [checkout, setCheckout] = React.useState<ReturnType<typeof checkoutReturn> | null>(null);
  const [refresh, retry] = React.useReducer((n: number) => n + 1, 0);
  const deadline = React.useRef<number | null>(null);
  const revoked = React.useRef<BillingReadSession | null>(null);

  React.useEffect(() => {
    const url = new URL(window.location.href);
    const info = checkoutReturn(url);
    if (info.received) {
      url.searchParams.delete('checkout');
      url.searchParams.delete('checkout_attempt_id');
      window.history.replaceState(window.history.state, '', url.href);
      if (info.attemptId) deadline.current = performance.now() + CHECKOUT_WINDOW_MS;
    }
    // StrictMode can replay this effect after the return URL was cleaned.
    setCheckout(previous => previous ?? info);
  }, []);

  React.useEffect(() => {
    if (demo || !checkout || revoked.current === session) return;
    if (!session) {
      // The host has not provided a billing session. No server rejected a credential.
      setResult({ state: 'unavailable', reason: readError('unconfigured'), retry: false });
      return;
    }
    let disposed = false;
    let request: AbortController | undefined;
    let poll: number | undefined;
    let expiry: number | undefined;
    let timeout: number | undefined;
    const stop = () => {
      disposed = true;
      request?.abort();
      window.clearTimeout(poll);
      window.clearTimeout(expiry);
      window.clearTimeout(timeout);
    };
    const revoke = () => {
      revoked.current = session;
      stop();
      setResult({ state: 'unavailable', reason: readError(401), retry: false });
    };
    const unsubscribe = onAuthCleared(revoke);
    window.addEventListener(SESSION_REVOCATION_EVENT, revoke);
    const attempt = checkout.attemptId;
    const unavailable = (reason: string) => {
      window.clearTimeout(expiry);
      window.clearTimeout(poll);
      if (!disposed) setResult({ state: 'unavailable', reason, retry: true });
    };
    async function read(automatic = false) {
      if (disposed || (automatic && performance.now() >= (deadline.current ?? 0))) return;
      const controller = new AbortController();
      request = controller;
      timeout = window.setTimeout(() => {
        controller.abort();
        unavailable('The billing request timed out.');
      }, 10_000);
      try {
        // The generic platform client refreshes a different credential and includes cookies.
        const readRequest = billingReadRequest(session, attempt, controller.signal);
        if (!session || !readRequest) return unavailable(readError(401));
        const response = await fetch(readRequest.url, readRequest.init);
        if (disposed || controller.signal.aborted) return;
        if (response.status === 401) session.invalidate?.();
        if (response.status !== 200) return unavailable(readError(response.status));
        const data: unknown = await response.json();
        if (disposed || controller.signal.aborted) return;
        const value = accountView(data, attempt, Date.now(), session.accountId);
        if (!value) return unavailable(readError());
        window.clearTimeout(expiry);
        setResult({ state: 'reported', value, owner: session });
        const delay = checkoutPollInterval(deadline.current, performance.now(), value.attempt);
        if (delay !== false) poll = window.setTimeout(() => void read(true), delay);
        expiry = window.setTimeout(() => {
          unavailable('This account snapshot has expired.');
        }, value.asOf + SNAPSHOT_TTL_MS - Date.now());
      } catch {
        if (!controller.signal.aborted) unavailable(readError());
      } finally {
        if (!disposed) window.clearTimeout(timeout);
      }
    }
    setResult({ state: 'pending' });
    void read();
    return () => {
      stop();
      unsubscribe();
      window.removeEventListener(SESSION_REVOCATION_EVENT, revoke);
    };
  }, [checkout, demo, refresh, session]);

  // Suppress a previous login's snapshot before the effect cleanup runs.
  const visible: Readback = result.state === 'reported' && result.owner !== session
    ? { state: 'pending' } : result;
  return { result: visible, received: checkout?.received, retry };
}

function formatDate(ts: number): string {
  return new Date(ts * 1000).toLocaleDateString('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

function statusColor(status: string): string {
  if (status === 'active' || status === 'paid') return '#22c55e';
  if (status === 'trialing') return '#3b82f6';
  if (status === 'past_due') return '#f59e0b';
  if (status === 'canceled') return '#6b7280';
  return '#6b7280';
}

export interface BillingAccountProps {
  accentColor?: string;
  pricingUrl?: string;
  customerEmail?: string;
  billingSession?: BillingReadSession;
  productName?: string;
  className?: string;
  onNavigate?: (href: string) => void;
}

// Supplying null intentionally fences off any outer host or direct session.
const BillingHost = React.createContext<BillingHostSession | null | undefined>(undefined);
export function BillingSessionProvider({ value, children }: {
  value: BillingHostSession | null;
  children: React.ReactNode;
}) {
  return <BillingHost.Provider value={value ?? null}>{children}</BillingHost.Provider>;
}
const emptySnapshot = () => undefined;
const noSubscription = () => () => {};

/**
 * Call once after the authenticated host completes an account exchange, outside
 * render. Revoke the old handle before switching accounts or signing out. The
 * handle also observes sign-out while the billing route is unmounted.
 */
export function createBillingSession(accountId: string, issued: unknown): BillingHostSession | null {
  if (typeof window === 'undefined') return null;
  return bindBillingReadSession(accountId, issued, revoke => {
    const unsubscribe = onAuthCleared(revoke);
    window.addEventListener(SESSION_REVOCATION_EVENT, revoke);
    window.addEventListener('pagehide', revoke);
    return () => {
      unsubscribe();
      window.removeEventListener(SESSION_REVOCATION_EVENT, revoke);
      window.removeEventListener('pagehide', revoke);
    };
  });
}

export function BillingAccount({ customerEmail, billingSession, ...props }: BillingAccountProps) {
  const host = React.useContext(BillingHost);
  const active = React.useSyncExternalStore(
    host?.subscribe ?? noSubscription, host?.current ?? emptySnapshot, emptySnapshot,
  );
  // A changed customer hint only resets local state. The server selects the account.
  const selected = host === undefined ? billingSession : active;
  return <AccountPanel key={customerEmail} {...props} billingSession={selected}
    expired={Boolean(host && !active)} />;
}

function AccountPanel({
  accentColor = '#6366f1',
  pricingUrl = '/pricing',
  productName = 'Platform',
  className,
  billingSession,
  expired,
  onNavigate,
}: BillingAccountProps & { expired: boolean }) {
  const demoMode = isBillingDemoMode();
  const { result: readback, received, retry } = useBillingReadback(demoMode, billingSession);
  const result: Readback = expired && !demoMode
    ? { state: 'unavailable', reason: readError(401), retry: false }
    : readback;

  const snapshot = result.state === 'reported' ? result.value : null;
  const sub = snapshot?.subscription;
  const invoices = snapshot?.invoices;
  const isSubscribed = sub?.state === 'current';
  const planName = isSubscribed ? 'Subscription reported'
    : sub?.state === 'empty' ? 'No subscription reported' : 'No active plan reported';
  const retryButton = (
    <button type="button" className="ml-2 underline" onClick={retry}>Retry billing read</button>
  );

  return (
    <div className={cn('space-y-6', className)}>
      {demoMode && (
        <div
          className="flex items-center gap-3 px-4 py-3 rounded-xl border"
          style={{
            background: 'rgba(245,158,11,0.06)',
            borderColor: 'rgba(245,158,11,0.2)',
          }}
        >
          <FlaskConical className="w-4 h-4 shrink-0" style={{ color: '#f59e0b' }} />
          <div>
            <p className="text-[13px] font-semibold" style={{ color: '#f59e0b' }}>
              Demo mode active
            </p>
            <p className="text-[12px] mt-0.5" style={{ color: 'rgba(245,158,11,0.7)' }}>
              Billing readback is disabled in demo mode. No live payment or subscription status is claimed.
            </p>
          </div>
        </div>
      )}
      {received && (
        <div
          className="flex items-center gap-3 px-4 py-3.5 rounded-xl border"
          style={{
            background: 'rgba(245,158,11,0.08)',
            borderColor: 'rgba(245,158,11,0.25)',
          }}
        >
          <AlertCircle className="w-5 h-5 text-yellow-400 shrink-0" />
          <div>
            <div className="text-sm font-semibold text-white">Checkout return received</div>
            <div className="text-xs" style={{ color: 'rgba(255,255,255,0.5)' }}>
              This redirect does not confirm payment.{' '}
              {snapshot?.attempt
                ? 'Attempt status reported by the service: ' + snapshot.attempt + '. Settlement is unverified.'
                : 'No matching attempt has been confirmed.'}
            </div>
          </div>
        </div>
      )}

      {result.state === 'unavailable' && (
        <div role="status" className="text-sm text-white">
          {result.reason}{result.retry && retryButton}
        </div>
      )}
      {snapshot && (
        <p className="text-sm text-white">
          Account reported at <time dateTime={new Date(snapshot.asOf).toISOString()}>{new Date(snapshot.asOf).toUTCString()}</time>
        </p>
      )}

      <div
        className="rounded-2xl p-6 border"
        style={{
          background: 'rgba(255,255,255,0.03)',
          borderColor: 'rgba(255,255,255,0.08)',
        }}
      >
        <div className="flex items-start justify-between gap-4 mb-5">
          <div>
            <h2 className="text-base font-semibold text-white mb-0.5">Current Plan</h2>
            <p className="text-[13px]" style={{ color: 'rgba(255,255,255,0.45)' }}>
              {productName} subscription
            </p>
          </div>
          {isSubscribed && (
            <button
              type="button"
              disabled
              title="The billing portal is unavailable until its connection is verified."
              className="flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-lg transition-all disabled:opacity-60"
              style={{
                background: `${accentColor}18`,
                color: accentColor,
                border: `1px solid ${accentColor}30`,
              }}
            >
              <CreditCard className="w-3.5 h-3.5" />
              Manage
            </button>
          )}
        </div>

        {!sub && result.state !== 'pending' ? (
          <div role="status" className="py-4 text-sm text-white">
            Subscription status unavailable.
            {snapshot && retryButton}
          </div>
        ) : result.state === 'pending' ? (
          <div className="flex items-center gap-2 py-4">
            <RefreshCw className="w-4 h-4 motion-safe:animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
            <span className="text-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>
              Loading subscription…
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider mb-1" style={{ color: 'rgba(255,255,255,0.35)' }}>Plan</div>
              <div className="text-sm font-semibold text-white">{planName}</div>
            </div>
            <div>
              <div className="text-[11px] uppercase tracking-wider mb-1" style={{ color: 'rgba(255,255,255,0.35)' }}>Status</div>
              <div
                className="text-sm font-semibold flex items-center gap-1.5"
                style={{ color: statusColor(sub?.status ?? 'unknown') }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full inline-block"
                  style={{ background: statusColor(sub?.status ?? 'unknown') }}
                />
                {sub?.status} (reported)
              </div>
            </div>
          </div>
        )}

        {sub?.state === 'empty' && (
          <div className="mt-5 pt-5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
            <p className="text-[13px] mb-3" style={{ color: 'rgba(255,255,255,0.5)' }}>
              There are no subscriptions in this account snapshot.
            </p>
            <button
              type="button"
              onClick={() => {
                if (onNavigate) {
                  onNavigate(pricingUrl);
                } else {
                  window.location.href = pricingUrl;
                }
              }}
              className="flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl text-white transition-all hover:opacity-90"
              style={{ background: accentColor }}
            >
              <Zap className="w-4 h-4" />
              View Plans
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      <div
        className="rounded-2xl p-6 border"
        style={{
          background: 'rgba(255,255,255,0.03)',
          borderColor: 'rgba(255,255,255,0.08)',
        }}
      >
        <h2 className="text-base font-semibold text-white mb-4">Invoice History</h2>

        {!invoices && result.state !== 'pending' ? (
          <div role="status" className="py-4 text-sm text-white">
            Invoice history unavailable.
            {snapshot && retryButton}
          </div>
        ) : result.state === 'pending' ? (
          <div className="flex items-center gap-2 py-4">
            <RefreshCw className="w-4 h-4 motion-safe:animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
            <span className="text-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>
              Loading invoices…
            </span>
          </div>
        ) : invoices?.length === 0 ? (
          <p className="text-[13px]" style={{ color: 'rgba(255,255,255,0.35)' }}>
            No invoices reported.
          </p>
        ) : (
          <div className="space-y-2">
            {invoices?.map((inv, index) => (
              <div
                key={index}
                className="flex items-center justify-between py-2.5 px-3 rounded-xl"
                style={{ background: 'rgba(255,255,255,0.03)' }}
              >
                <div className="flex items-center gap-3">
                  <FileText className="w-4 h-4" style={{ color: 'rgba(255,255,255,0.35)' }} />
                  <div>
                    <div className="text-[13px] font-medium text-white">
                      {inv.amount}
                    </div>
                    <div className="text-[11px]" style={{ color: 'rgba(255,255,255,0.35)' }}>
                      Received {formatDate(inv.created)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span
                    className="text-[11px] font-medium px-2 py-0.5 rounded-full"
                    style={{
                      background: `${statusColor(inv.status)}20`,
                      color: statusColor(inv.status),
                    }}
                  >
                    {inv.status} (reported)
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
