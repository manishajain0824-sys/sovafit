'use client';

import { useDraggable } from '@dnd-kit/core';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode } from 'react';
import { isLiveWorkout, type IsoDate } from '@caltracker/shared';
import { PendingSwapStatus, calendarAddDomId, calendarItemDomId, previewSummary, type CalendarItem } from '@/components/calendar/calendar-item';
import { formatShortDay } from '@/components/calendar/format';
import { exerciseCount, workoutState } from '@/components/calendar/item-state';
import { startNavProgress } from '@/components/nav-progress';
import { Button, ButtonLink } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { workoutLink } from '@/lib/workout-link';
import { pendingSwapNote } from '@/lib/workout-swaps';
import { Icon, StateChip } from './parts';
import styles from './training-calendar.module.css';

export type DragData = { item: CalendarItem; from: IsoDate };

/** What a workout the client added says where its exercises would be, when there is nothing to open (drawn 24 Dec 2026). */
const ADDED_NOTE = { ready: null, blank: 'Exercises come when the client starts it.', deleted: 'The original workout was deleted.' } as const;
const DONE_STAYS = 'Done workouts stay on the day they were done';
/** Presses on these keep their own behaviour: they never reach the workout's drag sensors (mouse, touch). */
const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
const keepPress = { onPointerDown: stop, onMouseDown: stop, onTouchStart: stop };

/**
 * The selected day: its workouts with everything the coach can do with them, or "No workouts". `next` is offered on
 * today with nothing on it. Read-only (a past client) keeps only View.
 */
export function SelectedDay({
  clientId,
  date,
  items,
  today,
  readOnly,
  next,
  onShowDay,
  onAdd,
  menuOf,
  onOpenAdded,
}: {
  clientId: string;
  date: IsoDate;
  items: readonly CalendarItem[];
  today: IsoDate;
  readOnly: boolean;
  next: { date: IsoDate; name: string } | null;
  onShowDay: (date: IsoDate) => void;
  /** Adds a workout to this day. Absent where none can go (a past day, a past client). */
  onAdd?: () => void;
  /** A workout's "⋯" menu. */
  menuOf: (item: CalendarItem) => ReactNode;
  /** Opens a workout the client added to a coming day, to read (it has no page of its own). */
  onOpenAdded: (item: CalendarItem) => void;
}) {
  const headingId = useId();
  const day = formatShortDay(date);
  return (
    <section className={styles.dayCard} aria-labelledby={headingId} data-selected-day={date}>
      <div className={styles.dayHead}>
        <div className={styles.dayHeadText}>
          <span className={cx('lbl', styles.dayLabel)}>Selected day</span>
          <h3 id={headingId} aria-live="polite">
            {day}
            {date === today ? (
              <>
                <span className={styles.srOnly}>, </span>
                <span className={styles.todayPill}>Today</span>
              </>
            ) : null}
          </h3>
        </div>
        {items.length === 0 ? (
          <p className={styles.noWorkouts}>
            <Icon name="bed" size={20} stroke={1.8} />
            No workouts
          </p>
        ) : null}
        {onAdd ? (
          <button type="button" id={calendarAddDomId(date)} className={styles.iconButton} aria-label={`Add workout to ${day}`} title={`Add workout to ${day}`} onClick={onAdd}>
            <Icon name="plus" />
          </button>
        ) : null}
      </div>
      {items.length > 0 ? (
        <ul className={styles.workouts}>
          {items.map((item) => (
            <Workout key={item.id} clientId={clientId} item={item} date={date} today={today} readOnly={readOnly} menu={readOnly || (item.addedByClient && !item.anyTime && !item.added) ? null : menuOf(item)} onOpenAdded={() => onOpenAdded(item)} />
          ))}
        </ul>
      ) : next ? (
        <button type="button" className={styles.nextRow} onClick={() => onShowDay(next.date)}>
          <span>
            {/* "Sat 26", with its month only when that isn't this one. */}
            Next: <strong>{`${formatShortDay(next.date).split(' ').slice(0, next.date.slice(0, 7) === date.slice(0, 7) ? 2 : 3).join(' ')} · ${next.name}`}</strong>
          </span>
          <Icon name="right" size={14} />
        </button>
      ) : null}
    </section>
  );
}

