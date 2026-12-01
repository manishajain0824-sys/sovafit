import { describe, expect, it } from 'vitest';
import {
  addDropSet,
  dropButtonState,
  dropHint,
  dropPlan,
  lastTickedSetId,
  supersetDropHint,
  supersetDropState,
} from '../../src/logs/drops';
import { completeSetWith } from '../../src/logs/ops';
import { resolveSetValues } from '../../src/logs/prefill';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { kgToInput, toKg } from '../../src/units/units';
import { fixtureWorkout, uuid } from './fixture';

const T = (m: number) => `2026-11-05T10:${String(m).padStart(2, '0')}:00.000Z`;
const fresh = () => startLogFromWorkout(fixtureWorkout(), uuid, T(0));
const straight = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const superset = (l: WorkoutLogDoc) => l.blocks[1]!;
/** Ticks a set with its planned numbers. */
const tick = (l: WorkoutLogDoc, exIndex: [number, number], setIndex: number, minute: number, over: Partial<Record<'weightKg' | 'reps', number>> = {}) => {
  const ex = l.blocks[exIndex[0]]!.exercises[exIndex[1]]!;
  const s = ex.sets[setIndex]!;
  return completeSetWith(l, s.id, { ...resolveSetValues(ex, s.id, []), ...over }, T(minute));
};

// Straight fixture: W, 1, 2, 3, D(of 3); every working set 8-10 @ 60 kg, the drop 40 kg.
describe('lastTickedSetId', () => {
  it('is null before any tick, and ignores warm-ups', () => {
    const l = tick(fresh(), [0, 0], 0, 1);
    expect(lastTickedSetId(straight(l))).toBeNull();
  });
  it('takes the most recent tick, ties going to the later set', () => {
    let l = tick(fresh(), [0, 0], 2, 1);
    l = tick(l, [0, 0], 1, 2);
    expect(lastTickedSetId(straight(l))).toBe(straight(l).sets[1]!.id);
    l = tick(l, [0, 0], 3, 2);
    expect(lastTickedSetId(straight(l))).toBe(straight(l).sets[3]!.id);
  });
});

