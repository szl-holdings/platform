import { useQuery } from '@tanstack/react-query';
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
import { apiFetch } from '../api-fetch';
import { cn } from '../utils';
import { subscriptionReadback, invoiceReadback, subscriptionEntitlement, checkoutPollInterval, CHECKOUT_WINDOW_MS } from './billing-readback';

function isBillingDemoMode(): boolean {
  try {
    const env = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    return env?.VITE_BILLING_DEMO_MODE === 'true' || env?.VITE_BILLING_DEMO_MODE === true;
  } catch {
    return false;
  }
}

interface SubscriptionData {
  subscribed: boolean;
  subscription: {
    id: string;
    status: string;
    currentPeriodEnd?: number;
    cancelAtPeriodEnd?: boolean;
    items?: { data: Array<{ price: { nickname?: string; unit_amount?: number; currency?: string; recurring?: { interval: string } } }> };
  } | null;
  allSubscriptions: Array<{
    id: string;
    status: string;
    currentPeriodEnd?: number;
  }>;
}

interface StripeInvoice {
  id: string;
  amount_paid: number;
  currency: string;
  status: string;
  created: number;
  hosted_invoice_url?: string;
  invoice_pdf?: string;
  description?: string;
}

function formatCurrency(amount: number, currency = 'usd'): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: currency.toUpperCase(),
    minimumFractionDigits: 2,
  }).format(amount / 100);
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
  productName?: string;
  className?: string;
  onNavigate?: (href: string) => void;
}

