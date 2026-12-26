import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { CHOOSE_ACTIVE_HREF, PRICE_TIERS, TRIAL_CLIENT_LIMIT, YEARLY_MONTHS } from '@caltracker/shared';
import billingStyles from '@/components/billing/billing.module.css';
import { InviteCoachCard } from '@/components/billing/invite-coach-card';
import { PendingInvites } from '@/components/billing/pending-invites';
import { ButtonLink, Card, Chip, PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { loadBilling, loadBillingSwitches, loadOpenInvites, loadPaidAt, loadWorkspaceBilling, renderedAt } from '@/lib/billing';
import { loadReferrals } from '@/lib/referrals/load';
import { siteOrigin } from '@/lib/referrals/view';
import { createServerSupabase } from '@/lib/supabase/server';
import { CheckoutStage } from './checkout-stage';
import { ChoosePlan } from './choose-plan';
import { PlanCards } from './plan-cards';
import { longDate, planView } from './plan-view';
import { PlanWords } from './plan-words';
import { SeatsCard } from './seats-card';
import { subscriptionView } from './subscription-view';
import { WORDS } from './words';
import styles from './subscription.module.css';

export const metadata = { title: 'Subscription' };

const FREE_LIMIT = PRICE_TIERS.find((t) => t.code === 'free')?.clientLimit ?? 5;

/**
 * Settings › Subscription: the plan, what it costs and when, Cancel plan and Stop the payments, choosing a plan, the clients
 * the plan holds and who is active (once limits are enforced), and the owner's "Invite a coach" card (while referrals are on).
 * What it says is worked out in plan-view.ts, in the words of words.ts. Not there while billing is switched off (404).
 */
export default async function SubscriptionPage() {
  const coach = await requireCoach();
  const supabase = await createServerSupabase();
  const [{ state, status, market }, limits, switches, invites, referrals, h] = await Promise.all([
    loadWorkspaceBilling(supabase, coach.workspaceId),
    loadBilling(supabase, coach.workspaceId),
    loadBillingSwitches(supabase),
    loadOpenInvites(supabase, coach.workspaceId),
    // Null (no card) for staff, test and comped workspaces, and while referrals are switched off.
    loadReferrals(supabase, coach.workspaceId),
    headers(),
  ]);
  if (status === null) notFound();

  const { summary, canChoose } = subscriptionView({ status, state, freeLimit: FREE_LIMIT, trialClientLimit: TRIAL_CLIENT_LIMIT, longDate });
  // Only a yearly plan has the 7-day refund line in its cancel question.
  const yearly = limits?.interval === 'year' ? PRICE_TIERS.find((t) => t.code === limits.tier && t.code !== 'free') : undefined;
  const paidAt = yearly ? await loadPaidAt(supabase, coach.workspaceId, { minor: yearly.monthlyMinor[market] * YEARLY_MONTHS, currency: market.toUpperCase() }) : null;
  const view = limits && planView({
    billing: limits, trial: state, market, paidAt, now: renderedAt(),
    switches: { checkout: switches.checkout && (market !== 'usd' || switches.usd), cancel: switches.cancel },
  });
  const limited = limits !== null && limits.enforced && limits.limit !== null;

  const choose = canChoose ? view?.choose : null;
  const words = limits?.payments?.checkout?.consent;
  const onTrial = status === 'trialing' && state.kind === 'trial';

  return (
    <div className={styles.page}>
      <PageHeader title="Subscription" back={{ href: '/profile', label: 'Settings' }} />
      <CheckoutStage running={view?.paid === true} chosen={limits?.payments?.newPlanBlocked === 'subscription_pending'} seatsInUse={limited ? limits.seatsInUse : null}>
        {view ? (
          <PlanCards view={view} summary={status === 'comped' ? summary : null} />
        ) : (
          <Card className={styles.hero}>
            <p className={styles.summary} data-ph-safe="">{summary}</p>
          </Card>
        )}

        {view?.whosActive ? (
          <Card className={`${billingStyles.section} ${styles.card}`}>
            <h2 className={billingStyles.sectionTitle}>{view.whosActive.title}</h2>
            <p className={billingStyles.muted}>{view.whosActive.text}</p>
            <div className={styles.actions} data-main="">
              <ButtonLink href={CHOOSE_ACTIVE_HREF} phSafe>{WORDS.chooseActive}</ButtonLink>
            </div>
          </Card>
        ) : limited && limits.paused > 0 ? (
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

        {choose === 'picker' && words ? <ChoosePlan words={words} market={market} trialEndsAt={onTrial ? state.endsAt : null} /> : null}
        {view?.choose === 'later' ? (
          <Card className={`${billingStyles.section} ${styles.card}`}>
            <h2 className={billingStyles.sectionTitle}>{WORDS.choosePlan}</h2>
            <p className={billingStyles.muted}>{WORDS.chooseLater}</p>
          </Card>
        ) : null}

        {choose === 'country' ? (
          <Card className={`${billingStyles.section} ${styles.card}`}>
            <h2 className={billingStyles.sectionTitle}>{WORDS.paidPlans}</h2>
            <p className={billingStyles.muted}>{status === 'trialing' ? WORDS.noCountry : `${WORDS.noCountry} ${WORDS.freeKeepsWorking(FREE_LIMIT)}`}</p>
          </Card>
        ) : null}
        {choose === 'noWords' ? (
          <Card className={`${billingStyles.section} ${styles.card}`}>
            <h2 className={billingStyles.sectionTitle}>{WORDS.choosePlan}</h2>
            <p className={billingStyles.muted}><PlanWords text={WORDS.cannotBuy} /></p>
          </Card>
        ) : null}

        {/* On a free plan or the trial only while an invite holds a seat: that is where it can be cancelled. */}
        {limited && limits.limit !== null && (view?.paid || choose === 'country' || invites.length > 0) ? (
          <SeatsCard used={limits.seatsInUse} limit={limits.limit}>
            <PendingInvites invites={invites} idPrefix="subscription" />
          </SeatsCard>
        ) : null}

      </CheckoutStage>

      {referrals ? (
        <InviteCoachCard data={referrals} origin={siteOrigin(h.get('host'))} now={renderedAt()} className={styles.card} />
      ) : null}

      <p className={styles.note} data-ph-safe=""><PlanWords text={WORDS.help} /></p>
    </div>
  );
}