describe('dropButtonState / dropHint (single exercise)', () => {
  it('is ready before any tick: the drop goes after the last set (owner, 30 Nov: option 2)', () => {
    const l = fresh();
    const ex = { ...straight(l), sets: straight(l).sets.slice(0, 4) }; // W, 1, 2, 3 (no drop yet)
    const s = dropButtonState(ex, 'kg', []);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.setId).toBe(ex.sets[3]!.id);
    expect(s.plan).toMatchObject({ parentId: ex.sets[3]!.id, afterId: ex.sets[3]!.id, weightKg: 45 });
    expect(dropHint(s)).toBe('Drop set goes after set 3, your last set.');
  });

  it('with only warm-ups it says to add a set (ticking would not help)', () => {
    const l = fresh();
    const ex = { ...straight(l), sets: straight(l).sets.slice(0, 1) }; // just the warm-up
    const s = dropButtonState(ex, 'kg', []);
    expect(s).toEqual({ kind: 'blocked', reason: 'no_working_set' });
    expect(dropHint(s)).toBe('Add a set first: the drop goes after your last set.');
    const b = superset(l);
    const warmOnly = { ...b, exercises: b.exercises.map((e) => ({ ...e, sets: [{ ...e.sets[0]!, setType: 'warmup' as const }] })) };
    const ss = supersetDropState(warmOnly, 'kg', () => []);
    expect(ss).toEqual({ kind: 'blocked', reason: 'no_working_set' });
    expect(supersetDropHint(ss)).toBe('Add a set first: the drop goes after your last set.');
  });

  it('a drop set row that has no working set after it is not "the last set": it stays the last working set', () => {
    const l = tick(fresh(), [0, 0], 1, 1);
    const s = dropButtonState(straight(l), 'kg', []);
    if (s.kind !== 'ready') throw new Error('expected ready');
    // Ticking set 1 doesn't move it: still after set 3 (and its drop).
    expect(s.setId).toBe(straight(l).sets[3]!.id);
  });

  it('is disabled for an exercise without weight', () => {
    const l = tick(fresh(), [0, 0], 1, 1);
    const ex = { ...straight(l), trackingType: 'reps' as const };
    const s = dropButtonState(ex, 'kg', []);
    expect(s).toEqual({ kind: 'blocked', reason: 'not_weighted' });
    expect(dropHint(s)).toMatch(/^Drop sets need a weight/);
  });

  it('goes after the last set at 75% of its done weight rounded down, same reps', () => {
    const base = fresh();
    const l0 = { ...base, blocks: [{ ...base.blocks[0]!, exercises: [{ ...straight(base), sets: straight(base).sets.slice(0, 4) }] }, base.blocks[1]!] };
    const l = tick(l0, [0, 0], 3, 1, { weightKg: 60, reps: 7 });
    const s = dropButtonState(straight(l), 'kg', []);
    expect(s.kind).toBe('ready');
    if (s.kind !== 'ready') return;
    expect(s.after).toBe('set 3');
    expect(s.plan).toEqual({ parentId: straight(l).sets[3]!.id, afterId: straight(l).sets[3]!.id, weightKg: 45, reps: 7 });
    expect(dropHint(s)).toBe('Drop set goes after set 3, your last set.');
  });

  it("goes after the set's earlier drops, from the drop's weight", () => {
    const l = tick(fresh(), [0, 0], 3, 1);
    const s = dropButtonState(straight(l), 'kg', []);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.after).toBe("set 3's drop set");
    expect(dropHint(s)).toBe("Drop set goes after set 3's drop set, your last set.");
    expect(s.plan.afterId).toBe(straight(l).sets[4]!.id);
    expect(s.plan.weightKg).toBe(30); // 75% of the 40 kg drop
  });

  it('rounds down to 5 lb for pounds users (140 lb → 105 lb)', () => {
    const l = tick(fresh(), [0, 0], 1, 1, { weightKg: toKg(140, 'lb'), reps: 6 });
    const plan = dropPlan(straight(l), straight(l).sets[1]!.id, 'lb', []);
    expect(kgToInput(plan!.weightKg!, 'lb')).toBe(105);
    expect(plan!.reps).toBe(6);
  });

  it('is disabled when the last set is too light to drop from', () => {
    const base = fresh();
    const l0 = { ...base, blocks: [{ ...base.blocks[0]!, exercises: [{ ...straight(base), sets: straight(base).sets.slice(0, 4) }] }, base.blocks[1]!] };
    const l = tick(l0, [0, 0], 3, 1, { weightKg: toKg(5, 'lb') });
    expect(dropButtonState(straight(l), 'lb', [])).toEqual({ kind: 'blocked', reason: 'too_light' });
  });
});

describe('addDropSet', () => {
  it('adds the drop straight after the set with its numbers typed in, and drops cascade', () => {
    let l = tick(fresh(), [0, 0], 1, 1, { weightKg: toKg(140, 'lb'), reps: 6 });
    const first = straight(l).sets[1]!.id;
    l = addDropSet(l, straight(l).id, first, 'drop-1', 'lb', [], T(2));
    const sets = straight(l).sets;
    expect(sets[2]).toMatchObject({ id: 'drop-1', setType: 'drop', actualReps: 6, completedAt: null });
    expect(kgToInput(sets[2]!.actualWeightKg!, 'lb')).toBe(105);
    // Tick it; a row's Add drop set on set 1 again: a second drop after the first, 105 → 75 lb.
    l = tick(l, [0, 0], 2, 3);
    l = addDropSet(l, straight(l).id, first, 'drop-2', 'lb', [], T(4));
    expect(straight(l).sets.map((x) => x.id).slice(1, 4)).toEqual([first, 'drop-1', 'drop-2']);
    expect(kgToInput(straight(l).sets[3]!.actualWeightKg!, 'lb')).toBe(75);
  });

  it('returns the same doc when no drop is possible', () => {
    const l = fresh();
    expect(addDropSet(l, straight(l).id, straight(l).sets[0]!.id, 'd', 'kg', [], T(1))).toBe(l);
  });

  it('dropPlan keeps an empty weight when nothing is known', () => {
    const l = fresh();
    const ex = { ...straight(l), sets: straight(l).sets.map((s) => ({ ...s, target: { ...s.target, weightKg: null } })) };
    expect(dropPlan(ex, ex.sets[1]!.id, 'kg', [])).toMatchObject({ weightKg: null });
  });
});

