import { describe, expect, it } from 'vitest';
import { addLogDrop, activeSwap, completeSet, swapLogExercise, uncompleteSet, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { resolveSetValues } from '../../src/logs/prefill';
import { LogSwapSnapshot, WorkoutLogDoc, parseWorkoutLogDocLenient } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { logVolumeKg } from '../../src/logs/summary';
import { addStraightBlock, addSubstitute, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const BAR: ExercisePick = { id: uuid(), name: 'Barbell Row', trackingType: 'weight_reps', equipment: 'Barbell' };
const BAR2: ExercisePick = { id: uuid(), name: 'Barbell Hack Squat', trackingType: 'weight_reps', equipment: 'Barbell' };
const DB: ExercisePick = { id: uuid(), name: 'Dumbbell Row', trackingType: 'weight_reps', equipment: 'Dumbbell' };

const plan = (e: ExercisePick, kg: number | null = 100): WorkoutLogDoc => {
  let d = addStraightBlock(emptyWorkout(uuid, 'W'), e, uuid);
  d = { ...d, blocks: [{ ...d.blocks[0]!, exercises: [{ ...d.blocks[0]!.exercises[0]!, sets: d.blocks[0]!.exercises[0]!.sets.map((s) => ({ ...s, targetWeightKg: kg, targetRepsMin: 8, targetRepsMax: 8 })) }] }] };
  return startLogFromWorkout(WorkoutDoc.parse(d), uuid, T0);
};
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const sid = (l: WorkoutLogDoc, i: number) => ex(l).sets[i]!.id;
const kgs = (l: WorkoutLogDoc) => ex(l).sets.map((s) => s.actualWeightKg);
const done = (l: WorkoutLogDoc, i: number, kg: number) => completeSet(updateActual(l, sid(l, i), { actualWeightKg: kg, actualReps: 8 }), sid(l, i), T1);
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const fill = (l: WorkoutLogDoc, i: number) => resolveSetValues(ex(l), sid(l, i), []).weightKg;
const valid = (l: WorkoutLogDoc) => expect(WorkoutLogDoc.safeParse(l).success).toBe(true);

/** A swap exactly as the build before this fix saved it: the new meaning, every number kept, a snapshot with no `done`. */
function legacySwap(l: WorkoutLogDoc, to: ExercisePick): WorkoutLogDoc {
  const e = ex(l);
  const snap = LogSwapSnapshot.parse(swapLogExercise(l, e.id, to, T1).blocks[0]!.exercises[0]!.swappedFrom);
  const old = { ...snap } as Record<string, unknown>;
  delete old.done;
  // The snapshot is the exercise as it was: its sets keep their numbers (the new swap converted the live ones).
  old.sets = e.sets.map((s) => ({ id: s.id, setType: s.setType, target: s.target, actualReps: s.actualReps, actualWeightKg: s.actualWeightKg, actualDurationS: s.actualDurationS, actualDistanceM: s.actualDistanceM }));
  const sw = swapLogExercise(l, e.id, to, T1).blocks[0]!.exercises[0]!;
  const exOld = { ...sw, sets: e.sets, swappedFrom: LogSwapSnapshot.parse(old) };
  return { ...l, blocks: [{ ...l.blocks[0]!, exercises: [exOld] }] };
}

describe('point 1: a swap made by the old build (meaning flipped, kg kept) is never converted afterwards', () => {
  for (const [name, from, to, kept] of [['barbell -> dumbbells', BAR, DB, 100], ['dumbbells -> barbell', DB, BAR, 50]] as const) {
    it(name, () => {
      const l0 = done(plan(from, kept), 0, kept);
      const old = json(legacySwap(l0, to));
      expect(kgs(old)[0]).toBe(kept);
      const id = ex(old).id;
      const total = logVolumeKg(l0);
      expect(kgs(undoSwapLogExercise(old, id, T1))[0]).toBe(kept); // Undo
      expect(kgs(swapLogExercise(old, id, from, T1))[0]).toBe(kept); // swap back
      expect(kgs(swapLogExercise(old, id, BAR2, T1))[0]).toBe(kept); // a further swap
      expect(kgs(swapLogExercise(old, id, DB, T1))[0]).toBe(kept);
      expect(total).toBeGreaterThan(0);
      expect(fill(old, 1)).toBe(kept); // pre-fill as before: nothing is marked converted
      valid(undoSwapLogExercise(old, id, T1));
    });
  }
});

describe('point 3: a converted set is marked in swappedFrom.done and never pre-fills, also after Undo', () => {
  it('after Undo the planned number wins over a converted set, and the tombstone reads as no swap', () => {
    let l = done(plan(BAR), 0, 100);
    const id = ex(l).id;
    l = swapLogExercise(l, id, DB, T1);
    l = updateActual(l, sid(l, 0), { actualWeightKg: 60 }); // corrected after the swap: 60 each
    const undone = undoSwapLogExercise(l, id, T1);
    expect(kgs(undone)[0]).toBe(120);
    expect(activeSwap(ex(undone))).toBeNull();
    expect(ex(undone).swappedFrom?.exerciseId).toBe(ex(undone).exerciseId);
    expect(fill(undone, 1)).toBe(100); // the coach's planned 100, not the converted 120
    const again = parseWorkoutLogDocLenient(json(undone));
    expect(again.success).toBe(true);
    if (again.success) expect(resolveSetValues(again.data.blocks[0]!.exercises[0]!, sid(undone, 1), []).weightKg).toBe(100);
    valid(undone);
  });

  it('a set the client changes after Undo is their own number again', () => {
    let l = swapLogExercise(done(plan(BAR), 0, 100), ex(plan(BAR)).id, DB, T1);
    l = updateActual(l, sid(l, 0), { actualWeightKg: 60 });
    let u = undoSwapLogExercise(l, ex(l).id, T1);
    u = updateActual(u, sid(u, 0), { actualWeightKg: 110 });
    expect(fill(u, 1)).toBe(110); // their own number again carries forward as usual
  });

  it('a clean Undo (exact restore) leaves no swap data and pre-fills as before the swap', () => {
    let l = done(plan(BAR), 0, 100);
    const id = ex(l).id;
    const u = undoSwapLogExercise(swapLogExercise(l, id, DB, T1), id, T1);
    expect(u.blocks[0]!.exercises[0]!.swappedFrom).toBeNull();
    expect(fill(u, 1)).toBe(100);
    l = u;
  });

  it('+ Drop under a converted set has an empty kg', () => {
    let l = done(plan(BAR), 0, 100);
    l = swapLogExercise(l, ex(l).id, DB, T1);
    l = addLogDrop(l, ex(l).id, sid(l, 0), uuid, T1);
    const drop = ex(l).sets.find((s) => s.setType === 'drop')!;
    expect(resolveSetValues(ex(l), drop.id, []).weightKg).toBeNull();
  });

  it('the mark keeps converted and done-on separable: an entry may carry only the converted kg', () => {
    const snap = LogSwapSnapshot.safeParse({ ...ex(plan(BAR)), swappedFrom: undefined, substituteOptions: [], done: [{ setId: uuid(), convertedKg: 60 }, { setId: uuid(), exerciseId: uuid(), completedAt: T1 }] });
    expect(snap.success).toBe(true);
    expect(LogSwapSnapshot.safeParse({ ...ex(plan(BAR)), done: new Array(31).fill({ setId: uuid() }) }).success).toBe(false);
  });
});

describe('point 4: a set unticked after the swap is restored exactly by Undo', () => {
  it('33.333 does not drift', () => {
    let l = done(plan(BAR, 33.333), 0, 33.333);
    const id = ex(l).id;
    l = swapLogExercise(l, id, DB, T1);
    l = uncompleteSet(l, sid(l, 0), T1);
    expect(kgs(undoSwapLogExercise(l, id, T1))[0]).toBe(33.333);
  });
});

describe('point 2 (saved plans): a substitute copy of the main kg with a different meaning starts empty', () => {
  const build = (subKg: number | null) => {
    let d = addStraightBlock(emptyWorkout(uuid, 'W'), BAR, uuid);
    const b = d.blocks[0]!;
    d = { ...d, blocks: [{ ...b, exercises: [{ ...b.exercises[0]!, sets: b.exercises[0]!.sets.map((s) => ({ ...s, targetWeightKg: 100 })) }] }] };
    d = addSubstitute(d, d.blocks[0]!.id, d.blocks[0]!.exercises[0]!.id, DB, uuid);
    const e = d.blocks[0]!.exercises[0]!;
    // As an older plan saved it: the copied 100 (or a number the coach typed).
    d = { ...d, blocks: [{ ...d.blocks[0]!, exercises: [{ ...e, substitutes: e.substitutes.map((s) => ({ ...s, sets: s.sets.map((x, i) => ({ ...x, targetWeightKg: i === 0 ? subKg : x.targetWeightKg })) })) }] }] };
    return WorkoutDoc.parse(d);
  };
  it('the builder does not copy the kg to a substitute with a different meaning', () => {
    const e = build(null).blocks[0]!.exercises[0]!;
    expect(e.substitutes[0]!.sets.every((s) => s.targetWeightKg === null)).toBe(true);
    let d = addStraightBlock(emptyWorkout(uuid, 'W'), BAR, uuid);
    const b = d.blocks[0]!;
    d = { ...d, blocks: [{ ...b, exercises: [{ ...b.exercises[0]!, sets: b.exercises[0]!.sets.map((s) => ({ ...s, targetWeightKg: 100 })) }] }] };
    const same = addSubstitute(d, d.blocks[0]!.id, d.blocks[0]!.exercises[0]!.id, BAR2, uuid);
    expect(same.blocks[0]!.exercises[0]!.substitutes[0]!.sets[0]!.targetWeightKg).toBe(100);
  });
  it('a saved copy starts empty for the client; any other number stays; the plan is not written to', () => {
    const doc = build(100);
    const before = JSON.stringify(doc);
    // sets 1.. keep the builder's null; put the copy on every set to mimic an old save
    const copy = { ...doc, blocks: [{ ...doc.blocks[0]!, exercises: [{ ...doc.blocks[0]!.exercises[0]!, substitutes: doc.blocks[0]!.exercises[0]!.substitutes.map((s) => ({ ...s, sets: s.sets.map((x, i) => ({ ...x, targetWeightKg: i === 0 ? 100 : 25 })) })) }] }] };
    const log = startLogFromWorkout(WorkoutDoc.parse(copy), uuid, T0);
    const opt = ex(log).substituteOptions[1]!;
    expect(opt.sets[0]!.target.weightKg).toBeNull(); // equals the main's 100 for that set: the copy
    expect(opt.sets[1]!.target.weightKg).toBe(25); // the coach's own number
    expect(JSON.stringify(doc)).toBe(before);
    expect(copy.blocks[0]!.exercises[0]!.substitutes[0]!.sets[0]!.targetWeightKg).toBe(100);
  });
});
