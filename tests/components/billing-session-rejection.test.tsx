import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import * as React from 'react';
import { afterEach, expect, test, vi } from 'vitest';
import { BillingAccount } from '../../lib/shared-ui/src/billing/BillingAccount';
import {
  BillingSessionProvider,
  useBillingReadSession,
} from '../../lib/shared-ui/src/billing/BillingSessionProvider';
import {
  BILLING_ACCOUNT_CHANGED,
  PlatformBillingAccess,
} from '../../lib/shared-ui/src/billing/PlatformBillingAccount';
import { SESSION_REVOCATION_EVENT } from '../../lib/shared-ui/src/session-revocation';
import type { BillingHostSession } from '../../lib/shared-ui/src/billing/billing-readback';

vi.mock('../../lib/shared-ui/src/api-fetch', () => ({ onAuthCleared: () => () => {} }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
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

function snapshot(id: string, pending = false) {
  return Response.json({
    schema_version: 'billing-account-readback/v1',
    as_of: Math.floor(Date.now() / 1000),
    account: { state: 'reported', id },
    subscription: { state: 'empty', current: null, all: [] },
    invoices: { state: 'empty', items: [] },
    ...(pending && { checkout_attempt: {
      requested_id: 'selected', state: 'pending', redirect_proves_payment: false,
      attempt: { id: 'selected', state: 'pending', redirect_proves_payment: false },
    } }),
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

function startClock() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date', 'performance'] });
  document.cookie = 'csrf_token=' + 'a'.repeat(64) + '; Path=/';
}

async function advance(ms: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(ms); });
}

function issued(lifetime = 90) {
  const t = ticket('a');
  return Response.json({
    accountId: t.accountId, token: t.getToken(), expiresAt: Math.floor(Date.now() / 1000) + lifetime,
  }, { headers: { 'cache-control': 'no-store' } });
}

function limited(delay: string) {
  return new Response('private upstream detail', { status: 429, headers: { 'retry-after': delay } });
}

test('a throttled GET waits for manual retry and reuses a valid ticket without a new POST', async () => {
  startClock();
  const request = vi.fn()
    .mockResolvedValueOnce(issued())
    .mockResolvedValueOnce(limited('2'))
    .mockResolvedValueOnce(snapshot('a'));
  vi.stubGlobal('fetch', request);
  await act(async () => { render(<PlatformBillingAccess><Page /></PlatformBillingAccess>); });
  const retry = screen.getByRole('button', { name: 'Retry billing read' }) as HTMLButtonElement;
  expect(retry.disabled).toBe(true);
  expect(screen.getByRole('timer').textContent).toBe('2 seconds remaining');
  expect(screen.queryByText(/private upstream/)).toBeNull();
  fireEvent.click(retry);
  await advance(1999);
  expect(retry.disabled).toBe(true);
  await advance(1);
  expect(retry.disabled).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => { fireEvent.click(retry); });
  expect(screen.getByText('No invoices reported.')).toBeTruthy();
  expect(request.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
    ['/api/billing/read-session', 'POST'], ['/api/billing/account', 'GET'],
    ['/api/billing/account', 'GET'],
  ]);
});

test.each(['restore', 'expiry'])('ticket %s cannot bypass a throttled GET', async scenario => {
  startClock();
  const request = vi.fn()
    .mockResolvedValueOnce(issued(scenario === 'expiry' ? 2 : 90))
    .mockResolvedValueOnce(limited('4'))
    .mockResolvedValueOnce(issued())
    .mockResolvedValueOnce(snapshot('a'));
  vi.stubGlobal('fetch', request);
  await act(async () => { render(<PlatformBillingAccess><Page /></PlatformBillingAccess>); });
  expect(screen.getByText('Retry billing read')).toBeTruthy();
  if (scenario === 'restore') {
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    act(() => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); });
  }
  await advance(3000);
  const retry = screen.getByRole('button', { name: 'Retry billing session' }) as HTMLButtonElement;
  expect(retry.disabled).toBe(true);
  await advance(1500);
  expect(retry.disabled).toBe(false);
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => { fireEvent.click(retry); });
  expect(request.mock.calls.map(([url]) => url)).toEqual(['/api/billing/read-session',
    '/api/billing/account', '/api/billing/read-session', '/api/billing/account']);
  expect(screen.getByText('No invoices reported.')).toBeTruthy();
});

test('a throttled checkout poll clears stale billing data and cancels automatic reads', async () => {
  startClock();
  const session = ticket('a');
  const request = vi.fn()
    .mockResolvedValueOnce(snapshot('a', true))
    .mockResolvedValueOnce(limited('2, 5'))
    .mockResolvedValueOnce(snapshot('a'));
  vi.stubGlobal('fetch', request);
  window.history.replaceState(null, '', '?checkout=success&checkout_attempt_id=selected');
  const page = () => (
    <BillingSessionProvider activeAccountId="a" session={session}><Page /></BillingSessionProvider>
  );
  const first = render(page());
  await advance(0);
  expect(screen.getByText('No invoices reported.')).toBeTruthy();
  await advance(5000);
  expect(screen.queryByText('No invoices reported.')).toBeNull();
  expect(screen.getByRole('timer').textContent).toBe('60 seconds remaining');
  first.unmount();
  render(page());
  await advance(59_999);
  const retry = screen.getByRole('button', { name: 'Retry billing read' }) as HTMLButtonElement;
  expect(retry.disabled).toBe(true);
  await advance(5000);
  expect(request).toHaveBeenCalledTimes(2);
  await act(async () => { fireEvent.click(retry); });
  expect(request).toHaveBeenCalledTimes(3);
  expect(request.mock.calls[2][0]).toBe('/api/billing/account');
});