function Workout({ clientId, item, date, today, readOnly, menu, onOpenAdded }: { clientId: string; item: CalendarItem; date: IsoDate; today: IsoDate; readOnly: boolean; menu: ReactNode; onOpenAdded: () => void }) {
  const state = workoutState(item, date, today);
  const link = workoutLink(clientId, item);
  // Past client: only a done workout opens (its log).
  // One the client added opens in a pop-up, to read: never the builder on the workout it was picked from.
  const added = item.added ?? null;
  const href = added || (readOnly && !item.logId) ? null : link.href;
  const canOpen = added?.state === 'ready';
  const live = link.label === 'Watch live' || link.label === 'Continue';
  const canLog = !added && !readOnly && link.label === 'Open' && !item.swapped && date <= today;
  // A done workout stays on the day it was done, and a workout only moves from today on.
  const draggable = !readOnly && (added ? added.state !== 'deleted' : !item.addedByClient) && !item.logId && date >= today;
  const locked = !readOnly && !item.addedByClient && Boolean(item.logId) && date >= today;
  const data: DragData = { item, from: date };
  // The whole workout is the drag source (mouse, or a long press on touch). Its name stays the keyboard handle: it
  // carries the a11y attributes and is the activator node, so Space on a button here never picks the workout up.
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: `item-${item.id}`, data, disabled: !draggable });
  const router = useRouter();
  // A drag ends with a click on the workout; that click must not also open it. The flag clears just after every drag.
  const dragged = useRef(false);
  useEffect(() => {
    if (isDragging) {
      dragged.current = true;
      return;
    }
    if (!dragged.current) return;
    const timer = setTimeout(() => {
      dragged.current = false;
    }, 0);
    return () => clearTimeout(timer);
  }, [isDragging]);
  // A done one can't move: trying to drag it shows why, and that release doesn't open it.
  const [lockedTip, setLockedTip] = useState(false);
  const press = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!lockedTip) return;
    const timer = setTimeout(() => setLockedTip(false), 2500);
    return () => clearTimeout(timer);
  }, [lockedTip]);
  const lockedHandlers = locked
    ? {
        // Mouse only: on touch a swipe across it is a scroll.
        onPointerDown: (event: PointerEvent<HTMLLIElement>) => {
          if (event.pointerType !== 'mouse' || event.button !== 0) return;
          press.current = { x: event.clientX, y: event.clientY };
        },
        onPointerMove: (event: PointerEvent<HTMLLIElement>) => {
          const p = press.current;
          if (!p || Math.hypot(event.clientX - p.x, event.clientY - p.y) < 4) return;
          press.current = null;
          dragged.current = true;
          setLockedTip(true);
        },
        onPointerUp: () => {
          press.current = null;
          if (!dragged.current) return;
          setTimeout(() => {
            dragged.current = false;
          }, 0);
        },
      }
    : {};
  const onCard = (event: MouseEvent<HTMLLIElement>) => !dragged.current && !(event.target as HTMLElement).closest('a, [data-item-controls]');
  const target = (event: MouseEvent<HTMLLIElement>) => (onCard(event) ? href : null);
  const open = (event: MouseEvent<HTMLLIElement>) => {
    if (canOpen && onCard(event)) onOpenAdded();
    const to = target(event);
    if (!to) return;
    if (event.metaKey || event.ctrlKey) window.open(to, '_blank', 'noopener');
    else {
      startNavProgress(to);
      router.push(to);
    }
  };
  // Middle-click opens it in a new tab, like a link.
  const openInTab = (event: MouseEvent<HTMLLIElement>) => {
    const to = event.button === 1 ? target(event) : null;
    if (!to) return;
    event.preventDefault();
    window.open(to, '_blank', 'noopener');
  };
  const pendingSwap = pendingSwapNote(item, date, today);
  const programLive = item.liveSync !== undefined && isLiveWorkout({ ...item.liveSync, date }, today);
  const tone = state === 'done' ? styles.done : state === 'missed' ? styles.missed : state === 'in progress' || (date === today && !added) ? styles.now : undefined;
  return (
    // A mouse and touch shortcut: the buttons are the keyboard and screen-reader way in.
    <li
      ref={draggable ? setNodeRef : undefined}
      data-calendar-card
      data-state={state}
      {...(draggable ? listeners : lockedHandlers)}
      className={cx(styles.workout, tone, isDragging && styles.dragging, (href || canOpen) && styles.clickable, draggable && styles.grab)}
      title={locked ? DONE_STAYS : undefined}
      onClick={open}
      onAuxClick={openInTab}
    >
      <div className={styles.workoutHead}>
        {draggable ? (
          <button type="button" id={calendarItemDomId(item.id)} ref={setActivatorNodeRef} {...attributes} className={cx(styles.workoutName, styles.grab)}>
            {item.name}
          </button>
        ) : (
          <span className={styles.workoutName}>{item.name}</span>
        )}
        {item.swapped && !item.logId ? (
          <span className={cx(styles.chip, styles.chipNeutral)}>Swapped by client</span>
        ) : pendingSwap ? null : (
          <StateChip state={state} {...(item.liveLog?.mine ? { live: 'You’re logging' } : {})} />
        )}
      </div>
      {pendingSwap ? <PendingSwapStatus note={pendingSwap} chipClassName={styles.swapChip} lineClassName={styles.workoutLine} /> : null}
      {item.preview && exerciseCount(item) > 0 ? (
        // One line: how many exercises and their names; screen readers hear each exercise in full.
        <>
          <span className={styles.workoutPreview} aria-hidden="true" title={previewSummary(item.preview)}>
            {previewSummary(item.preview)}
          </span>
          <span className={styles.srOnly}>
            {item.preview.lines.map((line) => line.spoken).join('. ')}
            {item.preview.more > 0 ? `. ${item.preview.more} more ${item.preview.more === 1 ? 'exercise' : 'exercises'}` : ''}
          </span>
        </>
      ) : null}
      {added && ADDED_NOTE[added.state] ? <span className={styles.addedNote}>{ADDED_NOTE[added.state]}</span> : null}
      {item.doneSummary ? <span className={styles.workoutPreview}>{item.doneSummary}</span> : null}
      {item.programName ? (
        <span className={styles.workoutLine}>
          {item.programName}
          {programLive ? <span title="Live Sync: changes to the program update this workout"> · Live</span> : null}
        </span>
      ) : null}
      {item.changes ? (
        <span className={styles.workoutLine} title={item.changes}>
          Changed<span className={styles.srOnly}>: {item.changes}</span>
        </span>
      ) : null}
      {item.logId && item.loggedByCoach ? <span className={styles.workoutLine}>Logged by coach</span> : null}
      {item.swapNote ? <span className={styles.workoutLine}>{item.swapNote}</span> : null}
      {added ? (
        // Drawn with "Added by client" beside the menu when there is no Open.
        canOpen ? <span className={styles.addedLine}>Added by client</span> : null
      ) : item.addedByClient ? <span className={styles.workoutLine}>{item.anyTime ? 'Any time' : item.swapNote === undefined ? 'Added by client' : 'Done by client'}</span> : null}
      {lockedTip ? (
        <span role="status" className={styles.lockedTip}>
          {DONE_STAYS}
        </span>
      ) : null}
      {added ? (
        <div className={cx(styles.actions, !canOpen && styles.actionsAdded)} data-item-controls {...keepPress}>
          {canOpen ? (
            <Button variant="secondary" size="compact" className={cx(styles.button)} aria-label={`Open: ${item.name}`} aria-haspopup="dialog" onClick={onOpenAdded}>
              Open
            </Button>
          ) : (
            <span className={styles.addedLine}>Added by client</span>
          )}
          <div className={styles.menu}>{menu}</div>
        </div>
      ) : href || menu ? (
        <div className={styles.actions} data-item-controls {...keepPress}>
          {href ? (
            <ButtonLink href={href} variant={live ? 'primary' : 'secondary'} size="compact" className={cx(styles.button, live && styles.primary)} aria-label={`${link.label}: ${item.name}`}>
              {link.label}
            </ButtonLink>
          ) : null}
          {canLog ? (
            <ButtonLink href={`/clients/${clientId}/log/${item.id}`} variant="primary" size="compact" className={cx(styles.button, styles.primary)} aria-label={`Log session: ${item.name}`}>
              Log session
            </ButtonLink>
          ) : null}
          {menu ? <div className={styles.menu}>{menu}</div> : null}
        </div>
      ) : null}
    </li>
  );
}
