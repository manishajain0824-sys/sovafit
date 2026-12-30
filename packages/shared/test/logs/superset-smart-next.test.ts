import { describe, expect, it } from 'vitest';
import { advanceAfterTick, loggerStops, openingStop, supersetNextStep, type Stop } from '../../src/logs/logger-v2';
import { addLogDrop, completeSet, removeLogSet, uncompleteSet } from '../../src/logs/ops';
import type { LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { fixtureWorkout, uuid } from './fixture';

// MJ, 24 Dec 2026: after a tick in a superset, go to the next exercise that still has sets left, at its first unticked
// set; never to a set that's done. Spec: ~/sovafit-ops/feedback/2026-12-24-superset-smart-next/APPROVED.md
const T0 = '2026-12-24T10:00:00.000Z';
const S = (blockIndex: number, exerciseIndex: number, round: number): Stop => ({ blockIndex, exerciseIndex, round });
/** The superset page first, the straight page after it. */
const SS_FIRST = [1, 0];
/** The superset is the last page. */
const SS_LAST = [0, 1];

/** A superset (block 1) whose exercises have these many working sets; "w2" = a warm-up ahead of 2 working sets. */
function superset(...shape: Array<number | string>): WorkoutLogDoc {
  const l = startLogFromWorkout(fixtureWorkout(), uuid, T0);
  const ss = l.blocks[1]!;
  const exercises = shape.map((s, i) => {
    const base = ss.exercises[i % ss.exercises.length]!;
    const one = base.sets.find((x) => x.setType === 'normal')!;
    const warm = typeof s === 'string';
    const count = warm ? Number(s.slice(1)) : s;
    const make = (setType: LogSetDoc['setType']): LogSetDoc => ({ ...one, id: uuid(), setType, completedAt: null });
    return { ...base, id: uuid(), sets: [...(warm ? [make('warmup')] : []), ...Array.from({ length: count }, () => make('normal'))] };
  });
  return { ...l, blocks: [l.blocks[0]!, { ...ss, exercises }] };
}
const ex = (l: WorkoutLogDoc, e: number) => l.blocks[1]!.exercises[e]!;
const id = (l: WorkoutLogDoc, e: number, s: number) => ex(l, e).sets[s]!.id;
const tick = (l: WorkoutLogDoc, ...at: Array<[number, number]>) => at.reduce((acc, [e, s]) => completeSet(acc, id(acc, e, s), T0), l);
const tickExercise = (l: WorkoutLogDoc, e: number) => tick(l, ...ex(l, e).sets.map((_, s): [number, number] => [e, s]));
/** Adds a drop under set `s` of exercise `e` (after any it has). */
const drop = (l: WorkoutLogDoc, e: number, s: number) => addLogDrop(l, ex(l, e).id, id(l, e, s), uuid, T0);

/** Ticks a set on a screen and says where the logger goes. */
function tickOn(l: WorkoutLogDoc, at: Stop, e: number, s: number, order = SS_FIRST): [WorkoutLogDoc, Stop | null] {
  const next = tick(l, [e, s]);
  return [next, advanceAfterTick(next, order, at, id(next, e, s))];
}

describe('after a tick in a superset: the next exercise with sets left', () => {
  it('A1 B1 A2 B2 goes on as before, then to the next part', () => {
    let l = superset(2, 2);
    const seen: Array<Stop | null> = [];
    let at: Stop = S(1, 0, 1);
    for (const [e, s] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
      const [next, to] = tickOn(l, at, e, s);
      seen.push(to);
      l = next;
      if (to) at = to;
    }
    expect(seen).toEqual([S(1, 1, 1), S(1, 0, 2), S(1, 1, 2), S(0, 0, 1)]);
  });

  it('B1 first goes back to A1, then A1 goes to B2', () => {
    const [l, to] = tickOn(superset(2, 2), S(1, 1, 1), 1, 0);
    expect(to).toEqual(S(1, 0, 1));
    expect(tickOn(l, S(1, 0, 1), 0, 0)[1]).toEqual(S(1, 1, 2));
  });

  it('A1 and A2 by hand: B1, then B2, then the next part', () => {
    let l = tick(superset(2, 2), [0, 0]);
    let to: Stop | null;
    [l, to] = tickOn(l, S(1, 0, 2), 0, 1);
    expect(to).toEqual(S(1, 1, 1));
    [l, to] = tickOn(l, S(1, 1, 1), 1, 0);
    expect(to).toEqual(S(1, 1, 2));
    expect(tickOn(l, S(1, 1, 2), 1, 1)[1]).toEqual(S(0, 0, 1));
  });

  it('three exercises, the middle one skipped: it comes up after the wrap', () => {
    let l = superset(2, 2, 2);
    let to: Stop | null;
    l = tick(l, [0, 0]);
    // C1 done with B skipped: A2 (the wrap), then B1 (not B2), then C2, then B2.
    [l, to] = tickOn(l, S(1, 2, 1), 2, 0);
    expect(to).toEqual(S(1, 0, 2));
    [l, to] = tickOn(l, S(1, 0, 2), 0, 1);
    expect(to).toEqual(S(1, 1, 1));
    [l, to] = tickOn(l, S(1, 1, 1), 1, 0);
    expect(to).toEqual(S(1, 2, 2));
    expect(tickOn(l, S(1, 2, 2), 2, 1)[1]).toEqual(S(1, 1, 2));
  });

  it('three exercises, the middle one done: it is passed over', () => {
    const l = tickExercise(superset(2, 2, 2), 1);
    expect(tickOn(l, S(1, 0, 1), 0, 0)[1]).toEqual(S(1, 2, 1));
  });

  it('uneven sets: the longer one alone is one screen, and it stays there until all are ticked', () => {
    let l = tick(superset(3, 5), [0, 0], [1, 0], [0, 1], [1, 1]);
    let to: Stop | null;
    [l, to] = tickOn(l, S(1, 0, 3), 0, 2);
    expect(to).toEqual(S(1, 1, 3));
    [l, to] = tickOn(l, S(1, 1, 3), 1, 2);
    expect(to).toBeNull();
    [l, to] = tickOn(l, S(1, 1, 3), 1, 3);
    expect(to).toBeNull();
    expect(tickOn(l, S(1, 1, 3), 1, 4)[1]).toEqual(S(0, 0, 1));
  });

  it('the one screen done ahead of the rest goes back to its own earlier set when the others are done', () => {
    let l = tickExercise(superset(3, 5), 0);
    l = tick(l, [1, 0], [1, 2], [1, 3]);
    expect(tickOn(l, S(1, 1, 3), 1, 4)[1]).toEqual(S(1, 1, 2));
  });

  it('an exercise with no sets is passed over', () => {
    expect(tickOn(superset(2, 0, 2), S(1, 0, 1), 0, 0)[1]).toEqual(S(1, 2, 1));
    expect(tickOn(superset(2, 0), S(1, 0, 1), 0, 0)[1]).toEqual(S(1, 0, 2));
  });

  it('warm-ups belong to round 1: one only one side has goes to the partner first, and one left counts as sets left', () => {
    const [l, to] = tickOn(superset('w2', 2), S(1, 0, 1), 0, 0);
    expect(to).toEqual(S(1, 1, 1));
    expect(tickOn(l, S(1, 0, 1), 0, 1)[1]).toEqual(S(1, 1, 1));
    const skipped = tick(superset('w2', 2), [0, 1], [0, 2]);
    expect(tickOn(skipped, S(1, 1, 1), 1, 0)[1]).toEqual(S(1, 0, 1));
  });

  it('a set unticked again is sets left again', () => {
    let l = tick(superset(2, 2), [0, 0], [1, 0], [0, 1]);
    l = uncompleteSet(l, id(l, 0, 0), T0);
    expect(tickOn(l, S(1, 1, 2), 1, 1)[1]).toEqual(S(1, 0, 1));
    // The ticked set itself taken back: no move.
    const back = uncompleteSet(tick(l, [1, 1]), id(l, 1, 1), T0);
    expect(advanceAfterTick(back, SS_FIRST, S(1, 1, 2), id(back, 1, 1))).toBeNull();
  });

  it('on the last page: null once everything in it is ticked, else the set left', () => {
    const l = tick(superset(2, 2), [0, 0], [1, 0], [0, 1]);
    expect(tickOn(l, S(1, 1, 2), 1, 1, SS_LAST)[1]).toBeNull();
    expect(tickOn(superset(2, 2), S(1, 1, 2), 1, 1, SS_LAST)[1]).toEqual(S(1, 0, 1));
  });

  it('everything in the superset ticked: the next part, from any of its screens', () => {
    const l = tick(superset(2, 2), [1, 0], [0, 1], [1, 1]);
    expect(tickOn(l, S(1, 0, 1), 0, 0)[1]).toEqual(S(0, 0, 1));
  });

  it('never lands on a screen with nothing to do, whatever the order of ticks', () => {
    // Every order of ticks of a 2 + 3 superset, ticking each set on the screen that holds it.
    const orders = (left: Array<[number, number]>): Array<Array<[number, number]>> =>
      left.length === 0 ? [[]] : left.flatMap((x, i) => orders([...left.slice(0, i), ...left.slice(i + 1)]).map((rest) => [x, ...rest]));
    const base = superset(2, 3);
    const screens = loggerStops(base, [1]);
    for (const order of orders([[0, 0], [0, 1], [1, 0], [1, 1], [1, 2]])) {
      let l = base;
      for (const [e, s] of order) {
        const at = screens.filter((x) => x.exerciseIndex === e && x.round <= s + 1).pop()!;
        let to: Stop | null;
        [l, to] = tickOn(l, at, e, s);
        if (!to || to.blockIndex === 0) continue;
        const own = screens.filter((x) => x.exerciseIndex === to.exerciseIndex);
        const until = own[own.findIndex((x) => x.round === to.round) + 1]?.round ?? Infinity;
        expect(ex(l, to.exerciseIndex).sets.some((x, i) => i + 1 >= to.round && i + 1 < until && x.completedAt === null)).toBe(true);
      }
    }
  });
});

describe('drop sets (MJ: "make sure it accounts for drop sets")', () => {
  it('stays while the set has a drop left; the last drop moves on', () => {
    let l = drop(drop(superset(2, 2), 0, 0), 0, 0);
    let to: Stop | null;
    [l, to] = tickOn(l, S(1, 0, 1), 0, 0);
    expect(to).toBeNull();
    [l, to] = tickOn(l, S(1, 0, 1), 0, 1);
    expect(to).toBeNull();
    expect(tickOn(l, S(1, 0, 1), 0, 2)[1]).toEqual(S(1, 1, 1));
  });

  it('a drop left is sets left: the move back opens the screen with that drop', () => {
    // A: set 1 ticked, its drop not, set 2 ticked. B1 goes to A's round 1.
    let l = drop(superset(2, 2), 0, 0);
    l = tick(l, [0, 0], [0, 2]);
    expect(tickOn(l, S(1, 1, 1), 1, 0)[1]).toEqual(S(1, 0, 1));
  });

  it('a drop added after the tick: no move from here; after the move it is sets left again', () => {
    const ticked = tick(superset(2, 2), [0, 0]);
    const l = drop(ticked, 0, 0);
    expect(advanceAfterTick(l, SS_FIRST, S(1, 0, 1), id(l, 0, 0))).toBeNull();
    expect(tickOn(l, S(1, 1, 1), 1, 0)[1]).toEqual(S(1, 0, 1));
  });

  it('the only open drop deleted: the round counts as done for the next tick', () => {
    const l = tick(drop(superset(2, 2), 0, 1), [0, 0], [0, 1]);
    const gone = removeLogSet(l, ex(l, 0).id, id(l, 0, 2), T0);
    expect(tickOn(gone, S(1, 1, 1), 1, 0)[1]).toEqual(S(1, 1, 2));
  });

  it('drops on both exercises of a round, and they are never a round of their own', () => {
    let l = drop(drop(superset(2, 2), 0, 0), 1, 0);
    expect(loggerStops(l, [1])).toEqual([S(1, 0, 1), S(1, 1, 1), S(1, 0, 2), S(1, 1, 2)]);
    let to: Stop | null;
    l = tick(l, [0, 0]);
    [l, to] = tickOn(l, S(1, 0, 1), 0, 1);
    expect(to).toEqual(S(1, 1, 1));
    [l, to] = tickOn(l, S(1, 1, 1), 1, 0);
    expect(to).toBeNull();
    expect(tickOn(l, S(1, 1, 1), 1, 1)[1]).toEqual(S(1, 0, 2));
  });

  it('a drop on the last set of the last round: the next part only once it is ticked', () => {
    const [l, to] = tickOn(drop(tick(superset(2, 2), [0, 0], [1, 0], [0, 1]), 1, 1), S(1, 1, 2), 1, 1);
    expect(to).toBeNull();
    expect(tickOn(l, S(1, 1, 2), 1, 2)[1]).toEqual(S(0, 0, 1));
  });
});

describe('the lock-screen card and reopening follow the same rule', () => {
  /** Ticks at one-second steps, so the newest is clear. */
  const inOrder = (l: WorkoutLogDoc, ...at: Array<[number, number]>) =>
    at.reduce((acc, [e, s], i) => completeSet(acc, id(acc, e, s), new Date(Date.parse(T0) + i * 1000).toISOString()), l);
  const next = (l: WorkoutLogDoc) => {
    const s = supersetNextStep(l, 1);
    return s && [s.exerciseIndex, s.setIndex];
  };

  it('A1 and A2 by hand: B1 next, not B2', () => {
    const l = inOrder(superset(2, 2), [0, 0], [0, 1]);
    expect(next(l)).toEqual([1, 0]);
    expect(openingStop(l, SS_FIRST, 1)).toEqual(S(1, 1, 1));
  });
  it('in order it is A1 B1 A2 B2, then nothing', () => {
    let l = superset(2, 2);
    const seen = [];
    for (let i = 0; i < 4; i += 1) {
      const at = next(l)! as [number, number];
      seen.push(at);
      l = completeSet(l, id(l, ...at), new Date(Date.parse(T0) + i * 1000).toISOString());
    }
    expect(seen).toEqual([[0, 0], [1, 0], [0, 1], [1, 1]]);
    expect(next(l)).toBeNull();
    expect(openingStop(l, SS_FIRST, 1)).toEqual(S(1, 0, 1));
  });
  it('three exercises: wraps round to the one left out', () => {
    expect(next(inOrder(superset(1, 1, 1), [1, 0], [2, 0]))).toEqual([0, 0]);
  });
  it('an open drop on the newest tick’s screen comes first; ticked, the next exercise', () => {
    const l = drop(inOrder(superset(2, 2), [0, 0]), 0, 0);
    expect(next(l)).toEqual([0, 1]);
    expect(next(inOrder(l, [0, 0], [0, 1]))).toEqual([1, 0]);
  });
  it('a page that is not a superset is as before', () => {
    const l = superset(2, 2);
    expect(supersetNextStep(l, 0)?.setIndex).toBe(0);
    expect(supersetNextStep(l, 9)).toBeNull();
  });
  it('the same set the screen moves to, for every order of ticks in 2 × 3 and 3 × 2', () => {
    const walk = (l: WorkoutLogDoc, done: Array<[number, number]>, last: Stop | null) => {
      const all = ex(l, 0) && l.blocks[1]!.exercises.flatMap((e, ei) => e.sets.map((_, si): [number, number] => [ei, si]));
      const left = all.filter(([e, s]) => !done.some(([a, b]) => a === e && b === s));
      if (last && left.length > 0) expect(openingStop(l, SS_FIRST, 1)).toEqual(last);
      for (const [e, s] of left) {
        const l2 = completeSet(l, id(l, e, s), new Date(Date.parse(T0) + done.length * 1000).toISOString());
        const at = S(1, e, s + 1);
        const screen = loggerStops(l2, SS_FIRST).find((x) => x.blockIndex === 1 && x.exerciseIndex === e && x.round === at.round)!;
        walk(l2, [...done, [e, s]], advanceAfterTick(l2, SS_FIRST, screen, id(l2, e, s)));
      }
    };
    walk(superset(3, 3), [], null);
    walk(superset(2, 2, 2), [], null);
  });
});
