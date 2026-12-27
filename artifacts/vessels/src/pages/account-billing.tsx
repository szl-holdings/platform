import { BillingAccount, useBillingReadSession } from '@szl-holdings/shared-ui/billing';

const ACCENT = '#4d8fcc';

export default function VesselsBillingAccountPage() {
  const session = useBillingReadSession();
  return (
    <div className="max-w-3xl mx-auto px-4 py-8">
      <div className="mb-6">
        <h1 className="text-xl font-bold text-white">Billing & Subscription</h1>
        <p className="text-sm mt-1" style={{ color: 'rgba(255,255,255,0.5)' }}>
          Review reported Vessels subscription and invoice details.
        </p>
      </div>
      <BillingAccount
        billingSession={session}
        accentColor={ACCENT}
        pricingUrl="/pricing"
        productName="Vessels"
      />
    </div>
  );
}
