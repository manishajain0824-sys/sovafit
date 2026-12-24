import { describe, expect, it } from 'vitest';
import { advanceAfterTick, exerciseStop, jumpStop, loggerStops, nextStop, openingStop, prevStop, stopRounds, stopSetIds, stopCurrentSetIds, tickedSetStop } from '../../src/logs/logger-v2';
import { addLoggerDrop, loggerDropButton, stopDropBase } from '../../src/logs/logger-v2';
import { completeSet } from '../../src/logs/ops';
import { addDropSet } from '../../src/logs/drops';
import { addLogSet } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { fixtureWorkout, uuid } from './fixture';

// The superset pager with UNEVEN sets (22 Dec, the "same set twice" report). MJ chose "A: show it once": when the same
// exercise would come up two or more times in a row, that is ONE screen (its first round is the screen's key); its sets
// list stays whole, the outline and "Round X of Y" follow the first open set. Spec: ~/sovafit-ops/checks/superset-repeat-fix-luis-spec.md
const T0 = '2026-12-22T10:00:00.000Z';
const fresh = () => startLogFromWorkout(fixtureWorkout(), uuid, T0);
const ORDER = [0, 1];
const label = (l: WorkoutLogDoc) => loggerStops(l, [1]).map((s) => `B${s.exerciseIndex + 1}r${s.round}`);
const add = (l: WorkoutLogDoc, exerciseIndex: number) => addLogSet(l, l.blocks[1]!.exercises[exerciseIndex]!.id, uuid, T0);
/** The same exercise on two steps in a row = the repeated list the client saw. */
const repeats = (l: WorkoutLogDoc) => loggerStops(l, ORDER).filter((s, i, all) => i > 0 && s.blockIndex === all[i - 1]!.blockIndex && s.exerciseIndex === all[i - 1]!.exerciseIndex).map((s) => `B${s.exerciseIndex + 1}r${s.round}`);

/** Builds a superset of exercises with the given number of sets each (the fixture's superset block 1 grown or cut). */
const shaped = (counts: number[]): WorkoutLogDoc => {
  let l = fresh();
  const ss = l.blocks[1]!;
  const exercises = counts.map((n, i) => {
    const base = ss.exercises[i % ss.exercises.length]!;
    const sets = Array.from({ length: n }, (_, k) => ({ ...base.sets[k % base.sets.length]!, id: uuid() }));
    return { ...base, id: uuid(), sets };
  });
  l = { ...l, blocks: [l.blocks[0]!, { ...ss, exercises }] };
  return l;
};
const names = (l: WorkoutLogDoc) => loggerStops(l, ORDER).filter((s) => s.blockIndex === 1).map((s) => `E${s.exerciseIndex + 1}r${s.round}`);

describe('the spec table: one screen when the same exercise comes up twice or more in a row', () => {
  it.each([
    ['3, 4 (MJ\'s)', [3, 4], ['E1r1', 'E2r1', 'E1r2', 'E2r2', 'E1r3', 'E2r3']],
    ['4, 3', [4, 3], ['E1r1', 'E2r1', 'E1r2', 'E2r2', 'E1r3', 'E2r3', 'E1r4']],
    ['3, 5', [3, 5], ['E1r1', 'E2r1', 'E1r2', 'E2r2', 'E1r3', 'E2r3']],
    ['5, 3', [5, 3], ['E1r1', 'E2r1', 'E1r2', 'E2r2', 'E1r3', 'E2r3', 'E1r4']],
    ['3, 3, 4', [3, 3, 4], ['E1r1', 'E2r1', 'E3r1', 'E1r2', 'E2r2', 'E3r2', 'E1r3', 'E2r3', 'E3r3']],
    ['3, 4, 4', [3, 4, 4], ['E1r1', 'E2r1', 'E3r1', 'E1r2', 'E2r2', 'E3r2', 'E1r3', 'E2r3', 'E3r3', 'E2r4', 'E3r4']],
    ['3, 5, 3', [3, 5, 3], ['E1r1', 'E2r1', 'E3r1', 'E1r2', 'E2r2', 'E3r2', 'E1r3', 'E2r3', 'E3r3', 'E2r4']],
  ])('%s', (_n, counts, expected) => {
    expect(names(shaped(counts))).toEqual(expected);
    expect(repeats(shaped(counts))).toEqual([]);
  });
  it('even sets are unchanged', () => {
    expect(label(fresh())).toEqual(['B1r1', 'B2r1', 'B1r2', 'B2r2', 'B1r3', 'B2r3']);
  });
  it('a drop row on B2 does not make a round of its own', () => {
    const l = fresh();
    const b2 = l.blocks[1]!.exercises[1]!;
    const withDrop = addDropSet(l, b2.id, b2.sets[b2.sets.length - 1]!.id, uuid(), 'kg', [], T0);
    expect(label(withDrop)).toEqual(label(fresh()));
  });
  it('Next walks every screen once and ends; Prev comes back to the one screen', () => {
    const l = shaped([3, 4]);
    const all = loggerStops(l, ORDER);
    const seen = [all[0]!];
    for (let s = nextStop(l, ORDER, all[0]!); s; s = nextStop(l, ORDER, s)) seen.push(s);
    expect(seen).toEqual(all);
    const last = all[all.length - 1]!;
    expect(prevStop(l, ORDER, last)).toEqual(all[all.length - 2]);
  });
});

