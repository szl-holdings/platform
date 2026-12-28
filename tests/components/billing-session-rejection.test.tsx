import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { BillingAccount } from '../../lib/shared-ui/src/billing/BillingAccount';
import {
  BillingSessionProvider,
  useBillingReadSession,
} from '../../lib/shared-ui/src/billing/BillingSessionProvider';
import { PlatformBillingAccess } from '../../lib/shared-ui/src/billing/PlatformBillingAccount';
import type { BillingHostSession } from '../../lib/shared-ui/src/billing/billing-readback';

vi.mock('../../lib/shared-ui/src/api-fetch', () => ({ onAuthCleared: () => () => {} }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  document.cookie = 'csrf_token=; Max-Age=0; Path=/';
});

function Page() {
  const session = useBillingReadSession();
  return <BillingAccount billingSession={session} />;
}

function ticket(accountId: string): BillingHostSession {
  return {
    accountId,
    expiresAtSeconds: Math.floor(Date.now() / 1000) + 90,
    getToken: () => 'szl_sess_' + accountId.repeat(24),
  };
}

function snapshot(id: string) {
  return Response.json({
    schema_version: 'billing-account-readback/v1',
    as_of: Math.floor(Date.now() / 1000),
    account: { state: 'reported', id },
    subscription: { state: 'empty', current: null, all: [] },
    invoices: { state: 'empty', items: [] },
  });
}

test('a rejected account cannot be read again after a route remount or account switch', async () => {
  const a = ticket('a');
  const b = ticket('b');
  const read = vi.fn()
    .mockResolvedValueOnce(Response.json({ schema_version: 'billing-account-readback/v1',
      as_of: Math.floor(Date.now() / 1000), account: { state: 'reported', id: 'a' },
      invoices: { state: 'empty', items: [] } }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(snapshot('b'));
  vi.stubGlobal('fetch', read);
  const page = (s: BillingHostSession) => (
    <BillingSessionProvider activeAccountId={s.accountId} session={s}>
      <Page />
    </BillingSessionProvider>
  );
  const first = render(page(a));
  await screen.findByText('No invoices reported.');
  fireEvent.click(screen.getByText('Retry billing read'));
  await screen.findByText('Sign in again to read billing information.');
  expect(screen.queryByText('No invoices reported.')).toBeNull();
  expect(screen.queryByText('Retry billing read')).toBeNull();
  first.unmount();
  const next = render(page(a));
  await screen.findByText('Billing information is unavailable in this app.');
  expect(read).toHaveBeenCalledTimes(2);
  next.rerender(page(b));
  await screen.findByText('No invoices reported.');
  expect(read).toHaveBeenCalledTimes(3);
  next.rerender(page(a));
  await screen.findByText('Billing information is unavailable in this app.');
  expect(read).toHaveBeenCalledTimes(3);
});

test('a platform 401 retires the ticket and retry must exchange a new one', async () => {
  document.cookie = 'csrf_token=' + 'a'.repeat(64) + '; Path=/';
  const calls: string[] = [];
  const ids = ['a', 'b'];
  const signals: AbortSignal[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push(url);
    if (url === '/api/billing/read-session') {
      signals.push(init.signal as AbortSignal);
      const t = ticket(ids.shift()!);
      return Response.json({ accountId: t.accountId, token: t.getToken(), expiresAt: t.expiresAtSeconds },
        { headers: { 'cache-control': 'no-store' } });
    }
    return signals.length === 1 ? new Response(null, { status: 401 }) : snapshot('b');
  });
  render(<PlatformBillingAccess><Page /></PlatformBillingAccess>);
  await screen.findByText('Sign in again to read billing information.');
  expect(signals[0].aborted).toBe(true);
  expect(screen.queryByText('Retry billing read')).toBeNull();
  fireEvent.click(screen.getByText('Retry billing session'));
  await screen.findByText('No invoices reported.');
  expect(calls).toEqual(['/api/billing/read-session', '/api/billing/account',
    '/api/billing/read-session', '/api/billing/account']);
});

test.each(['forbidden', 'mismatched account'])('%s retires only the denied session', async reason => {
  const denied = ticket('a');
  const read = vi.fn()
    .mockResolvedValueOnce(reason === 'forbidden' ? new Response(null, { status: 403 }) : snapshot('b'))
    .mockResolvedValueOnce(snapshot('a'));
  vi.stubGlobal('fetch', read);
  const view = render(<BillingAccount billingSession={denied} />);
  await screen.findByText('Access to this billing account was denied.');
  expect(screen.queryByText('Retry billing read')).toBeNull();
  expect(screen.queryByText('No invoices reported.')).toBeNull();
  view.unmount();
  const next = render(<BillingAccount billingSession={denied} />);
  await screen.findByText('Sign in again to read billing information.');
  expect(read).toHaveBeenCalledTimes(1);
  next.rerender(<BillingAccount billingSession={{ ...ticket('a'), getToken: () => 'szl_sess_' + 'z'.repeat(24) }} />);
  await screen.findByText('No invoices reported.');
  expect(read).toHaveBeenCalledTimes(2);
});

test('a delayed rejection for A cannot retire the newer session for B', async () => {
  let resolveA!: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { resolveA = resolve; });
  const read = vi.fn().mockReturnValueOnce(pending).mockResolvedValueOnce(snapshot('b'));
  vi.stubGlobal('fetch', read);
  const first = render(<BillingAccount billingSession={ticket('a')} />);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  first.rerender(<BillingAccount billingSession={ticket('b')} />);
  await screen.findByText('No invoices reported.');
  await act(async () => { resolveA(new Response(null, { status: 403 })); await pending; });
  expect(screen.queryByText('Access to this billing account was denied.')).toBeNull();
  expect(screen.getByText('No invoices reported.')).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(2);
});

test('a temporary failure still offers an ordinary read retry', async () => {
  const read = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(snapshot('a'));
  vi.stubGlobal('fetch', read);
  render(<BillingAccount billingSession={ticket('a')} />);
  fireEvent.click(await screen.findByText('Retry billing read'));
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await screen.findByText('No invoices reported.');
});
