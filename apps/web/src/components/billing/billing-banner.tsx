import type { ReactNode } from 'react';
import { billingBanner, seatsLeft, type BillingState } from '@caltracker/shared';
import { ButtonLink } from '@/components/ui';
import styles from './billing.module.css';

/**
 * The one billing banner at the top of every coach page (mockups §3): payment failed, clients paused, subscription
 * ended or trial days left, most urgent first. Renders nothing while billing is not enforced.
 */
export function BillingBanner({ billing, now, fallback = null }: { billing: BillingState | null; now: number; fallback?: ReactNode }) {
  const banner = billingBanner(billing, now);
  // The trial's days left are the step 2 trial banner's job (passed as `fallback`), shown when nothing more urgent is.
  if (!banner || banner.kind === 'trial') return <>{fallback}</>;
  return (
    <div role="status" className={styles.banner} data-tone={banner.tone} data-billing-banner={banner.kind} data-ph-safe="">
      {banner.tone === 'warning' ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={styles.bannerIcon}><path d="M12 4 2.5 20h19L12 4ZM12 10v4.5M12 17.5h.01" /></svg> : null}
      <p className={styles.bannerText}>
        <strong>{banner.title}</strong> <span className={styles.bannerBody}>{banner.body}</span>
      </p>
      <ButtonLink href={banner.action.href} variant="secondary" size="compact" phSafe>
        {banner.action.label}
      </ButtonLink>
    </div>
  );
}

/** "12 of 15 clients · 3 seats left" with a meter. Nothing while billing is not enforced or the plan is unlimited. */
export function SeatLine({ billing }: { billing: BillingState | null }) {
  const left = seatsLeft(billing);
  if (!billing || left === null || billing.limit === null) return null;
  const pct = billing.limit === 0 ? 100 : Math.min(100, Math.round((billing.seatsInUse / billing.limit) * 100));
  return (
    <div className={styles.seats} data-seat-line="">
      <p className={styles.seatLine}>
        <span>
          <strong>{`${billing.seatsInUse} of ${billing.limit}`}</strong> seats used
        </span>
        <span>{`${billing.active} active`}</span>
        {billing.openInvites > 0 ? <span>{`${billing.openInvites} pending ${billing.openInvites === 1 ? 'invite' : 'invites'}`}</span> : null}
        {billing.paused > 0 ? <span>{`${billing.paused} paused`}</span> : null}
        <span>{left === 0 ? 'No seats left' : `${left} ${left === 1 ? 'seat' : 'seats'} left`}</span>
      </p>
      <div className={styles.meter} aria-hidden="true">
        <span className={styles.meterFill} data-full={left === 0 ? '' : undefined} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
