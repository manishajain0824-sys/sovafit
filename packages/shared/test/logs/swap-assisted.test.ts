import { describe, expect, it } from 'vitest';
import { completeSet, swapLogExercise, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import type { LogExerciseDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { setLiftedKg } from '../../src/logs/volume';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const ASSISTED: ExercisePick = { id: uuid(), name: 'Assisted Pull-Up', trackingType: 'weight_reps', equipment: 'Machine' };
const BARBELL: ExercisePick = { id: uuid(), name: 'Barbell Squat', trackingType: 'weight_reps', equipment: 'Barbell' };
const OTHER_ASSISTED: ExercisePick = { id: uuid(), name: 'Band Assisted Chin-Up', trackingType: 'weight_reps', equipment: 'Band' };
const ex = (l: WorkoutLogDoc): LogExerciseDoc => l.blocks[0]!.exercises[0]!;

function ticked(): WorkoutLogDoc {
  let l = startLogFromWorkout(WorkoutDoc.parse(addStraightBlock(emptyWorkout(uuid, 'W'), ASSISTED, uuid)), uuid, T0);
  const id = ex(l).sets[0]!.id;
  l = updateActual(l, id, { actualWeightKg: 30, actualReps: 8 });
  return completeSet(l, id, T0);
}

describe('a swap away from an assisted exercise', () => {
  it('does not count the help as load on the barbell; Undo brings it back', () => {
    const l = ticked();
    const swapped = swapLogExercise(l, ex(l).id, BARBELL, T1);
    const set = ex(swapped).sets[0]!;
    expect(set.completedAt).not.toBeNull();
    expect(set.actualWeightKg).toBeNull();
    expect(setLiftedKg(ex(swapped), set)).toBe(0);
    const back = undoSwapLogExercise(swapped, ex(swapped).id, T1);
    expect(ex(back).sets[0]!.actualWeightKg).toBe(30);
  });
  it('keeps the help when the new exercise is assisted too', () => {
    const l = ticked();
    expect(ex(swapLogExercise(l, ex(l).id, OTHER_ASSISTED, T1)).sets[0]!.actualWeightKg).toBe(30);
  });
});

describe('a swap between two reps-only exercises', () => {
  const PUSHUP: ExercisePick = { id: uuid(), name: 'Push-Up', trackingType: 'reps', equipment: 'Bodyweight' };
  const LEG_RAISE: ExercisePick = { id: uuid(), name: 'Hanging Leg Raise', trackingType: 'reps', equipment: 'Bodyweight' };
  const start = (): WorkoutLogDoc => {
    let l = startLogFromWorkout(WorkoutDoc.parse(addStraightBlock(emptyWorkout(uuid, 'W'), PUSHUP, uuid)), uuid, T0);
    const id = ex(l).sets[0]!.id;
    l = updateActual(l, id, { actualWeightKg: 25, actualReps: 12 });
    return completeSet(l, id, T0);
  };
  it('keeps the added weight (push-ups +25)', () => {
    const l = start();
    const swapped = swapLogExercise(l, ex(l).id, LEG_RAISE, T1);
    expect(ex(swapped).sets[0]!.actualWeightKg).toBe(25);
    expect(setLiftedKg(ex(swapped), ex(swapped).sets[0]!)).toBe(25 * 12);
    expect(ex(undoSwapLogExercise(swapped, ex(swapped).id, T1)).sets[0]!.actualWeightKg).toBe(25);
    const again = swapLogExercise(swapped, ex(swapped).id, PUSHUP, T1);
    expect(ex(again).sets[0]!.actualWeightKg).toBe(25);
  });
});
