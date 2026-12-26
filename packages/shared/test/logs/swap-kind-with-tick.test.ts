import { describe, expect, it } from 'vitest';
import { completeSet, swapLogExercise, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { parseWorkoutLogDocLenient, WorkoutLogDoc as StrictLog } from '../../src/logs/schema';
import type { LogExerciseDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { doneBeforeSwapSetIds } from '../../src/logs/swap-weight';
import { setLiftedKg } from '../../src/logs/volume';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

/** The kind (help or load) is saved with the tick, so no number is ever guessed from its size. Exact totals and bests. */
const mk = (name: string, equipment: string): ExercisePick => ({ id: uuid(), name, trackingType: 'weight_reps', equipment });
const BAR = mk('Barbell Squat', 'Barbell');
const BAR2 = mk('Barbell Row', 'Barbell');
const ASSIST = mk('Assisted Pull-Up', 'Machine');
const ASSIST2 = mk('Assisted Dip', 'Machine');
const T = (m: number) => `2026-12-24T10:${String(m).padStart(2, '0')}:00.000Z`;
const ex = (l: WorkoutLogDoc): LogExerciseDoc => l.blocks[0]!.exercises[0]!;
const reread = (l: WorkoutLogDoc): WorkoutLogDoc => {
  const r = parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(l)));
  if (!r.success) throw new Error(JSON.stringify(r.error.issues));
  return r.data;
};
const swap = (l: WorkoutLogDoc, to: ExercisePick, at: number) => reread(swapLogExercise(l, ex(l).id, to, T(at)));
const undo = (l: WorkoutLogDoc, at = 30) => reread(undoSwapLogExercise(l, ex(l).id, T(at)));
const kgs = (l: WorkoutLogDoc) => ex(l).sets.map((s) => s.actualWeightKg);
const total = (l: WorkoutLogDoc) => ex(l).sets.reduce((t, s) => t + (s.completedAt === null ? 0 : setLiftedKg(ex(l), s)), 0);
/** The best lifted weight: ticked sets not done on another exercise, nothing on an assisted one. */
const best = (l: WorkoutLogDoc) => {
  const skip = doneBeforeSwapSetIds(ex(l));
  return ex(l).sets.reduce((b, s) => (s.completedAt === null || skip.has(s.id) || setLiftedKg(ex(l), s) === 0 ? b : Math.max(b, s.actualWeightKg ?? 0)), 0);
};
function start(from: ExercisePick, kg: number): WorkoutLogDoc {
  let l = startLogFromWorkout(WorkoutDoc.parse(addStraightBlock(emptyWorkout(uuid, 'W'), from, uuid)), uuid, T(0));
  const id = ex(l).sets[0]!.id;
  l = { ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex(l), sets: [ex(l).sets[0]!] }] }] };
  l = updateActual(l, id, { actualWeightKg: kg, actualReps: 5 });
  return reread(completeSet(l, id, T(1)));
}

describe('the kind goes with the tick', () => {
  // [original, kg on it, kg typed after the swap]: 60/30, 30/30, 40/80, both ways.
  const CASES: [string, ExercisePick, ExercisePick, number, number][] = [
    ['barbell 60 > assisted 30', BAR, ASSIST, 60, 30],
    ['barbell 30 > assisted 30', BAR, ASSIST, 30, 30],
    ['barbell 80 > assisted 40', BAR, ASSIST, 80, 40],
    ['assisted 30 > barbell 60', ASSIST, BAR, 30, 60],
    ['assisted 30 > barbell 30', ASSIST, BAR, 30, 30],
    ['assisted 40 > barbell 80', ASSIST, BAR, 40, 80],
  ];
  for (const [name, a, b, kgA, kgB] of CASES) {
    it(`${name}: tick on the other one, then back by Undo and by the picker`, () => {
      const base = start(a, kgA);
      const there = swap(base, b, 5);
      // Help ticked on assisted never carries to a barbell; a barbell's total is kept going to assisted but counts 0 there.
      expect(kgs(there)).toEqual([a === ASSIST ? null : kgA]);
      const id = ex(there).sets[0]!.id;
      const typed = reread(completeSet(updateActual(there, id, { actualWeightKg: kgB, actualReps: 5 }), id, T(6)));
      // Ticked again on the new exercise: this tick is its own.
      expect(total(typed)).toBe(b === ASSIST ? 0 : kgB * 5);
      expect(best(typed)).toBe(b === ASSIST ? 0 : kgB);
      for (const back of [undo(typed), swap(typed, { ...a, id: ex(base).exerciseId }, 7)]) {
        // The number ticked on the other kind never comes back as this one's: empty.
        expect(kgs(back)).toEqual([null]);
        expect(total(back)).toBe(0);
        expect(best(back)).toBe(0);
      }
    });
    it(`${name}: ticked first, then swapped and swapped back untouched`, () => {
      const base = start(a, kgA);
      for (const back of [undo(swap(base, b, 5)), swap(swap(base, b, 5), { ...a, id: ex(base).exerciseId }, 6)]) {
        expect(kgs(back)).toEqual([kgA]);
        expect(total(back)).toBe(a === ASSIST ? 0 : kgA * 5);
        expect(best(back)).toBe(a === ASSIST ? 0 : kgA);
      }
    });
  }

  it('a barbell tick through two assisted swaps and back is lifted weight, not help', () => {
    const base = start(BAR, 60);
    const l = swap(swap(base, ASSIST, 5), ASSIST2, 6);
    expect(ex(l).swappedFrom?.done?.[0]?.assisted).toBe(false);
    const back = swap(l, BAR2, 7);
    expect(kgs(back)).toEqual([60]);
    expect(total(back)).toBe(0 + 300 - 0);
    expect(best(back)).toBe(0);
  });

  it('ticks on the middle exercise of A > B > C keep their kind through C', () => {
    // A barbell, tick; B assisted, tick 30 (help); C barbell: the 30 is help, gone; the first tick stays 60.
    let l = swap(start(BAR, 60), ASSIST, 5);
    const id = ex(l).sets[0]!.id;
    l = reread(completeSet(updateActual(l, id, { actualWeightKg: 30, actualReps: 5 }), id, T(6)));
    expect(ex(l).sets[0]!.actualWeightKg).toBe(30);
    const c = swap(l, BAR2, 7);
    expect(kgs(c)).toEqual([null]);
    expect(total(c)).toBe(0);
    expect(ex(c).swappedFrom?.done?.[0]).toMatchObject({ exerciseId: ASSIST.id, assisted: true });
    expect(best(c)).toBe(0);
  });

  it('saves and re-reads with the strict parse too', () => {
    const l = swap(start(BAR, 60), ASSIST, 5);
    const strict = StrictLog.safeParse(JSON.parse(JSON.stringify(l)));
    expect(strict.success).toBe(true);
    expect(strict.success && ex(strict.data).swappedFrom?.done?.[0]?.assisted).toBe(false);
  });

  it('a log saved without the field still swaps by the old number guess', () => {
    const l = swap(start(BAR, 60), ASSIST, 5);
    const stripped = reread({
      ...l,
      blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex(l), swappedFrom: { ...ex(l).swappedFrom!, done: ex(l).swappedFrom!.done!.map((m) => ({ setId: m.setId, exerciseId: m.exerciseId, completedAt: m.completedAt })) } }] }],
    });
    expect(ex(stripped).swappedFrom?.done?.[0]?.assisted).toBeUndefined();
    // Back to the barbell by Undo: its own 60 is still there; and no crash, no help counted as lifted.
    const back = undo(stripped);
    expect(kgs(back)).toEqual([60]);
    expect(total(back)).toBe(300);
  });
});