export function BillingAccount({
  accentColor = '#6366f1',
  pricingUrl = '/pricing',
  customerEmail,
  productName = 'Platform',
  className,
  onNavigate,
}: BillingAccountProps) {
  const [portalLoading, setPortalLoading] = React.useState(false);
  const [portalError, setPortalError] = React.useState<string | null>(null);
  const [checkoutReturn, setCheckoutReturn] = React.useState(false);
  const [pollDeadline, setPollDeadline] = React.useState<number | null>(null);
  const demoMode = isBillingDemoMode();

  React.useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      if (params.get('checkout') === 'success') {
        setCheckoutReturn(true);
        setPollDeadline(performance.now() + CHECKOUT_WINDOW_MS);
        const url = new URL(window.location.href);
        url.searchParams.delete('checkout');
        window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
      }
    }
  }, []);

  const subsQuery = useQuery({
    queryKey: ['billing-subscription-status', customerEmail],
    queryFn: async ({ signal }) => {
      // apiFetch already prefixes /api; identity must come from the server session.
      const res = await apiFetch<SubscriptionData>('/billing/subscription-status', { signal, retries: 0 });
      return res;
    },
    staleTime: 30_000,
    enabled: !demoMode,
    refetchInterval: () => checkoutPollInterval(pollDeadline, performance.now()),
    retry: false,
  });

  const invoicesQuery = useQuery({
    queryKey: ['billing-stripe-invoices', customerEmail],
    queryFn: async ({ signal }) => {
      const invoices = await apiFetch<StripeInvoice[]>('/billing/stripe-invoices', { signal, retries: 0 });
      return invoices;
    },
    staleTime: 60_000,
    enabled: !demoMode,
    retry: false,
  });

  async function openPortal() {
    setPortalLoading(true);
    setPortalError(null);
    try {
      const returnUrl = window.location.href;
      const res = await apiFetch<{ url: string }>('/api/billing/portal-session', {
        method: 'POST',
        body: JSON.stringify({ returnUrl }),
      });
      if (res?.url) {
        window.location.href = res.url;
      }
    } catch {
      setPortalError('Unable to open billing portal. Please try again.');
    } finally {
      setPortalLoading(false);
    }
  }

  const subState = subscriptionReadback(subsQuery.data, subsQuery.isLoading, subsQuery.isError, demoMode);
  const invoiceState = invoiceReadback(invoicesQuery.data, invoicesQuery.isLoading, invoicesQuery.isError, demoMode);
  const sub = subState === 'reported' ? subsQuery.data?.subscription ?? null : null;
  const entitlement = subscriptionEntitlement(subsQuery.data, subState);
  const isSubscribed = entitlement === 'entitled' || entitlement === 'payment_due';
  const invoices = invoiceState === 'reported' ? invoicesQuery.data ?? [] : [];

  const planName =
    sub?.items?.data?.[0]?.price?.nickname ??
    (isSubscribed ? `${productName} Plan` : subState === 'free' ? 'Free (reported)' : 'Unknown');

  const nextRenewal = sub?.currentPeriodEnd
    ? formatDate(sub.currentPeriodEnd)
    : null;

  const monthlyAmount = sub?.items?.data?.[0]?.price?.unit_amount;
  const currency = sub?.items?.data?.[0]?.price?.currency ?? 'usd';
  const interval = sub?.items?.data?.[0]?.price?.recurring?.interval;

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
      {checkoutReturn && (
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
              This redirect does not confirm payment. Check the current account status below.
            </div>
          </div>
        </div>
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
              onClick={openPortal}
              disabled={portalLoading}
              className="flex items-center gap-1.5 text-[12px] font-medium px-3 py-1.5 rounded-lg transition-all disabled:opacity-60"
              style={{
                background: `${accentColor}18`,
                color: accentColor,
                border: `1px solid ${accentColor}30`,
              }}
            >
              <CreditCard className="w-3.5 h-3.5" />
              {portalLoading ? 'Opening…' : 'Manage'}
            </button>
          )}
        </div>

        {subState === 'unavailable' || subState === 'demo' ? (
          <div role="status" className="py-4 text-sm text-white">
            Subscription status {subState === 'demo' ? 'not available in demo mode' : 'unavailable'}.
            {subState !== 'demo' && <button className="ml-2 underline" onClick={() => void subsQuery.refetch()}>Retry</button>}
          </div>
        ) : subState === 'pending' ? (
          <div className="flex items-center gap-2 py-4">
            <RefreshCw className="w-4 h-4 animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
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
                style={{ color: statusColor(sub?.status ?? 'free') }}
              >
                <span
                  className="w-1.5 h-1.5 rounded-full inline-block"
                  style={{ background: statusColor(sub?.status ?? 'free') }}
                />
                {subState === 'reported' ? `${sub?.status} (reported)` : 'Free (reported)'}
              </div>
            </div>
            {monthlyAmount != null && (
              <div>
                <div className="text-[11px] uppercase tracking-wider mb-1" style={{ color: 'rgba(255,255,255,0.35)' }}>Amount</div>
                <div className="text-sm font-semibold text-white">
                  {formatCurrency(monthlyAmount, currency)}
                  {interval && (
                    <span style={{ color: 'rgba(255,255,255,0.4)' }}>/{interval}</span>
                  )}
                </div>
              </div>
            )}
            {nextRenewal && (
              <div>
                <div className="text-[11px] uppercase tracking-wider mb-1" style={{ color: 'rgba(255,255,255,0.35)' }}>
                  {sub?.cancelAtPeriodEnd ? 'Cancels' : 'Renews'}
                </div>
                <div className="text-sm font-semibold text-white">{nextRenewal}</div>
              </div>
            )}
          </div>
        )}

        {subState === 'free' && (
          <div className="mt-5 pt-5 border-t" style={{ borderColor: 'rgba(255,255,255,0.06)' }}>
            <p className="text-[13px] mb-3" style={{ color: 'rgba(255,255,255,0.5)' }}>
              The current account readback reports the Free plan.
            </p>
            <button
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

        {portalError && (
          <div
            className="mt-4 flex items-center gap-2 text-[13px]"
            style={{ color: '#f87171' }}
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            {portalError}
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

        {invoiceState === 'unavailable' || invoiceState === 'demo' ? (
          <div role="status" className="py-4 text-sm text-white">
            Invoice history {invoiceState === 'demo' ? 'not available in demo mode' : 'unavailable'}.
            {invoiceState !== 'demo' && <button className="ml-2 underline" onClick={() => void invoicesQuery.refetch()}>Retry</button>}
          </div>
        ) : invoiceState === 'pending' ? (
          <div className="flex items-center gap-2 py-4">
            <RefreshCw className="w-4 h-4 animate-spin" style={{ color: 'rgba(255,255,255,0.3)' }} />
            <span className="text-sm" style={{ color: 'rgba(255,255,255,0.4)' }}>
              Loading invoices…
            </span>
          </div>
        ) : invoices.length === 0 ? (
          <p className="text-[13px]" style={{ color: 'rgba(255,255,255,0.35)' }}>
            No invoices yet.
          </p>
        ) : (
          <div className="space-y-2">
            {invoices.slice(0, 10).map((inv) => (
              <div
                key={inv.id}
                className="flex items-center justify-between py-2.5 px-3 rounded-xl"
                style={{ background: 'rgba(255,255,255,0.03)' }}
              >
                <div className="flex items-center gap-3">
                  <FileText className="w-4 h-4" style={{ color: 'rgba(255,255,255,0.35)' }} />
                  <div>
                    <div className="text-[13px] font-medium text-white">
                      {formatCurrency(inv.amount_paid, inv.currency)}
                    </div>
                    <div className="text-[11px]" style={{ color: 'rgba(255,255,255,0.35)' }}>
                      {formatDate(inv.created)}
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
                    {inv.status}
                  </span>
                  {inv.hosted_invoice_url && (
                    <a
                      href={inv.hosted_invoice_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[12px] font-medium transition-opacity hover:opacity-70"
                      style={{ color: accentColor }}
                    >
                      View
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