describe('the one screen (3, 4): its sets, outline and "Round X of Y"', () => {
  const l0 = shaped([3, 4]);
  const screen = () => loggerStops(l0, ORDER).filter((s) => s.blockIndex === 1 && s.exerciseIndex === 1).pop()!;
  const ex2 = (l: WorkoutLogDoc) => l.blocks[1]!.exercises[1]!;
  const tickSets = (l: WorkoutLogDoc, upTo: number) => ex2(l).sets.slice(0, upTo).reduce((acc, s) => completeSet(acc, s.id, T0), l);
  it('Y is the largest number of sets; X and the outline follow the first open set', () => {
    expect(stopRounds(l0, screen())).toEqual({ round: 3, rounds: 4 });
    expect(stopCurrentSetIds(l0, screen())).toEqual([ex2(l0).sets[2]!.id]);
    const t3 = tickSets(l0, 3);
    expect(stopRounds(t3, screen())).toEqual({ round: 4, rounds: 4 });
    expect(stopCurrentSetIds(t3, screen())).toEqual([ex2(t3).sets[3]!.id]);
  });
  it('all ticked: the last set is the current one', () => {
    const t4 = tickSets(l0, 4);
    expect(stopRounds(t4, screen())).toEqual({ round: 4, rounds: 4 });
    expect(stopCurrentSetIds(t4, screen())).toEqual([ex2(t4).sets[3]!.id]);
  });
  it('the screen holds sets 3 and 4', () => {
    expect(stopSetIds(l0, screen())).toEqual([ex2(l0).sets[2]!.id, ex2(l0).sets[3]!.id]);
  });
  it('after set 3 the screen stays; after set 4 it moves on', () => {
    const t3 = tickSets(l0, 3);
    expect(advanceAfterTick(t3, ORDER, screen(), ex2(t3).sets[2]!.id)).toBeNull();
    const t4 = tickSets(l0, 4);
    // The other exercise has all its sets left (MJ, 24 Dec: the next exercise with sets left).
    expect(advanceAfterTick(t4, ORDER, screen(), ex2(t4).sets[3]!.id)).toEqual({ blockIndex: 1, exerciseIndex: 0, round: 1 });
  });
  it('the overview jump, the opening step and a lock-screen tick all land on the one screen', () => {
    const t2 = tickSets(l0, 2);
    expect(jumpStop(t2, ORDER, 1, 1)).toEqual(screen());
    expect(tickedSetStop(l0, ORDER, ex2(l0).sets[3]!.id)).toEqual(screen());
    expect(tickedSetStop(l0, ORDER, ex2(l0).sets[2]!.id)).toEqual(screen());
    expect(exerciseStop(t2, 1, 1)).toEqual(screen());
    const e1 = t2.blocks[1]!.exercises[0]!;
    const all12 = e1.sets.reduce((acc, x) => completeSet(acc, x.id, T0), t2);
    expect(openingStop(all12, ORDER, 1)).toEqual(screen());
  });
  it('+ Add set grows the same screen (Y goes up) and makes no new screen', () => {
    const grown = add(l0, 1);
    expect(loggerStops(grown, ORDER)).toEqual(loggerStops(l0, ORDER));
    expect(stopRounds(grown, screen()).rounds).toBe(5);
    expect(stopSetIds(grown, screen())).toHaveLength(3);
  });
  it('the steps never change a set: ticks stay as they were (no volume, PR or badge code is touched)', () => {
    const t = tickSets(l0, 3);
    loggerStops(t, ORDER);
    expect(t.blocks[1]!.exercises[1]!.sets.map((x) => x.completedAt)).toEqual([T0, T0, T0, null]);
  });
});

