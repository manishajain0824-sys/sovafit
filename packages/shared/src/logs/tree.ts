import { libraryKind, toPerSide } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import type { BlockKind, SetType } from '../workouts/schema';
import { sectionsFromBlocks } from '../workouts/sections';
import { effectiveTrackingType } from '../workouts/measurements';
import { validTempo } from '../workouts/tempo';
import { AmrapLog, amrapLogRepsOver, amrapStateProblems, parseLogSubstituteOptionLenient, parseLogSwapSnapshotLenient } from './schema';
import { AMRAP_MAX_EXERCISES } from '../workouts/schema';
import type { LogSubstituteOption, LogSwapSnapshot } from './schema';
import type { LogStatus, WorkoutLogDoc } from './schema';

/**
 * PostgREST nested select for one workout log with its blocks, exercises (and their names) and sets.
 * log_exercises links to exercises twice (exercise_id and swapped_from_exercise_id), so the embed names
 * the foreign key to follow. Embed order is not guaranteed, so logRowToDoc sorts every level by `position`.
 */
export const LOG_TREE_SELECT =
  'id, workout_id, any_time_workout_id, name, status, started_at, finished_at, last_activity_at, auto_finished, revision, notes, ' +
  'log_blocks(id, position, kind, section_id, section_name, picked_exercise_id, amrap_seconds, amrap_name, amrap_rounds, amrap_state, ' +
  'log_exercises(id, position, exercise_id, planned_workout_exercise_id, swapped_from_exercise_id, note, ' +
  'tracking_type, each_side, weight_per_side, tempo, ' +
  'substitute_id, substitute_options, swapped_from, ' +
  'exercises!log_exercises_exercise_id_fkey(name, tracking_type, tracking_type_v2, per_side), ' +
  'log_sets(id, position, set_type, target_reps_min, target_reps_max, target_weight_kg, target_duration_s, ' +
  'target_distance_m, target_incline_pct, target_level, to_failure, rest_seconds, actual_reps, actual_weight_kg, ' +
  'actual_duration_s, actual_distance_m, actual_incline_pct, actual_level, completed_at)))';

/** Postgres `numeric` can arrive as a string (for example '61.235'), depending on the client. */
type Numeric = number | string | null;

export type LogTreeSetRow = {
  id: string;
  position: number;
  set_type: SetType;
  target_reps_min: number | null;
  target_reps_max: number | null;
  target_weight_kg: Numeric;
  target_duration_s: number | null;
  target_distance_m: Numeric;
  /** Missing on rows selected before cardio. */
  target_incline_pct?: Numeric;
  target_level?: number | null;
  to_failure: boolean;
  rest_seconds: number | null;
  actual_reps: number | null;
  actual_weight_kg: Numeric;
  actual_duration_s: number | null;
  actual_distance_m: Numeric;
  /** Missing on rows selected before cardio. */
  actual_incline_pct?: Numeric;
  actual_level?: number | null;
  completed_at: string | null;
};

export type LogTreeRow = {
  id: string;
  workout_id: string | null;
  /** The shared "Any time" workout this session came from. Missing on rows selected before it existed. */
  any_time_workout_id?: string | null;
  name: string;
  status: LogStatus;
  started_at: string;
  finished_at: string | null;
  last_activity_at: string;
  auto_finished: boolean;
  revision: number;
  notes: string | null;
  log_blocks: Array<{
    id: string;
    position: number;
    kind: BlockKind;
    section_id: string | null;
    section_name: string | null;
    picked_exercise_id: string | null;
    /** The AMRAP's time (null: a normal block). The four AMRAP columns are missing on rows selected before AMRAP. */
    amrap_seconds?: number | null;
    amrap_name?: string | null;
    amrap_rounds?: number | null;
    /** The jsonb column: the phone's AmrapState, as save_workout_log stored it. */
    amrap_state?: unknown;
    log_exercises: Array<{
      id: string;
      position: number;
      exercise_id: string;
      planned_workout_exercise_id: string | null;
      swapped_from_exercise_id: string | null;
      note: string | null;
      /** Missing on rows selected before substitutes existed. */
      substitute_id?: string | null;
      /** The jsonb column: LogSubstituteOption[] in the doc's camelCase, as save_workout_log stored it. */
      substitute_options?: unknown;
      /** The jsonb column: LogSwapSnapshot in camelCase, for Undo of a swap. Missing on older selects. */
      swapped_from?: unknown;
      /** What the plan measured when it differs from the library kind (null: the library kind). Missing on older selects. */
      tracking_type?: TrackingType | null;
      each_side?: boolean;
      weight_per_side?: boolean;
      tempo?: string | null;
      exercises: { name: string; tracking_type: TrackingType; tracking_type_v2?: string | null; per_side?: string | null } | null;
      log_sets: LogTreeSetRow[];
    }>;
  }>;
};

const byPosition = <T extends { position: number }>(xs: readonly T[]): T[] =>
  [...xs].sort((a, b) => a.position - b.position);

const num = (v: Numeric): number | null => (v === null ? null : Number(v));

/**
 * The options as stored, keeping only well-formed ones (the first of any repeat), so one bad option can't break
 * the coach's page or make the phone drop the log. A substituteId that is no longer among them reads as null.
 */
function readSubstituteOptions(
  substituteId: string | null,
  raw: unknown,
): { substituteId: string | null; substituteOptions: LogSubstituteOption[] } {
  const options: LogSubstituteOption[] = [];
  for (const o of Array.isArray(raw) ? raw : []) {
    const parsed = parseLogSubstituteOptionLenient(o);
    if (parsed.success && !options.some((x) => x.substituteId === parsed.data.substituteId) && options.length < 4) {
      options.push(parsed.data);
    }
  }
  return {
    substituteId: substituteId !== null && options.some((o) => o.substituteId === substituteId) ? substituteId : null,
    substituteOptions: options,
  };
}

