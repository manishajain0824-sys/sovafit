import { describe, expect, it } from 'vitest';
import {
  addDrop,
  addRound,
  addSet,
  addStraightBlock,
  addSubstituteDrop,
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
// (copies of their own last set). The superset's "+ Set" catches the shorter ones up one set at a time (3/1 -> 3/2 ->
// 3/3), then adds one to all (4/4). "Only <name>" (addSet) stays the deliberate way to make one exercise different.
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
  const uneven = (a: number, b: number) => {
    let d = straights(1, 1);
    d = joinWithNext(d, d.blocks[0]!.id, makeId);
    const sb = d.blocks[0]!;
    for (let i = 1; i < a; i++) d = addSet(d, sb.id, sb.exercises[0]!.id, makeId);
    for (let i = 1; i < b; i++) d = addSet(d, sb.id, sb.exercises[1]!.id, makeId);
    return d;
  };

  it('uneven 3 and 1: 3/2, then 3/3, then 4/4; the longest stays while the others catch up', () => {
    let d = uneven(3, 1);
    const id = d.blocks[0]!.id;
    expect(working(d, 0)).toEqual([3, 1]);
    d = valid(addRound(d, id, makeId));
    expect(working(d, 0)).toEqual([3, 2]);
    d = valid(addRound(d, id, makeId));
    expect(working(d, 0)).toEqual([3, 3]);
    d = valid(addRound(d, id, makeId));
    expect(working(d, 0)).toEqual([4, 4]);
    // Only the last exercise rests after a round.
    expect(d.blocks[0]!.exercises[0]!.sets.map((s) => s.restSeconds)).toEqual([0, 0, 0, 0]);
  });

  it('three exercises 4/2/3: the two shorter ones each get one, the longest stays', () => {
    let d = straights(1, 1, 1);
    d = joinWithNext(joinWithNext(d, d.blocks[0]!.id, makeId), d.blocks[0]!.id, makeId);
    const sb = d.blocks[0]!;
    for (let i = 1; i < 4; i++) d = addSet(d, sb.id, sb.exercises[0]!.id, makeId);
    d = addSet(d, sb.id, sb.exercises[1]!.id, makeId);
    for (let i = 1; i < 3; i++) d = addSet(d, sb.id, sb.exercises[2]!.id, makeId);
    expect(working(d, 0)).toEqual([4, 2, 3]);
    expect(working(valid(addRound(d, sb.id, makeId)), 0)).toEqual([4, 3, 4]);
  });

  it('a substitute follows its exercise: it grows only when its exercise does', () => {
    let d = uneven(3, 1);
    const sb = d.blocks[0]!;
    d = addSubstitute(d, sb.id, sb.exercises[0]!.id, pick(20), makeId);
    d = addSubstitute(d, sb.id, sb.exercises[1]!.id, pick(21), makeId);
    const subs = (x: WorkoutDoc) => x.blocks[0]!.exercises.map((e) => e.substitutes[0]!.sets.length);
    const before = subs(d);
    const out = valid(addRound(d, sb.id, makeId));
    expect(working(out, 0)).toEqual([3, 2]);
    expect(subs(out)).toEqual([before[0], before[1]! + 1]);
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

  it('at MAX_SETS: the full exercise stays, the shorter one still catches up; off only when nothing can grow', () => {
    let d = uneven(MAX_SETS, 1);
    const sb = d.blocks[0]!;
    expect(working(d, 0)).toEqual([MAX_SETS, 1]);
    expect(canAddRound(d.blocks[0]!)).toBe(true);
    for (let i = 0; i < MAX_SETS + 2; i++) d = addRound(d, sb.id, makeId);
    expect(working(valid(d), 0)).toEqual([MAX_SETS, MAX_SETS]);
    expect(canAddRound(d.blocks[0]!)).toBe(false);
    expect(addRound(d, sb.id, makeId)).toEqual(d);
  });

  it('never passes MAX_SETS when counts are even and one exercise has drops filling its rows', () => {
    let d = straights(MAX_SETS - 1, MAX_SETS - 1);
    d = joinWithNext(d, d.blocks[0]!.id, makeId);
    const sb = d.blocks[0]!;
    d = addDrop(d, sb.id, sb.exercises[0]!.id, sb.exercises[0]!.sets[0]!.id, makeId);
    expect(d.blocks[0]!.exercises[0]!.sets).toHaveLength(MAX_SETS);
    const out = valid(addRound(d, sb.id, makeId));
    expect(working(out, 0)).toEqual([MAX_SETS - 1, MAX_SETS]);
    for (const e of out.blocks[0]!.exercises) expect(e.sets.length).toBeLessThanOrEqual(MAX_SETS);
  });
});

describe('a drop set on one superset exercise (builder: "Add drop set after this")', () => {
  const ids = (d: WorkoutDoc, ei: number) => d.blocks[0]!.exercises[ei]!.sets.map((s) => s.id);
  const kinds = (d: WorkoutDoc, ei: number) => d.blocks[0]!.exercises[ei]!.sets.map((s) => (s.setType === 'drop' ? 'd' : 'n'));

  function superset() {
    const d = straights(3, 3);
    return joinWithNext(d, d.blocks[0]!.id, makeId);
  }

  it('adds one drop under A set 2 and leaves B exactly as it was', () => {
    const d = superset();
    const sb = d.blocks[0]!;
    const out = valid(addDrop(d, sb.id, sb.exercises[0]!.id, sb.exercises[0]!.sets[1]!.id, makeId));
    expect(kinds(out, 0)).toEqual(['n', 'n', 'd', 'n']);
    expect(out.blocks[0]!.exercises[1]).toEqual(d.blocks[0]!.exercises[1]);
    expect(ids(out, 1)).toEqual(ids(d, 1));
    expect(working(out, 0)).toEqual([3, 3]);
  });

  it('the next "+ Set" then adds one working set to each (A 4 + 1 drop, B 4)', () => {
    const d = superset();
    const sb = d.blocks[0]!;
    const withDrop = addDrop(d, sb.id, sb.exercises[0]!.id, sb.exercises[0]!.sets[1]!.id, makeId);
    const out = valid(addRound(withDrop, sb.id, makeId));
    expect(working(out, 0)).toEqual([4, 4]);
    expect(out.blocks[0]!.exercises[0]!.sets).toHaveLength(5);
    expect(out.blocks[0]!.exercises[1]!.sets).toHaveLength(4);
  });

  it('a drop does not go under a drop (same doc back)', () => {
    const d = superset();
    const sb = d.blocks[0]!;
    const withDrop = addDrop(d, sb.id, sb.exercises[0]!.id, sb.exercises[0]!.sets[1]!.id, makeId);
    const drop = withDrop.blocks[0]!.exercises[0]!.sets[2]!;
    expect(addDrop(withDrop, sb.id, sb.exercises[0]!.id, drop.id, makeId)).toEqual(withDrop);
  });

  it('a substitute’s drop touches only that substitute', () => {
    let d = superset();
    const sb = d.blocks[0]!;
    d = addSubstitute(d, sb.id, sb.exercises[0]!.id, pick(77), makeId);
    const a = d.blocks[0]!.exercises[0]!;
    const sub = a.substitutes[0]!;
    const out = valid(addSubstituteDrop(d, sb.id, a.id, sub.id, sub.sets[0]!.id, makeId));
    expect(out.blocks[0]!.exercises[0]!.substitutes[0]!.sets.map((x) => x.setType)).toContain('drop');
    expect(out.blocks[0]!.exercises[0]!.sets).toEqual(a.sets);
    expect(out.blocks[0]!.exercises[1]).toEqual(d.blocks[0]!.exercises[1]);
  });
});
