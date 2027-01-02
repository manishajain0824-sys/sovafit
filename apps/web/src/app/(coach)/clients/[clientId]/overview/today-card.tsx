'use client';

import Link from 'next/link';
import { useCallback, useState } from 'react';
import { dayTile, formatPlainDay, formatTimeOfDay, swapStatusNote, workoutSwap, type IsoDate } from '@caltracker/shared';
import { EyeIcon, PencilIcon } from '@/components/forms/form-icons';
import { ButtonLink, Chip } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import type { ClientOverview } from '@/lib/client-overview';
import { canViewWorkout, clientToday, relativeDay, type NextWorkout } from '@/lib/client-today';
import { useNowMinute } from './use-now';
import { ActionToast, WorkoutActionsMenu, type ActionMessage } from '../workout-actions-menu';
import styles from '../client-page.module.css';

/**
 * The top of the client Overview: what is happening with this client today. A workout planned today (Log session), the
 * client training right now (Watch live, or Continue for the coach's own session), or nothing today (+ Add workout,
 * which opens the Add workout window on the Training tab). The rules are in lib/client-today.ts, shared with Home.
 * A planned workout has the calendar card's ⋯ menu top right (PO, 5 Dec): edit, move, swap, copy, save or delete it here.
 */
export function TodayCard({ data, today, coachId, clientName }: { data: ClientOverview; today: IsoDate; coachId: string; clientName: string }) {
  // The ⋯ menu's messages live here, so "Deleted Legs." stays once the card has nothing planned.
  const [message, setMessage] = useState<ActionMessage | null>(null);
  const dismiss = useCallback(() => setMessage(null), []);
  // A delete or move took the workout off the card (its menu is gone): focus goes to what replaced it ("+ Add workout",
  // not the Last/Next lines above it, #4), or else the card's first control (the next workout's ⋯), never the page.
  const onGone = useCallback(() => {
    requestAnimationFrame(() => {
      const card = document.querySelector<HTMLElement>('section[aria-label="Today"][data-today]');
      (card?.querySelector<HTMLElement>('[data-focus-after-gone]') ?? card?.querySelector<HTMLElement>('a[href], button') ?? card)?.focus();
    });
  }, []);
  return (
    <>
      <TodayCardBody data={data} today={today} coachId={coachId} clientName={clientName} onMessage={setMessage} onGone={onGone} />
      <ActionToast message={message} onDismiss={dismiss} />
    </>
  );
}

