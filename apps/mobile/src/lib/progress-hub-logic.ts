// What the Progress tab keeps about training: each lift's series and recent sessions, the finished workouts, the
// planned ones, the running program, personal bests and which workouts set a PR. Built from the server's rows and
// saved on the phone, so Progress opens with no signal. Pure (no React, no network), so it is unit tested; every rule
// (estimated 1RM, counted sets, PRs, weeks) comes from @caltracker/shared.
import {
  awardPrEvents,
  exerciseSessions,
  localDay,
  strengthExercises,
  strengthSeriesAll,
  zeroHelpAll,
  swapLogIdsOnPlan,
  withDoneSwaps,
  type DoneSwapLog,
  type HomeWorkout,
  type IsoDate,
  type MacroTargets,
  type NamedRecord,
  type PrEvent,
  type ProgramAssignmentLite,
  type StrengthPoint,
  type StrengthSession,
  type TempGoal,
  type WorkoutLogDoc,
  type ZeroHelp,
  type FoodMealLite,
  type FinishedLite,
} from '@caltracker/shared';
import { parseTempGoals } from './week-plan-logic';
import { foodCachePrefix, progressCachePrefix } from './device-cache-keys';

/** Recent sessions kept per exercise (the Strength screen lists a few). */
export const SESSIONS_KEPT = 8;

export type HubExercise = {
  exerciseId: string;
  name: string;
  /** Its first primary muscle ("quadriceps"), or null when unknown. */
  muscle: string | null;
  points: StrengthPoint[];
  sessions: StrengthSession[];
};

export type HubData = {
  version: 1;
  exercises: HubExercise[];
  /** When assisted exercises were done with 0 help ("Least help yet"). Missing in copies saved before it: then no claim. */
  zeroHelp?: ZeroHelp;
  /**
   * Each finished workout's day (phone's time zone), oldest first, whether it followed a plan, and (missing in copies
   * saved before them) when it finished, its log and whether the server has awarded it yet (shared progressFacts).
   */
  finished: FinishedLite[];
  /** Planned workouts around the last 8 weeks and this month, with their logs. */
  workouts: HomeWorkout[];
  assignments: ProgramAssignmentLite[];
  /** Stored personal bests (heaviest and estimated max) with exercise names. */
  records: NamedRecord[];
  /** The PRs each stored award lists. */
  prEvents: PrEvent[];
};

export const hubCacheKey = (userId: string, workspaceId: string) => `${progressCachePrefix(userId)}${workspaceId}`;
export const lastExerciseKey = (userId: string) => `${progressCachePrefix(userId)}lastExercise`;
/** Under the food prefix, so Sign out forgets it with the food log. */
export const foodRangeCacheKey = (userId: string, workspaceId: string) => `${foodCachePrefix(userId)}progress.${workspaceId}`;

export function buildHub(input: {
  logs: readonly WorkoutLogDoc[];
  muscles: Record<string, string | null>;
  workouts: HomeWorkout[];
  /** Finished logs done instead of a planned workout (Swap today's workout): they count as that workout done. */
  swapLogs?: readonly DoneSwapLog[];
  assignments: ProgramAssignmentLite[];
  records: NamedRecord[];
  /** Each award's stored result (jsonb), by its log. */
  awardPrs: { logId: string; prs: unknown }[];
  userId: string;
  timeZone: string;
}): HubData {
  const { logs, timeZone } = input;
  const series = strengthSeriesAll(logs, timeZone);
  const exercises = strengthExercises(logs).map((e) => ({
    ...e,
    muscle: input.muscles[e.exerciseId] ?? null,
    points: series.get(e.exerciseId) ?? [],
    sessions: exerciseSessions(logs, e.exerciseId, timeZone, SESSIONS_KEPT),
  }));
  const awarded = new Set(input.awardPrs.map((a) => a.logId));
  const swapLogs = input.swapLogs ?? [];
  // A swap the client did counts as its planned workout done (shared isDealtWith), never also as a day they added.
  const onPlan = swapLogIdsOnPlan(input.workouts, swapLogs);
  const finished = logs
    .filter((l) => l.status === 'completed' && l.finishedAt)
    .map((l): FinishedLite => ({
      day: localDay(l.finishedAt!, timeZone),
      // Planned only when logged against a planned workout (which then shows done). An unplanned log that links to a
      // plan's exercises (a coach's workout started from "From your coach", or a log whose plan was deleted) marks no
      // planned day done, so it counts as a day the client added: either way they trained that day.
      planned: l.workoutId !== null || onPlan.has(l.id),
      at: l.finishedAt!,
      logId: l.id,
      awarded: awarded.has(l.id),
    }))
    .sort((a, b) => a.at!.localeCompare(b.at!));
  return {
    version: 1,
    exercises,
    zeroHelp: zeroHelpAll(logs),
    finished,
    workouts: withDoneSwaps(input.workouts, swapLogs),
    assignments: input.assignments,
    records: input.records,
    prEvents: input.awardPrs.flatMap((a) => awardPrEvents(input.userId, { prs: a.prs })),
  };
}

