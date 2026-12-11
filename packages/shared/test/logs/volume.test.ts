import { describe, expect, it } from 'vitest';
import type { LogExerciseDoc, LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { logVolumeKg } from '../../src/logs/summary';
import { pastSummary } from '../../src/logs/logger-v2';
import { countsTowardVolume, setLiftedKg } from '../../src/logs/volume';
import { fixtureWorkout, uuid } from './fixture';

const T0 = '2026-11-05T10:00:00.000Z';
const base = () => startLogFromWorkout(fixtureWorkout(), uuid, T0);

const set = (reps: number, kg: number, over: Partial<LogSetDoc> = {}): Partial<LogSetDoc> => ({
  actualReps: reps,
  actualWeightKg: kg,
  completedAt: T0,
  setType: 'normal',
  ...over,
});

/** A log whose exercises are exactly the given ones (one per block), each with explicit sets. */
function logOf(exs: { name: string; type: string; perSide?: boolean; sets: Partial<LogSetDoc>[] }[]): WorkoutLogDoc {
  const log = base();
  const template = log.blocks[0]!.exercises[0]!;
  const make = (e: (typeof exs)[number]): LogExerciseDoc => ({
    ...template,
    id: uuid(),
    exerciseName: e.name,
    trackingType: e.type as LogExerciseDoc['trackingType'],
    ...(e.perSide ? { weightPerSide: true } : {}),
    sets: e.sets.map((s) => ({ ...template.sets[0]!, id: uuid(), ...s })),
  });
  const block = log.blocks[0]!;
  log.blocks = exs.map((e) => ({ ...block, id: uuid(), exercises: [make(e)] }));
  return log;
}

describe('total weight lifted', () => {
  it('counts added weight x reps for a bodyweight reps exercise', () => {
    const log = logOf([{ name: 'Split Squat', type: 'reps', sets: [set(10, 11.34), set(8, 11.34)] }]);
    expect(logVolumeKg(log)).toBe(204.1);
  });

  it('a bodyweight reps set with no added weight adds nothing', () => {
    expect(logVolumeKg(logOf([{ name: 'Push-up', type: 'reps', sets: [set(20, 0), { ...set(15, 0), actualWeightKg: null }] }]))).toBe(0);
  });

  it('doubles a weight-per-side entry (reps counted once)', () => {
    const log = logOf([{ name: 'Barbell Squat', type: 'weight_reps', perSide: true, sets: [set(5, 30)] }]);
    expect(logVolumeKg(log)).toBe(300);
  });

  it('counts warm-ups and drops on a per-side exercise, skips unticked sets', () => {
    const log = logOf([
      {
        name: 'Leg Press',
        type: 'weight_reps',
        perSide: true,
        sets: [set(10, 20, { setType: 'warmup' }), set(10, 40), set(10, 30, { setType: 'drop' }), set(10, 40, { completedAt: null })],
      },
    ]);
    expect(logVolumeKg(log)).toBe(1800);
  });

  it('adds up a mixed log', () => {
    const log = logOf([
      { name: 'Bench press', type: 'weight_reps', sets: [set(10, 60)] },
      { name: 'Dumbbell Press', type: 'weight_reps', perSide: true, sets: [set(10, 20)] },
      { name: 'Split Squat', type: 'reps', sets: [set(10, 10)] },
      { name: 'Plank', type: 'time', sets: [set(10, 50)] },
    ]);
    expect(logVolumeKg(log)).toBe(600 + 400 + 100);
  });

  it('a plain log (no per-side, no bodyweight reps): working sets still 3091.2 kg, plus its warm-up', () => {
    const log = logOf([
      { name: 'Bench press', type: 'weight_reps', sets: [set(10, 100), set(8, 100), set(6, 100)] },
      { name: 'Row', type: 'weight_reps', sets: [set(12, 57.6), set(8, 9.072, { setType: 'warmup' }), set(10, 9.072, { setType: 'warmup' })] },
    ]);
    // 3091.2 kg of working sets, plus the two warm-ups of log 07b2d624 (9.072 kg x 8 and x 10) that now count.
    expect(logVolumeKg(log)).toBe(3254.5);
  });

  it('an assisted exercise adds nothing to the total; a weighted one still does', () => {
    expect(logVolumeKg(logOf([{ name: 'Assisted Pull-up', type: 'weight_reps', sets: [set(8, 20), set(8, 20)] }]))).toBe(0);
    expect(logVolumeKg(logOf([{ name: 'Weighted Pull-up', type: 'weight_reps', sets: [set(5, 10)] }]))).toBe(50);
    const mixed = logOf([
      { name: 'Bench press', type: 'weight_reps', sets: [set(5, 60)] },
      { name: 'Assisted Dip', type: 'weight_reps', sets: [set(8, 30)] },
    ]);
    expect(logVolumeKg(mixed)).toBe(300);
  });

  it('the exercise sheet shows no Total for an assisted exercise', () => {
    const sets = [{ ...set(8, 20), actualDurationS: null, actualDistanceM: null }] as Parameters<typeof pastSummary>[1];
    expect(pastSummary({ trackingType: 'weight_reps', exerciseName: 'Assisted Pull-up' }, sets, 'kg').total).toBeNull();
  });

  it('a per-side flag on a move with no weight field does not double', () => {
    expect(setLiftedKg({ trackingType: 'reps', exerciseName: 'Push-up', weightPerSide: true }, { actualWeightKg: 10, actualReps: 5 })).toBe(50);
  });

  it('setLiftedKg and countsTowardVolume: one predicate', () => {
    expect(countsTowardVolume({ trackingType: 'reps', exerciseName: 'Split Squat' })).toBe(true);
    expect(countsTowardVolume({ trackingType: 'time', exerciseName: 'Plank' })).toBe(false);
    expect(setLiftedKg({ trackingType: 'weight_reps', exerciseName: 'Row', weightPerSide: true }, { actualWeightKg: 10, actualReps: 3 })).toBe(60);
  });

  it('the exercise sheet Total agrees: per side doubled, bodyweight shows added weight', () => {
    const sets = [{ ...set(5, 30), actualDurationS: null, actualDistanceM: null }] as Parameters<typeof pastSummary>[1];
    expect(pastSummary({ trackingType: 'weight_reps', exerciseName: 'Barbell Squat', weightPerSide: true }, sets, 'kg').total?.text).toBe('300 kg');
    expect(pastSummary({ trackingType: 'weight_reps', exerciseName: 'Barbell Squat' }, sets, 'kg').total?.text).toBe('150 kg');
  });
});
