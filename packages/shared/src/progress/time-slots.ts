import { diffDays, startOfWeek } from '../dates/dates';
import type { IsoDate } from '../dates/dates';

/** The equal slots a grouped chart is cut into (Strength and the body metric charts share these). */
export type SlotGrouping = 'week' | 'month' | 'quarter';

/** Which slot a day falls in, counted in weeks (Monday first), months or 3-month periods. */
export function slotNumber(date: IsoDate, grouping: SlotGrouping): number {
  if (grouping === 'week') return diffDays('2000-01-03', startOfWeek(date)) / 7; // 3 Jan 2000 was a Monday
  const months = Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
  return grouping === 'month' ? months : Math.floor(months / 3);
}

/** The place (0 to 1) of a day along a chart from `from` to `to`: its real day, or the middle of its slot when grouped. */
export function placeOf(grouping: SlotGrouping | null, from: IsoDate, to: IsoDate): (date: IsoDate) => number {
  if (grouping === null) {
    const span = diffDays(from, to);
    return (date) => (span <= 0 ? 0.5 : Math.min(1, Math.max(0, diffDays(from, date) / span)));
  }
  const first = slotNumber(from, grouping);
  const slots = slotNumber(to, grouping) - first + 1;
  return (date) => (Math.min(slots - 1, Math.max(0, slotNumber(date, grouping) - first)) + 0.5) / slots;
}
