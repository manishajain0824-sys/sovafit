import { describe, expect, it } from 'vitest';
import { addLogDrop, completeSetWith, updateActual } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import {
  addLogRound,
  canRemoveLogSet,
  removalHasTicks,
  removeLogSets,
  restoreLogSets,
  roundRemoval,
  setRemoval,
} from '../../src/logs/set-removal';
import { startLogFromWorkout } from '../../src/logs/start';
import { EMPTY_VALUES } from '../../src/logs/prefill';
import { fixtureWorkout, uuid } from './fixture';

const T0 = '2026-11-05T10:00:00.000Z';
const T1 = '2026-11-05T10:05:00.000Z';
const fresh = () => startLogFromWorkout(fixtureWorkout(), uuid, T0);
const straight = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const ids = (l: WorkoutLogDoc) => straight(l).sets.map((s) => s.id);

describe('setRemoval / removeLogSets / restoreLogSets', () => {
  it('removes a working set with its drops, and Undo puts them back in place with numbers and tick', () => {
    let l = fresh();
    const set3 = straight(l).sets[3]!;
    l = updateActual(l, set3.id, { actualWeightKg: 62.5, actualReps: 9 });
    l = completeSetWith(l, set3.id, { ...EMPTY_VALUES, weightKg: 62.5, reps: 9 }, T1);
    const before = l;
    const r = setRemoval(straight(l), set3.id)!;
    expect(r.index).toBe(3);
    expect(r.sets.map((s) => s.setType)).toEqual(['normal', 'drop']);
    l = removeLogSets(l, [r], T1);
    expect(ids(l)).toEqual(ids(before).slice(0, 3));
    const back = restoreLogSets(l, [r], T1);
    expect(straight(back).sets).toEqual(straight(before).sets);
    expect(back.revision).toBe(l.revision + 1);
  });

  it('removes only the drop when a drop is deleted', () => {
    const l = fresh();
    const r = setRemoval(straight(l), straight(l).sets[4]!.id)!;
    expect(r.sets).toHaveLength(1);
  });

  it("won't take an exercise's last set", () => {
    let l = fresh();
    const ex = straight(l);
    for (const s of ex.sets.slice(0, 3)) l = removeLogSets(l, [setRemoval(straight(l), s.id)!], T1);
    // Only working set 3 (and its drop) left.
    expect(canRemoveLogSet(straight(l), straight(l).sets[0]!.id)).toBe(false);
    expect(setRemoval(straight(l), straight(l).sets[0]!.id)).toBeNull();
    expect(canRemoveLogSet(straight(l), straight(l).sets[1]!.id)).toBe(true);
  });

  it('skips a removal that is already back, and returns the same doc', () => {
    const l = fresh();
    const r = setRemoval(straight(l), straight(l).sets[1]!.id)!;
    expect(restoreLogSets(l, [r], T1)).toBe(l);
  });

  it('puts a set back at the end when the exercise got shorter meanwhile', () => {
    let l = fresh();
    const r = setRemoval(straight(l), straight(l).sets[3]!.id)!;
    l = removeLogSets(l, [r], T1);
    l = removeLogSets(l, [setRemoval(straight(l), straight(l).sets[2]!.id)!], T1);
    const back = restoreLogSets(l, [r], T1);
    expect(straight(back).sets.slice(-2).map((s) => s.id)).toEqual(r.sets.map((s) => s.id));
  });
});

describe('superset rounds', () => {
  it('roundRemoval takes each exercise\'s set in that round, and Undo restores them', () => {
    const l = fresh();
    const block = l.blocks[1]!;
    const r = roundRemoval(block, 2)!;
    expect(r.map((x) => x.sets[0]!.id)).toEqual(block.exercises.map((e) => e.sets[1]!.id));
    expect(removalHasTicks(r)).toBe(false);
    const gone = removeLogSets(l, r, T1);
    expect(gone.blocks[1]!.exercises.map((e) => e.sets.length)).toEqual([2, 2]);
    expect(restoreLogSets(gone, r, T1).blocks[1]).toEqual(block);
  });

  it('roundRemoval refuses the only round', () => {
    let l = fresh();
    for (let i = 0; i < 2; i += 1) l = removeLogSets(l, roundRemoval(l.blocks[1]!, 1)!, T1);
    expect(roundRemoval(l.blocks[1]!, 1)).toBeNull();
  });

  it('removalHasTicks sees a ticked set or drop', () => {
    let l = fresh();
    const b = l.blocks[1]!;
    l = addLogDrop(l, b.exercises[0]!.id, b.exercises[0]!.sets[0]!.id, () => 'd1', T1);
    l = completeSetWith(l, 'd1', EMPTY_VALUES, T1);
    expect(removalHasTicks(roundRemoval(l.blocks[1]!, 1)!)).toBe(true);
  });

  it('addLogRound lines uneven exercises up and adds one round', () => {
    let l = fresh();
    l = removeLogSets(l, [setRemoval(l.blocks[1]!.exercises[1]!, l.blocks[1]!.exercises[1]!.sets[2]!.id)!], T1);
    l = addLogRound(l, l.blocks[1]!.id, uuid, T1);
    expect(l.blocks[1]!.exercises.map((e) => e.sets.length)).toEqual([4, 4]);
  });
});
