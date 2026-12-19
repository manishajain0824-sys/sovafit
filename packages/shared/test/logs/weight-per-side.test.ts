import { describe, expect, it } from 'vitest';
import { addLogExercise, swapLogExercise } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { planWeightPerSide, startLogFromWorkout } from '../../src/logs/start';
import { loggedWeightEach } from '../../src/workouts/weight-basis';
import { setLiftedKg } from '../../src/logs/volume';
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

describe('volume of one-bell and pair moves (B5, setLiftedKg)', () => {
  const started = (name: string, equipment: string | undefined, savedPerSide: boolean) => {
    const workout = fixtureWorkout();
    const a = workout.blocks[0]!.exercises[0]!;
    a.exerciseName = name;
    a.trackingType = 'weight_reps';
    a.weightPerSide = savedPerSide;
    if (equipment === undefined) delete a.equipment;
    else a.equipment = equipment;
    return first(startLogFromWorkout(workout, uuid, T0));
  };

  it('a goblet squat with 16 kg x 10 lifts 160 kg, even from an old plan saved as per side', () => {
    expect(setLiftedKg(started('Goblet Squat', 'kettlebells', true), { actualWeightKg: 16, actualReps: 10 })).toBe(160);
    expect(setLiftedKg(started('Goblet Squat', undefined, true), { actualWeightKg: 16, actualReps: 10 })).toBe(160);
  });

  it('a dumbbell pair with 16 kg x 10 lifts 320 kg (two dumbbells)', () => {
    expect(setLiftedKg(started('Dumbbell Bench Press', 'dumbbell', false), { actualWeightKg: 16, actualReps: 10 })).toBe(320);
  });

  it('a zero-weight or empty-weight set lifts 0 kg, one bell or pair', () => {
    for (const ex of [started('Goblet Squat', 'kettlebells', false), started('Dumbbell Bench Press', 'dumbbell', false)]) {
      expect(setLiftedKg(ex, { actualWeightKg: 0, actualReps: 10 })).toBe(0);
      expect(setLiftedKg(ex, { actualWeightKg: null, actualReps: 10 })).toBe(0);
    }
  });
});

describe('one wording for one-bell moves on every screen (B5)', () => {
  it('a plan reads per side from equipment and name, never for a one-implement move saved per side', () => {
    expect(planWeightPerSide({ exerciseName: 'Goblet Squat', equipment: 'kettlebells', weightPerSide: true })).toBe(false);
    expect(planWeightPerSide({ exerciseName: 'Goblet Squat', weightPerSide: true })).toBe(false);
    expect(planWeightPerSide({ exerciseName: 'Dumbbell Bench Press', equipment: 'dumbbell', weightPerSide: false })).toBe(true);
    expect(planWeightPerSide({ exerciseName: 'Bench Press', weightPerSide: true })).toBe(true);
  });

  it('an old one-bell log saved per side reads "each" (it was counted as a pair), like the phone', () => {
    expect(loggedWeightEach(false, { exerciseName: 'Goblet Squat', weightPerSide: true })).toBe(true);
    expect(loggedWeightEach(false, { exerciseName: 'Goblet Squat', weightPerSide: false })).toBe(false);
    expect(loggedWeightEach(false, { exerciseName: 'Bench Press', weightPerSide: true })).toBe(false);
    expect(loggedWeightEach(true, { exerciseName: 'Dumbbell Bench Press', weightPerSide: true })).toBe(true);
  });
});
