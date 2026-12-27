// The real reads and save behind week-warm.ts: the same week the Workouts tab reads ((tabs)/workouts.tsx loadWeek),
// with every part required, so a week with a part missing is never saved over a whole one.
import { addDays, type IsoDate } from '@caltracker/shared';
import { fetchAnyTimeSessions, fetchExtraLogs, fetchLogsForDays } from './log-api';
import { myUserIdNow } from './me';
import type { CachedPlan } from './plan-cache';
import { createWeekWarmer } from './week-warm';
import { cachePlanFor, fetchAnyTimeItems, fetchComingUp, fetchPlannedBetween, readCachedPlan } from './workouts-api';

async function fetchWeek(weekStart: IsoDate, today: IsoDate): Promise<Omit<CachedPlan, 'savedAt'>> {
  const to = addDays(weekStart, 6);
  const [week, logs, extras, comingUp, items] = await Promise.all([
    fetchPlannedBetween(weekStart, to),
    fetchLogsForDays(weekStart, to),
    fetchExtraLogs(weekStart, to),
    fetchComingUp(today),
    fetchAnyTimeItems(),
  ]);
  const sessions = await fetchAnyTimeSessions(items.map((i) => i.doc.id));
  return { weekStart, week, comingUp, logs, extras, anyTime: { items, sessions } };
}

/**
 * Today calls this after it has loaded with signal (never awaited): it keeps this week saved for the Workouts tab.
 * No reads while the saved copy is under 12 hours old; never throws, never shows anything.
 */
export const warmSavedWeek = createWeekWarmer({
  userId: myUserIdNow,
  readSaved: readCachedPlan,
  fetchWeek,
  save: (userId, plan) => cachePlanFor(userId, plan),
  now: () => Date.now(),
});
