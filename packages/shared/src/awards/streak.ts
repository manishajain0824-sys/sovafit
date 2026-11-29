import { addDays, localDateOf, startOfWeek } from '../dates/dates';
import type { IsoDate } from '../dates/dates';
import { landmarkJourney } from './catalogue';

/** The calendar day an instant falls on, as seen in the given time zone. */
export function localDay(isoTimestamp: string, timeZone: string): IsoDate {
  return localDateOf(isoTimestamp, timeZone);
}

/** The Monday of the week an instant falls in, as seen in the given time zone. */
export function weekKey(isoTimestamp: string, timeZone: string): IsoDate {
  return startOfWeek(localDay(isoTimestamp, timeZone));
}

/**
 * Consecutive weeks with a workout. The current week counts once it has a workout; without one yet it does not
 * break the streak (the week is not over).
 */
export function streakWeeks(
  completedWeekKeys: readonly IsoDate[],
  currentWeek: IsoDate,
): { current: number; best: number } {
  const weeks = new Set(completedWeekKeys.filter((w) => w <= currentWeek));
  let best = 0;
  for (const w of weeks) {
    if (weeks.has(addDays(w, -7))) continue; // not the start of a run
    let n = 0;
    for (let d = w; weeks.has(d); d = addDays(d, 7)) n += 1;
    best = Math.max(best, n);
  }
  let current = 0;
  for (let d = weeks.has(currentWeek) ? currentWeek : addDays(currentWeek, -7); weeks.has(d); d = addDays(d, -7)) {
    current += 1;
  }
  return { current, best };
}

/**
 * The Monday of the last week that counts for the current streak: the current week if it has a workout, else last
 * week if that had one, else null (no streak running). Stored with the streak so a reader can tell, later, whether
 * the streak is still alive (see liveStreak).
 */
export function streakWeek(completedWeekKeys: readonly IsoDate[], currentWeek: IsoDate): IsoDate | null {
  const weeks = new Set(completedWeekKeys);
  if (weeks.has(currentWeek)) return currentWeek;
  const last = addDays(currentWeek, -7);
  return weeks.has(last) ? last : null;
}

/**
 * The stored streak as it stands in `currentWeek` (the viewer's Monday, in the client's time zone). A stored streak
 * is only written when a workout is awarded, so it never decays by itself: it is still alive while its last week is
 * this week or last week (this week is not over yet), and 0 once a whole week has ended without a workout.
 */
export function liveStreak(streak: number, lastWeek: IsoDate | null, currentWeek: IsoDate): number {
  if (streak <= 0 || !lastWeek) return 0;
  return lastWeek >= addDays(currentWeek, -7) ? streak : 0;
}

/** Landmarks reached at exactly this streak, and the next one ahead. `set2`: the journey goes on past week 52. */
export function journeyStep(
  streak: number,
  set2 = false,
): {
  reached: string[];
  next: { week: number; key: string } | null;
} {
  const journey = landmarkJourney(set2);
  return {
    reached: journey.filter((s) => s.week === streak).map((s) => s.key),
    next: journey.find((s) => s.week > streak) ?? null,
  };
}
