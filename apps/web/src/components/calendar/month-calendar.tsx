'use client';

import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState, type MouseEvent, type PointerEvent, type ReactNode, type RefObject, type TouchEvent } from 'react';
import { calendarSwipeStep, isLiveWorkout, phoneCalendarDay } from '@caltracker/shared';
import type { IsoDate, PlannedSwapNote, WorkoutPreview } from '@caltracker/shared';
import { AdaptiveDialog, Button, type AdaptiveDialogHandle } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { pendingSwapNote } from '@/lib/workout-swaps';
import { replaceParam } from '@/lib/url-state';
import { foldedSummary, isMissed, leadCardIndex, type CardStatus } from './fold';
import { formatDayMonth, formatLongDay, formatShortDay, formatWeekday } from './format';
import type { LiveLogRef } from '@/lib/workout-link';
import styles from './calendar.module.css';

export type CalendarItem = {
  id: string;
  name: string;
  programName: string | null;
  /**
   * The finished log of this planned workout: a string once done, null when none is finished, absent when the
   * calendar doesn't track logging. Matched by the planned workout, never by the log's finish date.
   */
  logId?: string | null;
  /** A workout the client added and finished themselves (no planned workout): a link to its log, never moved. */
  addedByClient?: boolean;
  /**
   * A client-added workout done instead of a planned one (Swap today's workout; its name is then the swap line). The
   * note ("Lower Body A was planned") or '' when there is none.
   */
  swapNote?: string;
  /** A planned workout the client swapped for another (it stays on its day): "Swapped", never Missed. */
  swapped?: boolean;
  /**
   * A swap the client chose but hasn't done yet (planned_swaps): the chosen workout's name. Shown as a "Swapped · not
   * done yet" chip and "Client swapped to B" (pendingSwapNote), never Missed. Absent when done or swapped by a completed
   * log (those win).
   */
  swappedFor?: string;
  /** Its first exercises, shown on the taller week-view cards. */
  preview?: WorkoutPreview;
  /** Its finished log was logged by the coach (an in-person session), not by the client. */
  loggedByCoach?: boolean;
  /**
   * Its finished log swapped, added or removed exercises compared with the plan: the one-line summary ("Push-up
   * instead of Dumbbell Bench Press · +1 exercise", planChangesLine), shown as a "Changed" tag. Absent when it didn't.
   */
  changes?: string;
  /** Has an unfinished log. Today (or later) it shows "In progress"; a past day stays Missed (the existing rule). */
  inProgress?: boolean;
  /** That unfinished log, for opening it (workoutLink). */
  liveLog?: LiveLogRef;
  /** From a program assignment: whether its program has Live Sync on, and this copy was edited or started. */
  liveSync?: { programLive: boolean; customised: boolean; started: boolean };
};

type Props = {
  /** Monday-first rows of seven days (from calendarRange). */
  weeks: IsoDate[][];
  /** The month view's "YYYY-MM": days outside it are dimmed. Null in the week views, where every day counts. */
  month: string | null;
  /** The grid's accessible name, e.g. "November 2026" or "2 Nov – 15 Nov 2026". */
  label: string;
  /**
   * 'month': compact cells (names only). 'week': taller cells whose cards preview their exercises, falling back to a
   * list of days when the calendar is narrow.
   */
  layout: 'month' | 'week';
  /** Shown above the grid (the view switcher, TODAY and ‹ ›). */
  toolbar?: ReactNode;
  days: Record<IsoDate, CalendarItem[]>;
  /** The viewer's own today (computed in the browser), or null before it is known. */
  today: IsoDate | null;
  /**
   * Extra controls shown on each item, beside its name (for example an options menu). `editable` is false on days
   * before `editableFrom`, so the controls can offer less there. `inDayDetails` is set for the cards in a day's
   * "+N more" pop-up: an action that opens its own dialog must go through `closeFirst`, so the pop-up closes before
   * that dialog opens in its place (no dialog opens on top of another).
   */
  renderItem: (item: CalendarItem, date: IsoDate, editable: boolean, inDayDetails?: DayDetailsContext) => ReactNode;
  /** Where an item's finished log lives, for its "✓" link. */
  logHref?: (logId: string) => string;
  /**
   * Where a click anywhere on an item's card goes (its log once done, otherwise the workout), or null for a card that
   * opens nothing. Mouse and touch only: keyboard users keep the name button (drag) and the "⋯" menu.
   */
  itemHref?: (item: CalendarItem, editable: boolean) => string | null;
  /** Present: items can be dragged onto other days. Absent: item names are plain text. */
  onDropItem?: (itemId: string, date: IsoDate) => void;
  /** Present: each day has a "+" button. */
  onAddToDay?: (date: IsoDate) => void;
  /**
   * Days before this are read-only: no "+", not a drop target, and their items can't be dragged (renderItem is
   * told, so it can offer fewer controls).
   */
  editableFrom?: IsoDate;
  /**
   * Present: a sideways finger swipe across the calendar steps it (1 = on, -1 = back), as the toolbar's › and ‹ do.
   * A swipe that starts on a workout card is left to the card (a long press drags it).
   */
  onSwipe?: (step: -1 | 1) => void;
};