// Superset fixture: 2 exercises × 3 rounds, all 60 kg.
describe('supersetDropState', () => {
  it('goes after the last round before any tick, every exercise can take one (owner, 30 Nov: option 2)', () => {
    const s = supersetDropState(superset(fresh()), 'kg', () => []);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.round).toBe(3);
    expect(s.choices.map((c) => c.reason)).toEqual([null, null]);
    expect(s.all).toBe(true);
    expect(s.choices.every((c) => c.plan?.weightKg === 45)).toBe(true);
    expect(supersetDropHint(s)).toBe('Drop set goes after round 3, the last round.');
  });

  it('ticks never move it: still the last round', () => {
    let l = tick(fresh(), [1, 0], 0, 1);
    l = tick(l, [1, 1], 0, 2);
    const s = supersetDropState(superset(l), 'kg', () => []);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.round).toBe(3);
  });

  it('in an uneven superset, only the exercise with a set in the last round can take one', () => {
    const l = fresh();
    const b = superset(l);
    const uneven = { ...b, exercises: [b.exercises[0]!, { ...b.exercises[1]!, sets: b.exercises[1]!.sets.slice(0, 2) }] };
    const s = supersetDropState(uneven, 'kg', () => []);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.choices.map((c) => c.reason)).toEqual([null, 'no round 3 set']);
    expect(s.all).toBe(false);
  });

  it('takes a given round (a row\'s "Add drop set after this"), ticked or not, as on the phone', () => {
    let l = tick(fresh(), [1, 0], 0, 1);
    l = tick(l, [1, 1], 2, 2);
    const s = supersetDropState(superset(l), 'kg', () => [], 1);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.round).toBe(1);
    expect(s.choices.map((c) => c.reason)).toEqual([null, null]);
    expect(s.all).toBe(true);
  });

  it('takes a round with nothing ticked in it', () => {
    const l = tick(fresh(), [1, 0], 0, 1);
    const s = supersetDropState(superset(l), 'kg', () => [], 2);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.round).toBe(2);
    expect(s.choices.map((c) => c.setId)).toEqual(superset(l).exercises.map((e) => e.sets[1]!.id));
  });

  it('blocks a round with no set in it', () => {
    expect(supersetDropState(superset(fresh()), 'kg', () => [], 9)).toEqual({ kind: 'blocked', reason: 'no_working_set' });
  });

  it('is disabled when no exercise has a weight', () => {
    const b = superset(fresh());
    const reps = { ...b, exercises: b.exercises.map((e) => ({ ...e, trackingType: 'reps' as const })) };
    const s = supersetDropState(reps, 'kg', () => []);
    expect(s).toEqual({ kind: 'blocked', reason: 'not_weighted' });
    expect(supersetDropHint(s)).toMatch(/^Drop sets need a weight/);
  });
});

