import type { ReactNode } from 'react';
import billingStyles from '@/components/billing/billing.module.css';
import { Card } from '@/components/ui';
import { WORDS } from './words';
import styles from './subscription.module.css';

/** How many of the plan's clients are used. */
export function SeatsCard({ used, limit, children }: { used: number; limit: number; children?: ReactNode }) {
  return (
    <Card className={`${billingStyles.section} ${styles.card}`} aria-labelledby="seats-title">
      <h2 id="seats-title" className={billingStyles.sectionTitle}>{WORDS.clients}</h2>
      <div className={`${billingStyles.meter} ${styles.meter}`} aria-hidden="true">
        <span className={billingStyles.meterFill} data-full={used >= limit ? '' : undefined} style={{ width: `${Math.min(100, (used / Math.max(1, limit)) * 100)}%` }} />
      </div>
      <p className={billingStyles.muted}>{WORDS.seats(used, limit)}</p>
      {children}
    </Card>
  );
}
