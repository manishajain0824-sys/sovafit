import { libraryKind, toPerSide } from '../exercises/tracking';
import type { TrackingType } from '../exercises/tracking';
import { MAX_SUBSTITUTES, SET_TYPES, WorkoutSetDoc, WorkoutSubstituteDoc, substituteSetProblems } from './schema';
import type { BlockKind, SetType, WorkoutDoc } from './schema';
import { sectionsFromBlocks } from './sections';
import { fitSetTargets } from './targets';
import { effectiveTrackingType } from './measurements';
import { validTempo } from './tempo';

/**
 * PostgREST nested select for one workout with its blocks, exercises (and their names) and sets.
 * Embed order is not guaranteed, so workoutRowToDoc sorts every level by `position`. Each exercise's library
 * equipment is loaded everywhere (phone too), so starting a log derives Weight per side from it the same way on
 * every screen, never from a stale saved flag (B5).
 */
export const WORKOUT_TREE_SELECT =
  'id, name, notes, client_id, scheduled_on, ' +
  'workout_blocks(id, position, kind, section_id, section_name, amrap_seconds, amrap_name, ' +
  'workout_exercises(id, position, exercise_id, note, tracking_type, each_side, weight_per_side, tempo, exercises(name, tracking_type, tracking_type_v2, per_side, equipment), ' +
  'workout_substitutes(id, position, exercise_id, note, sets, exercises(name, tracking_type, tracking_type_v2, per_side, equipment)), ' +
  'workout_sets(id, position, set_type, target_reps_min, target_reps_max, target_weight_kg, target_duration_s, ' +
  'target_distance_m, target_incline_pct, target_level, to_failure, rest_seconds, note)))';

/**
 * The coach builder's select: the tree plus each set's auto-fill mark and each exercise's Client picks. Only the coach
 * site reads these, so the client app's select stays as it is.
 */
export const WORKOUT_BUILDER_SELECT = WORKOUT_TREE_SELECT.replace('weight_per_side, tempo, exercises(', 'weight_per_side, tempo, client_picks, exercises(').replace('to_failure, rest_seconds, note)))', 'to_failure, rest_seconds, note, auto_filled)))');

/** Postgres `numeric` can arrive as a string (for example '61.235'), depending on the client. */
type Numeric = number | string | null;

export type WorkoutTreeSetRow = {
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
  rest_seconds: number;
  note: string | null;
  /** Only in WORKOUT_BUILDER_SELECT. */
  auto_filled?: boolean;
};

/** `sets` is the jsonb column: an array of WorkoutSetDoc (camelCase), as save_workout stored it. */
export type WorkoutTreeSubstituteRow = {
  id: string;
  position: number;
  exercise_id: string;
  note: string | null;
  sets: unknown;
  exercises: { name: string; tracking_type: TrackingType; tracking_type_v2?: string | null; per_side?: string | null; equipment?: string | null } | null;
};

export type WorkoutTreeRow = {
  id: string;
  name: string;
  notes: string | null;
  client_id: string | null;
  scheduled_on: string | null;
  workout_blocks: Array<{
    id: string;
    position: number;
    kind: BlockKind;
    section_id: string | null;
    section_name: string | null;
    /** The AMRAP's time (null: a normal block). Missing on rows selected before AMRAP. */
    amrap_seconds?: number | null;
    amrap_name?: string | null;
    workout_exercises: Array<{
      id: string;
      position: number;
      exercise_id: string;
      note: string | null;
      /** The coach's measurements for this workout (null: the library kind). Missing on rows selected before them. */
      tracking_type?: TrackingType | null;
      each_side?: boolean;
      weight_per_side?: boolean;
      tempo?: string | null;
      /** Only in WORKOUT_BUILDER_SELECT. */
      client_picks?: boolean;
      exercises: {
        name: string;
        tracking_type: TrackingType;
        tracking_type_v2?: string | null;
        per_side?: string | null;
        equipment?: string | null;
      } | null;
      workout_sets: WorkoutTreeSetRow[];
      /** Missing on rows selected before substitutes existed. */
      workout_substitutes?: WorkoutTreeSubstituteRow[];
    }>;
  }>;
};

const byPosition = <T extends { position: number }>(xs: readonly T[]): T[] =>
  [...xs].sort((a, b) => a.position - b.position);

const num = (v: Numeric): number | null => (v === null ? null : Number(v));

/**
 * The tracking type is the workout exercise's own (the coach's measurements) or else read live from the exercise,
 * but the sets were written for whatever type it had then.
 * Drop targets the current type doesn't use, so the doc stays valid and the coach can still open and save the
 * workout after changing an exercise's type. A type this build doesn't know reads as the fallback (toTrackingType).
 */
const fitSet = (trackingType: TrackingType, s: WorkoutSetDoc): WorkoutSetDoc => fitSetTargets(trackingType, s);

const numOrNull = (v: unknown): number | null => (typeof v === 'number' ? v : typeof v === 'string' && v !== '' ? Number(v) : null);

