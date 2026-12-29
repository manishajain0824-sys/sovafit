import Link from 'next/link';
import { PRICE_TIERS, TRIAL_CLIENT_LIMIT, type TrialState } from '@caltracker/shared';
import styles from './trial-banner.module.css';

// The trial line at the top of every coach page (billing spec §8.3 banners: one at a time; this is the first). Shown
// only while billing is switched on and the workspace has a trial date (lib/billing.ts). Paying comes in Step 3, so the
// link goes to the Subscription page, which says paid plans open soon.

const FREE_LIMIT = PRICE_TIERS.find((t) => t.code === 'free')?.clientLimit ?? 5;

export function trialBannerText(state: Exclude<TrialState, { kind: 'none' }>): string {
  if (state.kind === 'ended') {
    return `Your free trial has ended. You’re on the Free plan: up to ${FREE_LIMIT} clients. Nothing is deleted.`;
  }
  const days = `${state.daysLeft} ${state.daysLeft === 1 ? 'day' : 'days'}`;
  return `Free trial: ${days} left. Every feature, up to ${TRIAL_CLIENT_LIMIT} clients.`;
}

export function TrialBanner({ state, planBlocked = false }: { state: TrialState; /** An old plan may still charge, so no new one can be bought. */ planBlocked?: boolean }) {
  if (state.kind === 'none') return null;
  return (
    <div role="status" className={state.kind === 'ended' ? `${styles.banner} ${styles.ended}` : styles.banner} data-ph-safe="">
      {state.kind === 'ended' ? <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={styles.icon}><path d="M12 4 2.5 20h19L12 4ZM12 10v4.5M12 17.5h.01" /></svg> : null}
      <span>{trialBannerText(state)}</span>
      <Link href="/subscription" className={styles.link}>
        {state.kind === 'ended' && !planBlocked ? 'See plans' : 'Subscription'}
      </Link>
    </div>
  );
}
