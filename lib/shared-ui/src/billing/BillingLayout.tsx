import { ArrowLeft, LockKeyhole } from 'lucide-react';
import type { ReactNode } from 'react';

/** Account pages have no demo tours, notification drawers or operator overlays. */
export function BillingLayout({
  productName,
  homeHref,
  children,
}: {
  productName: string;
  homeHref: string;
  children: ReactNode;
}) {
  return (
    <main
      id="main-content"
      tabIndex={-1}
      style={{ minHeight: '100dvh', background: '#020617', color: '#f8fafc', width: '100%' }}
    >
      <nav
        aria-label="Account navigation"
        style={{ maxWidth: '48rem', margin: '0 auto', padding: '12px 16px 0' }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            borderBottom: '1px solid #253047',
            paddingBottom: 10,
          }}
        >
          <a
            href={homeHref}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              minHeight: 44,
              gap: 8,
              color: '#e2e8f0',
              fontSize: 14,
              fontWeight: 600,
            }}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            Back to {productName}
          </a>
          <span
            style={{
              display: 'inline-flex',
              gap: 6,
              alignItems: 'center',
              fontSize: 13,
              color: '#cbd5e1',
            }}
          >
            <LockKeyhole size={14} aria-hidden="true" />
            Account
          </span>
        </div>
      </nav>
      {children}
    </main>
  );
}
