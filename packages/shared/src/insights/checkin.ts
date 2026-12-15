// When the next weekly check-in goes out (A1-1): the coach's weekday and local time in the client's time zone, every
// 1-4 weeks. Pure. Handles daylight saving: a time that does not exist that day (spring forward) runs at the first
// moment after the gap; a time that happens twice (fall back) runs the first time.

import { addDays, diffDays, localDateOf, startOfWeek, zonedParts, type IsoDate } from '../dates/dates';

export const CHECKIN_EVERY_WEEKS = [1, 2, 3, 4] as const;

export type CheckinSchedule = {
  /** 1 = Monday .. 7 = Sunday. */
  weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Local wall-clock time "HH:MM". */
  time: string;
  /** IANA zone of the client. */
  timeZone: string;
  everyWeeks: number;
  /** The local date the schedule started; the first send is the first matching weekday on or after it. */
  startDate: IsoDate;
};

export function isValidCheckinSchedule(s: CheckinSchedule): boolean {
  if (!Number.isInteger(s.weekday) || s.weekday < 1 || s.weekday > 7) return false;
  if (!(CHECKIN_EVERY_WEEKS as readonly number[]).includes(s.everyWeeks)) return false;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) return false;
  try {
    zonedParts(0, s.timeZone);
  } catch {
    return false;
  }
  return /^\d{4}-\d{2}-\d{2}$/.test(s.startDate);
}

function offsetMs(ms: number, timeZone: string): number {
  const p = zonedParts(ms, timeZone);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000;
}

/** The instant (ms) at which the wall clock in `timeZone` reads `date` `time`. */
export function zonedWallTimeToInstant(date: IsoDate, time: string, timeZone: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [hh, mm] = time.split(':').map(Number) as [number, number];
  const wall = Date.UTC(y, m - 1, d, hh, mm, 0);
  const before = offsetMs(wall - 86_400_000, timeZone);
  const after = offsetMs(wall + 86_400_000, timeZone);
  const matches = [...new Set([before, after])]
    .map((off) => wall - off)
    .filter((cand) => offsetMs(cand, timeZone) === wall - cand)
    .sort((a, b) => a - b);
  // No match = the time falls in a spring-forward gap: use the earlier offset, which lands just after the gap.
  return matches[0] ?? wall - before;
}

/** The first send strictly after `after` (an ISO timestamp, Date or epoch ms), as an ISO timestamp (UTC). */
export function nextCheckinRun(schedule: CheckinSchedule, after: string | number | Date): string {
  if (!isValidCheckinSchedule(schedule)) throw new RangeError('nextCheckinRun: invalid schedule');
  const afterMs = after instanceof Date ? after.getTime() : typeof after === 'number' ? after : new Date(after).getTime();
  if (Number.isNaN(afterMs)) throw new RangeError('nextCheckinRun: invalid time');
  let first = addDays(startOfWeek(schedule.startDate), schedule.weekday - 1);
  if (first < schedule.startDate) first = addDays(first, 7);
  const step = 7 * schedule.everyWeeks;
  const today = localDateOf(new Date(afterMs), schedule.timeZone);
  // Start a period early (a zone can be a day off the date arithmetic), never before the first send.
  let k = Math.max(0, Math.floor(diffDays(first, today) / step) - 1);
  for (;;) {
    const date = addDays(first, k * step);
    const ms = zonedWallTimeToInstant(date, schedule.time, schedule.timeZone);
    if (ms > afterMs) return new Date(ms).toISOString();
    k++;
  }
}