describe('review cases', () => {
  it('0 kg (bodyweight on a weighted exercise) is blocked with the "needs a weight" reason, no empty drop', () => {
    const base = fresh();
    const l0 = { ...base, blocks: [{ ...base.blocks[0]!, exercises: [{ ...straight(base), sets: straight(base).sets.slice(0, 4) }] }, base.blocks[1]!] };
    const l = tick(tick(l0, [0, 0], 1, 1, { weightKg: 0, reps: 12 }), [0, 0], 3, 2, { weightKg: 0, reps: 12 });
    const s = dropButtonState(straight(l), 'kg', []);
    expect(s).toEqual({ kind: 'blocked', reason: 'not_weighted', zeroWeight: true });
    expect(dropHint(s)).toBe('Drop sets need a weight. This set has none (0).');
    expect(addDropSet(l, straight(l).id, straight(l).sets[1]!.id, 'd', 'kg', [], T(2))).toBe(l);
  });

  it('a bodyweight (reps-only) exercise has no drop', () => {
    const l = tick(fresh(), [0, 0], 1, 1);
    const ex = { ...straight(l), trackingType: 'reps' as const };
    expect(dropPlan(ex, ex.sets[1]!.id, 'kg', [])).toBeNull();
    expect(dropButtonState(ex, 'kg', [])).toEqual({ kind: 'blocked', reason: 'not_weighted' });
  });

  it("a kg coach logging a client who lifted in lb: the drop is in the coach's kg steps (135 lb → 45 kg)", () => {
    // Last time 135 lb (61.235 kg) and nothing planned: the pre-fill is last time's weight.
    const l0 = fresh();
    const ex0 = straight(l0);
    const unplanned = { ...l0, blocks: l0.blocks.map((b, bi) => (bi !== 0 ? b : { ...b, exercises: [{ ...ex0, sets: ex0.sets.map((s) => ({ ...s, target: { ...s.target, weightKg: null } })) }] })) };
    const last = [0, 1, 2].map(() => ({ setType: 'normal' as const, actualReps: 8, actualWeightKg: toKg(135, 'lb'), actualDurationS: null, actualDistanceM: null }));
    const ex = straight(unplanned);
    const l = completeSetWith(unplanned, ex.sets[1]!.id, resolveSetValues(ex, ex.sets[1]!.id, last, 'kg'), T(1));
    const s = dropButtonState(straight(l), 'kg', last);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(kgToInput(s.plan.weightKg!, 'kg')).toBe(45);
  });

  it('after deleting the last set (and its drops), the drop follows the new last set', () => {
    let l = tick(fresh(), [0, 0], 1, 1);
    l = tick(l, [0, 0], 3, 2);
    // Delete set 3 with its drop: set 2 is the last set left.
    const ex = straight(l);
    l = { ...l, blocks: l.blocks.map((b, bi) => (bi !== 0 ? b : { ...b, exercises: [{ ...ex, sets: ex.sets.slice(0, 3) }] })) };
    const s = dropButtonState(straight(l), 'kg', []);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.after).toBe('set 2');
    expect(s.plan.afterId).toBe(straight(l).sets[2]!.id);
  });

  it('superset rounds line up by working set, so a warm-up on one exercise does not shift its rounds', () => {
    const l0 = fresh();
    const b = superset(l0);
    const warm = { ...b.exercises[0]!.sets[0]!, id: 'warm', setType: 'warmup' as const };
    const block = { ...b, exercises: [{ ...b.exercises[0]!, sets: [warm, ...b.exercises[0]!.sets] }, b.exercises[1]!] };
    let l = { ...l0, blocks: [l0.blocks[0]!, block] };
    l = tick(l, [1, 0], 1, 1); // exercise 1, working set 1 (after the warm-up)
    l = tick(l, [1, 1], 0, 2); // exercise 2, working set 1
    const s = supersetDropState(superset(l), 'kg', () => [], 1);
    if (s.kind !== 'ready') throw new Error('expected ready');
    expect(s.round).toBe(1);
    expect(s.all).toBe(true);
    expect(s.choices.map((c) => c.setId)).toEqual([superset(l).exercises[0]!.sets[1]!.id, superset(l).exercises[1]!.sets[0]!.id]);
  });

  it('passes the log exercise id too, so the same exercise twice gets its own last time', () => {
    const l = tick(fresh(), [1, 0], 0, 1);
    const asked: string[] = [];
    supersetDropState(superset(l), 'kg', (_exerciseId, logExerciseId) => {
      asked.push(logExerciseId);
      return [];
    });
    expect(asked).toContain(superset(l).exercises[0]!.id);
  });
});
