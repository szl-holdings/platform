import * as React from 'react';
import { onAuthCleared } from '../api-fetch';
import { SESSION_REVOCATION_EVENT } from '../session-revocation';
import { bindBillingSession, type BillingHostSession, type BillingReadSession } from './billing-readback';

// null means no enclosing provider. An explicitly unavailable session is undefined.
const BillingSessionContext = React.createContext<BillingReadSession | undefined | null>(null);

export function useHasBillingSessionProvider(): boolean {
  return React.useContext(BillingSessionContext) !== null;
}

/**
 * Mount above the account routes only after a trusted host exchange. The host
 * supplies its active billing account independently of the credential, replaces
 * the session object on renewal, and clears both values on sign-out. Neither a
 * platform token nor a URL parameter is a billing credential.
 */
export function BillingSessionProvider({
  activeAccountId,
  session,
  children,
}: {
  activeAccountId: string | undefined;
  session: BillingHostSession | undefined;
  children: React.ReactNode;
}) {
  const [revoked] = React.useState(() => new WeakSet<BillingHostSession>());
  const [, refresh] = React.useReducer((v: number) => v + 1, 0);
  const candidate = session && !revoked.has(session) ? session : undefined;
  const bound = React.useMemo(
    () => bindBillingSession(activeAccountId, candidate, revoked),
    [activeAccountId, candidate, revoked],
  );

  React.useEffect(() => {
    if (!session || !bound) return;
    const revoke = () => {
      revoked.add(session);
      refresh();
    };
    const checkExpiry = () => {
      if (Date.now() >= session.expiresAtSeconds * 1000) revoke();
    };
    const remaining = session.expiresAtSeconds * 1000 - Date.now();
    const timer = window.setTimeout(revoke, Math.max(0, remaining));
    const unsubscribe = onAuthCleared(revoke);
    window.addEventListener(SESSION_REVOCATION_EVENT, revoke);
    window.addEventListener('pageshow', checkExpiry);
    document.addEventListener('visibilitychange', checkExpiry);
    return () => {
      window.clearTimeout(timer);
      unsubscribe();
      window.removeEventListener(SESSION_REVOCATION_EVENT, revoke);
      window.removeEventListener('pageshow', checkExpiry);
      document.removeEventListener('visibilitychange', checkExpiry);
    };
  }, [bound, session, revoked]);

  return <BillingSessionContext.Provider value={bound}>{children}</BillingSessionContext.Provider>;
}

export function useBillingReadSession() {
  return React.useContext(BillingSessionContext) ?? undefined;
}