function TodayCardBody({
  data,
  today,
  coachId,
  clientName,
  onMessage,
  onGone,
}: {
  data: ClientOverview;
  today: IsoDate;
  coachId: string;
  clientName: string;
  onMessage: (m: ActionMessage | null) => void;
  onGone: () => void;
}) {
  const now = useNowMinute();
  // The clock is the browser's: until it is known (server render, hydration) keep the card's place.
  if (!now) return <section aria-label="Today" aria-busy="true" className={cx(styles.today, styles.todayLoading)} />;
  const t = clientToday({ clientId: data.clientId, coachId, today, nowMs: now.getTime(), workouts: data.workouts, live: data.live });
  const dayChip = `Today · ${formatPlainDay(today)}`;

  if (t.kind === 'live') {
    const pct = t.log.total === 0 ? 0 : Math.round((t.log.done / t.log.total) * 100);
    return (
      <section aria-label="Today" className={cx(styles.today, styles.todayLive)} data-today="live">
        <div className={styles.todayTop}>
          <Chip tone="neutral">{dayChip}</Chip>
          <Chip tone="live" className={styles.liveLabel}>
            <span className={styles.liveDot} aria-hidden="true" />
            Training now
          </Chip>
        </div>
        <h2 className={styles.todayTitle}>{t.log.name}</h2>
        <div className={styles.liveMeta}>
          <p className={styles.liveSets}>
            {t.log.amrapText ?? `${t.log.done} of ${t.log.totalText} sets done`}
          </p>
          <p className={styles.liveSince}>
            started {formatTimeOfDay(t.log.startedAt)} · {t.minutes} min
          </p>
        </div>
        {t.log.amrapText ? null : (
          <div className={styles.liveTrack} aria-hidden="true">
            <span className={styles.liveFill} style={{ width: `${pct}%` }} />
          </div>
        )}
        <ButtonLink href={t.action.href} variant="big" className={styles.todayAction}>
          {t.action.label}
        </ButtonLink>
      </section>
    );
  }

  if (t.kind === 'planned') {
    const programName = data.todayPrograms[t.workout.id];
    // Swapped (Swap today's workout), with the Training tab's words: "Swapped · done" or "Swapped · not done yet", then
    // "Client swapped to B" under the planned workout's name. Never Log session once the swap is done.
    const swap = workoutSwap(t.workout);
    const swapNote = swap ? swapStatusNote(swap, t.workout.scheduledOn, today) : null;
    const state =
      t.status.kind === 'done' ? (
        <Chip tone="success">✓ Done</Chip>
      ) : t.status.kind === 'training' ? (
        <Chip tone="live">● Live</Chip>
      ) : swapNote ? (
        <Chip tone={swapNote.done ? 'success' : 'info'}>{swapNote.chip}</Chip>
      ) : null;
    return (
      <section aria-label="Today" className={styles.today} data-today="planned">
        <div className={styles.todayTop}>
          <Chip tone="neutral">{dayChip}</Chip>
          <div className={styles.todayTopEnd}>
            {state}
            <div className={styles.todayMenu}>
              <WorkoutActionsMenu
                // A new workout on the card is a new menu (the old one's leaving moves focus, see onGone).
                key={t.workout.id}
                clientId={data.clientId}
                clientName={clientName}
                today={today}
                onMessage={onMessage}
                onGone={onGone}
                dayWorkouts={data.workouts.map((w) => ({ id: w.id, date: w.scheduledOn, name: w.name }))}
                entry={{
                  id: t.workout.id,
                  name: t.workout.name,
                  programName: programName ?? null,
                  logId: t.status.kind === 'done' ? t.status.logId : null,
                  date: t.workout.scheduledOn,
                  // No Swap while it is being trained, or once the client did another workout instead.
                  inProgress: t.status.kind === 'training',
                  swapped: swapNote?.done === true,
                }}
              />
            </div>
          </div>
        </div>
        {/* No exercise list here (PO, 2026-11-23): the date, status, name and the button are enough; the workout shows the rest. */}
        <div>
          <h2 className={styles.todayTitle}>{t.workout.name}</h2>
          {swapNote ? <p className={styles.todaySwap}>{swapNote.line}</p> : null}
          {programName ? <p className={styles.caption}>{programName}</p> : null}
        </div>
        {/* data-solo: one quiet button, which a phone puts on the title's row (client-page.module.css). */}
        <div className={styles.todayActions} data-solo={t.action.style !== 'filled' && !canViewWorkout(t.status, swapNote?.done === true) ? '' : undefined}>
          <ButtonLink href={t.action.href} variant={t.action.style === 'filled' ? 'big' : 'secondary'}>
            {t.action.label}
          </ButtonLink>
          {/* A live or finished workout opens its log instead, so no preview then. */}
          {canViewWorkout(t.status, swapNote?.done === true) ? (
            <ButtonLink href={`/clients/${data.clientId}/workouts/${t.workout.id}/view`} prefetch={false} variant="secondary">
              View workout
            </ButtonLink>
          ) : null}
        </div>
        {t.moreToday > 0 ? (
          <Link href={`/clients/${data.clientId}/training`} prefetch={false} className="tap-inline">
            +{t.moreToday} more {t.moreToday === 1 ? 'workout' : 'workouts'} today
          </Link>
        ) : null}
      </section>
    );
  }

  return (
    <section aria-label="Today" className={styles.today} data-today="nothing">
      <div className={styles.todayTop}>
        <Chip tone="neutral">{dayChip}</Chip>
      </div>
      <div>
        <h2 className={styles.todayTitle}>Nothing planned today</h2>
        {t.last ? (
          <p className={styles.caption}>
            {/* The line opens its workout (#4). */}
            <Link href={t.last.href} prefetch={false} className={styles.nearLink}>
              Last: {t.last.name} · {relativeDay(t.last.on, today)}
            </Link>
          </p>
        ) : null}
      </div>
      {t.next ? <NextWorkoutCard next={t.next} today={today} /> : null}
      <ButtonLink
        href={`/clients/${data.clientId}/training?add=workout`}
        prefetch={false}
        variant="big"
        className={styles.todayAction}
        data-focus-after-gone=""
      >
        + Add workout
      </ButtonLink>
    </section>
  );
}

/** The next planned workout: its date box, when and name, with Preview and Edit (or the one button to its log). */
function NextWorkoutCard({ next, today }: { next: NextWorkout; today: IsoDate }) {
  const tile = dayTile(next.on);
  return (
    <div className={styles.nextWrap}>
      {/* The kit's row card, for its curved accent line. */}
      <div className={cx('card-row', styles.nextCard)} data-next-workout="">
        <div className={styles.nextDay} aria-hidden="true">
          <span className={styles.nextWeekday}>{tile.weekday}</span>
          <span className={styles.nextDayNumber}>{tile.day}</span>
        </div>
        <div className={styles.nextText}>
          <p className={styles.nextKicker}>Next workout · {relativeDay(next.on, today)}</p>
          <p className={styles.nextName}>{next.name}</p>
        </div>
        <div className={styles.nextActions}>
          {next.previewHref ? (
            <>
              <ButtonLink href={next.previewHref} prefetch={false} variant="secondary" size="compact">
                <EyeIcon size={18} />
                Preview
              </ButtonLink>
              <ButtonLink href={next.href} prefetch={false} variant="secondary" size="compact">
                <PencilIcon size={17} />
                Edit
              </ButtonLink>
            </>
          ) : (
            <ButtonLink href={next.href} prefetch={false} variant="secondary" size="compact">
              View log
            </ButtonLink>
          )}
        </div>
      </div>
    </div>
  );
}
