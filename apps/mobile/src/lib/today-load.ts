// The Today tab's main load and Start's plan (moved out of today.tsx in build 18 so they are unit tested): today's
// workouts, the next one on a rest day and today's logs, all in one round, with the copies saved on the phone when
// there is no signal; and the plan Start uses (the one Today has just read, else the server's, else the saved copy).
import { countExercises, localToday, type IsoDate, type WorkoutDoc } from '@caltracker/shared';
import { within } from './active-log-logic';
import {
  cacheTodayDetail,
  cacheTodayLogs,
  fetchLogsForDays,
  readCachedDetail,
  readCachedToday,
  readCachedTodayLogs,
  type CachedDetail,
  type LogForDay,
} from './log-api';
import { isOfflineError } from './network-failure';
import { isFirstTimeClient, type WorkoutSummary } from './workouts';
import { fetchAnyWorkout, fetchMyCoachName, fetchNextWorkout, fetchWorkoutDetail, fetchWorkoutsBetween } from './workouts-api';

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
      offline: boolean;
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
    const details = (await Promise.all(workouts.map((w) => fetchWorkoutDetail(w.id)))).filter((d): d is CachedDetail => d !== null);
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

/** `today` is the phone's own date, never the server's. */
export async function loadToday(today: IsoDate): Promise<TodayData> {
  // One round (build 18): the next workout (needed on a rest day) and today's logs are read alongside today's
  // workouts instead of after them. "Done ✓" is a bonus: Today still shows when the logs can't be read (then the
  // copy saved on the phone is used).
  const nextRead = settle(fetchNextWorkout(today));
  const logsRead = fetchLogsForDays(today, today).then(
    (l) => {
      void cacheTodayLogs(today, l).catch(() => undefined);
      return l;
    },
    () => readCachedTodayLogs(today),
  );
  let workouts: WorkoutSummary[];
  let any: WorkoutSummary[];
  try {
    [workouts, any] = await Promise.all([fetchWorkoutsBetween(today, today), fetchAnyWorkout()]);
  } catch (e) {
    // No signal: show today's workouts saved on the phone, if any, so they can still be started.
    const cached = await readCachedToday(today);
    if (cached.length === 0) throw e;
    // Today's logs as last read, so a workout finished earlier today keeps its Done ✓ after a restart.
    const logs = await readCachedTodayLogs(today);
    return { kind: 'today', workouts: cached.map(summaryOf), next: null, logs, offline: true, plans: plansOf(cached), plansLater: null };
  }
  if (workouts.length === 0 && isFirstTimeClient(any)) {
    return { kind: 'first-time', coachName: await fetchMyCoachName() };
  }
  // Read alongside the rest but never waited for: the cards show the exercise count until the plans arrive.
  const plansLater = cacheToday(today, workouts);
  // The next workout matters only on a rest day; its failure fails Today only then (as before).
  const nextAnswer = await nextRead;
  if (workouts.length === 0 && !nextAnswer.ok) throw nextAnswer.error;
  const next = workouts.length === 0 && nextAnswer.ok ? nextAnswer.value : null;
  const logs = await logsRead;
  return { kind: 'today', workouts, next, logs, offline: false, plans: {}, plansLater };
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
export function afterLoadFailure(fromSaved: boolean, error: unknown): 'offline' | 'error' {
  return fromSaved && isOfflineError(error) ? 'offline' : 'error';
}
