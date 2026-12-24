import { addLogDrop, completeSet, removeLogSet, uncompleteSet, type LogExerciseDoc, type WorkoutLogDoc } from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { sampleLog } from './log-fixtures';
import { PENDING_TICK_MS, refreshMove, settleTick, wayTo, type PendingTick } from './logger-v2-move';

// The move after a tick in a superset (MJ, 24 Dec 2026): when it is offered, and what a change during "Moving to …" does.
const T0 = '2026-12-24T10:00:00.000Z';
const S = (exerciseIndex: number, round: number) => ({ blockIndex: 0, exerciseIndex, round });
const ORDER = [0];

/** One superset of two exercises, two sets each: sets a1 a2 and b1 b2, none ticked. */
function pair(): WorkoutLogDoc {
  const l = sampleLog();
  const block = l.blocks[0];
  const base = block.exercises[0];
  const make = (name: string): LogExerciseDoc => ({
    ...base,
    id: `ex-${name}`,
    exerciseName: name,
    sets: [1, 2].map((n) => ({ ...base.sets[0], id: `${name}${n}`, completedAt: null })),
  });
  return { ...l, blocks: [{ ...block, kind: 'superset', exercises: [make('a'), make('b')] }] };
}
const tick = (l: WorkoutLogDoc, ...ids: string[]) => ids.reduce((acc, s) => completeSet(acc, s, T0), l);
const tapped = (setId: string, from = '0:0:1'): PendingTick => ({ from, setId, at: 1000 });
const settle = (l: WorkoutLogDoc, p: PendingTick, at = S(0, 1), now = 1100) => settleTick(l, ORDER, at, p, now);

describe('settleTick: what a ✓ just tapped comes to', () => {
  it('waits until the log shows the set ticked, then offers the move', () => {
    expect(settle(pair(), tapped('a1'))).toEqual({ pending: tapped('a1'), move: null });
    expect(settle(tick(pair(), 'a1'), tapped('a1'))).toEqual({ pending: null, move: { to: S(1, 1), from: '0:0:1', setId: 'a1' } });
  });
  it('dropped after a while, or when the screen has moved on', () => {
    expect(settle(pair(), tapped('a1'), S(0, 1), 1001 + PENDING_TICK_MS)).toEqual({ pending: null, move: null });
    expect(settle(tick(pair(), 'a1'), tapped('a1'), S(1, 1))).toEqual({ pending: null, move: null });
  });
  it('decided once: the set’s open drop deleted afterwards does not move the screen by itself', () => {
    const l = tick(addLogDrop(pair(), 'ex-a', 'a1', () => 'a1-drop', T0), 'a1');
    const first = settle(l, tapped('a1'));
    expect(first).toEqual({ pending: null, move: null });
    // Nothing is left waiting, so the deletion has no tick to act on; the next tick decides.
    const gone = removeLogSet(l, 'ex-a', 'a1-drop', T0);
    expect(settle(tick(gone, 'b1'), tapped('b1', '0:1:1'), S(1, 1)).move?.to).toEqual(S(0, 2));
  });
});

describe('refreshMove: a change during "Moving to …"', () => {
  const l = tick(pair(), 'a1');
  const move = settle(l, tapped('a1')).move!;
  it('nothing that matters changed: the same move (its wait does not start again)', () => {
    expect(refreshMove(l, ORDER, S(0, 1), move)).toBe(move);
    expect(refreshMove(tick(l, 'a2'), ORDER, S(0, 1), move)).toBe(move);
  });
  it('the set it was going to is ticked meanwhile: the next one left', () => {
    expect(refreshMove(tick(l, 'b1'), ORDER, S(0, 1), move)?.to).toEqual(S(1, 2));
    expect(refreshMove(tick(l, 'b1', 'b2'), ORDER, S(0, 1), move)?.to).toEqual(S(0, 2));
    expect(refreshMove(tick(l, 'a2', 'b1', 'b2'), ORDER, S(0, 1), move)).toBeNull();
  });
  it('a drop added, or the tick taken back: stay on this screen', () => {
    expect(refreshMove(addLogDrop(l, 'ex-a', 'a1', () => 'a1-drop', T0), ORDER, S(0, 1), move)).toBeNull();
    expect(refreshMove(uncompleteSet(l, 'a1', T0), ORDER, S(0, 1), move)).toBeNull();
  });
  it('the screen is on another step already: no move', () => {
    expect(refreshMove(l, ORDER, S(1, 1), move)).toBeNull();
  });
});

it('wayTo: Next’s way further along the path, Prev’s to a step before', () => {
  expect(wayTo(pair(), ORDER, S(0, 1), S(1, 1))).toBe(1);
  expect(wayTo(pair(), ORDER, S(1, 1), S(0, 2))).toBe(1);
  expect(wayTo(pair(), ORDER, S(1, 1), S(0, 1))).toBe(-1);
});
