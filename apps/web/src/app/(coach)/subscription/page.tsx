import { notFound } from 'next/navigation';
import { CHOOSE_ACTIVE_HREF, PRICE_TIERS, SUPPORT_EMAIL, TRIAL_CLIENT_LIMIT } from '@caltracker/shared';
import { SeatLine } from '@/components/billing/billing-banner';
import billingStyles from '@/components/billing/billing.module.css';
import { PendingInvites } from '@/components/billing/pending-invites';
import { ButtonLink, Card, Chip, PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { loadBilling, loadOpenInvites, loadWorkspaceBilling } from '@/lib/billing';
import { createServerSupabase } from '@/lib/supabase/server';
import { ChoosePlan } from './choose-plan';
import styles from './subscription.module.css';

export const metadata = { title: 'Subscription' };

const FREE_LIMIT = PRICE_TIERS.find((t) => t.code === 'free')?.clientLimit ?? 5;

const longDate = (iso: string) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(iso));

/**
 * Settings → Subscription. Step 2: where the coach's trial stands. Step 4: seats in use (pending invites included, each
 * with Cancel invite) and who is active, once client limits are enforced. Choosing and paying for a plan comes in
 * Step 3 (Razorpay). Not there at all while billing is switched off (404).
 */
export default async function SubscriptionPage() {
  const coach = await requireCoach();
  const supabase = await createServerSupabase();
  const [{ state, status }, limits, invites] = await Promise.all([
    loadWorkspaceBilling(supabase, coach.workspaceId),
    loadBilling(supabase, coach.workspaceId),
    loadOpenInvites(supabase, coach.workspaceId),
  ]);
  if (status === null) notFound();

  const summary =
    state.kind === 'trial'
      ? `Free trial until ${longDate(state.endsAt)}: every feature, up to ${TRIAL_CLIENT_LIMIT} clients.`
      : state.kind === 'ended'
        ? `Free plan: up to ${FREE_LIMIT} clients. Your free trial has ended; nothing was deleted.`
        : status === 'comped'
          ? 'Your account is free of charge. Nothing to do here.'
          : `Free trial: every feature, up to ${TRIAL_CLIENT_LIMIT} clients.`;
  // Client limits (step 4) only once they are enforced, and never for an unlimited (comped) workspace.
  // Paid plans can be chosen by a coach on the trial or on Free (billing is on, or this page is a 404).
  const canChoose = status !== 'comped' && (state.kind === 'trial' || state.kind === 'ended');
  const limited = limits !== null && limits.enforced && limits.limit !== null;

  return (
    <div className={styles.page}>
      <PageHeader title="Subscription" />
      <Card className={styles.hero}>
        <p className={styles.summary} data-ph-safe="">{summary}</p>
      </Card>

      {canChoose ? <ChoosePlan /> : null}

      {limited ? (
        <Card className={`${billingStyles.section} ${styles.card}`} aria-labelledby="seats-title">
          <h2 id="seats-title" className={billingStyles.sectionTitle}>
            Clients
          </h2>
          <SeatLine billing={limits} />
          <p className={billingStyles.muted}>Pending invites count as seats until they are accepted or cancelled.</p>
          <PendingInvites invites={invites} idPrefix="subscription" />
        </Card>
      ) : null}

      {limited && limits.paused > 0 ? (
        <Card className={`${billingStyles.section} ${styles.card}`}>
          <h2 className={billingStyles.sectionTitle}>Who&apos;s active</h2>
          <p className={billingStyles.muted}>
            {`${limits.paused} ${limits.paused === 1 ? 'client is' : 'clients are'} paused. Paused clients can't use the app until you make them active. Nothing is deleted.`}
          </p>
          <p className={billingStyles.muted}>
            {limits.choiceFree || !limits.nextChoiceAt
              ? 'You can choose who stays active now.'
              : `You can change who's active again on ${longDate(limits.nextChoiceAt)}.`}
          </p>
          <div className={billingStyles.noticeActions}>
            <ButtonLink href={CHOOSE_ACTIVE_HREF} variant="secondary" phSafe>
              Choose who&apos;s active
            </ButtonLink>
            <Chip tone="warning">{`${limits.paused} paused`}</Chip>
          </div>
        </Card>
      ) : null}

      <p className={styles.note} data-ph-safe="">
        {canChoose ? 'Solo (15 clients), Pro (30) and Studio (50), monthly or yearly.' : 'Paid plans: Solo (15 clients), Pro (30) and Studio (50).'} Questions? Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
      </p>
    </div>
  );
}
