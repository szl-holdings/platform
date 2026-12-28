import { readCsrfTokenFromCookie } from '@szl-holdings/auth-shared/client';
import * as React from 'react';
import { onAuthCleared } from '../api-fetch';
import { SESSION_REVOCATION_EVENT } from '../session-revocation';
import { isBillingDemoMode } from './BillingAccount';
import { BillingSessionProvider, useHasBillingSessionProvider } from './BillingSessionProvider';
import { type BillingHostSession, readError } from './billing-readback';
import { exchangeBillingSession } from './platform-billing-session';

type Props = { children: React.ReactNode };
type View = { state: 'pending' }
  | { state: 'failed'; message: string }
  | { state: 'ready'; session: BillingHostSession };

// Host account selectors can request a new exchange. Never trust an event payload.
export const BILLING_ACCOUNT_CHANGED = 'szl:billing-account-changed';

export function PlatformBillingAccess({ children }: Props) {
  // An explicit provider owns the decision even when it denied or revoked access.
  const provided = useHasBillingSessionProvider();
  if (provided || isBillingDemoMode()) return <>{children}</>;
  return <AuthenticatedAccount>{children}</AuthenticatedAccount>;
}

// A login may change even before the first exchange finishes. Drop any
// outstanding checkout selector without touching unrelated navigation state.
function discardCheckout() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('checkout') && !url.searchParams.has('checkout_attempt_id')) return;
  url.searchParams.delete('checkout');
  url.searchParams.delete('checkout_attempt_id');
  window.history.replaceState(window.history.state, '', url.href);
}

function AuthenticatedAccount({ children }: Props) {
  const [view, setView] = React.useState<View>({ state: 'pending' });
  const retry = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    let active: AbortController | undefined;
    let timer: number | undefined;
    let revoked = false;
    let suspended = document.hidden;
    const clear = () => {
      active?.abort();
      window.clearTimeout(timer);
    };
    const fail = (message: string) => {
      clear();
      setView({ state: 'failed', message });
    };
    const retire = (status: 401 | 403) => {
      revoked = true;
      fail(readError(status));
      discardCheckout();
    };
    const revoke = () => retire(401);
    const suspend = () => {
      if (revoked) return;
      clear();
      setView({ state: 'pending' });
    };
    const exchange = () => {
      if (revoked || document.hidden) return;
      suspended = false;
      suspend();
      const controller = new AbortController();
      active = controller;
      timer = window.setTimeout(() => fail('The billing session request timed out.'), 10_000);
      void exchangeBillingSession(controller.signal, readCsrfTokenFromCookie).then(result => {
        if (controller.signal.aborted) return;
        window.clearTimeout(timer);
        if (result.state === 'failed') return fail(readError(result.status));
        const expire = () => fail('This billing session has expired.');
        const remaining = result.expiresAtMs - Date.now();
        if (remaining <= 0) return expire();
        timer = window.setTimeout(expire, remaining);
        const onRejected = (status: 401 | 403) => {
          if (active === controller && !controller.signal.aborted) retire(status);
        };
        setView({ state: 'ready', session: { ...result.session, onRejected } });
      });
    };
    const change = () => {
      discardCheckout();
      revoked = false;
      if (document.hidden) {
        suspended = true;
        suspend();
      }
      else exchange();
    };
    const storage = (event: StorageEvent) => {
      if (event.key === null || (event.key === 'szl_auth_tokens' && !event.newValue)) revoke();
      else if (event.key === 'szl_auth_tokens') change();
    };
    const hide = () => {
      suspended = true;
      suspend();
      discardCheckout();
    };
    const visibility = () => {
      if (document.hidden) hide();
      else if (suspended) exchange();
    };
    const restore = (event: PageTransitionEvent) => {
      // Either event can arrive first on a back/forward cache restore.
      if (event.persisted && suspended) exchange();
    };
    retry.current = change;
    const unsubscribe = onAuthCleared(revoke);
    window.addEventListener(SESSION_REVOCATION_EVENT, revoke);
    window.addEventListener(BILLING_ACCOUNT_CHANGED, change);
    window.addEventListener('storage', storage);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restore);
    document.addEventListener('visibilitychange', visibility);
    // Defer the initial exchange past StrictMode's setup/cleanup replay.
    queueMicrotask(() => { if (retry.current === change && !active) exchange(); });
    return () => {
      retry.current = null;
      clear();
      unsubscribe();
      window.removeEventListener(SESSION_REVOCATION_EVENT, revoke);
      window.removeEventListener(BILLING_ACCOUNT_CHANGED, change);
      window.removeEventListener('storage', storage);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restore);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);

  if (view.state === 'ready') return (
    <BillingSessionProvider activeAccountId={view.session.accountId} session={view.session}>
      {children}
    </BillingSessionProvider>
  );
  if (view.state === 'pending') return <p role="status">Checking billing access…</p>;
  return (
    <div className="space-y-3">
      <p role="status">{view.message}</p>
      <button type="button" className="min-h-11 rounded-md border px-4" onClick={() => retry.current?.()}>
        Retry billing session
      </button>
    </div>
  );
}
