import { describe, expect, it } from 'vitest';
import { completeSet, uncompleteSet, swapLogExercise, undoSwapLogExercise, updateActual } from '../../src/logs/ops';
import { parseWorkoutLogDocLenient } from '../../src/logs/schema';
import type { LogExerciseDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { doneBeforeSwapSetIds, liftedBeforeSwapSetIds } from '../../src/logs/swap-weight';
import { setLiftedKg } from '../../src/logs/volume';
import { addStraightBlock, emptyWorkout } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { uuid } from './fixture';

/**
 * Help versus load, table style: barbell, dumbbell, assisted and reps-only, each swapped to each other, on to a third, back by
 * Undo and back by the picker, with a set ticked before the swap, one ticked after it, and one typed but not ticked.
 * Always true: help is never counted as lifted; a weight entered on a plain exercise never turns into help (and the
 * other way round); a set ticked before keeps its load across an assisted detour; Undo / the picker give back the
 * original's own numbers, also after a save and re-read.
 */
type Kind = { name: string; pick: ExercisePick; assisted: boolean };
const mk = (name: string, trackingType: ExercisePick['trackingType'], equipment: string): ExercisePick => ({ id: uuid(), name, trackingType, equipment });
const KINDS: Kind[] = [
  { name: 'barbell', pick: mk('Barbell Squat', 'weight_reps', 'Barbell'), assisted: false },
  { name: 'dumbbell', pick: mk('Dumbbell Press', 'weight_reps', 'Dumbbell'), assisted: false },
  { name: 'assisted', pick: mk('Assisted Pull-Up', 'weight_reps', 'Machine'), assisted: true },
  { name: 'reps-only', pick: mk('Push-Up', 'reps', 'Bodyweight'), assisted: false },
];
const other = (k: Kind): ExercisePick => ({ ...k.pick, id: uuid(), name: k.pick.name + ' Two' });
const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const T2 = '2026-12-24T10:10:00.000Z';
const ex = (l: WorkoutLogDoc): LogExerciseDoc => l.blocks[0]!.exercises[0]!;
const reread = (l: WorkoutLogDoc): WorkoutLogDoc => {
  const r = parseWorkoutLogDocLenient(JSON.parse(JSON.stringify(l)));
  if (!r.success) throw new Error(JSON.stringify(r.error.issues));
  return r.data;
};
const swap = (l: WorkoutLogDoc, to: ExercisePick, at = T1) => reread(swapLogExercise(l, ex(l).id, to, at));
const undo = (l: WorkoutLogDoc) => reread(undoSwapLogExercise(l, ex(l).id, T2));
const kgs = (l: WorkoutLogDoc) => ex(l).sets.map((s) => s.actualWeightKg);
const lifted = (l: WorkoutLogDoc) => ex(l).sets.reduce((t, s) => t + (s.completedAt === null ? 0 : setLiftedKg(ex(l), s)), 0);

/** Set 0 ticked 80 x 5, set 1 typed 62.5 (not ticked). */
function start(k: Kind): WorkoutLogDoc {
  let l = startLogFromWorkout(WorkoutDoc.parse(addStraightBlock(emptyWorkout(uuid, 'W'), k.pick, uuid)), uuid, T0);
  const blank = ex(l).sets[0]!;
  const sets = [blank, { ...blank, id: uuid() }];
  l = { ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex(l), weightPerSide: k.name === 'dumbbell', sets }] }] };
  l = updateActual(l, sets[0]!.id, { actualWeightKg: 80, actualReps: 5 });
  l = completeSet(l, sets[0]!.id, T0);
  return reread(updateActual(l, sets[1]!.id, { actualWeightKg: 62.5, actualReps: 5 }));
}

