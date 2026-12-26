import { describe, expect, it } from 'vitest';
import { addLogSet, completeSet, swapLogExercise, undoSwapLogExercise, updateActual, uncompleteSet } from '../../src/logs/ops';
import { resolveSetValues, resolveWeightKg } from '../../src/logs/prefill';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { convertedWeightSetIds } from '../../src/logs/swap-weight';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const BAR: ExercisePick = { id: uuid(), name: 'Barbell Row', trackingType: 'weight_reps', equipment: 'Barbell' };
const BAR2: ExercisePick = { id: uuid(), name: 'Barbell Hack Squat', trackingType: 'weight_reps', equipment: 'Barbell' };
const DB: ExercisePick = { id: uuid(), name: 'Dumbbell Row', trackingType: 'weight_reps', equipment: 'Dumbbell' };

const plan = (e: ExercisePick): WorkoutLogDoc => {
  let d = addStraightBlock(emptyWorkout(uuid, 'W'), e, uuid);
  d = { ...d, blocks: [{ ...d.blocks[0]!, exercises: [{ ...d.blocks[0]!.exercises[0]!, sets: d.blocks[0]!.exercises[0]!.sets.map((s) => ({ ...s, targetWeightKg: null, targetRepsMin: 8, targetRepsMax: 8 })) }] }] };
  return startLogFromWorkout(WorkoutDoc.parse(d), uuid, T0);
};
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const sid = (l: WorkoutLogDoc, i: number) => ex(l).sets[i]!.id;
const done = (l: WorkoutLogDoc, i: number, kg: number) => completeSet(updateActual(l, sid(l, i), { actualWeightKg: kg, actualReps: 8 }), sid(l, i), T1);
const fill = (l: WorkoutLogDoc, i: number, last: Parameters<typeof resolveSetValues>[2] = []) => resolveSetValues(ex(l), sid(l, i), last).weightKg;
const swapped100 = (): WorkoutLogDoc => {
  const l = done(plan(BAR), 0, 100);
  return swapLogExercise(l, ex(l).id, DB, T1);
};
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const LAST = [{ setType: 'normal' as const, actualReps: 8, actualWeightKg: 22, actualDurationS: null, actualDistanceM: null }];

describe('a weight converted by a swap never pre-fills another set', () => {
  it('barbell -> dumbbells: unticked sets stay empty, or take last time of the new exercise', () => {
    let l = done(plan(BAR), 0, 100);
    expect(fill(l, 1)).toBe(100); // before the swap: carried as always
    l = swapLogExercise(l, ex(l).id, DB, T1);
    expect(ex(l).sets[0]!.actualWeightKg).toBe(50);
    expect(fill(l, 1)).toBeNull();
    expect(fill(l, 2)).toBeNull();
    expect(fill(l, 1, LAST)).toBe(22);
    expect(resolveWeightKg(ex(l), sid(l, 1), [])).toBeNull();
  });

  it('dumbbells -> barbell, the other way', () => {
    let l = done(plan(DB), 0, 50);
    l = swapLogExercise(l, ex(l).id, BAR, T1);
    expect(ex(l).sets[0]!.actualWeightKg).toBe(100);
    expect(fill(l, 1)).toBeNull();
  });

  it('a drop under a converted set does not take its weight', () => {
    let l = done(plan(BAR), 0, 100);
    const drop = { ...ex(l).sets[0]!, id: uuid(), setType: 'drop' as const, actualWeightKg: null, actualReps: null, completedAt: null };
    l = { ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex(l), sets: [ex(l).sets[0]!, drop, ...ex(l).sets.slice(1)] }] }] };
    expect(fill(l, 1)).toBe(100);
    l = swapLogExercise(l, ex(l).id, DB, T1);
    expect(fill(l, 1)).toBeNull();
  });

  it('a set added after the swap does not take it either', () => {
    let l = swapped100();
    l = addLogSet(l, ex(l).id, uuid, T1);
    expect(fill(l, ex(l).sets.length - 1)).toBeNull();
  });

  it('a set ticked after the swap is the client\'s own number and pre-fills the next ones, also after a converted one', () => {
    let l = swapped100();
    expect(fill(l, 1)).toBeNull();
    l = done(l, 1, 45);
    expect(fill(l, 2)).toBe(45);
  });

  it('a set done before the swap still never carries when the client edits its number and keeps the tick', () => {
    let l = swapped100();
    l = updateActual(l, sid(l, 0), { actualWeightKg: 55 });
    expect(fill(l, 1)).toBeNull();
    expect(fill(l, 1, LAST)).toBe(22);
  });

  it('un-ticked and ticked again with the converted number stays converted (empty is safer than a wrong number)', () => {
    let l = swapped100();
    l = completeSet(uncompleteSet(l, sid(l, 0), T1), sid(l, 0), T1);
    expect(fill(l, 1)).toBeNull();
  });

  it('still empty after an offline save and re-read, and after several swaps with the meaning flipped', () => {
    const base = done(plan(BAR), 0, 100);
    const once = json(swapLogExercise(base, ex(base).id, DB, T1));
    expect(fill(once, 1)).toBeNull();
    const twice = json(swapLogExercise(once, ex(base).id, BAR2, T1)); // each -> total: 100 again, meaning back to the start
    expect(ex(twice).sets[0]!.actualWeightKg).toBe(100);
    expect(fill(twice, 1)).toBeNull(); // the same 100 kg again, but done on another exercise
    const thrice = json(swapLogExercise(twice, ex(base).id, DB, T1));
    expect(fill(thrice, 1)).toBeNull();
  });

  it('after Undo or swapping back to the original, pre-fill works as before the swap', () => {
    const base = done(plan(BAR), 0, 100);
    const swapped = swapLogExercise(base, ex(base).id, DB, T1);
    expect(fill(undoSwapLogExercise(swapped, ex(base).id, T1), 1)).toBe(100);
    expect(fill(swapLogExercise(swapped, ex(base).id, BAR, T1), 1)).toBe(100);
  });

  it('a same-meaning swap converts nothing but takes last time of the new exercise too, and a log without swappedFrom has no converted sets', () => {
    const base = done(plan(BAR), 0, 100);
    const same = swapLogExercise(base, ex(base).id, BAR2, T1);
    expect(fill(same, 1)).toBeNull();
    expect(fill(same, 1, LAST)).toBe(22);
    expect(convertedWeightSetIds(ex(same)).size).toBe(0);
    const old = { ...ex(base) };
    delete old.swappedFrom;
    expect(convertedWeightSetIds(old).size).toBe(0);
    expect(resolveSetValues({ sets: old.sets, trackingType: old.trackingType }, old.sets[1]!.id, []).weightKg).toBe(100);
  });

  it('knows which sets are converted from the saved swap alone', () => {
    const base = done(plan(BAR), 0, 100);
    const s = json(swapLogExercise(base, ex(base).id, DB, T1));
    expect([...convertedWeightSetIds(ex(s))]).toEqual([sid(s, 0)]);
  });
});
