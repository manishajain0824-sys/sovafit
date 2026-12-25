import { describe, expect, it } from 'vitest';
import { logBests } from '../../src/awards/prs';
import { activeSwap, completeSet, swapLogExercise, uncompleteSet, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { logVolumeKg } from '../../src/logs/summary';
import { resolveSetValues } from '../../src/logs/prefill';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const BAR: ExercisePick = { id: uuid(), name: 'Barbell Row', trackingType: 'weight_reps', equipment: 'Barbell' };
const BAR2: ExercisePick = { id: uuid(), name: 'Barbell Hack Squat', trackingType: 'weight_reps', equipment: 'Barbell' };
const DB: ExercisePick = { id: uuid(), name: 'Dumbbell Row', trackingType: 'weight_reps', equipment: 'Dumbbell' };
const DB2: ExercisePick = { id: uuid(), name: 'Dumbbell Bench Press', trackingType: 'weight_reps', equipment: 'Dumbbell' };
const GOBLET: ExercisePick = { id: uuid(), name: 'Goblet Squat', trackingType: 'weight_reps', equipment: 'Kettlebell' };

const plan = (e: ExercisePick, kg: number | null): WorkoutLogDoc => {
  let d = addStraightBlock(emptyWorkout(uuid, 'W'), e, uuid);
  d = { ...d, blocks: [{ ...d.blocks[0]!, exercises: [{ ...d.blocks[0]!.exercises[0]!, sets: d.blocks[0]!.exercises[0]!.sets.map((s) => ({ ...s, targetWeightKg: kg, targetRepsMin: 8, targetRepsMax: 8 })) }] }] };
  return startLogFromWorkout(WorkoutDoc.parse(d), uuid, T0);
};
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const sid = (l: WorkoutLogDoc, i: number) => ex(l).sets[i]!.id;
const kgs = (l: WorkoutLogDoc) => ex(l).sets.map((s) => s.actualWeightKg);
const tgs = (l: WorkoutLogDoc) => ex(l).sets.map((s) => s.target.weightKg);
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const valid = (l: WorkoutLogDoc) => expect(WorkoutLogDoc.safeParse(l).success).toBe(true);
/** Set i done: weight x 8 reps. */
const done = (l: WorkoutLogDoc, i: number, kg: number) => completeSet(updateActual(l, sid(l, i), { actualWeightKg: kg, actualReps: 8 }), sid(l, i), T1);
const typed = (l: WorkoutLogDoc, i: number, kg: number) => updateActual(l, sid(l, i), { actualWeightKg: kg, actualReps: 8 });

describe('a free swap that changes what the weight means (total <-> each)', () => {
  it('clears the planned and the typed-but-unticked kg, barbell to dumbbells', () => {
    let l = plan(BAR, 100);
    l = typed(l, 1, 90);
    const out = swapLogExercise(l, ex(l).id, DB, T1);
    expect(ex(out).weightPerSide).toBe(true);
    expect(tgs(out)).toEqual([null, null, null]);
    expect(kgs(out)).toEqual([null, null, null]);
    expect(resolveSetValues(ex(out), sid(out, 0), []).weightKg).toBeNull();
    valid(out);
  });

  it('a done set keeps its counted total: barbell 100 -> 50 each (and the volume stays equal)', () => {
    let l = plan(BAR, 100);
    l = done(l, 0, 100);
    const before = logVolumeKg(l);
    const out = swapLogExercise(l, ex(l).id, DB, T1);
    expect(kgs(out)).toEqual([50, null, null]);
    expect(logVolumeKg(out)).toBe(before);
    expect(logVolumeKg(out)).toBe(800);
    // Done on the barbell, so it is no best for the dumbbells (swap-done-on.test.ts). Ticked again there it is, and bests
    // compare the per-side number as entered: 50 each, not the 100 total.
    expect(logBests(out)).toEqual([]);
    const again = completeSet(uncompleteSet(out, sid(out, 0), T1), sid(out, 0), '2026-12-24T11:00:00.000Z');
    expect(logBests(again).find((b) => b.kind === 'heaviest')?.valueKg).toBe(50);
    valid(out);
  });

  it('a done set keeps its counted total the other way: 50 each -> barbell 100', () => {
    let l = plan(DB, 50);
    l = done(l, 0, 50);
    expect(logVolumeKg(l)).toBe(800);
    const out = swapLogExercise(l, ex(l).id, BAR, T1);
    expect(ex(out).weightPerSide).toBe(false);
    expect(kgs(out)).toEqual([100, null, null]);
    expect(logVolumeKg(out)).toBe(800);
  });

  it('drops: a done drop is converted, an unticked one cleared', () => {
    let l = plan(BAR, 100);
    const drop = { ...ex(l).sets[0]!, id: uuid(), setType: 'drop' as const };
    const drop2 = { ...drop, id: uuid() };
    l = { ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex(l), sets: [...ex(l).sets, drop, drop2] }] }] };
    l = done(l, 3, 60);
    l = typed(l, 4, 40);
    const out = swapLogExercise(l, ex(l).id, DB, T1);
    expect(kgs(out)[3]).toBe(30);
    expect(kgs(out)[4]).toBeNull();
    expect(logVolumeKg(out)).toBe(60 * 8);
  });

  it('the same meaning (barbell to barbell, dumbbell to dumbbell) keeps every logged number; only the planned weight goes', () => {
    let l = plan(BAR, 100);
    l = typed(done(l, 0, 100), 1, 90);
    const out = swapLogExercise(l, ex(l).id, BAR2, T1);
    expect(kgs(out)).toEqual([100, 90, null]);
    expect(tgs(out)).toEqual([null, null, null]);
    let d = plan(DB, 20);
    d = done(d, 0, 20);
    const out2 = swapLogExercise(d, ex(d).id, DB2, T1);
    expect(kgs(out2)).toEqual([20, null, null]);
    expect(tgs(out2)).toEqual([null, null, null]);
  });

  it('a one-implement kettlebell (goblet) is a total weight, so barbell <-> goblet is the same meaning', () => {
    let l = plan(BAR, 40);
    l = done(l, 0, 40);
    expect(kgs(swapLogExercise(l, ex(l).id, GOBLET, T1))).toEqual([40, null, null]);
  });

  it('Undo restores the original numbers exactly, also after JSON (an offline save) and re-read', () => {
    let l = plan(BAR, 100);
    l = typed(done(l, 0, 100), 1, 90);
    const before = json(l);
    let swapped = swapLogExercise(l, ex(l).id, DB, T1);
    swapped = json(swapped);
    expect(activeSwap(ex(swapped))).not.toBeNull();
    const undone = undoSwapLogExercise(swapped, ex(swapped).id, T1);
    expect(kgs(undone)).toEqual(kgs(before));
    expect(tgs(undone)).toEqual(tgs(before));
    expect(ex(undone).weightPerSide).toBe(false);
    expect(logVolumeKg(undone)).toBe(logVolumeKg(before));
  });

  it('swapping back to the original exercise is an Undo with the same exact numbers', () => {
    let l = plan(BAR, 100);
    l = done(l, 0, 100);
    const back = swapLogExercise(swapLogExercise(l, ex(l).id, DB, T1), ex(l).id, BAR, T1);
    expect(kgs(back)).toEqual([100, null, null]);
    expect(tgs(back)).toEqual([100, 100, 100]);
  });

  it('odd numbers never drift over several swaps back and forth, and Undo is exact', () => {
    let l = plan(BAR, 33.333);
    l = done(l, 0, 33.333);
    const id = ex(l).id;
    let cur = l;
    for (const to of [DB, BAR2, DB2, BAR, DB, BAR2]) {
      cur = json(swapLogExercise(cur, id, to, T1));
    }
    // Ended on a barbell: the original meaning, the original number.
    expect(kgs(cur)[0]).toBe(33.333);
    expect(logVolumeKg(cur)).toBe(logVolumeKg(l));
    const mid = swapLogExercise(swapLogExercise(l, id, DB, T1), id, DB2, T1);
    expect(kgs(mid)[0]).toBe(16.667);
    expect(kgs(undoSwapLogExercise(mid, id, T1))[0]).toBe(33.333);
    valid(cur);
  });

  it('a set changed after the swap is not lost on Undo: its load is converted back', () => {
    let l = plan(BAR, 100);
    l = done(l, 0, 100);
    l = typed(l, 1, 80);
    let s = swapLogExercise(l, ex(l).id, DB, T1);
    s = updateActual(s, sid(s, 0), { actualWeightKg: 60 }); // done set corrected to 60 each
    s = typed(s, 1, 20); // unticked set typed 20 each
    s = typed(s, 2, 15);
    const undone = undoSwapLogExercise(s, ex(s).id, T1);
    expect(kgs(undone)).toEqual([120, 40, 30]);
  });

  it('an older saved log without swappedFrom swaps and undoes like a new one', () => {
    let l = plan(BAR, 100);
    l = done(l, 0, 100);
    const rest = { ...ex(l) };
    delete rest.swappedFrom;
    l = { ...l, blocks: [{ ...l.blocks[0]!, exercises: [rest] }] };
    const s = swapLogExercise(l, ex(l).id, DB, T1);
    expect(kgs(s)[0]).toBe(50);
    expect(kgs(undoSwapLogExercise(s, ex(s).id, T1))[0]).toBe(100);
  });

  it('a total kept above the 1000 kg limit stops at the limit (the log stays valid)', () => {
    let l = plan(DB, 600);
    l = done(l, 0, 600);
    const s = swapLogExercise(l, ex(l).id, BAR, T1);
    expect(kgs(s)[0]).toBe(1000);
    valid(s);
  });
});
