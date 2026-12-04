import type { IsoDate } from '@caltracker/shared';
import type { CalendarItem } from './month-calendar';

/** Planned, its day has passed (in the viewer's zone), not swapped, and no finished log. */
export function isMissed(item: CalendarItem, date: IsoDate, today: IsoDate | null): boolean {
  return item.logId === null && !item.swapped && !item.swappedFor && today !== null && date < today;
}

type Status = 'done' | 'missed' | 'swapped' | 'to do';
const ORDER: readonly Status[] = ['done', 'missed', 'swapped', 'to do'];

/**
 * What the cards behind a day's "+N more" are, in a few words (["1 done", "1 missed"], shown "1 done · 1 missed"), so a
 * folded card's state still reads on the calendar. Done covers workouts the client added themselves.
 */
export function foldedSummary(items: readonly CalendarItem[], date: IsoDate, today: IsoDate | null): string[] {
  const counts = new Map<Status, number>();
  for (const item of items) {
    const status: Status = item.logId ? 'done' : isMissed(item, date, today) ? 'missed' : item.swapped || item.swappedFor ? 'swapped' : 'to do';
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return ORDER.filter((s) => counts.has(s))
    .map((s) => `${counts.get(s)} ${s}`);
}
