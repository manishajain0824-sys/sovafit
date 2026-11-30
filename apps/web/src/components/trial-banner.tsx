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

export function TrialBanner({ state }: { state: TrialState }) {
  if (state.kind === 'none') return null;
  return (
    <div role="status" className={state.kind === 'ended' ? `${styles.banner} ${styles.ended}` : styles.banner} data-ph-safe="">
      <span>{trialBannerText(state)}</span>
      <Link href="/subscription" className={styles.link}>
        {state.kind === 'ended' ? 'See plans' : 'Subscription'}
      </Link>
    </div>
  );
}
