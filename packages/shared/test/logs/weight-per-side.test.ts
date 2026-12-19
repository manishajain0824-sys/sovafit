import { describe, expect, it } from 'vitest';
import { addLogExercise, swapLogExercise } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { fixtureWorkout, uuid } from './fixture';

const T0 = '2026-11-05T10:00:00.000Z';
const T1 = '2026-11-05T10:05:00.000Z';
let counter = 7000;
const makeId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;
const pick = (name: string, equipment: string | null | undefined): ExercisePick => ({
  id: uuid(),
  name,
  trackingType: 'weight_reps',
  ...(equipment === undefined ? {} : { equipment }),
});
const first = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;

describe('weight per side from equipment and name (B5)', () => {
  it('a free swap derives weightPerSide: pair true, one-implement and barbell false, unknown equipment false', () => {
    const log = startLogFromWorkout(fixtureWorkout(), uuid, T0);
    const id = first(log).id;
    expect(first(swapLogExercise(log, id, pick('Dumbbell Bench Press', 'dumbbell'), T1)).weightPerSide).toBe(true);
    expect(first(swapLogExercise(log, id, pick('Goblet Squat', 'kettlebells'), T1)).weightPerSide).toBe(false);
    expect(first(swapLogExercise(log, id, pick('Bench Press', 'barbell'), T1)).weightPerSide).toBe(false);
    expect(first(swapLogExercise(log, id, pick('Dumbbell Bench Press', undefined), T1)).weightPerSide).toBe(false);
  });

  it('+ Exercise derives weightPerSide only when the equipment is known', () => {
    const log = startLogFromWorkout(fixtureWorkout(), uuid, T0);
    const added = (p: ExercisePick) => {
      const out = addLogExercise(log, p, makeId, T1);
      return out.blocks[out.blocks.length - 1]!.exercises[0]!;
    };
    expect(added(pick('Dumbbell Bicep Curl', 'dumbbell')).weightPerSide).toBe(true);
    expect(added(pick('Kettlebell Halo', 'kettlebells')).weightPerSide).toBe(false);
    expect(added(pick('Dumbbell Bicep Curl', undefined)).weightPerSide).toBeUndefined();
  });

  it('starting a plan re-derives it from known equipment and name; unknown equipment keeps the plan value', () => {
    const workout = fixtureWorkout();
    const a = workout.blocks[0]!.exercises[0]!;
    a.exerciseName = 'Goblet Squat';
    a.equipment = 'kettlebells';
    a.weightPerSide = true; // stale from an old plan
    expect(first(startLogFromWorkout(workout, uuid, T0)).weightPerSide).toBe(false);
    a.exerciseName = 'Dumbbell Bench Press';
    a.equipment = 'dumbbell';
    a.weightPerSide = false;
    expect(first(startLogFromWorkout(workout, uuid, T0)).weightPerSide).toBe(true);
    delete a.equipment;
    expect(first(startLogFromWorkout(workout, uuid, T0)).weightPerSide).toBe(false);
  });

  it('a plan saved before B5 (no equipment loaded) never doubles a one-implement move', () => {
    const workout = fixtureWorkout();
    const a = workout.blocks[0]!.exercises[0]!;
    delete a.equipment;
    a.weightPerSide = true;
    a.exerciseName = 'Kettlebell Swing';
    expect(first(startLogFromWorkout(workout, uuid, T0)).weightPerSide).toBe(false);
    a.exerciseName = 'Kettlebell Sumo Deadlift';
    expect(first(startLogFromWorkout(workout, uuid, T0)).weightPerSide).toBe(false);
    a.exerciseName = 'Dumbbell Bench Press';
    expect(first(startLogFromWorkout(workout, uuid, T0)).weightPerSide).toBe(true);
  });
});
