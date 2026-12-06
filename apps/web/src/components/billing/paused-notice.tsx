import { CHOOSE_ACTIVE_HREF, SUBSCRIPTION_HREF } from '@caltracker/shared';
import { ButtonLink } from '@/components/ui';
import styles from './billing.module.css';

/**
 * On a paused client's page (mockups §7): why they are paused, what still works, and the two ways out. Viewing their
 * history, notes and removing them still work; changing their training is refused until they are active again.
 */
export function PausedNotice({ firstName, nextChoiceOn, lockedOut }: { firstName: string; nextChoiceOn: string | null; lockedOut: boolean }) {
  const who = firstName || 'This client';
  return (
    <div className={styles.notice} role="status" data-paused-notice="">
      <p>
        <strong>{`${who} is paused`}</strong>
        {` because you have more clients than your plan allows. ${lockedOut ? `${who} can't use the app while paused. ` : ''}Nothing is deleted. To change their training${lockedOut ? ' or message them' : ''}, upgrade or make them active${nextChoiceOn ? ` (from ${nextChoiceOn})` : ''}.`}
      </p>
      <div className={styles.noticeActions}>
        <ButtonLink href={SUBSCRIPTION_HREF} variant="secondary" size="compact" phSafe>
          Upgrade
        </ButtonLink>
        <ButtonLink href={CHOOSE_ACTIVE_HREF} variant="quiet" size="compact" phSafe>
          Choose who&apos;s active
        </ButtonLink>
      </div>
    </div>
  );
}
