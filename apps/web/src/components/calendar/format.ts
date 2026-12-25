import {
  formatPlainDay,
  formatPlainDayMonth,
  formatPlainDayMonthYear,
  formatPlainLongDay,
  formatPlainMonth,
  formatPlainWeekday,
  shiftMonth,
} from '@caltracker/shared';
import type { IsoDate } from '@caltracker/shared';

// Calendar dates are plain YYYY-MM-DD with no time zone. They're rendered on the server (Node) and again in the
// browser, so the words come from the shared formatter: Node's Intl says "Sept" where Safari says "Sep", and any
// difference is a hydration error.

/** "Mon 9 Nov". */
export const formatShortDay = (d: IsoDate) => formatPlainDay(d);
/** "Mon". */
export const formatWeekday = (d: IsoDate) => formatPlainWeekday(d);
/** "9 Nov". */
export const formatDayMonth = (d: IsoDate) => formatPlainDayMonth(d);
/** "Monday 9 November 2026". */
export const formatLongDay = (d: IsoDate) => formatPlainLongDay(d);
/** "November 2026" for "2026-11". */
export const formatMonth = (month: string) => formatPlainMonth(month);

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (v: unknown): v is string => typeof v === 'string' && MONTH.test(v);

/** "2026-11" shifted by `n` months, e.g. shiftMonth('2026-12', 1) is '2027-01'. */
export { shiftMonth };

/** Days without the year: "21 – 27 Dec", or "28 Dec – 3 Jan" across months. */
export function formatSpan(start: IsoDate, end: IsoDate): string {
  return `${start.slice(0, 7) === end.slice(0, 7) ? Number(start.slice(8)) : formatDayMonth(start)} – ${formatDayMonth(end)}`;
}
/**
 * A week view's range: "21 – 27 Dec 2026", "26 Oct – 8 Nov 2026", or with both years when it crosses one,
 * "28 Dec 2026 – 10 Jan 2027".
 */
export function formatRange(start: IsoDate, end: IsoDate): string {
  return start.slice(0, 4) === end.slice(0, 4)
    ? `${formatSpan(start, end)} ${end.slice(0, 4)}`
    : `${formatPlainDayMonthYear(start)} – ${formatPlainDayMonthYear(end)}`;
}
/** The same on a phone, where only days of one month keep the year: "21 – 27 Dec 2026", "21 Dec – 3 Jan". */
export function formatRangeShort(start: IsoDate, end: IsoDate): string {
  return start.slice(0, 7) === end.slice(0, 7) ? formatRange(start, end) : formatSpan(start, end);
}
