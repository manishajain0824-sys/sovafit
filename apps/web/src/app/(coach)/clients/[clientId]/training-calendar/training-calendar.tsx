'use client';

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core';
import { useId, useRef, useState, type ReactNode, type TouchEvent } from 'react';
import { addDays, calendarSwipeStep, type CalendarRange, type CalendarView, type IsoDate } from '@caltracker/shared';
import type { CalendarItem } from '@/components/calendar/calendar-item';
import { formatLongDay, formatMonth, formatRange, formatRangeShort, formatShortDay, formatSpan, formatWeekday } from '@/components/calendar/format';
import { countText, dayState, exerciseCount, stateWord, workoutState } from '@/components/calendar/item-state';
import { cx } from '@/components/ui/cx';
import { FitName } from './fit-name';
import { DayMark, Legend, StateChip, Toolbar, WeekSummary } from './parts';
import { SelectedDay, type DragData } from './selected-day';
import layout from '@/components/ui/layout.module.css';
import styles from './training-calendar.module.css';

const NONE: CalendarItem[] = [];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
/** Touches this close to the screen's sides are the browser's back and forward swipes, not the calendar's. */
const EDGE_PX = 24;

const dropId = (date: IsoDate) => `day-${date}`;
const dropDate = (id: unknown) => String(id).slice('day-'.length);

/**
 * The day under the pointer. The keyboard has none: it moves the workout onto a day's middle (stepDay), so the day
 * around the workout's own middle is the one, and none is before it has been moved.
 */
const collision: CollisionDetection = (args) => {
  if (args.pointerCoordinates) return pointerWithin(args);
  const { left, top, width, height } = args.collisionRect;
  return pointerWithin({ ...args, pointerCoordinates: { x: left + width / 2, y: top + height / 2 } });
};

const DAY_STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
/**
 * Keyboard dragging goes from day to day: the first arrow lands on the workout's own day, then left and right are a day
 * and up and down a week. A day that takes no workouts (past, or not on screen) is not gone to.
 */
export const stepDay: KeyboardCoordinateGetter = (event, { context }) => {
  const step = DAY_STEPS[event.code];
  const { collisionRect, over, active, droppableRects } = context;
  if (step === undefined || !collisionRect) return undefined;
  event.preventDefault();
  const from = (active?.data.current as DragData | undefined)?.from;
  const date = over ? addDays(dropDate(over.id), step) : from;
  const rect = date === undefined ? undefined : droppableRects.get(dropId(date));
  if (!rect || context.droppableContainers.get(dropId(date!))?.disabled) return undefined;
  return { x: rect.left + rect.width / 2 - collisionRect.width / 2, y: rect.top + rect.height / 2 - collisionRect.height / 2 };
};