/** A substitute's sets from its jsonb column; anything malformed becomes a plain set so the doc still loads. */
function jsonSets(value: unknown): WorkoutSetDoc[] {
  if (!Array.isArray(value)) return [];
  return value.map((raw: unknown) => {
    const v = (raw ?? {}) as Record<string, unknown>;
    const setType = SET_TYPES.includes(v.setType as SetType) ? (v.setType as SetType) : 'normal';
    return {
      id: typeof v.id === 'string' ? v.id : '',
      setType,
      targetRepsMin: numOrNull(v.targetRepsMin),
      targetRepsMax: numOrNull(v.targetRepsMax),
      targetWeightKg: numOrNull(v.targetWeightKg),
      targetDurationS: numOrNull(v.targetDurationS),
      targetDistanceM: numOrNull(v.targetDistanceM),
      ...(v.targetInclinePct !== undefined ? { targetInclinePct: numOrNull(v.targetInclinePct) } : {}),
      ...(v.targetLevel !== undefined ? { targetLevel: numOrNull(v.targetLevel) } : {}),
      toFailure: v.toFailure === true,
      restSeconds: numOrNull(v.restSeconds) ?? 0,
      note: typeof v.note === 'string' ? v.note : null,
    };
  });
}

/**
 * A workout's substitutes, skipping any row that would make the doc invalid (a bad set is left out; a substitute
 * with no usable sets, a repeat, the planned exercise itself or a 4th one is left out), so one bad row never stops
 * the coach opening the workout or the phone starting a log from it.
 */
function readSubstitutes(plannedExerciseId: string, rows: readonly WorkoutTreeSubstituteRow[]): WorkoutSubstituteDoc[] {
  const used = new Set([plannedExerciseId]);
  const out: WorkoutSubstituteDoc[] = [];
  for (const sub of byPosition(rows)) {
    const trackingType = libraryKind(sub.exercises?.tracking_type ?? 'weight_reps', sub.exercises?.tracking_type_v2);
    const sets = jsonSets(sub.sets)
      .map((s) => fitSet(trackingType, s))
      .filter((s) => WorkoutSetDoc.safeParse(s).success);
    const lib = sub.exercises;
    const candidate = {
      id: sub.id,
      exerciseId: sub.exercise_id,
      exerciseName: lib?.name ?? '',
      trackingType,
      note: sub.note,
      ...(lib && lib.equipment !== undefined ? { equipment: lib.equipment } : {}),
      ...(lib && lib.per_side !== undefined ? { perSide: toPerSide(lib.per_side) } : {}),
      sets,
    };
    const parsed = WorkoutSubstituteDoc.safeParse(candidate);
    if (!parsed.success || used.has(sub.exercise_id) || substituteSetProblems(parsed.data).length > 0) continue;
    used.add(sub.exercise_id);
    out.push(parsed.data);
    if (out.length === MAX_SUBSTITUTES) break;
  }
  return out;
}

export function workoutRowToDoc(row: WorkoutTreeRow): WorkoutDoc {
  const blocks = byPosition(row.workout_blocks);
  return {
    id: row.id,
    name: row.name,
    notes: row.notes,
    sections: sectionsFromBlocks(blocks),
    blocks: blocks.map((b) => ({
      id: b.id,
      sectionId: b.section_id,
      kind: b.kind,
      // A normal block leaves `amrap` out (not null), so the coach's "did my save land" check sees no difference.
      ...(typeof b.amrap_seconds === 'number' ? { amrap: { seconds: b.amrap_seconds, name: b.amrap_name ?? null } } : {}),
      exercises: byPosition(b.workout_exercises).map((e) => {
        const trackingType = effectiveTrackingType(
          e.tracking_type,
          e.exercises ? libraryKind(e.exercises.tracking_type, e.exercises.tracking_type_v2) : undefined,
        );
        return {
          id: e.id,
          exerciseId: e.exercise_id,
          exerciseName: e.exercises?.name ?? '',
          trackingType,
          note: e.note,
          eachSide: e.each_side === true,
          weightPerSide: e.weight_per_side === true,
          tempo: validTempo(e.tempo),
          ...(e.client_picks === true ? { clientPicks: true } : {}),
          ...(e.exercises && e.exercises.equipment !== undefined ? { equipment: e.exercises.equipment } : {}),
          ...(e.exercises && e.exercises.per_side !== undefined ? { perSide: toPerSide(e.exercises.per_side) } : {}),
          sets: byPosition(e.workout_sets).map((s) =>
            fitSet(trackingType, {
              id: s.id,
              setType: s.set_type,
              targetRepsMin: s.target_reps_min,
              targetRepsMax: s.target_reps_max,
              targetWeightKg: num(s.target_weight_kg),
              targetDurationS: s.target_duration_s,
              targetDistanceM: num(s.target_distance_m),
              ...(s.target_incline_pct !== undefined ? { targetInclinePct: num(s.target_incline_pct) } : {}),
              ...(s.target_level !== undefined ? { targetLevel: s.target_level } : {}),
              toFailure: s.to_failure,
              restSeconds: s.rest_seconds,
              note: s.note,
              ...(s.auto_filled === true ? { autoFilled: true } : {}),
            }),
          ),
          substitutes: b.kind === 'choice' ? [] : readSubstitutes(e.exercise_id, e.workout_substitutes ?? []),
        };
      }),
    })),
  };
}
