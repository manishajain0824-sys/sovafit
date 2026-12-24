import type { ReactNode } from 'react';
import type { IsoDate } from '@caltracker/shared';
import { ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { anyTimeRow } from '@/lib/any-time-row';
import type { AnyTimeEntry } from '@/lib/any-time-data';
import styles from './without-a-day.module.css';

/**
 * "Without a day": the workouts shared with the client with no day, under the selected day on the Training page (drawn
 * 24 Dec 2026). Each row says how it stands (not started, done n times, in progress) and has the ⋯ menu; a session the
 * client is doing now gets "Watch live" (Continue when the coach is the one logging it). A past client's box has no actions.
 */
export function WithoutADay({
  entries,
  clientId,
  firstName,
  today,
  timeZone,
  readOnly,
  menuOf,
}: {
  entries: readonly AnyTimeEntry[];
  clientId: string;
  firstName: string;
  today: IsoDate;
  timeZone?: string | undefined;
  readOnly: boolean;
  menuOf: (entry: AnyTimeEntry, live: boolean, times: number) => ReactNode;
}) {
  if (entries.length === 0) return null;
  return (
    <section className={styles.box} aria-labelledby="without-a-day-heading" data-without-a-day data-testid="without-a-day">
      <div>
        <h3 id="without-a-day-heading" className={styles.heading}>
          Without a day
        </h3>
        <p className={styles.sub}>{firstName} can start these any time, as often as they like</p>
      </div>
      <ul className={styles.rows}>
        {entries.map((entry) => {
          const row = anyTimeRow(entry, today, timeZone);
          const watch = row.live && entry.live ? (entry.live.mine ? { label: 'Continue', href: `/clients/${clientId}/log/${entry.id}` } : { label: 'Watch live', href: `/clients/${clientId}/logs/${entry.live.id}` }) : null;
          return (
            <li key={entry.id} className={styles.row} data-testid="without-a-day-row" data-live={row.live ? 'true' : undefined}>
              <div className={styles.text}>
                <div className={styles.nameLine}>
                  <span className={styles.name}>{entry.name}</span>
                  {row.live ? <span className={styles.chip}>In progress</span> : null}
                </div>
                <span className={styles.meta}>{row.meta}</span>
                {row.also ? <span className={cx(styles.meta, styles.also)}>{row.also}</span> : null}
                {watch && !readOnly ? (
                  <ButtonLink href={watch.href} variant="primary" size="compact" className={styles.watch} aria-label={`${watch.label}: ${entry.name}`}>
                    {watch.label}
                  </ButtonLink>
                ) : null}
              </div>
              {readOnly ? null : <div className={styles.menu}>{menuOf(entry, row.live, row.times)}</div>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
