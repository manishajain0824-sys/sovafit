import { notFound } from 'next/navigation';
import { PRICE_TIERS, SUPPORT_EMAIL, TRIAL_CLIENT_LIMIT } from '@caltracker/shared';
import { Card, PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { loadWorkspaceBilling } from '@/lib/billing';
import { createServerSupabase } from '@/lib/supabase/server';
import styles from './subscription.module.css';

export const metadata = { title: 'Subscription' };

const FREE_LIMIT = PRICE_TIERS.find((t) => t.code === 'free')?.clientLimit ?? 5;

const longDate = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

/**
 * Settings → Subscription, placeholder for billing step 2: where the coach's trial stands. Choosing and paying for a
 * plan comes in Step 3 (Razorpay). Not there at all while billing is switched off.
 */
export default async function SubscriptionPage() {
  const coach = await requireCoach();
  const { state, status } = await loadWorkspaceBilling(await createServerSupabase(), coach.workspaceId);
  if (status === null) notFound();

  const summary =
    state.kind === 'trial'
      ? `Free trial until ${longDate(state.endsAt)}: every feature, up to ${TRIAL_CLIENT_LIMIT} clients.`
      : state.kind === 'ended'
        ? `Free plan: up to ${FREE_LIMIT} clients. Your free trial has ended; nothing was deleted.`
        : status === 'comped'
          ? 'Your account is free of charge. Nothing to do here.'
          : `Free trial: every feature, up to ${TRIAL_CLIENT_LIMIT} clients.`;

  return (
    <div className={styles.page}>
      <PageHeader title="Subscription" />
      <Card>
        <p className={styles.summary} data-ph-safe="">{summary}</p>
      </Card>
      <p className={styles.note} data-ph-safe="">
        Paid plans open soon: Solo (15 clients), Pro (30) and Studio (50), monthly or yearly. Until then you keep everything you
        have now. Questions? Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
      </p>
    </div>
  );
}
