import type { IsoDate } from '@caltracker/shared';
import type { CalendarItem } from './month-calendar';

/** Planned, its day has passed (in the viewer's zone), not swapped, and no finished log. */
export function isMissed(item: CalendarItem, date: IsoDate, today: IsoDate | null): boolean {
  return item.logId === null && !item.swapped && !item.swappedFor && today !== null && date < today;
}

/** A card's state, as its chips say it. A past day's unfinished log stays Missed (the card's own rule). */
export type CardStatus = 'missed' | 'in progress' | 'to do' | 'swapped' | 'done';
/** Most in need of the coach first: the order of the folded summary, and which card a busy day shows. */
const ORDER: readonly CardStatus[] = ['missed', 'in progress', 'to do', 'swapped', 'done'];

export function cardStatus(item: CalendarItem, date: IsoDate, today: IsoDate | null): CardStatus {
  if (item.logId) return 'done';
  if (isMissed(item, date, today)) return 'missed';
  if (item.inProgress) return 'in progress';
  if (item.swapped || item.swappedFor) return 'swapped';
  return 'to do';
}

/**
 * Which card a busy day shows before "+N more": the first one that needs action (missed, then in progress, then to
 * do), so a folded card is never the one to act on; otherwise the first in schedule order. -1 for no cards.
 */
export function leadCardIndex(items: readonly CalendarItem[], date: IsoDate, today: IsoDate | null): number {
  let best = -1;
  let bestRank = ORDER.length;
  items.forEach((item, i) => {
    const rank = ORDER.indexOf(cardStatus(item, date, today));
    if (rank < bestRank) {
      best = i;
      bestRank = rank;
    }
  });
  return best;
}

/**
 * What the cards behind a day's "+N more" are, a few words each ("1 missed", "1 done"), most in need first, so a
 * folded card's state still reads on the calendar. Done covers workouts the client added themselves.
 */
export function foldedSummary(items: readonly CalendarItem[], date: IsoDate, today: IsoDate | null): { status: CardStatus; text: string }[] {
  const counts = new Map<CardStatus, number>();
  for (const item of items) {
    const status = cardStatus(item, date, today);
    counts.set(status, (counts.get(status) ?? 0) + 1);
  }
  return ORDER.filter((s) => counts.has(s)).map((status) => ({ status, text: `${counts.get(status)} ${status}` }));
}
