// The "Changed" tag (past-workout picker mock-up, 2026-11-30): a client's finished log of a planned workout that
// swapped, added or removed exercises compared with the plan, as the phone's "Repeat what you did" says it. The
// comparison itself is shared (planChanges); this reads the log's embedded rows into its shape.
import { isChanged, planChanges, planChangesLine, type PlanShape } from '@caltracker/shared';

/** The log columns the comparison needs, embedded as `log_blocks(position, log_exercises(...))`. */
export type PlanChangeLogRow = {
  log_blocks: Array<{
    position: number;
    log_exercises: Array<{
      position: number;
      exercise_id: string;
      planned_workout_exercise_id: string | null;
      exercises: { name: string } | null;
      log_sets: Array<{ completed_at: string | null }>;
    }>;
  }>;
};

const byPosition = (a: { position: number }, b: { position: number }) => a.position - b.position;

/**
 * How many exercises the log did: those with a done set, added and swapped ones included (the Last workout card's
 * "N exercises"; coach report 2026-12-08: it counted the plan's 3 when the client logged many more).
 */
export function loggedExerciseCount(log: PlanChangeLogRow | { log_blocks: ReadonlyArray<{ log_exercises: ReadonlyArray<{ log_sets: ReadonlyArray<{ completed_at: string | null }> }> }> }): number {
  return log.log_blocks.reduce((n, b) => n + b.log_exercises.filter((e) => e.log_sets.some((s) => s.completed_at !== null)).length, 0);
}

/** The one-line summary of how the log differed from `plan` ("Push-up instead of Bench Press · +1 exercise"), or null. */
export function changesFromPlan(plan: Pick<PlanShape, 'blocks'>, log: PlanChangeLogRow): string | null {
  const blocks = [...log.log_blocks].sort(byPosition).map((b) => ({
    exercises: [...b.log_exercises].sort(byPosition).map((e) => ({
      exerciseId: e.exercise_id,
      exerciseName: e.exercises?.name ?? 'Exercise',
      plannedWorkoutExerciseId: e.planned_workout_exercise_id,
      sets: e.log_sets.map((s) => ({ completedAt: s.completed_at })),
    })),
  }));
  const c = planChanges(plan, { blocks });
  return isChanged(c) ? planChangesLine(c) : null;
}
