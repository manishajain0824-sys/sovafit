// The Today tab's main load and Start's plan (moved out of today.tsx in build 18 so they are unit tested): today's
// workouts, the next one on a rest day and today's logs, all in one round, with the copies saved on the phone when
// there is no signal; and the plan Start uses (the one Today has just read, else the server's, else the saved copy).
import { countExercises, localToday, type IsoDate, type WorkoutDoc } from '@caltracker/shared';
import { within } from './active-log-logic';
import {
  cacheTodayDetail,
  cacheTodayLogs,
  fetchExtraLogs,
  fetchLogsForDays,
  readCachedDetail,
  readCachedToday,
  readCachedTodayExtras,
  readCachedTodayLogs,
  type CachedDetail,
  type LogForDay,
} from './log-api';
import type { ExtraLog } from './extra-logs';
import { isServerBusy } from './backoff';
import { isOfflineError } from './network-failure';
import { isFirstTimeClient, type WorkoutSummary } from './workouts';
import { fetchAnyWorkout, fetchMyCoachName, fetchNextWorkout, fetchWorkoutDetail, fetchWorkoutDetails, fetchWorkoutsBetween } from './workouts-api';

/** Whole plans of today's workouts by id, for the card's time and muscle groups. */
export type Plans = Record<string, WorkoutDoc>;

/** How long Start waits for the server before using the copy saved on the phone. */
const DETAIL_WAIT_MS = 5000;

export type TodayData =
  | { kind: 'first-time'; coachName: string | null }
  | {
      kind: 'today';
      workouts: WorkoutSummary[];
      next: WorkoutSummary | null;
      logs: LogForDay[];
      /** Today's extra workouts (not on the plan: extra-logs.ts), in progress or finished. */
      extras: ExtraLog[];
      offline: boolean;
      /** Today's logs could not be read and the copy saved on the phone stands in (the screen may reload once). */
      logsStale?: boolean;
      /** The saved copies offline; online the plans arrive later (`plansLater`), so Today never waits on them. */
      plans: Plans;
      /** `fresh`: read from the server just now, not the copy saved on the phone. */
      plansLater: Promise<{ plans: Plans; fresh: boolean }> | null;
    };

export const plansOf = (details: readonly CachedDetail[]): Plans => Object.fromEntries(details.map((d) => [d.doc.id, d.doc]));

const summaryOf = (d: CachedDetail): WorkoutSummary => ({
  id: d.doc.id,
  name: d.doc.name,
  scheduledOn: d.scheduledOn,
  exerciseCount: countExercises(d.doc.blocks.map((b) => ({ kind: b.kind, exercises: b.exercises.length }))),
  programName: null,
});

/**
 * Reads today's whole workouts and saves them on the phone, so Start works with poor signal later. Best effort: the
 * plans read (for the card's time and muscles), or the copy saved earlier when the read fails.
 */
async function cacheToday(today: IsoDate, workouts: WorkoutSummary[]): Promise<{ plans: Plans; fresh: boolean }> {
  try {
    const details: CachedDetail[] = await fetchWorkoutDetails(workouts.map((w) => w.id));
    await cacheTodayDetail(today, details);
    return { plans: plansOf(details), fresh: true };
  } catch {
    // the previous copy stays; Start fetches the workout itself when there is signal
    return { plans: plansOf(await readCachedToday(today).catch(() => [])), fresh: false };
  }
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };
const settle = <T,>(p: Promise<T>): Promise<Settled<T>> =>
  p.then(
    (value) => ({ ok: true as const, value }),
    (error: unknown) => ({ ok: false as const, error }),
  );

/**
 * Today's logs of planned workouts and extra workouts, each read on its own: the copy saved on the phone stands in for
 * whichever can't be read, and whatever was read is saved for next time.
 */
async function readTodayLogs(today: IsoDate): Promise<{ logs: LogForDay[]; extras: ExtraLog[]; stale: boolean }> {
  const [l, x] = await Promise.all([settle(fetchLogsForDays(today, today)), settle(fetchExtraLogs(today, today))]);
  const logs = l.ok ? l.value : await readCachedTodayLogs(today);
  const extras = x.ok ? x.value : await readCachedTodayExtras(today);
  if (l.ok || x.ok) void cacheTodayLogs(today, logs, extras).catch(() => undefined);
  return { logs, extras, stale: !l.ok || !x.ok };
}