/** Days the client finished workouts they added themselves (not from a plan). */
export const addedDays = (h: HubData): IsoDate[] => h.finished.filter((f) => !f.planned).map((f) => f.day);

/** Every finished workout's day. */
export const trainedDays = (h: HubData): IsoDate[] => h.finished.map((f) => f.day);

/** "logId|exerciseId" for each PR, to tag recent sessions. */
export const prKeys = (h: HubData): Set<string> => new Set(h.prEvents.map((e) => `${e.logId}|${e.exerciseId}`));

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The saved hub, or null when missing, unreadable or written by another version. */
export function parseHubCache(raw: string | null): HubData | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!isObj(v) || v.version !== 1) return null;
    const arrays = ['exercises', 'finished', 'workouts', 'assignments', 'records', 'prEvents'] as const;
    if (!arrays.every((k) => Array.isArray(v[k]))) return null;
    const exOk = (v.exercises as unknown[]).every(
      (e) => isObj(e) && typeof e.exerciseId === 'string' && typeof e.name === 'string' && Array.isArray(e.points) && Array.isArray(e.sessions),
    );
    const wOk = (v.workouts as unknown[]).every((w) => isObj(w) && typeof w.id === 'string' && typeof w.scheduledOn === 'string' && Array.isArray(w.logs));
    return exOk && wOk ? (v as unknown as HubData) : null;
  } catch {
    return null;
  }
}

/** `temps`: temporary calorie weeks in the range; absent in a copy saved before them. */
export type FoodRange = {
  meals: FoodMealLite[];
  targets: MacroTargets | null;
  temps?: TempGoal[];
  /** The temporary weeks could not be read: `temps` is the phone's copy and may be old. */
  tempsFailed?: true;
};

/** Fresh meals over an old copy of the temporary weeks still get the offline mark. */
export const foodRangeStatus = <S extends string>(status: S, data: FoodRange | null): S | 'offline' => (data?.tempsFailed ? 'offline' : status);

export function parseFoodRangeCache(raw: string | null): FoodRange | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as unknown;
    if (!isObj(v) || !Array.isArray(v.meals) || !(v.targets === null || isObj(v.targets))) return null;
    const ok = (v.meals as unknown[]).every((m) => isObj(m) && typeof m.eatenOn === 'string' && isObj(m.macros));
    return ok ? ({ ...v, ...(v.temps === undefined ? {} : { temps: parseTempGoals(v.temps) }) } as unknown as FoodRange) : null;
  } catch {
    return null;
  }
}

/** How often Progress asks the server again while the latest workout is still being awarded: quickly at first, then once a minute. */
export const UPDATING_RETRY_MS = [3000, 5000, 10_000, 20_000, 30_000, 60_000] as const;

export const updatingRetryDelay = (attempt: number): number => UPDATING_RETRY_MS[Math.min(attempt, UPDATING_RETRY_MS.length - 1)];

/**
 * After a workout's upload finished: whether the numbers on the phone count it yet. 'loading' until every load
 * (training data, sticker book) holds a server copy from a load that started after the upload (`need`: the refresh key
 * the upload asked for); 'failed' when such a load couldn't reach the server; 'none' once they all have it, and when
 * no upload finished (`need` null). An answer from a load that started before the upload does not count, even a good one.
 */
export type AfterUpload = 'none' | 'loading' | 'failed';
export function afterUpload(need: number | null, loads: readonly { status: 'loading' | 'ready' | 'offline'; answeredFor: number | null; freshFor: number | null }[]): AfterUpload {
  if (need === null) return 'none';
  const behind = loads.filter((l) => l.freshFor === null || l.freshFor < need);
  if (behind.length === 0) return 'none';
  return behind.some((l) => l.status === 'offline' && l.answeredFor !== null && l.answeredFor >= need) ? 'failed' : 'loading';
}
