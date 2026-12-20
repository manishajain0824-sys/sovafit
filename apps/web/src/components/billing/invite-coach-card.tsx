import { Card, Chip } from '@/components/ui';
import { longDate } from '@/lib/billing-read';
import type { ReferralData } from '@/lib/referrals/load';
import { monthsSummary, referralLink, referralStage } from '@/lib/referrals/view';
import { InviteShareActions } from './invite-share-actions';
import styles from './invite-coach.module.css';

/**
 * "Invite a coach" on Subscription (referrals R6): the owner's link, the rules in plain words, free months earned (x/3)
 * with each waiting month's last day, and the coaches they invited ("Priya S.", signed up / earned / not counted).
 * Only rendered when loadReferrals returned data: never for staff, nor while referrals are switched off. Using a
 * waiting month is R4; nothing here claims one.
 */
export function InviteCoachCard({ data, origin, now, className }: { data: ReferralData; origin: string; now: number; className?: string | undefined }) {
  const link = referralLink(origin, data.code);
  const months = monthsSummary(data.credits, now);
  return (
    <Card className={`${styles.card} ${className ?? ''}`} aria-labelledby="invite-coach-title" data-testid="invite-coach-card">
      <h2 id="invite-coach-title" className={styles.title} data-ph-safe="">
        Invite a coach
      </h2>
      <p className={styles.rules} data-ph-safe="">
        Share your link with another coach. Once they have paid for Sovafit twice, you get a free month: your next payment
        date moves one month later. Up to {months.cap} free months.
      </p>

      <div className={styles.linkBox}>
        <span className={styles.linkLabel} data-ph-safe="">
          Your invite link
        </span>
        <span className={styles.link} data-testid="invite-link">
          {link}
        </span>
      </div>
      <InviteShareActions link={link} />

      <div className={styles.months}>
        <p className={styles.monthsLine}>
          <span data-ph-safe="">Free months earned</span>{' '}
          <strong data-testid="months-earned">{`${months.earned}/${months.cap}`}</strong>
        </p>
        {months.waiting.map((w) => (
          <p key={w.id} className={styles.muted}>
            {`1 free month waiting. Use it by ${longDate(w.expiresAt)}, or it lapses.`}
          </p>
        ))}
        {months.lapsed > 0 ? (
          <p className={styles.muted}>{`${months.lapsed} free ${months.lapsed === 1 ? 'month' : 'months'} lapsed (not used within 90 days).`}</p>
        ) : null}
      </div>

      <h3 className={styles.listTitle} data-ph-safe="">
        Coaches you invited
      </h3>
      {data.referrals.length === 0 ? (
        <p className={styles.muted} data-ph-safe="">
          No one yet. When a coach signs up with your link, they show here.
        </p>
      ) : (
        <ul className={styles.list} aria-label="Coaches you invited">
          {data.referrals.map((r) => {
            const stage = referralStage(r.stage);
            return (
              <li key={r.id} className={styles.row}>
                <span className={styles.rowText}>
                  <span className={styles.name}>{r.display_name}</span>
                  <span className={styles.muted}>{`Signed up ${longDate(r.signed_up_at)}`}</span>
                  {stage.reason ? (
                    <span className={styles.muted} data-ph-safe="">
                      {stage.reason}
                    </span>
                  ) : null}
                </span>
                <Chip tone={stage.tone} phSafe>
                  {stage.label}
                </Chip>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
