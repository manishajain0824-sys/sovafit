import { withoutCopiedKg } from '../workouts/substitute-weight';
import type { WorkoutDoc, WorkoutSetDoc } from '../workouts/schema';
import { isOneImplement, weightIsEach } from '../workouts/weight-basis';
import type { LogSetDoc, LogSetTarget, WorkoutLogDoc } from './schema';

/**
 * Weight per side of a planned exercise: from its equipment and name when the equipment is loaded (B5), else as saved
 * but never for a one-implement move (a plan saved before B5 may say true for a goblet squat or a swing). The phone's
 * plan preview words "each" from it too, so it agrees with the log the plan starts.
 */
export const planWeightPerSide = (
  e: Pick<WorkoutDoc['blocks'][number]['exercises'][number], 'exerciseName' | 'weightPerSide'> &
    Partial<Pick<WorkoutDoc['blocks'][number]['exercises'][number], 'equipment'>>,
): boolean =>
  e.equipment !== undefined ? weightIsEach(e.equipment, e.exerciseName) : e.weightPerSide === true && !isOneImplement(e.exerciseName);

function planSnapshot(s: WorkoutSetDoc): { setType: WorkoutSetDoc['setType']; target: LogSetTarget } {
  const target: LogSetTarget = {
    repsMin: s.targetRepsMin,
    repsMax: s.targetRepsMax,
    weightKg: s.targetWeightKg,
    durationS: s.targetDurationS,
    distanceM: s.targetDistanceM,
    // Incline only where the plan has one (cardio_incline), so other logs keep their shape.
    ...(s.targetInclinePct !== undefined && s.targetInclinePct !== null ? { inclinePct: s.targetInclinePct } : {}),
    ...(s.targetLevel !== undefined && s.targetLevel !== null ? { level: s.targetLevel } : {}),
    toFailure: s.toFailure,
    restSeconds: s.restSeconds,
  };
  return { setType: s.setType, target };
}

function logSetFromPlan(s: WorkoutSetDoc, makeId: () => string): LogSetDoc {
  return { id: makeId(), ...planSnapshot(s), actualReps: null, actualWeightKg: null, actualDurationS: null, actualDistanceM: null, completedAt: null };
}

export function startLogFromWorkout(workout: WorkoutDoc, makeId: () => string, nowIso: string): WorkoutLogDoc {
  return {
    id: makeId(),
    workoutId: workout.id,
    name: workout.name,
    status: 'in_progress',
    startedAt: nowIso,
    finishedAt: null,
    lastActivityAt: nowIso,
    autoFinished: false,
    revision: 0,
    notes: null,
    sections: workout.sections.map((s) => ({ ...s })),
    blocks: workout.blocks.map((b) => ({
      id: makeId(),
      sectionId: b.sectionId,
      pickedExerciseId: null,
      kind: b.kind,
      // An AMRAP's time and name are snapshotted like every planned value; no score and no clock yet. A normal block gets no key.
      ...(b.amrap ? { amrap: { seconds: b.amrap.seconds, name: b.amrap.name, rounds: null, state: null } } : {}),
      exercises: b.exercises.map((e) => ({
        id: makeId(),
        exerciseId: e.exerciseId,
        exerciseName: e.exerciseName,
        trackingType: e.trackingType,
        plannedWorkoutExerciseId: e.id,
        swappedFromExerciseId: null,
        note: null,
        eachSide: e.eachSide === true,
        weightPerSide: planWeightPerSide(e),
        tempo: e.tempo ?? null,
        sets: e.sets.map((s) => logSetFromPlan(s, makeId)),
        substituteId: null,
        substituteOptions:
          e.substitutes.length === 0
            ? []
            : [
                {
                  substituteId: null,
                  exerciseId: e.exerciseId,
                  exerciseName: e.exerciseName,
                  trackingType: e.trackingType,
                  note: e.note,
                  eachSide: e.eachSide === true,
                  weightPerSide: planWeightPerSide(e),
                  ...(e.perSide !== undefined ? { perSide: e.perSide } : {}),
                  tempo: e.tempo ?? null,
                  sets: e.sets,
                },
                ...e.substitutes.map((sub) => ({
                  substituteId: sub.id,
                  exerciseId: sub.exerciseId,
                  exerciseName: sub.exerciseName,
                  trackingType: sub.trackingType,
                  note: sub.note,
                  eachSide: false,
                  // The same rule as a planned exercise (planWeightPerSide); with no equipment known: a total weight.
                  weightPerSide: planWeightPerSide({ exerciseName: sub.exerciseName, weightPerSide: false, ...(sub.equipment !== undefined ? { equipment: sub.equipment } : {}) }),
                  ...(sub.perSide !== undefined ? { perSide: sub.perSide } : {}),
                  tempo: null,
                  sets: withoutCopiedKg({ each: planWeightPerSide(e), sets: e.sets }, { each: planWeightPerSide({ exerciseName: sub.exerciseName, weightPerSide: false, ...(sub.equipment !== undefined ? { equipment: sub.equipment } : {}) }) }, sub.sets),
                })),
              ].map((o) => ({ ...o, sets: o.sets.map((s) => planSnapshot(s)) })),
      })),
    })),
  };
}

export function emptyLog(name: string, makeId: () => string, nowIso: string): WorkoutLogDoc {
  return {
    id: makeId(),
    workoutId: null,
    name,
    status: 'in_progress',
    startedAt: nowIso,
    finishedAt: null,
    lastActivityAt: nowIso,
    autoFinished: false,
    revision: 0,
    notes: null,
    sections: [],
    blocks: [],
  };
}
