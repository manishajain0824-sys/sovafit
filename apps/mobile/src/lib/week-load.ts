// The Workouts tab's week: the load from the server and the copy saved on the phone. Moved here from
// (tabs)/workouts.tsx unchanged apart from the save (26 Dec), so the whole load is unit tested with the real functions.
import { addDays, startOfWeek, type IsoDate } from '@caltracker/shared';
import type { AnyTimeData } from './any-time-logic';
import type { ExtraLog } from './extra-logs';
import { fetchAnyTimeSessions, fetchExtraLogs, fetchLogsForDays, type LogForDay } from './log-api';
import { myUserIdNow } from './me';
import { anyTimeFor, extrasForWeek, logsForWeek } from './plan-cache';
import { fetchAnyTimeItems, fetchComingUp, fetchPlannedBetween, readCachedPlan, saveLoadedPlan } from './workouts-api';
import type { PlannedWorkout } from './workouts-plan';

export type TodayPlan = { week: PlannedWorkout[]; logs: LogForDay[] };

export type WeekData = {
  weekStart: IsoDate;
  week: PlannedWorkout[];
  logs: LogForDay[];
  /** The week's extra workouts (not on the plan), on the day they finished (extra-logs.ts). */
  extras: ExtraLog[];
  /** The Any time list: workouts shared with no day, and their sessions (any-time-logic.ts). Null: it can't be read. */
  anyTime: AnyTimeData | null;
  /** Today's workouts and logs when the week shown is not today's: an Any time workout may have a planned copy today. */
  todayPlan: TodayPlan | null;
  comingUp: PlannedWorkout[];
  /** Shown from the copy saved on the phone (no signal). */
  offline: boolean;
  /** The week's logs were read from the server just now (not the saved copy, nor saved logs standing in). */
  logsFresh?: boolean;
  /** The saved copy drawn first while the server's is on its way ("Updating…" beside the title; build 18). */
  saved?: boolean;
};

/** The Any time list from the server, or null when it can't be read (then the saved one is used). */
async function readAnyTime(): Promise<AnyTimeData | null> {
  try {
    const items = await fetchAnyTimeItems();
    return { items, sessions: await fetchAnyTimeSessions(items.map((i) => i.doc.id)) };
  } catch {
    return null;
  }
}

/** Today's workouts and logs, for a week on screen that isn't today's; the saved ones when they can't be read. */
async function readTodayPlan(today: IsoDate): Promise<TodayPlan | null> {
  try {
    const [week, logs] = await Promise.all([fetchPlannedBetween(today, today), fetchLogsForDays(today, today)]);
    return { week, logs };
  } catch {
    const cached = await readCachedPlan();
    return cached?.weekStart === startOfWeek(today) ? { week: cached.week, logs: cached.logs } : null;
  }
}

/**
 * Everything the tab shows for one week: its plan, its logs (for ✓) and the next workouts after today. This week is
 * also saved on the phone, for the person who was signed in when the load began (workouts-api.ts saveLoadedPlan).
 */
export async function loadWeek(from: IsoDate, today: IsoDate): Promise<WeekData> {
  // Who this week is read for: taken before the first read, so a copy is never saved for whoever is signed in later.
  const uid = myUserIdNow();
  const to = addDays(from, 6);
  const thisWeek = from === startOfWeek(today);
  try {
    const [week, freshLogs, freshExtras, comingUp, freshAnyTime, todayPlan] = await Promise.all([
      fetchPlannedBetween(from, to),
      // The ✓ marks must survive a failed read: then the logs saved with the plan are used (null = not read).
      fetchLogsForDays(from, to).catch(() => null),
      fetchExtraLogs(from, to).catch(() => null),
      fetchComingUp(today),
      readAnyTime(),
      thisWeek ? null : readTodayPlan(today),
    ]);
    const cached = freshLogs === null || freshExtras === null || freshAnyTime === null ? await readCachedPlan() : null;
    const logs = logsForWeek(freshLogs, cached, from);
    const extras = extrasForWeek(freshExtras, cached, from);
    const anyTime = anyTimeFor(freshAnyTime, cached);
    // Whole = the logs, the extras and the Any time list were all read now (not filled in from the saved copy).
    const whole = freshLogs !== null && freshExtras !== null && freshAnyTime !== null;
    if (thisWeek && uid) void saveLoadedPlan(uid, { weekStart: from, week, comingUp, logs, extras, ...(anyTime ? { anyTime } : {}) }, whole);
    return { weekStart: from, week, logs, extras, anyTime, todayPlan, comingUp, offline: false, logsFresh: freshLogs !== null };
  } catch (e) {
    const cached = await readCachedPlan();
    if (!cached || cached.weekStart !== from) throw e;
    // The saved logs keep Done ✓ and Resume, so a finished workout is never offered Start again.
    return {
      weekStart: from,
      week: cached.week,
      logs: cached.logs,
      extras: cached.extras ?? [],
      anyTime: anyTimeFor(null, cached),
      todayPlan: null,
      comingUp: cached.comingUp.filter((w) => w.scheduledOn > today),
      offline: true,
    };
  }
}

/** This week's copy saved on the phone, as the tab shows it before the server answers; null for another week. */
export async function savedWeek(from: IsoDate, today: IsoDate): Promise<WeekData | null> {
  const cached = await readCachedPlan();
  if (!cached || cached.weekStart !== from) return null;
  return { weekStart: from, week: cached.week, logs: cached.logs, extras: cached.extras ?? [], anyTime: anyTimeFor(null, cached), todayPlan: null, comingUp: cached.comingUp.filter((w) => w.scheduledOn > today), offline: false, saved: true };
}
