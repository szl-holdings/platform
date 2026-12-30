import { BillingAccount, PlatformBillingAccess, useBillingReadSession } from '@szl-holdings/shared-ui/billing';

const ACCENT = '#a78bfa';

export default function CounselBillingPage() {
  return (
    <div className="max-w-3xl mx-auto rounded-2xl bg-slate-950 text-white px-4 py-8">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-white">Billing & Subscription</h1>
        <p className="text-sm mt-1" style={{ color: 'rgba(255,255,255,0.75)' }}>
          Review reported Counsel subscription and invoice details.
        </p>
      </div>
      <PlatformBillingAccess>
        <BillingDetails />
      </PlatformBillingAccess>
    </div>
  );
}

function BillingDetails() {
  const session = useBillingReadSession();
  return (
    <BillingAccount
      billingSession={session}
      accentColor={ACCENT}
      pricingUrl={`${import.meta.env.BASE_URL.replace(/\/$/, '')}/pricing`}
      productName="Counsel"
    />
  );
}