/** At or below this width the month view shows a dot per day and the picked day's workouts under the grid. */
const COMPACT_MAX_PX = 600;
/** Touches this close to the screen's sides are the browser's back and forward swipes, not the calendar's. */
const EDGE_PX = 24;

/** For a card in a day's details pop-up: run `open` (which opens a dialog) once the pop-up has closed. */
export type DayDetailsContext = { closeFirst: (open: () => void) => void };

type DragData = { item: CalendarItem; from: IsoDate };
type DropData = { date: IsoDate };

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const NONE: CalendarItem[] = [];
/**
 * A busy day in the grid (week views and month) shows one card, the first that needs action (leadCardIndex); the rest
 * fold into "+N more", which opens the day's details. So one busy day never makes its row (and the page) taller. The
 * narrow list of days shows them all.
 */

// Pointer first (exact for the mouse); the keyboard sensor has no pointer, so fall back to overlap.
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length > 0 ? hits : rectIntersection(args);
};
const dragName = (data: unknown) => (data as DragData | undefined)?.item.name ?? 'workout';
const dropName = (data: unknown) => {
  const d = data as DropData | undefined;
  return d ? formatLongDay(d.date) : 'nowhere';
};
const announcements: Announcements = {
  onDragStart: ({ active }) => `Picked up ${dragName(active.data.current)}.`,
  onDragOver: ({ active, over }) =>
    over ? `${dragName(active.data.current)} is over ${dropName(over.data.current)}.` : `${dragName(active.data.current)} is not over a day.`,
  onDragEnd: ({ active, over }) =>
    over ? `Dropped ${dragName(active.data.current)} on ${dropName(over.data.current)}.` : `${dragName(active.data.current)} was put back.`,
  onDragCancel: ({ active }) => `Cancelled. ${dragName(active.data.current)} was put back.`,
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Monday-first weeks of days: a month, or 1, 2 or 4 weeks. Each day cell carries data-date; today has an ink ring and
 * aria-current="date". Items can be dragged between days (mouse, touch, or keyboard: Space to pick up, arrows, Space
 * to drop); the "+" button and the item controls from renderItem are the non-drag path. When the calendar is narrow
 * (a phone), the month view is a grid of dots (a dot on each day with workouts) and the picked day's workouts show
 * under it; a long press on one of those cards can still drop it on another day of the grid.
 */
export function MonthCalendar({ weeks, month, label, layout, toolbar, days, today, renderItem, logHref, itemHref, onDropItem, onAddToDay, editableFrom, onSwipe }: Props) {
  const dndId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<CalendarItem | null>(null);
  // The day whose "+N more" is open (its details pop-up), or null.
  const [moreDay, setMoreDay] = useState<IsoDate | null>(null);
  const sensors = useSensors(
    // Mouse: a drag starts after 4 px, so a plain click still opens the card. Touch: a long press picks the card up,
    // so a normal swipe across cards still scrolls the calendar (iPad).
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
    useSensor(KeyboardSensor),
  );
  const draggable = Boolean(onDropItem);
  const narrow = useNarrow(rootRef, COMPACT_MAX_PX);
  const compact = narrow && layout === 'month';
  // The day picked on a phone's month grid is kept in the address (?day=), so Back from its workout or a reload
  // shows the same day. phoneCalendarDay ignores a day outside the dates shown.
  const dayParam = useSearchParams().get('day');
  const picked = dayParam !== null && ISO_DAY.test(dayParam) ? dayParam : null;
  const setPicked = (date: IsoDate) => replaceParam('day', date, '');
  const first = weeks[0]![0]!;
  const last = weeks.at(-1)!.at(-1)!;
  const shownDay = today ? phoneCalendarDay({ start: first, end: last, month }, today, picked) : (picked ?? first);
  const swipe = useSwipe(scrollRef, onSwipe, dragging !== null);

  function onDragStart(e: DragStartEvent) {
    setDragging((e.active.data.current as DragData | undefined)?.item ?? null);
  }
  function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const data = e.active.data.current as DragData | undefined;
    const target = e.over?.data.current as DropData | undefined;
    if (!data || !target || data.from === target.date) return;
    onDropItem?.(data.item.id, target.date);
    // A keyboard drop: dnd-kit puts focus back on the card's name button a frame later, but on a busy day the card may
    // now be folded behind "+N more" (not shown), and focus would drop to the page. After dnd-kit's turn, land on the
    // card, or on its day's "+N more".
    if (e.activatorEvent instanceof KeyboardEvent) {
      const id = data.item.id;
      requestAnimationFrame(() => requestAnimationFrame(() => focusCalendarItem(id)));
    }
  }
  const editableOn = (date: IsoDate) => editableFrom === undefined || date >= editableFrom;
  const shownEditable = editableOn(shownDay);

  const moreItems = moreDay ? (days[moreDay] ?? NONE) : NONE;
  // The open day's details close once a refresh (or a move) leaves it one workout or none: there is nothing folded to
  // show, and its "+N more" (the opener) is gone. Focus goes to what is left on that day: its card, else its "+".
  const [refocusDay, setRefocusDay] = useState<IsoDate | null>(null);
  if (moreDay && moreItems.length <= 1) {
    setMoreDay(null);
    setRefocusDay(moreDay);
  }
  useEffect(() => {
    if (!refocusDay) return;
    const frame = requestAnimationFrame(() => {
      const cell = document.querySelector<HTMLElement>(`[data-date="${refocusDay}"]`);
      const target = cell?.querySelector<HTMLElement>('[data-calendar-card] button, [data-calendar-card] a') ?? document.getElementById(calendarAddDomId(refocusDay));
      target?.focus();
      setRefocusDay(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [refocusDay]);

  return (
    <>
    <div ref={rootRef} className={cx(styles.calendar, layout === 'week' && styles.weekLayout, compact && styles.compact)} {...swipe}>
      {toolbar}

      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={collision}
        accessibility={{ announcements }}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        <div ref={scrollRef} className={styles.scroll}>
          <table className={styles.grid} aria-label={label}>
            <thead>
              <tr>
                {WEEKDAYS.map((d) => (
                  <th key={d} scope="col">{d}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week[0]}>
                  {week.map((date) => {
                    const editable = editableOn(date);
                    const inMonth = month === null || date.startsWith(`${month}-`);
                    return (
                      <td key={date}>
                        {compact ? (
                          <DotDay
                            date={date}
                            count={(days[date] ?? NONE).length}
                            inMonth={inMonth}
                            isToday={date === today}
                            selected={date === shownDay}
                            droppable={draggable && editable}
                            dragActive={dragging !== null}
                            onPick={() => setPicked(date)}
                          />
                        ) : (
                          <DayCell
                            date={date}
                            items={days[date] ?? NONE}
                            inMonth={inMonth}
                            layout={layout}
                            firstShown={date === first}
                            isToday={date === today}
                            draggable={draggable && editable}
                            dragActive={dragging !== null}
                            renderItem={renderItem}
                            logHref={logHref}
                            itemHref={itemHref}
                            today={today}
                            editable={editable}
                            {...(onAddToDay && editable ? { onAdd: () => onAddToDay(date) } : {})}
                            onMore={() => setMoreDay(date)}
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {compact ? (
          <DayPanel
            date={shownDay}
            items={days[shownDay] ?? NONE}
            draggable={draggable && shownEditable}
            editable={shownEditable}
            renderItem={renderItem}
            logHref={logHref}
            itemHref={itemHref}
            today={today}
            {...(onAddToDay && shownEditable ? { onAdd: () => onAddToDay(shownDay) } : {})}
          />
        ) : null}
        <DragOverlay dropAnimation={null}>
          {dragging ? <span className={styles.overlayItem}>{dragging.name}</span> : null}
        </DragOverlay>
      </DndContext>
    </div>
    {/* Outside the calendar box (and its drag context): its cards are links, not drag sources, and never swipe the week. */}
    {moreDay && moreItems.length > 1 ? (
      <DayDetails
        date={moreDay}
        items={moreItems}
        editable={editableOn(moreDay)}
        logHref={logHref}
        itemHref={itemHref}
        today={today}
        renderItem={renderItem}
        onClose={() => setMoreDay(null)}
        {...(onAddToDay && editableOn(moreDay) ? { onAdd: () => onAddToDay(moreDay) } : {})}
      />
    ) : null}
    </>
  );
}

/** True while the element is at most `maxPx` wide (false on the server and until it has been measured). */
function useNarrow(ref: RefObject<HTMLElement | null>, maxPx: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setNarrow(entry.contentRect.width > 0 && entry.contentRect.width <= maxPx);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, maxPx]);
  return narrow;
}

/**
 * Touch handlers that turn a sideways swipe into onSwipe. Ignored: swipes that start on a workout card or its
 * controls (a long press there drags the card), next to the screen's sides (the browser's own back swipe), with two
 * fingers, during a drag, or on a grid that scrolls sideways itself.
 */
function useSwipe(scrollRef: RefObject<HTMLElement | null>, onSwipe: Props['onSwipe'], dragActive: boolean) {
  const start = useRef<{ x: number; y: number } | null>(null);
  if (!onSwipe) return {};
  return {
    onTouchStart: (event: TouchEvent<HTMLDivElement>) => {
      start.current = null;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || !touch) return;
      const target = event.target as HTMLElement;
      if (target.closest('[data-calendar-card], [data-item-controls], dialog, input, select, textarea')) return;
      if (touch.clientX < EDGE_PX || touch.clientX > window.innerWidth - EDGE_PX) return;
      const scroller = scrollRef.current;
      if (scroller && scroller.contains(target) && scroller.scrollWidth > scroller.clientWidth + 1) return;
      start.current = { x: touch.clientX, y: touch.clientY };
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
      if (step !== 0) onSwipe(step);
    },
    onTouchCancel: () => {
      start.current = null;
    },
  };
}

const workoutCount = (n: number) => (n === 0 ? 'no workouts' : n === 1 ? '1 workout' : `${n} workouts`);

/** A phone month's day: its number, and a dot when it has workouts. A tap shows its workouts under the grid. */
function DotDay({
  date,
  count,
  inMonth,
  isToday,
  selected,
  droppable,
  dragActive,
  onPick,
}: {
  date: IsoDate;
  count: number;
  inMonth: boolean;
  isToday: boolean;
  selected: boolean;
  /** Takes a card dragged from the picked day's list under the grid. */
  droppable: boolean;
  dragActive: boolean;
  onPick: () => void;
}) {
  const data: DropData = { date };
  const { setNodeRef, isOver } = useDroppable({ id: `day-${date}`, data, disabled: !droppable });
  const drop = dragActive ? (droppable ? 'open' : 'locked') : undefined;
  return (
    <div
      ref={setNodeRef}
      data-date={date}
      data-drop={drop}
      className={cx(
        styles.day,
        styles.dotDay,
        !inMonth && styles.otherMonth,
        isToday && styles.today,
        selected && styles.dotDaySelected,
        drop === 'open' && styles.dropOpen,
        drop === 'locked' && styles.dropLocked,
        isOver && styles.dayOver,
      )}
    >
      <button
        type="button"
        className={styles.dotButton}
        aria-pressed={selected}
        aria-current={isToday ? 'date' : undefined}
        aria-label={`${formatLongDay(date)}: ${workoutCount(count)}`}
        onClick={onPick}
      >
        <span className={styles.dayNumber} aria-hidden="true">{Number(date.slice(8))}</span>
        <span className={cx(styles.dot, count === 0 && styles.dotEmpty)} aria-hidden="true" />
      </button>
    </div>
  );
}

/** Under a phone month's dots: the picked day's workouts (as in a week view) and its "+". */
function DayPanel({
  date,
  items,
  draggable,
  editable,
  renderItem,
  logHref,
  itemHref,
  today,
  onAdd,
}: {
  date: IsoDate;
  items: CalendarItem[];
  draggable: boolean;
  editable: boolean;
  renderItem: Props['renderItem'];
  logHref: Props['logHref'];
  itemHref: Props['itemHref'];
  today: IsoDate | null;
  onAdd?: () => void;
}) {
  const headingId = useId();
  return (
    <section className={styles.dayPanel} aria-labelledby={headingId} data-day-panel={date}>
      <h3 id={headingId} className={styles.dayPanelTitle} aria-live="polite">
        {formatLongDay(date)}
      </h3>
      {items.length > 0 ? (
        <DayItems
          date={date}
          items={items}
          draggable={draggable}
          editable={editable}
          renderItem={renderItem}
          logHref={logHref}
          itemHref={itemHref}
          today={today}
          showPreview
        />
      ) : (
        <p className={styles.dayPanelEmpty}>No workouts</p>
      )}
      {onAdd ? <AddButton date={date} onAdd={onAdd} /> : null}
    </section>
  );
}

function DayCell({
  date,
  items,
  inMonth,
  layout,
  firstShown,
  isToday,
  draggable,
  dragActive,
  editable,
  renderItem,
  logHref,
  itemHref,
  today,
  onAdd,
  onMore,
}: {
  date: IsoDate;
  layout: Props['layout'];
  /** The first day on screen: the week views name its month. */
  firstShown: boolean;
  today: IsoDate | null;
  logHref: Props['logHref'];
  itemHref: Props['itemHref'];
  items: CalendarItem[];
  inMonth: boolean;
  isToday: boolean;
  draggable: boolean;
  /** A card is being dragged: days that take a drop are outlined, locked (past) days fade back. */
  dragActive: boolean;
  editable: boolean;
  renderItem: Props['renderItem'];
  onAdd?: () => void;
  /** Opens the day's details (its "+N more" in the week views). */
  onMore: () => void;
}) {
  const data: DropData = { date };
  const { setNodeRef, isOver } = useDroppable({ id: `day-${date}`, data, disabled: !draggable });
  // A busy day shows one card (the first needing action) and folds the rest into "+N more"; the narrow list of days
  // shows them all (CSS).
  const lead = items.length > 1 ? leadCardIndex(items, date, today) : -1;
  const folded = lead >= 0 ? items.length - 1 : 0;
  // While a card is dragged, every day says whether it takes the drop: "open" (outlined) or "locked" (faded).
  const drop = dragActive ? (draggable ? 'open' : 'locked') : undefined;
  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={formatLongDay(date)}
      aria-current={isToday ? 'date' : undefined}
      data-date={date}
      data-drop={drop}
      className={cx(
        styles.day,
        !inMonth && styles.otherMonth,
        isToday && styles.today,
        drop === 'open' && styles.dropOpen,
        drop === 'locked' && styles.dropLocked,
        isOver && styles.dayOver,
      )}
    >
      {layout === 'month' ? (
        <span className={styles.dayNumber} aria-hidden="true">{Number(date.slice(8))}</span>
      ) : (
        // The weekday shows only when the days are a list (narrow screens); the columns have it otherwise. The month
        // shows on the first day on screen and on each 1st.
        <span className={styles.dayNumber} aria-hidden="true">
          <span className={styles.dayWeekday}>{formatWeekday(date)} </span>
          {firstShown || date.endsWith('-01') ? formatDayMonth(date) : Number(date.slice(8))}
          {isToday ? <span className={styles.todayTag}> Today</span> : null}
        </span>
      )}
      {/* In the narrow list of days an empty day is one short row: "Sat 21 · No workouts  +". */}
      {layout !== 'month' && items.length === 0 ? <span className={styles.emptyDayNote}>No workouts</span> : null}
      {items.length > 0 ? (
        <DayItems
          date={date}
          items={items}
          draggable={draggable}
          editable={editable}
          renderItem={renderItem}
          logHref={logHref}
          itemHref={itemHref}
          today={today}
          showPreview={layout === 'week'}
          {...(lead >= 0 ? { leadIndex: lead } : {})}
        />
      ) : null}
      {folded > 0 ? (
        <MoreButton
          date={date}
          folded={folded}
          total={items.length}
          states={foldedSummary(
            items.filter((_, i) => i !== lead),
            date,
            today,
          )}
          onMore={onMore}
        />
      ) : null}
      {onAdd ? <AddButton date={date} onAdd={onAdd} /> : null}
    </div>
  );
}

/** A day's workout cards (a grid cell's, or the phone month's picked day's). */
function DayItems({
  date,
  items,
  draggable,
  editable,
  renderItem,
  logHref,
  itemHref,
  today,
  showPreview,
  leadIndex,
  linkNames = false,
}: {
  date: IsoDate;
  items: CalendarItem[];
  draggable: boolean;
  editable: boolean;
  renderItem: Props['renderItem'];
  logHref: Props['logHref'];
  itemHref: Props['itemHref'];
  today: IsoDate | null;
  showPreview: boolean;
  /**
   * A busy day in the grid: this card shows first and the others fold behind "+N more"; the narrow list of days still
   * shows them all, in schedule order.
   */
  leadIndex?: number;
  /** Each card's name is a link to it (the day's details, where the cards aren't drag sources). */
  linkNames?: boolean;
}) {
  return (
    <ul className={styles.items}>
      {items.map((item, index) =>
        item.addedByClient && item.logId && logHref ? (
          <ClientAddedItem
            key={item.id}
            name={item.name}
            href={logHref(item.logId)}
            swapNote={item.swapNote}
            folded={leadIndex !== undefined && index !== leadIndex}
            lead={index === leadIndex}
          />
        ) : (
          <DayItem
            key={item.id}
            folded={leadIndex !== undefined && index !== leadIndex}
            lead={index === leadIndex}
            linkName={linkNames}
            item={item}
            date={date}
            // A done workout stays on the day it was done.
            draggable={draggable && !item.logId}
            lockedDone={draggable && Boolean(item.logId)}
            editable={editable}
            renderItem={renderItem}
            logHref={logHref}
            showPreview={showPreview}
            href={itemHref ? itemHref(item, editable) : null}
            pendingSwap={pendingSwapNote(item, date, today)}
            missed={isMissed(item, date, today)}
            live={item.liveSync !== undefined && today !== null && isLiveWorkout({ ...item.liveSync, date }, today)}
          />
        ),
      )}
    </ul>
  );
}

/**
 * A busy day's "+N more": the folded cards' count and states ("1 missed", "1 done", one per line in a narrow column),
 * with a "›"; opens the day's details. Outlined like the "+" so it reads as a button, not another card.
 */
function MoreButton({ date, folded, total, states, onMore }: { date: IsoDate; folded: number; total: number; states: { status: CardStatus; text: string }[]; onMore: () => void }) {
  return (
    <button
      type="button"
      id={calendarMoreDomId(date)}
      className={styles.moreButton}
      aria-haspopup="dialog"
      aria-label={`+${folded} more (${states.map((s) => s.text).join(', ')}): show all ${total} workouts on ${formatShortDay(date)}`}
      onClick={onMore}
    >
      <span className={styles.moreText}>
        <span className={styles.moreCount}>+{folded} more</span>
        <span className={styles.moreSummary}>
          {states.map((s) => (
            // Each state stays whole ("1 to do"); they wrap between states, with no separator left dangling.
            <span key={s.status} className={styles.moreState}>
              {s.status === 'done' ? <span aria-hidden="true" className={styles.moreDone}>✓ </span> : null}
              {s.status === 'missed' ? <span aria-hidden="true" className={styles.moreMissed}>! </span> : null}
              {s.text}
            </span>
          ))}
        </span>
      </span>
      <span aria-hidden="true" className={styles.moreChevron}>›</span>
    </button>
  );
}

/** A day's "+": adds a workout to that day. */
function AddButton({ date, onAdd }: { date: IsoDate; onAdd: () => void }) {
  return (
    <button
      type="button"
      id={calendarAddDomId(date)}
      className={styles.addButton}
      aria-label={`Add workout to ${formatShortDay(date)}`}
      title={`Add workout to ${formatShortDay(date)}`}
      onClick={onAdd}
    >
      <span aria-hidden="true">+</span>
      {/* The title is a mouse-only tooltip; this shows the same words to keyboard users on focus. */}
      <span aria-hidden="true" className={styles.addTip}>
        Add workout to {formatShortDay(date)}
      </span>
    </button>
  );
}

/**
 * A busy day's details, from its "+N more": every workout on the day as a card with its status (Done, Changed, Missed,
 * Logged by coach, Added by client...) and the same "⋯" options as on the calendar, so a folded workout can be managed
 * here. A card's name opens it. Options that open a dialog (Move, Copy, Delete) and "+ Add workout" close this first
 * and open theirs in its place.
 */
function DayDetails({
  date,
  items,
  editable,
  logHref,
  itemHref,
  today,
  renderItem,
  onClose,
  onAdd,
}: {
  date: IsoDate;
  items: CalendarItem[];
  editable: boolean;
  logHref: Props['logHref'];
  itemHref: Props['itemHref'];
  today: IsoDate | null;
  renderItem: Props['renderItem'];
  onClose: () => void;
  onAdd?: () => void;
}) {
  const dialog = useRef<AdaptiveDialogHandle>(null);
  const context: DayDetailsContext = {
    closeFirst: (open) => {
      void dialog.current?.close().then(open);
    },
  };
  return (
    <AdaptiveDialog
      ref={dialog}
      historyId={`day-${date}`}
      title={formatLongDay(date)}
      subtitle={workoutCount(items.length)}
      onClose={onClose}
      footer={
        onAdd ? (
          <Button
            variant="secondary"
            onClick={() => {
              void dialog.current?.close().then(onAdd);
            }}
          >
            + Add workout
          </Button>
        ) : undefined
      }
    >
      <div className={styles.dayDetails} data-day-details={date}>
        <DayItems
          date={date}
          items={items}
          draggable={false}
          editable={editable}
          renderItem={(item, d, e) => renderItem(item, d, e, context)}
          logHref={logHref}
          itemHref={itemHref}
          today={today}
          showPreview
          linkNames
        />
      </div>
    </AdaptiveDialog>
  );
}

function DayItem({
  item,
  date,
  draggable,
  lockedDone,
  editable,
  renderItem,
  logHref,
  href,
  missed,
  pendingSwap,
  showPreview,
  live,
  folded = false,
  lead = false,
  linkName = false,
}: {
  item: CalendarItem;
  /** Behind its day's "+N more" in the grid (shown in the narrow list of days). */
  folded?: boolean;
  /** The one card a busy day shows: it goes first in the grid. */
  lead?: boolean;
  /** Its name is a link to `href` (the day's details), instead of the drag handle or plain text. */
  linkName?: boolean;
  /** The week views' taller cards: up to three exercise lines and "+ N more exercises". */
  showPreview: boolean;
  logHref: Props['logHref'];
  /** Where a click anywhere on the card goes, or null. */
  href: string | null;
  /** Planned, its day has passed (in the viewer's zone) and no finished log. */
  missed: boolean;
  /** A swap the client chose but hasn't done (pendingSwapNote): its status chip and direction line, or null. */
  pendingSwap: PlannedSwapNote | null;
  /** Kept up to date by the program's Live Sync. */
  live: boolean;
  date: IsoDate;
  draggable: boolean;
  /** Done, on a day that could otherwise take moves: it stays put, and an attempt to drag it says why. */
  lockedDone: boolean;
  editable: boolean;
  renderItem: Props['renderItem'];
}) {
  const data: DragData = { item, from: date };
  // The whole card is the drag source (mouse, or a long press on touch). The name button stays the keyboard handle: it carries the
  // a11y attributes and is the activator node, so Space on the "⋯" menu never picks the card up.
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, isDragging } = useDraggable({ id: `item-${item.id}`, data, disabled: !draggable });
  // The item's controls (its "⋯" menu) sit in the top-right corner; the name leaves room for them.
  const controls = renderItem(item, date, editable);
  const router = useRouter();
  // A drag ends with a click on the card; that click must not also open it. dnd-kit already swallows it; this
  // is a guard for the moment the drag ends. The flag clears just after every drag ends (dropped on another day, its
  // own day, a past day, or cancelled with Esc), so the next real click always opens the card.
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
  // A done card can't move: pressing on it and moving past the drag distance shows why, and that release doesn't open it.
  const [lockedTip, setLockedTip] = useState(false);
  const press = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    if (!lockedTip) return;
    const timer = setTimeout(() => setLockedTip(false), 2500);
    return () => clearTimeout(timer);
  }, [lockedTip]);
  const lockedHandlers = lockedDone
    ? {
        // Mouse only: on touch a swipe across a done card is a scroll.
        onPointerDown: (event: PointerEvent<HTMLLIElement>) => {
          if (event.pointerType !== 'mouse' || event.button !== 0 || (event.target as HTMLElement).closest('a, button, [data-item-controls]')) return;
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
  const target = (event: MouseEvent<HTMLLIElement>) =>
    // The "⋯" menu, its dialogs and the "✓ Done" link keep their own behaviour.
    !dragged.current && href && !(event.target as HTMLElement).closest('a, [data-item-controls]') ? href : null;
  const openCard = (event: MouseEvent<HTMLLIElement>) => {
    const to = target(event);
    if (!to) return;
    if (event.metaKey || event.ctrlKey) window.open(to, '_blank', 'noopener');
    else router.push(to);
  };
  // Middle-click opens the card in a new tab, like a link.
  const openCardInTab = (event: MouseEvent<HTMLLIElement>) => {
    const to = event.button === 1 ? target(event) : null;
    if (!to) return;
    event.preventDefault();
    window.open(to, '_blank', 'noopener');
  };
  const body = (
    <>
      <div className={styles.itemRow}>
        {draggable ? (
          <button
            type="button"
            id={calendarItemDomId(item.id)}
            ref={setActivatorNodeRef}
            {...attributes}
            className={cx(styles.itemHandle, styles.grab)}
            title={item.name}
          >
            <span className={styles.itemName}>
              {controls ? <span className={styles.menuSpace} aria-hidden="true" /> : null}
              {item.name}
            </span>
          </button>
        ) : linkName && href ? (
          <Link href={href} className={cx(styles.itemHandle, styles.itemLink)} title={item.name}>
            <span className={styles.itemName}>
              {controls ? <span className={styles.menuSpace} aria-hidden="true" /> : null}
              {item.name}
            </span>
          </Link>
        ) : (
          // Read-only calendar: the name is plain text.
          <span className={styles.itemHandle} title={item.name}>
            <span className={styles.itemName}>
              {controls ? <span className={styles.menuSpace} aria-hidden="true" /> : null}
              {item.name}
            </span>
          </span>
        )}
        {controls && !linkName ? (
          // Its buttons and dialogs keep their own clicks: pressing them never starts a card drag.
          <div className={styles.itemControls} data-item-controls {...keepPress}>
            {controls}
          </div>
        ) : null}
      </div>
      {showPreview && item.preview && item.preview.lines.length > 0 ? (
        // One line: how many exercises and their names (not every set); screen readers hear each exercise in full.
        <div className={styles.cardPreview}>
          <span className={styles.previewSummary} aria-hidden="true" title={previewSummary(item.preview)}>
            {previewSummary(item.preview)}
          </span>
          <span className={styles.srOnly}>
            {item.preview.lines.map((line) => line.spoken).join('. ')}
            {item.preview.more > 0 ? `. ${item.preview.more} more ${item.preview.more === 1 ? 'exercise' : 'exercises'}` : ''}
          </span>
        </div>
      ) : null}
      {item.logId && (logHref || item.changes) ? (
        // "✓ Done" and "Changed" share a line when the card is wide enough, so a done card stays short.
        <div className={styles.statusRow}>
          {logHref ? (
            <Link href={logHref(item.logId)} className={styles.doneNote} aria-label={`Done: view the ${item.name} log`} {...keepPress}>
              <span aria-hidden="true" className={styles.doneTick}>✓</span> Done
            </Link>
          ) : null}
          {item.changes ? (
            <span className={styles.changedNote} title={item.changes}>
              Changed<span className={styles.srOnly}>: {item.changes}</span>
            </span>
          ) : null}
        </div>
      ) : null}
      {item.logId && item.loggedByCoach ? <span className={styles.coachNote}>Logged by coach</span> : null}
      {!item.logId && item.swapped ? <span className={styles.coachNote}>Swapped by client</span> : null}
      {!item.logId && item.inProgress && !missed ? (
        <span className={styles.inProgressNote}>
          <span aria-hidden="true" className={styles.inProgressDot} />
          <span>{item.liveLog?.mine ? 'You’re logging' : 'In progress'}</span>
        </span>
      ) : null}
      {pendingSwap ? <PendingSwapStatus note={pendingSwap} lineClassName={styles.coachNote} /> : null}
      {missed ? (
        <span className={styles.missedNote}>
          <span aria-hidden="true">!</span>
          <span>Missed</span>
        </span>
      ) : null}
      {lockedTip ? (
        <span role="status" className={styles.lockedTip}>
          {DONE_STAYS}
        </span>
      ) : null}
      {item.programName ? (
        <span className={styles.itemProgram}>
          {item.programName}
          {live ? (
            <span className={styles.liveTag} title="Live Sync: changes to the program update this workout">
              {' · '}Live
            </span>
          ) : null}
        </span>
      ) : null}
    </>
  );
  return (
    // A mouse and touch shortcut: the name button and the "⋯" menu stay the keyboard and screen-reader way in.
    <li
      ref={draggable ? setNodeRef : undefined}
      data-calendar-card
      {...(draggable ? listeners : lockedHandlers)}
      className={cx(
        styles.item,
        item.programName ? styles.programItem : styles.singleItem,
        isDragging && styles.dragging,
        missed && styles.missed,
        item.logId ? styles.doneItem : !missed && styles.upcomingItem,
        href && styles.clickable,
        draggable && styles.grab,
        lockedDone && styles.locked,
        folded && styles.folded,
        lead && styles.foldLead,
      )}
      title={lockedDone ? DONE_STAYS : undefined}
      onClick={openCard}
      onAuxClick={openCardInTab}
    >
      {linkName ? (
        // The day's pop-up: the card's text in one column, its "⋯" in another, whose menu opens in place (the card grows
        // to fit it), so it is never cut off by the pop-up's edge.
        <>
          <div className={styles.detailsBody}>{body}</div>
          {controls ? (
            <div className={styles.detailsControls} data-item-controls {...keepPress}>
              {controls}
            </div>
          ) : null}
        </>
      ) : (
        body
      )}
    </li>
  );
}

const DONE_STAYS = 'Done workouts stay on the day they were done';

/**
 * A swap the client chose but hasn't done: a status chip where Missed would be ("Swapped · not done yet" on the info
 * tint, "Swapped · not done" on the warning tint once its day has passed; never the error red: it isn't Missed), then
 * "Client swapped to B". The words carry the meaning; screen readers hear both as one sentence.
 */
export function PendingSwapStatus({ note, chipClassName, lineClassName }: { note: PlannedSwapNote; chipClassName?: string | undefined; lineClassName: string | undefined }) {
  return (
    <>
      <span aria-hidden="true" className={cx(styles.swapPendingNote, note.past && styles.swapPendingPast, chipClassName)}>
        {note.chip}
      </span>
      <span aria-hidden="true" className={lineClassName}>
        {note.line}
      </span>
      <span className={styles.srOnly}>{note.spoken}</span>
    </>
  );
}

/** "3 exercises · Barbell Squat, Pushups, Pullups": a card's one-line summary (the names, never every set). */
export function previewSummary(preview: WorkoutPreview): string {
  const count = preview.lines.length + preview.more;
  const names = preview.lines.map((l) => l.text.replace(/^\d+× /, '').split(' · ')[0]);
  return `${count} ${count === 1 ? 'exercise' : 'exercises'} · ${names.join(', ')}${preview.more > 0 ? ', …' : ''}`;
}
/** Presses on these keep their own behaviour: they never reach the card's drag sensors (mouse, touch) or done-card tip. */
const stop = (event: { stopPropagation: () => void }) => event.stopPropagation();
const keepPress = { onPointerDown: stop, onMouseDown: stop, onTouchStart: stop };

/** A workout the client added on the phone: a different look, "Added by client", and the whole card opens the log. */
function ClientAddedItem({ name, href, swapNote, folded = false, lead = false }: { name: string; href: string; swapNote?: string | undefined; folded?: boolean; lead?: boolean }) {
  const tag = swapNote === undefined ? 'Added by client' : 'Done by client';
  return (
    <li className={cx(styles.item, styles.clientItem, folded && styles.folded, lead && styles.foldLead)} data-calendar-card>
      <Link href={href} className={styles.clientLink} title={name} aria-label={`${name}${swapNote ? `, ${swapNote}` : ''}, ${tag.toLowerCase()}: view the log`}>
        <span className={styles.itemName}>{name}</span>
        {swapNote ? <span className={styles.clientTag}>{swapNote}</span> : null}
        <span className={styles.clientTag}>
          <span aria-hidden="true">✓</span> {tag}
        </span>
      </Link>
    </li>
  );
}

/** DOM id of an item's name button, so focus can return to it after a move. */
export const calendarItemDomId = (itemId: string) => `calendar-item-${itemId}`;
/**
 * Focuses a card's name button, e.g. after it moved. A card that landed folded behind its day's "+N more"
 * isn't shown, so focus goes to that "+N more" instead of being lost.
 */
export function focusCalendarItem(itemId: string): void {
  const el = document.getElementById(calendarItemDomId(itemId));
  if (!el) return;
  if (el.getClientRects().length > 0) {
    el.focus();
    return;
  }
  const date = el.closest<HTMLElement>('[data-date]')?.dataset.date;
  if (date) document.getElementById(calendarMoreDomId(date))?.focus();
}
/** DOM id of a day's "+N more" button, where focus goes when a moved card lands folded behind it. */
export const calendarMoreDomId = (date: IsoDate) => `calendar-more-${date}`;
/** DOM id of a day's "+" button, so focus has somewhere to go after an item is deleted. */
export const calendarAddDomId = (date: IsoDate) => `calendar-add-${date}`;
