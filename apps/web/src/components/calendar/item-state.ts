import { calendarDayState, type CalendarDayState, type IsoDate, type WorkoutState } from '@caltracker/shared';
import type { CalendarItem } from './calendar-item';

/** Planned, its day has passed (in the viewer's zone), not swapped, and no finished log. */
export function isMissed(item: CalendarItem, date: IsoDate, today: IsoDate | null): boolean {
  return item.logId === null && !item.swapped && !item.swappedFor && today !== null && date < today;
}

/**
 * A workout's state, as its mark and the week's counts say it. A past day's unfinished log stays missed. One the client
 * swapped is dealt with once the other workout is done; a swap still to do is planned, never missed.
 */
export function workoutState(item: CalendarItem, date: IsoDate, today: IsoDate): WorkoutState {
  if (item.logId || item.swapped) return 'done';
  if (isMissed(item, date, today)) return 'missed';
  return item.inProgress ? 'in progress' : 'planned';
}

export const dayState = (items: readonly CalendarItem[], date: IsoDate, today: IsoDate): CalendarDayState =>
  calendarDayState(items.map((i) => workoutState(i, date, today)));

const STATE_WORDS: Record<CalendarDayState, string> = { done: 'Done', missed: 'Missed', planned: 'Planned', 'in progress': 'In progress', none: 'No workouts' };
/** A mark's name, on the legend and chips and for screen readers. */
export const stateWord = (state: CalendarDayState) => STATE_WORDS[state];

export const countText = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
/** How many exercises its plan has; 0 when that isn't known (a workout the client added, or one just swapped in). */
export const exerciseCount = (item: CalendarItem) => (item.preview ? item.preview.lines.length + item.preview.more : 0);