/**
 * The swap snapshot when there is a readable one; otherwise no key at all, so a doc saved back leaves the server's
 * copy as it is.
 */
function readSwappedFrom(raw: unknown): { swappedFrom?: LogSwapSnapshot } {
  const snap = raw === null || raw === undefined ? null : parseLogSwapSnapshotLenient(raw);
  return snap ? { swappedFrom: snap } : {};
}

/**
 * `value` as an AMRAP this build can read on a block of `kind` whose exercises have these set counts, or null: a bad
 * clock, or rules the block breaks (a pick-one group, over 8 exercises, not exactly one set each, plan reps per round
 * over 100: `repsOver`, from amrapLogRepsOver). The same rules as the lenient read of a stored log (withReadableAmrap).
 */
export function readableAmrapLog(value: unknown, kind: unknown, setCounts: readonly number[], repsOver = false): AmrapLog | null {
  if (value === undefined || value === null || repsOver) return null;
  const parsed = AmrapLog.safeParse(value);
  const fits =
    parsed.success &&
    kind !== 'choice' &&
    setCounts.length <= AMRAP_MAX_EXERCISES &&
    setCounts.every((n) => n === 1) &&
    amrapStateProblems(parsed.data, setCounts.length).length === 0;
  return fits ? parsed.data : null;
}

/**
 * The block's AMRAP when it has one this build can read; otherwise no key at all (a normal block, a row selected
 * before AMRAP, or an AMRAP it can't read), so the doc equals what was saved and a save of it keeps the server's copy.
 */
function readAmrap(b: LogTreeRow['log_blocks'][number]): { amrap?: AmrapLog } {
  if (typeof b.amrap_seconds !== 'number') return {};
  const value = { seconds: b.amrap_seconds, name: b.amrap_name ?? null, rounds: b.amrap_rounds ?? null, state: b.amrap_state ?? null };
  // Plan reps per round over 100 (the log check refuses them): read with the same rule, on the first set by position.
  const repsOver = b.log_exercises.some((e) =>
    amrapLogRepsOver(byPosition(e.log_sets).slice(0, 1).map((s) => ({ target: { repsMin: s.target_reps_min, repsMax: s.target_reps_max } }))),
  );
  const amrap = readableAmrapLog(value, b.kind, b.log_exercises.map((e) => e.log_sets.length), repsOver);
  return amrap ? { amrap } : {};
}

/**
 * Unlike workoutRowToDoc, nothing is dropped when the exercise's tracking type has changed since: a log is
 * a record of what was done, and the log schema does not tie targets or actuals to the tracking type.
 */
export function logRowToDoc(row: LogTreeRow): WorkoutLogDoc {
  const blocks = byPosition(row.log_blocks);
  return {
    id: row.id,
    workoutId: row.workout_id,
    ...(row.any_time_workout_id ? { anyTimeWorkoutId: row.any_time_workout_id } : {}),
    name: row.name,
    status: row.status,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    lastActivityAt: row.last_activity_at,
    autoFinished: row.auto_finished,
    revision: row.revision,
    notes: row.notes,
    sections: sectionsFromBlocks(blocks),
    blocks: blocks.map((b) => ({
      id: b.id,
      sectionId: b.section_id,
      pickedExerciseId: b.picked_exercise_id,
      kind: b.kind,
      ...readAmrap(b),
      exercises: byPosition(b.log_exercises).map((e) => ({
        id: e.id,
        exerciseId: e.exercise_id,
        exerciseName: e.exercises?.name ?? '',
        trackingType: effectiveTrackingType(
          e.tracking_type,
          e.exercises ? libraryKind(e.exercises.tracking_type, e.exercises.tracking_type_v2) : undefined,
        ),
        plannedWorkoutExerciseId: e.planned_workout_exercise_id,
        swappedFromExerciseId: e.swapped_from_exercise_id,
        note: e.note,
        eachSide: e.each_side === true,
        weightPerSide: e.weight_per_side === true,
        tempo: validTempo(e.tempo),
        ...(e.exercises && e.exercises.per_side !== undefined ? { perSide: toPerSide(e.exercises.per_side) } : {}),
        ...readSubstituteOptions(e.substitute_id ?? null, e.substitute_options),
        ...readSwappedFrom(e.swapped_from),
        sets: byPosition(e.log_sets).map((s) => ({
          id: s.id,
          setType: s.set_type,
          target: {
            repsMin: s.target_reps_min,
            repsMax: s.target_reps_max,
            weightKg: num(s.target_weight_kg),
            durationS: s.target_duration_s,
            distanceM: num(s.target_distance_m),
            ...(s.target_incline_pct !== undefined ? { inclinePct: num(s.target_incline_pct) } : {}),
            ...(s.target_level !== undefined ? { level: s.target_level } : {}),
            toFailure: s.to_failure,
            restSeconds: s.rest_seconds,
          },
          actualReps: s.actual_reps,
          actualWeightKg: num(s.actual_weight_kg),
          actualDurationS: s.actual_duration_s,
          actualDistanceM: num(s.actual_distance_m),
          ...(s.actual_incline_pct !== undefined ? { actualInclinePct: num(s.actual_incline_pct) } : {}),
          ...(s.actual_level !== undefined ? { actualLevel: s.actual_level } : {}),
          completedAt: s.completed_at,
        })),
      })),
    })),
  };
}
