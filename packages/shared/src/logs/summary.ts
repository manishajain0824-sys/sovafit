import { amrapAlarmAt, amrapLabel, amrapSetDone, isAmrap } from './amrap';
import { blockRoundCount, liveExercises, needsPick } from './flow';
import { MAX_LOG_BLOCKS, type LogExerciseDoc, type LogSetDoc, type WorkoutLogDoc } from './schema';
import { setLiftedKg } from './volume';

export const AUTO_FINISH_IDLE_MS = 3 * 60 * 60 * 1000;
export const REMINDER_DELAY_MS = 20 * 60 * 1000;
export const REOPEN_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * The "Still training?" wait from `now`: REMINDER_DELAY_MS, after the end of a running AMRAP (it waits until the AMRAP
 * ends; while paused it counts from the pause, section 5).
 */
export function amrapReminderDelayMs(log: WorkoutLogDoc, now: number): number {
  const end = amrapAlarmAt(log, now);
  return REMINDER_DELAY_MS + (end === null ? 0 : Math.max(0, end - now));
}

/** Sets of the exercises being done: a pick-one group's unpicked options never count (see liveExercises). */
function allSets(log: WorkoutLogDoc): { set: LogSetDoc; exercise: LogExerciseDoc }[] {
  return log.blocks.flatMap((b) => liveExercises(b).flatMap(({ exercise }) => exercise.sets.map((set) => ({ set, exercise }))));
}

/** The weight lifted over completed sets by the one rule in volume.ts (warm-ups and drops counted), to 1 decimal. */
export function logVolumeKg(log: WorkoutLogDoc): number {
  let total = 0;
  for (const { set, exercise } of allSets(log)) if (set.completedAt !== null) total += setLiftedKg(exercise, set);
  return Math.round(total * 10) / 10;
}

/** Ticked sets, plus 1 for an AMRAP with something counted: "was anything done", not a count to show (set-count.ts). */
export function completedSetCount(log: WorkoutLogDoc): number {
  let n = 0;
  for (const b of log.blocks) {
    if (isAmrap(b)) n += amrapSetDone(b) ? 1 : 0;
    else for (const { exercise } of liveExercises(b)) n += exercise.sets.filter((s) => s.completedAt !== null).length;
  }
  return n;
}

/**
 * Counting rule (workouts/set-count.ts): every tickable row counts. Sets still to do: not-done sets of the exercises
 * being done, plus for each pick-one group not yet picked from its smallest option's sets (the least it will be).
 */
export function openSetCount(log: WorkoutLogDoc): number {
  let n = 0;
  for (const b of log.blocks) {
    if (isAmrap(b)) {
      n += amrapSetDone(b) ? 0 : 1;
    } else if (needsPick(b)) {
      n += b.exercises.length > 0 ? Math.min(...b.exercises.map((e) => e.sets.length)) : 0;
    } else {
      for (const { exercise } of liveExercises(b)) n += exercise.sets.filter((s) => s.completedAt === null).length;
    }
  }
  return n;
}

/** Whole seconds: finishedAt - startedAt, or lastActivityAt - startedAt while still in progress. */
export function logDurationS(log: Pick<WorkoutLogDoc, 'startedAt' | 'finishedAt' | 'lastActivityAt'>): number {
  const end = log.finishedAt ?? log.lastActivityAt;
  return Math.max(0, Math.floor((Date.parse(end) - Date.parse(log.startedAt)) / 1000));
}

export function shouldAutoFinish(log: WorkoutLogDoc, nowMs: number): boolean {
  return log.status === 'in_progress' && nowMs - Date.parse(log.lastActivityAt) >= AUTO_FINISH_IDLE_MS;
}

/** The latest completedAt, or startedAt when no set is done. */
export function autoFinishTime(log: WorkoutLogDoc): string {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const { set } of allSets(log)) {
    if (set.completedAt === null) continue;
    const ms = Date.parse(set.completedAt);
    if (ms > bestMs) {
      bestMs = ms;
      best = set.completedAt;
    }
  }
  return best ?? log.startedAt;
}

/**
 * Finishes a forgotten workout (shouldAutoFinish) the way the server's hourly job does: completed at its last
 * ticked set, or discarded when nothing was ticked (kept, and reopenable for 24 h when numbers were typed: canReopen). Both are marked autoFinished, like the job's result, so the
 * server keeps accepting the phone's data for them.
 */
