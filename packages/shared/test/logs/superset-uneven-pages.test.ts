import { describe, expect, it } from 'vitest';
import { loggerStops, nextStop } from '../../src/logs/logger-v2';
import { addDropSet } from '../../src/logs/drops';
import { addLogSet } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { fixtureWorkout, uuid } from './fixture';

// The superset pager with UNEVEN sets (22 Dec, the "same set twice" report: B1 has 3 sets, B2 has 4, so round 4 holds B2
// alone and a swipe from Round 3 B2 lands on Round 4 B2). These pin what the pager does TODAY; the wanted look is waiting
// for MJ's answer (Luis asked), and the expectations marked CURRENT flip when it is decided.
const T0 = '2026-12-22T10:00:00.000Z';
const fresh = () => startLogFromWorkout(fixtureWorkout(), uuid, T0);
const ORDER = [0, 1];
const label = (l: WorkoutLogDoc) => loggerStops(l, [1]).map((s) => `B${s.exerciseIndex + 1}r${s.round}`);
const add = (l: WorkoutLogDoc, exerciseIndex: number) => addLogSet(l, l.blocks[1]!.exercises[exerciseIndex]!.id, uuid, T0);
const adds = (l: WorkoutLogDoc, exerciseIndex: number, n: number) => Array.from({ length: n }).reduce<WorkoutLogDoc>((acc) => add(acc, exerciseIndex), l);
const threeWay = (l: WorkoutLogDoc): WorkoutLogDoc => {
  const ss = l.blocks[1]!;
  const third = { ...ss.exercises[1]!, id: uuid(), exerciseName: 'Third', sets: ss.exercises[1]!.sets.map((s) => ({ ...s, id: uuid() })) };
  return { ...l, blocks: [l.blocks[0]!, { ...ss, exercises: [...ss.exercises, third] }] };
};
/** The same exercise on two steps in a row = the repeated list the client saw. */
const repeats = (l: WorkoutLogDoc) => loggerStops(l, ORDER).filter((s, i, all) => i > 0 && s.blockIndex === all[i - 1]!.blockIndex && s.exerciseIndex === all[i - 1]!.exerciseIndex).map((s) => `B${s.exerciseIndex + 1}r${s.round}`);

describe('superset steps with uneven sets (CURRENT behaviour)', () => {
  it('even sets: never the same exercise twice in a row', () => {
    expect(label(fresh())).toEqual(['B1r1', 'B2r1', 'B1r2', 'B2r2', 'B1r3', 'B2r3']);
    expect(repeats(fresh())).toEqual([]);
  });
  it('B1 3 sets, B2 4 sets (the report): round 4 is B2 alone, so B2 shows twice in a row', () => {
    const l = add(fresh(), 1);
    expect(label(l)).toEqual(['B1r1', 'B2r1', 'B1r2', 'B2r2', 'B1r3', 'B2r3', 'B2r4']);
    expect(repeats(l)).toEqual(['B2r4']);
  });
  it('B1 4 sets, B2 3 sets: round 4 is B1 alone; it follows B2r3, so no exercise repeats back to back (it shows again after the loop)', () => {
    const l = add(fresh(), 0);
    expect(label(l)).toEqual(['B1r1', 'B2r1', 'B1r2', 'B2r2', 'B1r3', 'B2r3', 'B1r4']);
    expect(repeats(l)).toEqual([]);
  });
  it('B1 3 sets, B2 5 sets: a gap of two repeats B2 on rounds 4 and 5', () => {
    const l = adds(fresh(), 1, 2);
    expect(label(l)).toEqual(['B1r1', 'B2r1', 'B1r2', 'B2r2', 'B1r3', 'B2r3', 'B2r4', 'B2r5']);
    expect(repeats(l)).toEqual(['B2r4', 'B2r5']);
  });
  it('B1 5 sets, B2 3 sets: a gap of two repeats B1 on rounds 4 and 5', () => {
    const l = adds(fresh(), 0, 2);
    expect(label(l)).toEqual(['B1r1', 'B2r1', 'B1r2', 'B2r2', 'B1r3', 'B2r3', 'B1r4', 'B1r5']);
    expect(repeats(l)).toEqual(['B1r5']);
  });
  it('three exercises with 3, 4 and 2 sets: the later rounds hold whoever is left', () => {
    const l = threeWay(add(fresh(), 1));
    const two = { ...l, blocks: [l.blocks[0]!, { ...l.blocks[1]!, exercises: [l.blocks[1]!.exercises[0]!, l.blocks[1]!.exercises[1]!, { ...l.blocks[1]!.exercises[2]!, sets: l.blocks[1]!.exercises[2]!.sets.slice(0, 2) }] }] };
    expect(label(two)).toEqual(['B1r1', 'B2r1', 'B3r1', 'B1r2', 'B2r2', 'B3r2', 'B1r3', 'B2r3', 'B2r4']);
    expect(repeats(two)).toEqual(['B2r4']);
  });
  it('a drop row on B2 does not make a round of its own', () => {
    const l = fresh();
    const b2 = l.blocks[1]!.exercises[1]!;
    const withDrop = addDropSet(l, b2.id, b2.sets[b2.sets.length - 1]!.id, uuid(), 'kg', [], T0);
    expect(label(withDrop)).toEqual(label(fresh()));
  });
  it('Next walks every step, ends after the repeated one, and never loops', () => {
    const l = adds(fresh(), 1, 1);
    const all = loggerStops(l, ORDER);
    const seen = [all[0]!];
    for (let s = nextStop(l, ORDER, all[0]!); s; s = nextStop(l, ORDER, s)) seen.push(s);
    expect(seen).toEqual(all);
  });
});