describe('Add set after a set to failure (22 Dec: "Set 4")', () => {
  it('copies reps, weight and rest but is not to failure', () => {
    let l = fresh();
    const ex = l.blocks[1]!.exercises[1]!;
    const lastId = ex.sets[ex.sets.length - 1]!.id;
    l = { ...l, blocks: l.blocks.map((b, bi) => (bi !== 1 ? b : { ...b, exercises: b.exercises.map((e) => (e.id !== ex.id ? e : { ...e, sets: e.sets.map((s) => (s.id === lastId ? { ...s, target: { ...s.target, toFailure: true } } : s)) })) })) };
    const grown = add(l, 1);
    const sets = grown.blocks[1]!.exercises[1]!.sets;
    const before = l.blocks[1]!.exercises[1]!.sets;
    expect(sets).toHaveLength(before.length + 1);
    expect(sets[sets.length - 1]!.target).toEqual({ ...before[before.length - 1]!.target, toFailure: false });
    expect(sets[before.length - 1]!.target.toFailure).toBe(true);
  });
});

describe('Drop set on the one screen (3, 4)', () => {
  const l0 = shaped([3, 4]);
  const screen = () => loggerStops(l0, ORDER).filter((s) => s.blockIndex === 1 && s.exerciseIndex === 1).pop()!;
  const sets = (l: WorkoutLogDoc) => l.blocks[1]!.exercises[1]!.sets;
  it('set 3 ticked, set 4 open: the drop goes under the ticked set 3, as before the merge', () => {
    const t = completeSet(shapedTicked(l0, 2), sets(l0)[2]!.id, T0);
    expect(stopDropBase(t, screen(), sets(t)[2]!.id)).toBe(sets(t)[2]!.id);
  });
  it('nothing ticked on the screen: under the first working set of the outlined round', () => {
    expect(stopDropBase(l0, screen(), null)).toBe(sets(l0)[2]!.id);
  });
  it('a set ticked on another screen is ignored', () => {
    expect(stopDropBase(l0, screen(), l0.blocks[1]!.exercises[0]!.sets[0]!.id)).toBe(sets(l0)[2]!.id);
  });
});
const shapedTicked = (l: WorkoutLogDoc, n: number) => sets_(l).slice(0, n).reduce((acc, s) => completeSet(acc, s.id, T0), l);
const sets_ = (l: WorkoutLogDoc) => l.blocks[1]!.exercises[1]!.sets;

/** Tick the set, tap Drop set, tick that drop, tap Drop set again: the two drops sit under the ticked set, before the next open one. */
describe('Drop set twice in a row (the ticked drop is the one to drop from)', () => {
  const kinds = (ex: { sets: Array<{ setType: string }> }) => ex.sets.map((x) => x.setType[0]).join('');
  it.each([
    ['set 3 of the 3/4 screen', 2],
    ['set 4 of the 3/4 screen', 3],
  ])('merged superset screen: %s', (_n, k) => {
    let l = shaped([3, 4]);
    const exId = l.blocks[1]!.exercises[1]!.id;
    const stop = loggerStops(l, ORDER).filter((s) => s.blockIndex === 1 && s.exerciseIndex === 1).pop()!;
    const ids = () => l.blocks[1]!.exercises[1]!.sets.map((x) => x.id);
    const exOf = () => l.blocks[1]!.exercises[1]!;
    // everything before the chosen set is ticked, as on the phone
    for (let i = 0; i <= k; i += 1) l = completeSet(l, ids()[i]!, T0);
    const base = ids()[k]!;
    let ticked: string | null = base;
    for (let n = 0; n < 2; n += 1) {
      const btn = loggerDropButton(exOf(), 'lb', [], stopDropBase(l, stop, ticked), ticked);
      expect(btn).toEqual({ show: true, afterSetId: n === 0 ? base : ticked });
      const newId = uuid();
      l = addLoggerDrop(l, exId, (btn as { afterSetId: string }).afterSetId, newId, 'lb', [], T0);
      l = completeSet(l, newId, T0);
      ticked = newId;
    }
    const sets = exOf().sets;
    const at = sets.findIndex((x) => x.id === base);
    expect(sets.slice(at + 1, at + 3).map((x) => x.setType)).toEqual(['drop', 'drop']);
    expect(kinds(exOf()).length).toBe(4 + 2);
  });
  it('a single exercise: the second drop goes under the first', () => {
    let l = fresh();
    const exId = l.blocks[0]!.exercises[0]!.id;
    const exOf = () => l.blocks[0]!.exercises[0]!;
    const base = exOf().sets[1]!.id; // the first working set (set 0 is a warm-up)
    l = completeSet(l, base, T0);
    for (let n = 0; n < 2; n += 1) {
      const btn = loggerDropButton(exOf(), 'lb', []);
      expect(btn.show).toBe(true);
      const newId = uuid();
      l = addLoggerDrop(l, exId, (btn as { afterSetId: string }).afterSetId, newId, 'lb', [], T0);
      l = completeSet(l, newId, T0);
    }
    const at = exOf().sets.findIndex((x) => x.id === base);
    expect(exOf().sets.slice(at + 1, at + 3).map((x) => x.setType)).toEqual(['drop', 'drop']);
  });
});