describe('help versus load, every pair of kinds', () => {
  for (const a of KINDS) {
    for (const b of KINDS) {
      if (a === b) continue;
      const where = `${a.name} > ${b.name}`;
      it(`${where}: there, Undo, picker back`, () => {
        const base = start(a);
        const there = swap(base, other(b));
        // Never help counted as lifted, never a plain weight turned into help or the reverse.
        if (a.assisted && !b.assisted) expect(kgs(there)).toEqual([null, null]);
        if (!a.assisted && b.assisted) expect(kgs(there)[1]).toBeNull();
        if (!a.assisted && b.assisted) expect(kgs(there)[0]).not.toBeNull();
        if (b.assisted) expect(lifted(there)).toBe(0);
        // A set ticked AFTER the swap is entered on the new kind; going back to the original kind drops it again.
        const typed = reread(completeSet(updateActual(there, ex(there).sets[1]!.id, { actualWeightKg: 30, actualReps: 5 }), ex(there).sets[1]!.id, T1));
        const backUndo = undo(typed);
        const backPicker = swap(typed, { ...a.pick, id: ex(base).exerciseId }, T2);
        for (const back of [backUndo, backPicker]) {
          expect(ex(back).exerciseId).toBe(ex(base).exerciseId);
          // The set ticked before the swap is the original's own: its number is back exactly (help on an
          // assisted original comes back as that help).
          expect(kgs(back)[0]).toBe(80);
          // A set ticked on the other kind never gets a number back that nobody took there: empty, not the 30 and not 62.5.
          if (a.assisted !== b.assisted) expect(kgs(back)[1]).toBeNull();
          // Back on the original, help is never lifted.
          if (a.assisted) expect(lifted(back)).toBe(0);
          else {
            // Exact: the ticked 80 x 5 plus whatever the second set (ticked after the swap, 5 reps) still holds; each hand twice.
            const each = a.name === 'dumbbell' ? 2 : 1;
            expect(lifted(back)).toBe((80 * 5 + (kgs(back)[1] ?? 0) * 5) * each);
          }
        }
        // Undo with nothing typed since gives back exactly the original numbers.
        expect(kgs(undo(there))).toEqual(kgs(base));
      });
      for (const c of KINDS) {
        if (c === b) continue;
        it(`${where} > ${c.name}: total load and Undo`, () => {
          const base = start(a);
          const third = swap(swap(base, other(b)), other(c), T2);
          // Help never counts: nothing is lifted on an assisted exercise; leaving one, the help is gone.
          if (c.assisted) expect(lifted(third)).toBe(0);
          if (a.assisted && !c.assisted) expect(kgs(third)[0]).toBeNull();
          // A plain exercise's ticked load survives a detour through assisted (the total it had).
          const plain = [a, b, c].every((k) => k.name !== 'reps-only');
          if (plain && !a.assisted && b.assisted && !c.assisted) expect(kgs(third)[0]).not.toBeNull();
          const back = undo(third);
          expect(ex(back).exerciseId).toBe(ex(base).exerciseId);
          expect(kgs(back)[0]).toBe(80);
          expect(kgs(back)[1]).toBe(62.5);
        });
      }
    }
  }
});

describe('sets lifted before a swap to an assisted exercise (the row says "lifted")', () => {
  const [barbell, , assisted] = KINDS as [Kind, Kind, Kind, Kind];
  const onAssisted = () => swap(start(barbell), assisted.pick);
  const said = (l: WorkoutLogDoc) => ex(l).sets.map((s) => liftedBeforeSwapSetIds(ex(l)).has(s.id));

  it('only the set ticked on the barbell', () => {
    const l = onAssisted();
    expect(said(l)).toEqual([true, false]);
    expect(said(completeSet(l, ex(l).sets[1]!.id, T2))).toEqual([true, false]);
  });

  it('unticked and ticked again there, its number is help: no longer "lifted", as the best counts it', () => {
    const l = onAssisted();
    const set = ex(l).sets[0]!.id;
    const open = uncompleteSet(l, set, T2);
    expect(said(open)).toEqual([false, false]);
    const again = reread(completeSet(open, set, T2));
    expect(said(again)).toEqual([false, false]);
    expect(doneBeforeSwapSetIds(ex(again)).has(set)).toBe(false);
  });

  it('nothing on an exercise that is not assisted, nor for help ticked on another assisted one', () => {
    expect(said(swap(start(barbell), other(barbell)))).toEqual([false, false]);
    expect(said(swap(start(assisted), other(assisted)))).toEqual([false, false]);
  });
});