export function autoFinish(log: WorkoutLogDoc): WorkoutLogDoc {
  if (completedSetCount(log) === 0) {
    return { ...log, status: 'discarded', autoFinished: true, revision: log.revision + 1 };
  }
  return {
    ...log,
    status: 'completed',
    autoFinished: true,
    finishedAt: autoFinishTime(log),
    revision: log.revision + 1,
  };
}

/** Numbers typed into any set being done (ticked or not), or a note: what the client would lose if it were thrown away. */
export function hasTypedData(log: WorkoutLogDoc): boolean {
  if ((log.notes ?? '').trim() !== '') return true;
  return allSets(log).some(
    ({ set }) =>
      set.actualReps !== null ||
      set.actualWeightKg !== null ||
      set.actualDurationS !== null ||
      set.actualDistanceM !== null ||
      set.actualInclinePct != null ||
      set.actualLevel != null,
  );
}

/**
 * Reopen ("Add missed sets") within 24 h: a workout finished automatically, or (audit R1, 19 Dec 2026) one the idle
 * rule set aside as discarded because nothing was ticked although numbers or a note were typed. The discard keeps
 * every row on the phone and the server; this keeps it reachable, counted from the discard (last activity + 3 h).
 */
export function canReopen(log: WorkoutLogDoc, nowMs: number): boolean {
  if (!log.autoFinished) return false;
  if (log.status === 'completed') {
    return log.finishedAt !== null && nowMs - Date.parse(log.finishedAt) < REOPEN_WINDOW_MS;
  }
  return (
    log.status === 'discarded' &&
    hasTypedData(log) &&
    nowMs - (Date.parse(log.lastActivityAt) + AUTO_FINISH_IDLE_MS) < REOPEN_WINDOW_MS
  );
}

/**
 * True when the log followed a plan: any of its exercises came from a planned one. Decided from the log itself,
 * not workoutId, so a log keeps being "planned" after the coach deletes the plan (workoutId becomes null).
 */
export function isPlannedLog(log: Pick<WorkoutLogDoc, 'blocks'>): boolean {
  return log.blocks.some((b) => b.exercises.some((e) => e.plannedWorkoutExerciseId !== null));
}

/** "Added": an exercise the client added to a planned log. In an unplanned log nothing counts as added. */
export function isAddedExercise(log: Pick<WorkoutLogDoc, 'blocks'>, ex: Pick<LogExerciseDoc, 'plannedWorkoutExerciseId'>): boolean {
  return ex.plannedWorkoutExerciseId === null && isPlannedLog(log);
}

/**
 * The log without the exercises added for this session that were never started (no set ticked): they were never in
 * the plan, so a finished workout doesn't call them skipped or count their sets. That is a whole added page, or one
 * exercise added into a superset (the superset keeps its other exercises; one left is a straight exercise). The same
 * log when there are none.
 */
export function withoutUntouchedAdded<L extends Pick<WorkoutLogDoc, 'blocks'>>(log: L): L {
  const untouched = (e: LogExerciseDoc) => isAddedExercise(log, e) && e.sets.every((s) => s.completedAt === null);
  if (!log.blocks.some((b) => b.exercises.some(untouched))) return log;
  const blocks = log.blocks.flatMap((b) => {
    const kept = b.exercises.filter((e) => !untouched(e));
    if (kept.length === b.exercises.length) return [b];
    if (kept.length === 0) return [];
    return [{ ...b, exercises: kept, kind: b.kind === 'superset' && kept.length === 1 ? ('straight' as const) : b.kind }];
  });
  return { ...log, blocks };
}

/**
 * The chip on an added exercise: "Added today" while the workout is going (the logger, the coach's Live view), "Added"
 * once it is over (summary, history). Null when the exercise is not an added one.
 */
export function addedLabel(
  log: Pick<WorkoutLogDoc, 'blocks' | 'status'>,
  ex: Pick<LogExerciseDoc, 'plannedWorkoutExerciseId'>,
): 'Added today' | 'Added' | null {
  if (!isAddedExercise(log, ex)) return null;
  return log.status === 'in_progress' ? 'Added today' : 'Added';
}