const dragName = (data: unknown) => (data as DragData | undefined)?.item.name ?? 'workout';
const announcements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${dragName(active.data.current)}.`,
  onDragOver: ({ active, over }) => (over ? `${dragName(active.data.current)} is over ${formatLongDay(dropDate(over.id))}.` : `${dragName(active.data.current)} is not over a day.`),
  onDragEnd: ({ active, over }) => (over ? `Dropped ${dragName(active.data.current)} on ${formatLongDay(dropDate(over.id))}.` : `${dragName(active.data.current)} was put back.`),
  onDragCancel: ({ active }) => `Cancelled. ${dragName(active.data.current)} was put back.`,
};

/**
 * A client's Training calendar: the days (one row of tiles for 1 week, a grid for 2 weeks, 4 weeks and Month) with one
 * mark each, the selected day's workouts, and that day's week in numbers. Picking a day only changes what the other two
 * cards show. A workout of the selected day can be dragged onto another day (mouse, long press, or the keyboard from
 * its name). Each day carries data-date; today has aria-current="date" and the selected day aria-pressed.
 */
export function TrainingCalendar({
  clientId,
  view,
  range,
  days,
  today,
  selected,
  readOnly,
  next,
  info,
  status,
  hrefs,
  onPickView,
  onStep,
  onNavigate,
  onShowDay,
  onDropItem,
  onAddToDay,
  menuOf,
  onOpenAdded,
  below,
}: {
  clientId: string;
  view: CalendarView;
  range: CalendarRange;
  days: Record<IsoDate, CalendarItem[]>;
  today: IsoDate;
  selected: IsoDate;
  /** A past client: nothing can be added, moved or changed. */
  readOnly: boolean;
  /** The next workout after today, offered when today has none. */
  next: { date: IsoDate; name: string } | null;
  /** The meal plan line(s), or null. */
  info: ReactNode;
  /** "Saving…", "All changes saved" or ''. */
  status: string;
  hrefs: { today: string; prev: string; next: string; view: (view: CalendarView) => string };
  onPickView: (view: CalendarView) => void;
  /** A sideways finger swipe across the days (1 = on, -1 = back), as › and ‹ do. */
  onStep: (step: -1 | 1) => void;
  /** Today, ‹ › or a view tapped: opens it, or keeps it until a save on its way is done. */
  onNavigate: (to: 'today' | 'prev' | 'next' | CalendarView) => void;
  onShowDay: (date: IsoDate) => void;
  onDropItem: (itemId: string, date: IsoDate) => void;
  onAddToDay: (date: IsoDate) => void;
  menuOf: (item: CalendarItem, date: IsoDate) => ReactNode;
  /** Opens a workout the client added to a coming day, to read. */
  onOpenAdded: (item: CalendarItem, date: IsoDate) => void;
  /** Under the selected day, over the week summary on a phone ("Without a day"); full width under both on wider screens. */
  below?: ReactNode;
}) {
  const dndId = useId();
  const [dragging, setDragging] = useState<CalendarItem | null>(null);
  const sensors = useSensors(
    // Mouse: a drag starts after 4 px, so a plain click still opens the workout. Touch: a long press picks it up, so a
    // normal swipe across it still scrolls the page.
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: stepDay }),
  );
  const swipe = useSwipe(onStep, dragging !== null);

  function onDragStart(e: DragStartEvent) {
    setDragging((e.active.data.current as DragData | undefined)?.item ?? null);
  }
  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const data = e.active.data.current as DragData | undefined;
    if (!data || !e.over) return;
    const date = dropDate(e.over.id);
    if (data.from === date) return;
    onDropItem(data.item.id, date);
    // The workout has left the selected day, so a keyboard drop would lose focus: land on the day it went to (after
    // dnd-kit's own turn, a frame later).
    if (e.activatorEvent instanceof KeyboardEvent) {
      requestAnimationFrame(() => requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-date="${date}"]`)?.focus()));
    }
  }

  const oneWeek = range.weeks.length === 1;
  const title = range.month ? formatMonth(range.month) : formatRange(range.start, range.end);
  const phoneTitle = range.month ? title : formatRangeShort(range.start, range.end);
  const dayProps = (date: IsoDate) => ({
    date,
    items: days[date] ?? NONE,
    today,
    selected: date === selected,
    droppable: !readOnly && date >= today,
    dragActive: dragging !== null,
    onPick: () => onShowDay(date),
  });
  const todayAt = oneWeek ? range.weeks[0]!.indexOf(today) : -1;
  // Workouts the client added themselves were never planned: the week's numbers count the plan.
  const planned = range.weeks.flat().flatMap((date) => (days[date] ?? NONE).filter((i) => !i.addedByClient).map((i) => ({ date, state: workoutState(i, date, today) })));

  return (
    <DndContext
      id={dndId}
      sensors={sensors}
      collisionDetection={collision}
      accessibility={{ announcements }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragging(null)}
    >
      <div className={styles.page} data-testid="training-calendar">
        <div className={cx(styles.info, !info && !status && styles.infoEmpty)}>
          <div>{info}</div>
          <p role="status">{status}</p>
        </div>

        <div className={cx(styles.card, styles.calendar)} {...swipe}>
          <Toolbar view={view} title={title} phoneTitle={phoneTitle} todayHref={hrefs.today} prevHref={hrefs.prev} nextHref={hrefs.next} viewHref={hrefs.view} onPickView={onPickView} onNavigate={onNavigate} />
          {oneWeek ? (
            <div className={styles.strip} role="group" aria-label={title}>
              <span className={styles.line} aria-hidden="true">
                <span style={{ width: `${todayAt < 0 ? 0 : (todayAt / 6) * 100}%` }} />
              </span>
              {range.weeks[0]!.map((date) => (
                <DayTile key={date} {...dayProps(date)} />
              ))}
            </div>
          ) : (
            <div className={styles.grid} role="group" aria-label={title}>
              <div className={styles.gridHead} aria-hidden="true">
                {WEEKDAYS.map((d) => (
                  <span key={d}>{d}</span>
                ))}
              </div>
              {range.weeks.map((week) => (
                <div key={week[0]} className={styles.gridWeek}>
                  {range.month ? null : <div className={styles.weekLabel}>{formatSpan(week[0]!, week.at(-1)!)}</div>}
                  <div className={styles.gridRow}>
                    {week.map((date) => (
                      <DayCell key={date} {...dayProps(date)} otherMonth={range.month !== null && !date.startsWith(`${range.month}-`)} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className={styles.two}>
          <SelectedDay
            clientId={clientId}
            date={selected}
            items={days[selected] ?? NONE}
            today={today}
            readOnly={readOnly}
            next={!readOnly && selected === today ? next : null}
            onShowDay={onShowDay}
            {...(!readOnly && selected >= today ? { onAdd: () => onAddToDay(selected) } : {})}
            menuOf={(item) => menuOf(item, selected)}
            onOpenAdded={(item) => onOpenAdded(item, selected)}
          />
          <WeekSummary workouts={planned} day={selected} showRange={!oneWeek} />
        </div>

        {below ? <div className={styles.below}>{below}</div> : null}

        <Legend />
      </div>
      <DragOverlay dropAnimation={null}>{dragging ? <span className={styles.overlay}>{dragging.name}</span> : null}</DragOverlay>
    </DndContext>
  );
}

/** Touch handlers that turn a sideways swipe into onStep, except next to the screen's sides, with two fingers or in a drag. */
function useSwipe(onStep: (step: -1 | 1) => void, dragActive: boolean) {
  const start = useRef<{ x: number; y: number } | null>(null);
  return {
    onTouchStart: (event: TouchEvent<HTMLDivElement>) => {
      const touch = event.touches[0];
      const inside = event.touches.length === 1 && touch && touch.clientX >= EDGE_PX && touch.clientX <= window.innerWidth - EDGE_PX;
      start.current = inside ? { x: touch.clientX, y: touch.clientY } : null;
    },
    onTouchMove: (event: TouchEvent<HTMLDivElement>) => {
      if (event.touches.length !== 1) start.current = null;
    },
    onTouchEnd: (event: TouchEvent<HTMLDivElement>) => {
      const from = start.current;
      start.current = null;
      const touch = event.changedTouches[0];
      if (!from || !touch || dragActive) return;
      const step = calendarSwipeStep({ dx: touch.clientX - from.x, dy: touch.clientY - from.y });
      if (step !== 0) onStep(step);
    },
    onTouchCancel: () => {
      start.current = null;
    },
  };
}

type DayProps = {
  date: IsoDate;
  items: readonly CalendarItem[];
  today: IsoDate;
  selected: boolean;
  /** Takes a dragged workout: today or later. */
  droppable: boolean;
  dragActive: boolean;
  onPick: () => void;
};

/**
 * What a day's button has in both layouts. Its name is the hidden `label`, first in the button: "Mon 21 Dec, Done", and
 * where the workout's name is on screen (600 px and wider) "Mon 21 Dec, Full Body A, Done".
 */
function useDayButton({ date, items, today, selected, droppable, dragActive, onPick }: DayProps) {
  const { setNodeRef, isOver } = useDroppable({ id: dropId(date), disabled: !droppable });
  const state = dayState(items, date, today);
  const drop = dragActive ? (droppable ? 'open' : 'locked') : undefined;
  return {
    state,
    className: cx(selected && styles.picked, date === today && styles.today, drop === 'open' && styles.dropOpen, drop === 'locked' && styles.dropLocked, isOver && styles.dropOver),
    button: {
      ref: setNodeRef,
      type: 'button' as const,
      'data-date': date,
      'data-drop': drop,
      'aria-pressed': selected,
      'aria-current': date === today ? ('date' as const) : undefined,
      // The names in full, for a hover and a screen reader: the day itself may cut them short.
      title: items.length > 0 ? items.map((item) => item.name).join(', ') : undefined,
      onClick: onPick,
    },
    label: (
      <span className={layout.srOnly} data-day-label>
        {formatShortDay(date)}, {items[0] ? <span className={styles.labelName}>{items[0].name}, </span> : null}
        {stateWord(state)}
        {items.length > 1 ? `, ${countText(items.length, 'workout')}` : ''}
      </span>
    ),
  };
}

/** 1 week: weekday, date and mark, and on wider screens the workout's name, its exercises and its state. */
function DayTile(props: DayProps) {
  const { state, className, button, label } = useDayButton(props);
  const { date, items } = props;
  const [first] = items;
  const exercises = first ? exerciseCount(first) : 0;
  return (
    <button {...button} className={cx(styles.tile, className)}>
      {label}
      <span className={styles.dayContent} aria-hidden="true">
        <span className={styles.weekday}>{formatWeekday(date)}</span>
        <span className={styles.dayNumber}>{Number(date.slice(8))}</span>
        <DayMark state={state} count={items.length} />
        {first ? (
          <>
            <FitName className={styles.tileName} name={first.name} />
            {items.length > 1 ? (
              <span className={styles.tileNote}>{countText(items.length, 'workout')}</span>
            ) : exercises > 0 ? (
              <span className={styles.tileNote}>{countText(exercises, 'exercise')}</span>
            ) : null}
            <span className={styles.tileChip}>
              <StateChip state={state} />
            </span>
          </>
        ) : (
          <span className={cx(styles.tileNote, styles.tileNone)}>No workouts</span>
        )}
      </span>
    </button>
  );
}

/** 2 weeks, 4 weeks and Month: date and mark, and on wider screens the workout's name. */
function DayCell({ otherMonth, ...props }: DayProps & { otherMonth: boolean }) {
  const { state, className, button, label } = useDayButton(props);
  const { date, items } = props;
  return (
    <button {...button} className={cx(styles.cell, otherMonth && styles.otherMonth, className)}>
      {label}
      <span className={styles.dayContent} aria-hidden="true">
        <span className={styles.cellTop}>
          <span className={styles.dayNumber}>{Number(date.slice(8))}</span>
          <DayMark state={state} count={items.length} />
        </span>
        {items[0] ? <FitName className={styles.cellName} name={items[0].name} /> : null}
        {items.length > 1 ? <span className={styles.cellMore}>{countText(items.length, 'workout')}</span> : null}
      </span>
    </button>
  );
}
