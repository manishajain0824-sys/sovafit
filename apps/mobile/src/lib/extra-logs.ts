// Extra workouts: the client's logs that are not of a planned workout and replace none (workout_id and
// replaces_workout_id both null), e.g. a rest day's "+ Add a workout" or Workouts' "+ Log a workout not on the
// plan". They have no planned day, so they go on the day they finished in the phone's own time zone (the day they
// started while still in progress), as History, the streak and the coach's calendar count them. Pure, so it is unit
// tested; log-api.ts reads them, Today and Workouts show them.
import { localDateOf, logDurationS, type IsoDate, type WorkoutLogDoc } from '@caltracker/shared';

export type ExtraLog = {
  id: string;
  name: string;
  status: 'in_progress' | 'completed';
  startedAt: string;
  finishedAt: string | null;
  lastActivityAt: string;
  /** Who logs it (workout_logs.logged_by), for Today's live updates. Missing on the phone's own copies. */
  loggedBy?: string | null;
  /** The shared "Any time" workout it was started from (workout_logs.any_time_workout_id). Missing in older copies. */
  anyTimeWorkoutId?: string | null;
};

/** Its small label on Today and Workouts: a coach's shared "Any time" workout says so; the client's own extra is "Not on the plan". */
export function extraPlanLabel(extra: Pick<ExtraLog, 'anyTimeWorkoutId'>): 'Any time' | 'Not on the plan' {
  return extra.anyTimeWorkoutId ? 'Any time' : 'Not on the plan';
}

/** The day an extra workout belongs to: the day it finished (else started) in the given zone (default: the phone's). */
export function extraLogDay(l: Pick<ExtraLog, 'startedAt' | 'finishedAt'>, timeZone?: string): IsoDate {
  return localDateOf(l.finishedAt ?? l.startedAt, timeZone);
}

/** How long it took, for "Done ✓ · 42 min". */
export const extraDurationS = (l: ExtraLog): number => logDurationS(l);

/** A saved ExtraLog that can be trusted (the phone's copies are read leniently). */
export function isExtraLog(v: unknown): v is ExtraLog {
  const l = v as ExtraLog;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof l.id === 'string' &&
    typeof l.name === 'string' &&
    (l.status === 'in_progress' || l.status === 'completed') &&
    typeof l.startedAt === 'string' &&
    (l.finishedAt === null || typeof l.finishedAt === 'string') &&
    typeof l.lastActivityAt === 'string'
  );
}

/** The phone's copy of a log as an extra workout: null for a planned or swapped-in one, or a discarded one. */
function extraFromDoc(doc: WorkoutLogDoc): ExtraLog | null {
  if (doc.workoutId || doc.swap || (doc.status !== 'in_progress' && doc.status !== 'completed')) return null;
  return {
    id: doc.id,
    name: doc.name,
    status: doc.status,
    startedAt: doc.startedAt,
    finishedAt: doc.finishedAt,
    lastActivityAt: doc.lastActivityAt,
    ...(doc.anyTimeWorkoutId ? { anyTimeWorkoutId: doc.anyTimeWorkoutId } : {}),
  };
}

const NO_IDS: ReadonlySet<string> = new Set();

/** The phone's own logs: the one in the slot, earlier ones still uploading, the one just finished here. */
export type LocalLogs = {
  log: WorkoutLogDoc | null;
  pending?: readonly WorkoutLogDoc[];
  finishedLog?: WorkoutLogDoc | null;
};

/**
 * The extra workouts on the days from `from` to `to`, oldest first: the server's, with the phone's own copies over
 * them (so one just finished shows at once, without signal too, and one discarded here goes at once).
 */
export function extrasForDays(
  server: readonly ExtraLog[],
  local: LocalLogs,
  from: IsoDate,
  to: IsoDate,
  timeZone?: string,
  /**
   * Logs the server says belong to a planned day (fetchLogsForDays). A session started from the Any time list that the
   * server matched to its planned day after this phone started it (no signal then) is one of them: it shows on that
   * day, never also here as an extra.
   */
  planned: ReadonlySet<string> = NO_IDS,
): ExtraLog[] {
  const byId = new Map<string, ExtraLog>(server.map((l) => [l.id, l]));
  // Oldest copy first, so the slot's (newest) wins.
  for (const doc of [local.finishedLog ?? null, ...(local.pending ?? []), local.log]) {
    if (!doc) continue;
    const extra = extraFromDoc(doc);
    if (extra) byId.set(doc.id, { ...byId.get(doc.id), ...extra });
    // Discarded here: gone at once.
    else byId.delete(doc.id);
  }
  return [...byId.values()]
    .filter((l) => !planned.has(l.id))
    .filter((l) => {
      const day = extraLogDay(l, timeZone);
      return day >= from && day <= to;
    })
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
}