/**
 * The line under the "+ Exercise" picker's title, the same on the phone and the coach site: "For this session only,
 * after Bench Press. The plan doesn't change." A superset names its exercises ("Pull-up + Push-up"), a pick-one
 * group its pick (else its options). An unplanned workout has no plan to keep: just "After Bench Press.", and
 * nothing (null) when the exercise goes at the end.
 */
export function addExerciseLine(log: Pick<WorkoutLogDoc, 'blocks'>, afterBlockId: string | null): string | null {
  const planned = isPlannedLog(log);
  const block = afterBlockId ? log.blocks.find((b) => b.id === afterBlockId) : undefined;
  if (!block) return planned ? "For this session only. The plan doesn't change." : null;
  const live = liveExercises(block);
  const names = (live.length > 0 ? live.map(({ exercise }) => exercise) : block.exercises).map((e) => e.exerciseName);
  const where = names.join(block.kind === 'choice' && live.length === 0 ? ' / ' : ' + ');
  return planned ? `For this session only, after ${where}. The plan doesn't change.` : `After ${where}.`;
}

/**
 * The line under the picker's title for "Add to this superset": "For this session only: joins Pull-up + Push-up for
 * 3 rounds. The plan doesn't change." (without the plan sentence in an unplanned workout). Null for a block that isn't
 * a superset.
 */
export function addToSupersetLine(log: Pick<WorkoutLogDoc, 'blocks'>, blockId: string): string | null {
  const block = log.blocks.find((b) => b.id === blockId);
  if (block?.kind !== 'superset' || isAmrap(block)) return null;
  const rounds = Math.max(1, blockRoundCount(block));
  const joins = `joins ${block.exercises.map((e) => e.exerciseName).join(' + ')} for ${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;
  return isPlannedLog(log) ? `For this session only: ${joins}. The plan doesn't change.` : `${joins.charAt(0).toUpperCase()}${joins.slice(1)}.`;
}

/** Why + Exercise is unavailable once the session is full. */
export const ADD_EXERCISE_LIMIT = `A session holds at most ${MAX_LOG_BLOCKS} exercises.`;

/** False once the log has MAX_LOG_BLOCKS pages: addLogExercise would refuse, so + Exercise says why instead. */
export function canAddLogExercise(log: Pick<WorkoutLogDoc, 'blocks'>): boolean {
  return log.blocks.length < MAX_LOG_BLOCKS;
}

/** One line of the "N sets aren't ticked" warning: an exercise (or a pick-one group still to pick) with open sets. */
export type UntickedRow = {
  /** The log exercise's id, or the block's id for a pick-one group still to pick. */
  key: string;
  name: string;
  done: number;
  total: number;
  /** A pick-one group with no pick yet: "Mark all" can't tick it until an option is picked. */
  needsPick: boolean;
};

/**
 * What the coach's Finish warns about: the open sets (counted as openSetCount does), the ticked ones, and each
 * exercise that still has open sets, in page order. No rows means nothing is left to tick.
 */
export function untickedSets(log: WorkoutLogDoc): { open: number; done: number; rows: UntickedRow[] } {
  const rows: UntickedRow[] = [];
  for (const b of log.blocks) {
    if (isAmrap(b)) {
      // One row for the whole AMRAP (1 set); Mark all never ticks it: its rounds come from the clock or Edit reps.
      if (!amrapSetDone(b)) rows.push({ key: b.id, name: amrapLabel(b), done: 0, total: 1, needsPick: false });
      continue;
    }
    if (needsPick(b)) {
      const total = b.exercises.length > 0 ? Math.min(...b.exercises.map((e) => e.sets.length)) : 0;
      rows.push({ key: b.id, name: b.exercises.map((e) => e.exerciseName).join(' or '), done: 0, total, needsPick: true });
      continue;
    }
    for (const { exercise } of liveExercises(b)) {
      const done = exercise.sets.filter((s) => s.completedAt !== null).length;
      if (done < exercise.sets.length) {
        rows.push({ key: exercise.id, name: exercise.exerciseName, done, total: exercise.sets.length, needsPick: false });
      }
    }
  }
  return { open: openSetCount(log), done: completedSetCount(log), rows };
}
