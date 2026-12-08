import { describe, expect, it } from 'vitest';
import {
  addDrop,
  addRound,
  addSet,
  addStraightBlock,
  addSubstitute,
  canAddRound,
  emptyWorkout,
  joinWithNext,
  MAX_SETS,
  updateSet,
} from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';

// #42 (head coach, 8 Dec): in a superset the set counts match. Joining pads the shorter exercises to the longest
// (copies of their own last set); the superset's "+ Set" brings every exercise to the most sets + 1. "Only <name>"
// (addSet) stays the deliberate way to make one exercise different.
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let counter = 9000;
const makeId = () => ID(++counter);
const pick = (n: number): ExercisePick => ({ id: ID(n), name: `Exercise ${n}`, trackingType: 'weight_reps' });
const valid = (d: unknown) => WorkoutDoc.parse(d);
const working = (d: WorkoutDoc, bi: number) => d.blocks[bi]!.exercises.map((e) => e.sets.filter((s) => s.setType !== 'drop').length);

function straights(...sets: number[]) {
  let d = emptyWorkout(makeId, 'W');
  sets.forEach((n, i) => (d = addStraightBlock(d, pick(i + 1), makeId, n)));
  return valid(d);
}

describe('joinWithNext pads the shorter exercise to the longest', () => {
  it('3 sets then 1: the second gets two copies of its own last set', () => {
    let d = straights(3, 1);
    const b = d.blocks[1]!.exercises[0]!;
    d = updateSet(d, d.blocks[1]!.id, b.id, b.sets[0]!.id, { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: 20 });
    const out = valid(joinWithNext(d, d.blocks[0]!.id, makeId));
    expect(working(out, 0)).toEqual([3, 3]);
    const sets = out.blocks[0]!.exercises[1]!.sets;
    expect(sets.map((s) => [s.targetRepsMax, s.targetWeightKg])).toEqual([[12, 20], [12, 20], [12, 20]]);
    expect(new Set(sets.map((s) => s.id)).size).toBe(3);
    // The rest sits after each round, on the last exercise; the first goes straight on.
    expect(out.blocks[0]!.exercises[0]!.sets.map((s) => s.restSeconds)).toEqual([0, 0, 0]);
    expect(sets.every((s) => s.restSeconds > 0)).toBe(true);
  });

  it('1 then 3: the first is padded, and still goes straight on every round', () => {
    const out = valid(joinWithNext(straights(1, 3), straights(1, 3).blocks[0]!.id, makeId));
    expect(out).toBeDefined();
    const d = straights(1, 3);
    const j = valid(joinWithNext(d, d.blocks[0]!.id, makeId));
    expect(working(j, 0)).toEqual([3, 3]);
    expect(j.blocks[0]!.exercises[0]!.sets.map((s) => s.restSeconds)).toEqual([0, 0, 0]);
  });

  it('a third exercise joined to an even superset is padded too; even ones are left as they are', () => {
    let d = straights(2, 2, 4);
    d = joinWithNext(d, d.blocks[0]!.id, makeId);
    expect(working(d, 0)).toEqual([2, 2]);
    d = valid(joinWithNext(d, d.blocks[0]!.id, makeId));
    expect(working(d, 0)).toEqual([4, 4, 4]);
  });

  it('pads a substitute to the same number of sets as its exercise', () => {
    let d = straights(1, 3);
    d = addSubstitute(d, d.blocks[0]!.id, d.blocks[0]!.exercises[0]!.id, pick(9), makeId);
    const j = valid(joinWithNext(d, d.blocks[0]!.id, makeId));
    expect(j.blocks[0]!.exercises[0]!.substitutes[0]!.sets).toHaveLength(3);
  });
});

describe('the superset "+ Set" (addRound) evens the counts', () => {
  it('uneven 3 and 1 (from "Only …"): both go to 4', () => {
    let d = straights(1, 1);
    d = joinWithNext(d, d.blocks[0]!.id, makeId);
    const sb = d.blocks[0]!;
    d = addSet(d, sb.id, sb.exercises[0]!.id, makeId);
    d = addSet(d, sb.id, sb.exercises[0]!.id, makeId);
    expect(working(d, 0)).toEqual([3, 1]);
    const out = valid(addRound(d, sb.id, makeId));
    expect(working(out, 0)).toEqual([4, 4]);
    // Only the last exercise rests after a round.
    expect(out.blocks[0]!.exercises[0]!.sets.map((s) => s.restSeconds)).toEqual([0, 0, 0, 0]);
  });

  it('even supersets still grow by one each', () => {
    let d = straights(2, 2);
    d = joinWithNext(d, d.blocks[0]!.id, makeId);
    expect(working(valid(addRound(d, d.blocks[0]!.id, makeId)), 0)).toEqual([3, 3]);
  });

  it('drops do not count as sets', () => {
    let d = straights(2, 2);
    d = joinWithNext(d, d.blocks[0]!.id, makeId);
    const sb = d.blocks[0]!;
    d = addDrop(d, sb.id, sb.exercises[0]!.id, sb.exercises[0]!.sets[1]!.id, makeId);
    const out = valid(addRound(d, sb.id, makeId));
    expect(working(out, 0)).toEqual([3, 3]);
  });

  it('is off (and refused) when the round would take an exercise past MAX_SETS', () => {
    let d = straights(1, 1);
    d = joinWithNext(d, d.blocks[0]!.id, makeId);
    const sb = d.blocks[0]!;
    for (let i = 0; i < MAX_SETS - 1; i++) d = addSet(d, sb.id, sb.exercises[0]!.id, makeId);
    expect(working(d, 0)).toEqual([MAX_SETS, 1]);
    expect(canAddRound(d.blocks[0]!)).toBe(false);
    expect(addRound(d, sb.id, makeId)).toEqual(d);
  });
});
