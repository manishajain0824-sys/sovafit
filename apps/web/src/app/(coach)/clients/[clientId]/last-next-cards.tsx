'use client';

import type { ReactNode } from 'react';
import { formatLogDuration, type IsoDate } from '@caltracker/shared';
import { formatShortDay } from '@/components/calendar/format';
import { ChevronIcon } from '@/components/ui/chevron-icon';
import { ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { pendingSwapNote } from '@/lib/workout-swaps';
import { nextCardActions } from '@/lib/workout-link';
import { PendingSwapStatus } from '@/components/calendar/month-calendar';
import calendarStyles from '@/components/calendar/calendar.module.css';
import type { CalendarEntry } from './client-calendar';
import styles from './client-page.module.css';

/**
 * "8 exercises · 45 min" (the length only once done), or null when there's nothing to say. A done one counts what was
 * logged (added and swapped exercises included), not the plan; one logged with nothing ticked falls back to the plan.
 */
export const metaText = (w: Pick<CalendarEntry, 'preview' | 'logId' | 'durationS' | 'loggedExercises'>) => {
  const n = w.logId && w.loggedExercises ? w.loggedExercises : w.preview ? w.preview.lines.length + w.preview.more : 0;
  const parts = [
    ...(n > 0 ? [`${n} ${n === 1 ? 'exercise' : 'exercises'}`] : []),
    ...(w.logId && w.durationS ? [formatLogDuration(w.durationS)] : []),
  ];
  return parts.length > 0 ? parts.join(' · ') : null;
};

/**
 * The phone's date bar above the compact client calendar: today's date, and "Show calendar" / "Hide calendar". The
 * whole bar is the one button (no arrows: PO, 2026-11-28). Shown on phones only (CSS).
 */
export function CalendarBar({ today, open, controls, onToggle }: { today: IsoDate; open: boolean; controls: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={styles.calendarBar}
      aria-expanded={open}
      aria-controls={controls}
      // Read as "Sat 28 Nov, today. Show calendar" (the spans alone would run together).
      aria-label={`${formatShortDay(today)}, today. ${open ? 'Hide' : 'Show'} calendar`}
      onClick={onToggle}
    >
      {/* The {' '} keep the visible words apart in the text (the flex layout ignores them), so the label above still
          contains what is on screen word for word (WCAG 2.5.3, axe label-content-name-mismatch). */}
      <span className={styles.calendarBarDate}>
        {formatShortDay(today)}{' '}
        <span className={calendarStyles.todayTag}>Today</span>
      </span>{' '}
      <span className={styles.calendarBarAction}>
        {open ? 'Hide calendar' : 'Show calendar'}
        <span aria-hidden="true" className={cx(styles.calendarBarChevron, open && styles.calendarBarChevronOpen)}>
          <ChevronIcon direction="right" size={16} />
        </span>
      </span>
    </button>
  );
}

/** A card's label, with the workout's ⋯ menu at the top right (it doesn't make the row taller). */
function CardHead({ label, menu }: { label: string; menu: ReactNode }) {
  return (
    <header className={styles.lastNextHead}>
      <h3 className={styles.lastNextLabel}>{label}</h3>
      {menu ? <div className={styles.lastNextMenu}>{menu}</div> : null}
    </header>
  );
}

/**
 * "Last workout" (done or missed, with View) and "Next workout" (View, and Log: the one copper button) side by side
 * (nextCardActions): View opens a done workout's log, one in progress its live log, any other the workout; Log opens
 * the session page (#43, #45). Each card's ⋯ has the
 * calendar card's options (PO, 5 Dec: edit, move, copy or delete without opening the calendar).
 */
export function LastNextCards({
  last,
  next,
  today,
  clientId,
  menuOf,
  className,
}: {
  last: CalendarEntry | null;
  next: CalendarEntry | null;
  today: IsoDate;
  clientId: string;
  /** The workout's ⋯ menu (the calendar card's options), top right of its card; null for none. */
  menuOf?: ((w: CalendarEntry) => ReactNode) | undefined;
  className?: string | undefined;
}) {
  const lastSwap = last ? pendingSwapNote(last, last.date, today) : null;
  const nextSwap = next ? pendingSwapNote(next, next.date, today) : null;
  const nextActions = next ? nextCardActions(clientId, next, today) : null;
  return (
    <section aria-label="Last and next workout" className={cx(styles.lastNext, className)}>
      <div className={cx(styles.lastNextCard, last?.logId && styles.lastNextDone)}>
        <CardHead label="Last workout" menu={last && menuOf ? menuOf(last) : null} />
        {last ? (
          <>
            <p className={styles.lastNextDate}>{formatShortDay(last.date)}</p>
            <p className={styles.lastNextName}>{last.name}</p>
            {metaText(last) ? <p className={styles.lastNextMeta}>{metaText(last)}</p> : null}
            {last.addedByClient ? <p className={styles.lastNextMeta}>Added by client</p> : null}
            {last.logId ? (
              <p className={styles.lastNextDoneNote}>
                <span aria-hidden="true">✓</span> Done
              </p>
            ) : last.swapped ? (
              <p className={styles.lastNextMeta}>Swapped by client</p>
            ) : lastSwap ? (
              // A swap the client chose but hasn't done: a "Swapped · not done" chip, never Missed.
              <p className={styles.lastNextStatus}>
                <PendingSwapStatus note={lastSwap} chipClassName={styles.lastNextChip} lineClassName={styles.lastNextMeta} />
              </p>
            ) : (
              <p className={styles.lastNextMissedNote}>
                <span aria-hidden="true">!</span> Missed
              </p>
            )}
            <ButtonLink href={nextCardActions(clientId, last, today).view} variant="secondary" size="compact" className={styles.lastNextButton} aria-label={`View ${last.name}`}>
              View
            </ButtonLink>
          </>
        ) : (
          <>
            <p className={styles.lastNextName}>None yet</p>
            <p className={styles.lastNextMeta}>Done and missed workouts show here.</p>
          </>
        )}
      </div>
      <div className={styles.lastNextCard}>
        <CardHead label="Next workout" menu={next && menuOf ? menuOf(next) : null} />
        {next && nextActions ? (
          <>
            <p className={styles.lastNextDate}>
              {formatShortDay(next.date)}
              {next.date === today ? <span className={calendarStyles.todayTag}><span className={calendarStyles.srOnly}>, </span>Today</span> : null}
            </p>
            <p className={styles.lastNextName}>{next.name}</p>
            {metaText(next) ? <p className={styles.lastNextMeta}>{metaText(next)}</p> : null}
            {/* The client swapped it for another workout and hasn't done that yet: a "Swapped · not done yet" chip. */}
            {nextSwap ? (
              <p className={styles.lastNextStatus}>
                <PendingSwapStatus note={nextSwap} chipClassName={styles.lastNextChip} lineClassName={styles.lastNextMeta} />
              </p>
            ) : null}
            {/* As on the calendar: being logged right now (today's; a past one would be Missed, never next). */}
            {next.inProgress ? (
              <p className={cx(calendarStyles.inProgressNote, styles.lastNextChip)}>
                <span aria-hidden="true" className={calendarStyles.inProgressDot} />
                {/* Whose: the coach's own session in person says so (Home's "You're logging"), #43. */}
                <span>{next.liveLog?.mine ? 'You’re logging' : 'In progress'}</span>
              </p>
            ) : null}
            {/* View (the plan, or the live log while it is being logged) and Log (copper: the session page, which shows the
                client's live log when they are mid-workout, #43). Edit, swap and copy stay in the menu (#45). A later day
                has no Log yet: View is the copper one. */}
            <div className={styles.lastNextButtons}>
              <ButtonLink
                href={nextActions.view}
                variant={nextActions.log ? 'secondary' : 'primary'}
                size="compact"
                className={styles.lastNextButton}
                aria-label={`View ${next.name}`}
              >
                View
              </ButtonLink>
              {nextActions.log ? (
                <ButtonLink href={nextActions.log} variant="primary" size="compact" className={styles.lastNextButton} aria-label={`Log ${next.name}`}>
                  Log
                </ButtonLink>
              ) : null}
            </div>
          </>
        ) : (
          <>
            <p className={styles.lastNextName}>Nothing planned</p>
            <p className={styles.lastNextMeta}>Use + Add workout or Assign program.</p>
          </>
        )}
      </div>
    </section>
  );
}