test('a session POST throttle retains its independent manual retry', async () => {
  startClock();
  const request = vi.fn()
    .mockResolvedValueOnce(limited('1'))
    .mockResolvedValueOnce(issued())
    .mockResolvedValueOnce(snapshot('a'));
  vi.stubGlobal('fetch', request);
  await act(async () => { render(<PlatformBillingAccess><Page /></PlatformBillingAccess>); });
  const retry = screen.getByRole('button', { name: 'Retry billing session' }) as HTMLButtonElement;
  expect(retry.disabled).toBe(true);
  await advance(1000);
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => { fireEvent.click(retry); });
  expect(screen.getByText('No invoices reported.')).toBeTruthy();
});

test.each(['bootstrap', 'session'])('initial %s throttle explains discarded checkout tracking', async stage => {
  startClock();
  const original = window.location.href;
  try {
    window.history.replaceState(null, '', '?checkout=success&checkout_attempt_id=selected&view=compact#history');
    if (stage === 'bootstrap') document.cookie = 'csrf_token=; Max-Age=0; Path=/';
    const request = vi.fn().mockResolvedValueOnce(limited('2'));
    if (stage === 'bootstrap') {
      request.mockImplementationOnce(async () => {
        document.cookie = 'csrf_token=' + 'a'.repeat(64) + '; Path=/';
        return new Response(null, { status: 204 });
      });
    }
    request.mockResolvedValueOnce(issued()).mockResolvedValueOnce(snapshot('a'));
    vi.stubGlobal('fetch', request);
    await act(async () => { render(<PlatformBillingAccess><Page /></PlatformBillingAccess>); });
    expect(window.location.search + window.location.hash).toBe('?view=compact#history');
    expect(screen.getByText(/Check your invoice history before paying again/)).toBeTruthy();
    expect(screen.queryByText(/private upstream/)).toBeNull();
    const retry = screen.getByRole('button', { name: 'Retry billing session' }) as HTMLButtonElement;
    await advance(1999);
    expect(retry.disabled).toBe(true);
    await advance(1);
    expect(retry.disabled).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(retry); });
    expect(screen.getByText('No invoices reported.')).toBeTruthy();
    expect(screen.getByText(/Check your invoice history before paying again/)).toBeTruthy();
    const seed = ['/api/csrf-token', 'GET'];
    const exchange = ['/api/billing/read-session', 'POST'];
    expect(request.mock.calls.map(([url, init]) => [url, init.method])).toEqual([
      ...(stage === 'bootstrap' ? [seed, seed] : [exchange]), exchange, ['/api/billing/account', 'GET'],
    ]);
  } finally {
    window.history.replaceState(null, '', original);
  }
});

test.each([BILLING_ACCOUNT_CHANGED, SESSION_REVOCATION_EVENT])('%s clears checkout state', async event => {
  startClock();
  window.history.replaceState(null, '', '?checkout=success&checkout_attempt_id=selected');
  const request = vi.fn().mockResolvedValueOnce(limited('2'));
  vi.stubGlobal('fetch', request);
  await act(async () => { render(<PlatformBillingAccess><Page /></PlatformBillingAccess>); });
  expect(screen.getByText(/Check your invoice history before paying again/)).toBeTruthy();
  window.history.replaceState(null, '', '?checkout=success&checkout_attempt_id=other');
  act(() => { window.dispatchEvent(new Event(event)); });
  expect(window.location.search).toBe('');
  expect(screen.queryByText(/Check your invoice history before paying again/)).toBeNull();
  await advance(2500);
  expect(request).toHaveBeenCalledTimes(1);
});

test('an orphan checkout selector is removed without selecting an invoice or starting a poll', async () => {
  startClock();
  const original = window.location.href;
  try {
    window.history.replaceState(null, '', '?checkout_attempt_id=selected&view=compact#history');
    const request = vi.fn().mockResolvedValueOnce(issued()).mockResolvedValueOnce(snapshot('a'));
    vi.stubGlobal('fetch', request);
    await act(async () => { render(<PlatformBillingAccess><Page /></PlatformBillingAccess>); });
    expect(window.location.search + window.location.hash).toBe('?view=compact#history');
    expect(screen.getByText('No invoices reported.')).toBeTruthy();
    expect(screen.queryByText(/Check your invoice history before paying again/)).toBeNull();
    await advance(10_000);
    expect(request.mock.calls.map(([url]) => url)).toEqual(['/api/billing/read-session', '/api/billing/account']);
  } finally {
    window.history.replaceState(null, '', original);
  }
});

test.each(['unavailable', 'timeout'])('a %s exchange retires checkout tracking immediately', async stage => {
  startClock();
  const original = window.location.href;
  try {
    window.history.replaceState(null, '', '?checkout=success&checkout_attempt_id=selected&view=compact#history');
    const request = vi.fn();
    if (stage === 'timeout') request.mockImplementationOnce(() => new Promise(() => {}));
    else request.mockResolvedValueOnce(new Response('private upstream detail', { status: 503 }));
    request.mockResolvedValueOnce(issued()).mockResolvedValueOnce(snapshot('a'));
    vi.stubGlobal('fetch', request);
    await act(async () => { render(<PlatformBillingAccess><Page /></PlatformBillingAccess>); });
    if (stage === 'timeout') await advance(10_000);
    expect(window.location.search + window.location.hash).toBe('?view=compact#history');
    expect(screen.getByText(/Check your invoice history before paying again/)).toBeTruthy();
    expect(screen.queryByText(/private upstream/)).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry billing session' })); });
    expect(screen.getByText('No invoices reported.')).toBeTruthy();
    expect(request.mock.calls.map(([url]) => url)).toEqual([
      '/api/billing/read-session', '/api/billing/read-session', '/api/billing/account',
    ]);
  } finally {
    window.history.replaceState(null, '', original);
  }
});
