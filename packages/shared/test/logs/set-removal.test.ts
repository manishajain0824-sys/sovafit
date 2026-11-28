import { describe, expect, it } from 'vitest';
import { addLogDrop, addLogSet, completeSetWith, updateActual } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import {
  addLogRound,
  canRemoveLogSet,
  removalHasTicks,
  removeLogSets,
  restoreFits,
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

describe('Undo anchors on the set before (review S1)', () => {
  it('delete set 2, add a drop to set 1, Undo: set 2 comes back after set 1\'s new drop', () => {
    // Straight fixture: W, 1, 2, 3, D(of 3).
    let l = fresh();
    const [w, s1, s2, s3, d3] = straight(l).sets.map((s) => s.id);
    const r = setRemoval(straight(l), s2!)!;
    expect(r.afterId).toBe(s1);
    l = removeLogSets(l, [r], T1);
    l = addLogDrop(l, straight(l).id, s1!, () => 'new-drop', T1);
    const back = restoreLogSets(l, [r], T1);
    expect(ids(back)).toEqual([w, s1, 'new-drop', s2, s3, d3]);
  });

  it('a deleted drop comes back straight after the set it followed', () => {
    let l = fresh();
    const [w, s1, s2, s3, d3] = straight(l).sets.map((s) => s.id);
    const r = setRemoval(straight(l), d3!)!;
    expect(r.afterId).toBe(s3);
    l = removeLogSets(l, [r], T1);
    l = addLogDrop(l, straight(l).id, s1!, () => 'other', T1);
    expect(ids(restoreLogSets(l, [r], T1))).toEqual([w, s1, 'other', s2, s3, d3]);
  });

  it('falls back to the old place when the set before is gone too', () => {
    let l = fresh();
    const r = setRemoval(straight(l), straight(l).sets[2]!.id)!;
    l = removeLogSets(l, [r], T1);
    l = removeLogSets(l, [setRemoval(straight(l), straight(l).sets[1]!.id)!], T1);
    // W, 3, D left: set 2 goes back at its old place (2) but never between set 3 and its drop.
    const back = restoreLogSets(l, [r], T1);
    expect(straight(back).sets.map((s) => s.setType)).toEqual(['warmup', 'normal', 'drop', 'normal']);
    expect(straight(back).sets[3]!.id).toBe(r.sets[0]!.id);
  });

  it('skips a lone drop whose set is gone: a drop never comes back under another set', () => {
    let l = fresh();
    const d3 = straight(l).sets[4]!.id;
    const dropOnly = setRemoval(straight(l), d3)!;
    l = removeLogSets(l, [dropOnly], T1);
    // Then set 3 itself goes (no drops left with it).
    l = removeLogSets(l, [setRemoval(straight(l), straight(l).sets[3]!.id)!], T1);
    expect(restoreLogSets(l, [dropOnly], T1)).toBe(l);
    // A legacy removal (no afterId) of a drop is skipped the same way when its old place isn't after a set of its own.
    const legacy = { logExerciseId: dropOnly.logExerciseId, index: dropOnly.index, sets: dropOnly.sets };
    expect(restoreLogSets(l, [legacy], T1)).toBe(l);
  });

  it('works with a removal made before afterId existed (index only)', () => {
    let l = fresh();
    const full = setRemoval(straight(l), straight(l).sets[3]!.id)!;
    const old = { logExerciseId: full.logExerciseId, index: full.index, sets: full.sets };
    l = removeLogSets(l, [old], T1);
    expect(straight(restoreLogSets(l, [old], T1)).sets[3]!.id).toBe(old.sets[0]!.id);
  });
});

describe('Undo respects the set cap (review S2)', () => {
  it('refuses a restore that would take an exercise past 30 sets, and restoreFits says why', () => {
    let l = fresh();
    const r = setRemoval(straight(l), straight(l).sets[1]!.id)!;
    l = removeLogSets(l, [r], T1);
    while (straight(l).sets.length < 30) l = addLogSet(l, straight(l).id, uuid, T1);
    expect(restoreFits(l, [r])).toEqual({ ok: false, logExerciseId: straight(l).id });
    expect(restoreLogSets(l, [r], T1)).toBe(l);
  });

  it('restoreFits is ok when there is room', () => {
    const l = fresh();
    const r = setRemoval(straight(l), straight(l).sets[1]!.id)!;
    expect(restoreFits(removeLogSets(l, [r], T1), [r])).toEqual({ ok: true });
  });
});

describe('an exercise keeps at least 1 working set', () => {
  it("won't delete the last working set even with a warm-up left", () => {
    let l = fresh();
    // W, 1, 2, 3, D → delete 1 and 2: W, 3, D.
    for (const i of [1, 1]) l = removeLogSets(l, [setRemoval(straight(l), straight(l).sets[i]!.id)!], T1);
    expect(straight(l).sets.map((s) => s.setType)).toEqual(['warmup', 'normal', 'drop']);
    expect(canRemoveLogSet(straight(l), straight(l).sets[1]!.id)).toBe(false);
    expect(canRemoveLogSet(straight(l), straight(l).sets[0]!.id)).toBe(true);
  });
});

describe('superset rounds skip warm-ups', () => {
  it('roundRemoval and addLogRound count working sets only', () => {
    const l0 = fresh();
    const b = l0.blocks[1]!;
    const warm = { ...b.exercises[0]!.sets[0]!, id: 'warm', setType: 'warmup' as const };
    const block = { ...b, exercises: [{ ...b.exercises[0]!, sets: [warm, ...b.exercises[0]!.sets] }, b.exercises[1]!] };
    let l = { ...l0, blocks: [l0.blocks[0]!, block] };
    const r = roundRemoval(l.blocks[1]!, 1)!;
    expect(r.map((x) => x.sets[0]!.id)).toEqual([block.exercises[0]!.sets[1]!.id, block.exercises[1]!.sets[0]!.id]);
    l = addLogRound(l, block.id, uuid, T1);
    expect(l.blocks[1]!.exercises.map((e) => e.sets.filter((s) => s.setType === 'normal').length)).toEqual([4, 4]);
  });
});
