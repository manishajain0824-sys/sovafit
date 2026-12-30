import { describe, expect, it } from 'vitest';
import { advanceAfterTick, loggerStops, openingStop, supersetNextStep, type Stop } from '../../src/logs/logger-v2';
import { addLogDrop, completeSet } from '../../src/logs/ops';
import type { LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { fixtureWorkout, uuid } from './fixture';

// Two "move to the partner" cases (29 Dec 2026): a warm-up only one side of a pair has, and a screen that holds several
// rounds (uneven sets) while the partner is still behind.
const T0 = '2026-12-29T10:00:00.000Z';
const S = (blockIndex: number, exerciseIndex: number, round: number): Stop => ({ blockIndex, exerciseIndex, round });
/** The superset page first, the straight page after it. */
const ORDER = [1, 0];

/** A superset (block 1): a number is that many working sets; "w2" = one warm-up and 2 working sets ("ww2": two). */
function superset(...shape: Array<number | string>): WorkoutLogDoc {
  const l = startLogFromWorkout(fixtureWorkout(), uuid, T0);
  const ss = l.blocks[1]!;
  const exercises = shape.map((s, i) => {
    const base = ss.exercises[i % ss.exercises.length]!;
    const one = base.sets.find((x) => x.setType === 'normal')!;
    const warm = typeof s === 'string' ? s.lastIndexOf('w') + 1 : 0;
    const count = typeof s === 'string' ? Number(s.slice(warm)) : s;
    const make = (setType: LogSetDoc['setType']): LogSetDoc => ({ ...one, id: uuid(), setType, completedAt: null });
    return {
      ...base,
      id: uuid(),
      sets: [...Array.from({ length: warm }, () => make('warmup')), ...Array.from({ length: count }, () => make('normal'))],
    };
  });
  return { ...l, blocks: [l.blocks[0]!, { ...ss, exercises }] };
}
const ex = (l: WorkoutLogDoc, e: number) => l.blocks[1]!.exercises[e]!;
const id = (l: WorkoutLogDoc, e: number, s: number) => ex(l, e).sets[s]!.id;
/** Ticks at one-second steps, so the newest is clear to the lock-screen card. */
const tick = (l: WorkoutLogDoc, ...at: Array<[number, number]>) =>
  at.reduce((acc, [e, s]) => {
    const n = acc.blocks[1]!.exercises.flatMap((x) => x.sets).filter((x) => x.completedAt !== null).length;
    return completeSet(acc, id(acc, e, s), new Date(Date.parse(T0) + n * 1000).toISOString());
  }, l);
/** Ticks a set on a screen: the log, where the logger goes, and the lock-screen card's [exercise, set]. */
function tickOn(l: WorkoutLogDoc, at: Stop, e: number, s: number) {
  const log = tick(l, [e, s]);
  const card = supersetNextStep(log, 1);
  return { log, to: advanceAfterTick(log, ORDER, at, id(log, e, s)), card: card && [card.exerciseIndex, card.setIndex] };
}

describe('a warm-up only one side of a pair has', () => {
  it('ticking W moves to the partner, then back for set 1, then on in rounds', () => {
    let t = tickOn(superset('w2', 2), S(1, 0, 1), 0, 0);
    expect(t.to).toEqual(S(1, 1, 1));
    expect(t.card).toEqual([1, 0]);
    expect(openingStop(t.log, ORDER, 1)).toEqual(S(1, 1, 1));
    t = tickOn(t.log, S(1, 1, 1), 1, 0);
    expect(t.to).toEqual(S(1, 0, 1));
    expect(t.card).toEqual([0, 1]);
    t = tickOn(t.log, S(1, 0, 1), 0, 1);
    expect(t.to).toEqual(S(1, 1, 2));
    expect(t.card).toEqual([1, 1]);
  });

  it('the warm-up on the second exercise: its W goes to the first, when that one still has its set 1', () => {
    const t = tickOn(superset(2, 'w2'), S(1, 1, 1), 1, 0);
    expect(t.to).toEqual(S(1, 0, 1));
    expect(t.card).toEqual([0, 0]);
  });

  it('two warm-ups: stays until the last of them', () => {
    let t = tickOn(superset('ww2', 2), S(1, 0, 1), 0, 0);
    expect(t.to).toBeNull();
    expect(t.card).toEqual([0, 1]);
    t = tickOn(t.log, S(1, 0, 1), 0, 1);
    expect(t.to).toEqual(S(1, 1, 1));
    expect(t.card).toEqual([1, 0]);
  });

  it('the partner’s set 1 already done: stays for set 1', () => {
    const t = tickOn(tick(superset('w2', 2), [1, 0]), S(1, 0, 1), 0, 0);
    expect(t.to).toBeNull();
    expect(t.card).toEqual([0, 1]);
  });

  it('a partner with no sets: stays', () => {
    const t = tickOn(superset('w2', 0), S(1, 0, 1), 0, 0);
    expect(t.to).toBeNull();
    expect(t.card).toEqual([0, 1]);
  });

  it('both with a warm-up, or three exercises: as before, no move until set 1 is ticked too', () => {
    for (const l of [superset('w2', 'w2'), superset('w2', 2, 2)]) {
      const t = tickOn(l, S(1, 0, 1), 0, 0);
      expect(t.to).toBeNull();
      expect(t.card).toEqual([0, 1]);
    }
  });
});

describe('one screen holds several rounds while the partner is behind', () => {
  /** The reported state: A has W and set 1 done, set 2 open; B (3 sets, no warm-up) has set 1 done. */
  const reported = () => tick(superset('w2', 3), [0, 0], [0, 1], [1, 0]);
  /** B's rounds 2 and 3 are one screen. */
  const merged = S(1, 1, 2);

  it('the shape: rounds 2 and 3 of B are one screen', () => {
    expect(loggerStops(reported(), [1])).toEqual([S(1, 0, 1), S(1, 1, 1), S(1, 0, 2), merged]);
  });

  it('B set 2 ticked, set 3 open: moves to the partner’s set 2; after it, back; then the next page', () => {
    let t = tickOn(reported(), merged, 1, 1);
    expect(t.to).toEqual(S(1, 0, 2));
    expect(t.card).toEqual([0, 2]);
    expect(openingStop(t.log, ORDER, 1)).toEqual(S(1, 0, 2));
    t = tickOn(t.log, S(1, 0, 2), 0, 2);
    expect(t.to).toEqual(merged);
    expect(t.card).toEqual([1, 2]);
    t = tickOn(t.log, merged, 1, 2);
    expect(t.to).toEqual(S(0, 0, 1));
    expect(t.card).toBeNull();
  });

  it('B set 3 then ticked as well (Stay tapped): every B set done, on to the partner’s set 2', () => {
    const t = tickOn(tick(reported(), [1, 1]), merged, 1, 2);
    expect(t.to).toEqual(S(1, 0, 2));
    expect(t.card).toEqual([0, 2]);
  });

  it('stays while the ticked set has a drop left', () => {
    const l = tick(superset('w2', 3), [0, 0], [0, 1], [1, 0]);
    const dropped = addLogDrop(l, ex(l, 1).id, id(l, 1, 1), uuid, T0);
    const t = tickOn(dropped, merged, 1, 1);
    expect(t.to).toBeNull();
    expect(t.card).toEqual([1, 2]);
  });

  it('the partner a whole round further behind: stays, as before', () => {
    const t = tickOn(tick(superset('w2', 3), [1, 0]), merged, 1, 1);
    expect(t.to).toBeNull();
    expect(t.card).toEqual([1, 2]);
  });

  it('the partner not behind: stays until the whole screen is ticked', () => {
    const t = tickOn(tick(superset('w2', 4), [0, 0], [0, 1], [1, 0], [0, 2], [1, 1]), merged, 1, 2);
    expect(t.to).toBeNull();
    expect(t.card).toEqual([1, 3]);
  });
});