/** `today` is the phone's own date, never the server's. */
export async function loadToday(today: IsoDate): Promise<TodayData> {
  // One round (build 18): the next workout (needed on a rest day) and today's logs are read alongside today's
  // workouts instead of after them. "Done ✓" is a bonus: Today still shows when the logs can't be read (then the
  // copy saved on the phone is used).
  const nextRead = settle(fetchNextWorkout(today));
  const logsRead = readTodayLogs(today);
  let workouts: WorkoutSummary[];
  let any: WorkoutSummary[];
  try {
    [workouts, any] = await Promise.all([fetchWorkoutsBetween(today, today), fetchAnyWorkout()]);
  } catch (e) {
    // No signal: show today's workouts saved on the phone, if any, so they can still be started.
    const cached = await readCachedToday(today);
    if (cached.length === 0) throw e;
    // Today's logs as last read, so a workout finished earlier today keeps its Done ✓ after a restart.
    const [logs, extras] = await Promise.all([readCachedTodayLogs(today), readCachedTodayExtras(today)]);
    return { kind: 'today', workouts: cached.map(summaryOf), next: null, logs, extras, offline: true, plans: plansOf(cached), plansLater: null };
  }
  // The first-time welcome, unless a workout not on the plan was logged today: then Today shows it (not "Rest day").
  if (workouts.length === 0 && isFirstTimeClient(any) && (await logsRead).extras.length === 0) {
    return { kind: 'first-time', coachName: await fetchMyCoachName() };
  }
  // Read alongside the rest but never waited for: the cards show the exercise count until the plans arrive.
  const plansLater = cacheToday(today, workouts);
  // The next workout matters only on a rest day; its failure fails Today only then (as before).
  const nextAnswer = await nextRead;
  if (workouts.length === 0 && !nextAnswer.ok) throw nextAnswer.error;
  const next = workouts.length === 0 && nextAnswer.ok ? nextAnswer.value : null;
  const { logs, extras, stale } = await logsRead;
  return { kind: 'today', workouts, next, logs, extras, offline: false, logsStale: stale, plans: {}, plansLater };
}

/**
 * The planned workout to start from: always the server's newest copy when it answers in time (owner decision, build
 * 18: never a plan Today read earlier), else the one saved on the phone without signal (as before), else none.
 */
export async function workoutToStart(id: string): Promise<WorkoutDoc> {
  const fresh = await within(fetchWorkoutDetail(id), DETAIL_WAIT_MS);
  if (fresh) return fresh.doc;
  const saved = (await readCachedDetail(localToday(), id))?.doc;
  if (!saved) throw new Error('workout not available');
  return saved;
}

/** Loads can overlap (focus, pull to refresh, live changes): only the latest one's answers are applied. */
export function createLoadTickets() {
  let latest = 0;
  return {
    next: (): number => ++latest,
    isCurrent: (ticket: number): boolean => ticket === latest,
  };
}

/**
 * Today's load failed. With the saved copy on screen and no signal: keep it, with the Offline pill. Any other failure
 * (a refusal, a bug): the error card (which reports itself to analytics), the saved list staying visible but not
 * labelled offline.
 */
export function failureView(fromSaved: boolean, error: unknown): 'saved-busy' | 'busy-card' | 'offline' | 'error' {
  const kind = afterLoadFailure(fromSaved, error);
  if (kind !== 'busy') return kind;
  // A saved copy on screen stays (its pill says Server busy); only with nothing saved does the card say it.
  return fromSaved ? 'saved-busy' : 'busy-card';
}

export function afterLoadFailure(fromSaved: boolean, error: unknown): 'busy' | 'offline' | 'error' {
  // A slow or overloaded server (504, PGRST003, a timeout) is not "no signal": say it is busy, whatever is on screen.
  if (isServerBusy(error)) return 'busy';
  return fromSaved && isOfflineError(error) ? 'offline' : 'error';
}
