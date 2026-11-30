import type { Metadata } from 'next';
import { formatFullName, localToday, SUBSCRIPTION_HREF } from '@caltracker/shared';
import { ButtonLink, Card, PageHeader } from '@/components/ui';
import { requireCoach } from '@/lib/auth';
import { loadBilling, loadPausedIds, longDate, renderedAt } from '@/lib/billing';
import { byRecentActivity, initialChoice, lastActiveLabel } from '@/lib/choose-active';
import { loadHomeData } from '@/lib/coach-home';
import { createServerSupabase } from '@/lib/supabase/server';
import { initials } from '../avatar';
import { ChooseForm } from './choose-form';
import styles from './choose-active.module.css';

export const metadata: Metadata = { title: "Choose who's active" };

/** Far enough back that "most recent workout" is right for nearly everyone. */
const LOOKBACK_DAYS = 365;
const DAY_MS = 24 * 60 * 60 * 1000;

export default async function ChooseActivePage() {
  const { workspaceId } = await requireCoach();
  const supabase = await createServerSupabase();
  const billing = await loadBilling(supabase, workspaceId);
  const back = { href: '/clients', label: 'Clients' };

  // Billing not enforced, or no limit: nothing to choose.
  if (!billing?.enforced || billing.limit === null) {
    return (
      <div className={styles.page}>
        <PageHeader title="Choose who's active" back={back} />
        <p className={styles.lead}>Every client is active. There is nothing to choose right now.</p>
      </div>
    );
  }

  const [home, pausedIds, activity] = await Promise.all([
    loadHomeData(supabase, workspaceId, localToday('UTC'), LOOKBACK_DAYS),
    loadPausedIds(supabase, workspaceId, billing),
    // The same "last active" the automatic choice ranks by (workouts, meals, messages).
    supabase.rpc('billing_client_activity', { p_ws: workspaceId }),
  ]);
  const lastActive = new Map((activity.data ?? []).map((a) => [a.client_id, a.last_active_at]));
  const paused = new Set(pausedIds);
  const now = renderedAt();
  const sorted = byRecentActivity(
    home.clients.map((c) => ({
      id: c.id,
      name: formatFullName({ firstName: c.firstName, lastName: c.lastName }) || 'Client',
      lastActiveAt: lastActive.get(c.id) ?? c.lastFinishedAt,
      joinedAt: c.joinedAt,
      paused: paused.has(c.id),
    })),
  );
  // Open invites already hold seats (choose_active_clients refuses more than this).
  const max = Math.max(0, billing.limit - billing.openInvites);
  const total = sorted.length;
  const waitUntil = !billing.choiceFree && billing.nextChoiceAt ? billing.nextChoiceAt : null;
  const nextChange = longDate(new Date(now + 30 * DAY_MS).toISOString());

  return (
    <div className={styles.page}>
      <PageHeader
        title="Choose who stays active"
        back={back}
        action={
          <ButtonLink href={SUBSCRIPTION_HREF} variant="secondary" phSafe>
            Upgrade instead
          </ButtonLink>
        }
      />
      <p className={styles.lead}>
        {`Your plan has ${billing.limit} active ${billing.limit === 1 ? 'client' : 'clients'}. You have ${total}.`}
        {billing.openInvites > 0
          ? ` ${billing.openInvites} pending ${billing.openInvites === 1 ? 'invite holds a seat' : 'invites hold seats'}, so you can keep ${max} active. Cancel an invite to keep one more.`
          : ''}
      </p>

      {max === 0 ? (
        <Card>
          <p className={styles.lead}>
            {`Your ${billing.openInvites} pending ${billing.openInvites === 1 ? 'invite uses' : 'invites use'} every seat on your plan. Cancel a pending invite or upgrade, then choose who stays active.`}
          </p>
        </Card>
      ) : !billing.isOwner ? (
        <Card>
          <p className={styles.lead}>Only the account owner can change who&apos;s active.</p>
          <ul className={styles.list} aria-label="Clients">
            {sorted.map((c) => (
              <li key={c.id} className={styles.row} data-on={c.paused ? undefined : ''}>
                <span aria-hidden="true" className={styles.avatar}>
                  {initials(c.name)}
                </span>
                <span className={styles.who}>
                  <span className={styles.name}>{c.name}</span>
                  <span className={styles.last}>{lastActiveLabel(c.lastActiveAt, now)}</span>
                </span>
                <span className={styles.pausedNow}>{c.paused ? 'Paused' : 'Active'}</span>
              </li>
            ))}
          </ul>
        </Card>
      ) : waitUntil ? (
        <Card>
          <p className={styles.lead}>{`You can change who's active again on ${longDate(waitUntil)}. Upgrading makes everyone active straight away.`}</p>
        </Card>
      ) : (
        <ChooseForm
          rows={sorted.map((c) => ({ ...c, lastLabel: lastActiveLabel(c.lastActiveAt, now), initials: initials(c.name) }))}
          max={max}
          initial={initialChoice(sorted, max)}
          nextChange={nextChange}
        />
      )}
    </div>
  );
}
