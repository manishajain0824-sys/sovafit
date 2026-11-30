import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CHOOSE_ACTIVE_HREF, PRICE_TIERS, type BillingState } from '@caltracker/shared';
import { SeatLine } from '@/components/billing/billing-banner';
import { PendingInvites } from '@/components/billing/pending-invites';
import { ButtonLink, Card, Chip, PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { loadBilling, loadOpenInvites, longDate, renderedAt } from '@/lib/billing';
import { createServerSupabase } from '@/lib/supabase/server';
import styles from '@/components/billing/billing.module.css';

export const metadata: Metadata = { title: 'Subscription' };

// Settings → Subscription, placeholder for coach billing step 4: plan, seats, pending invites and who is active.
// Choosing and paying for a plan arrives with checkout (step 3); until then this page says so plainly.

function planLine(b: BillingState, now: number): { name: string; detail: string } {
  const tierName = PRICE_TIERS.find((t) => t.code === b.tier)?.name ?? 'Free';
  const limit = b.limit === null ? 'no client limit' : `up to ${b.limit} active clients`;
  switch (b.status) {
    case 'comped':
      return { name: 'Free of charge', detail: 'Your account has no client limit.' };
    case 'trialing': {
      if (b.trialEndsAt && Date.parse(b.trialEndsAt) > now) {
        return { name: 'Free trial', detail: `Every feature, ${limit}, until ${longDate(b.trialEndsAt)}. Then Free (5 clients) unless you choose a plan.` };
      }
      return { name: 'Free trial', detail: `Every feature, ${limit}.` };
    }
    case 'active':
    case 'past_due':
      return { name: tierName, detail: `Every feature, ${limit}.` };
    default:
      return { name: 'Free', detail: `Every feature, ${limit}.` };
  }
}

export default async function SubscriptionPage() {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const [billing, invites] = await Promise.all([loadBilling(supabase, workspaceId), loadOpenInvites(supabase, workspaceId)]);
  // Not there until plans exist (app_config.billing_enabled, step 2/3).
  if (!billing?.enabled) notFound();
  const now = renderedAt();
  const limited = billing !== null && billing.enforced && billing.limit !== null;
  const plan = billing ? planLine(billing, now) : null;

  return (
    <div className={styles.page}>
      <PageHeader title="Subscription" />

      <Card className={styles.section}>
        <h2 className={styles.sectionTitle}>{plan ? plan.name : 'Your plan'}</h2>
        <p className={styles.muted}>
          {limited && plan ? plan.detail : 'Every feature, with no client limit for now.'}
        </p>
        <p className={styles.muted}>Choosing a paid plan is coming soon. Nothing you have is lost in the meantime.</p>
      </Card>

      {limited && billing ? (
        <Card className={styles.section} aria-labelledby="seats-title">
          <h2 id="seats-title" className={styles.sectionTitle}>
            Clients
          </h2>
          <SeatLine billing={billing} />
          <p className={styles.muted}>Pending invites count as seats until they are accepted or cancelled.</p>
          <PendingInvites invites={invites} idPrefix="subscription" />
        </Card>
      ) : null}

      {limited && billing && (billing.paused > 0 || billing.active > (billing.limit ?? Infinity)) ? (
        <Card className={styles.section}>
          <h2 className={styles.sectionTitle}>Who&apos;s active</h2>
          <p className={styles.muted}>
            {`${billing.paused} ${billing.paused === 1 ? 'client is' : 'clients are'} paused. Paused clients can't use the app until you make them active. Nothing is deleted.`}
          </p>
          <p className={styles.muted}>
            {billing.choiceFree || !billing.nextChoiceAt
              ? 'You can choose who stays active now.'
              : `You can change who's active again on ${longDate(billing.nextChoiceAt)}.`}
          </p>
          <div className={styles.noticeActions}>
            <ButtonLink href={CHOOSE_ACTIVE_HREF} variant="secondary" phSafe>
              Choose who&apos;s active
            </ButtonLink>
            {billing.paused > 0 ? <Chip tone="warning">{`${billing.paused} paused`}</Chip> : null}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
