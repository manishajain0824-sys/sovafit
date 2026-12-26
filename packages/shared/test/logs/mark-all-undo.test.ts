import { describe, expect, it } from 'vitest';
import { completeAllSets } from '../../src/logs/coach-session';
import { markedSets, undoMarked } from '../../src/logs/mark-all-undo';
import { completeSet, updateActual } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { fixtureWorkout, uuid } from './fixture';

const T0 = '2026-11-06T10:00:00.000Z';
const T1 = '2026-11-06T10:05:00.000Z';
const start = (): WorkoutLogDoc => startLogFromWorkout(fixtureWorkout(), uuid, T0);
const sets = (l: WorkoutLogDoc) => l.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets));
const setsOf = (l: WorkoutLogDoc, i: number) => l.blocks[i]!.exercises.flatMap((e) => e.sets);

describe('Undo for Mark all', () => {
  it('puts back exactly the sets it ticked: already ticked ones and typed values as they were', () => {
    let before = start();
    const ex = before.blocks[0]!.exercises[0]!;
    before = updateActual(before, ex.sets[1]!.id, { actualReps: 12 });
    before = completeSet(before, ex.sets[0]!.id, T0);
    const after = completeAllSets(before, before.blocks[0]!.id, () => [], T1);
    const marked = markedSets(before, after);
    expect(marked.length).toBe(setsOf(before, 0).filter((s) => s.completedAt === null).length);
    expect(marked.every((m) => m.before.completedAt === null && m.after.completedAt === T1)).toBe(true);
    const undone = undoMarked(after, marked);
    expect(sets(undone)).toEqual(sets(before));
    expect(undone.revision).toBeGreaterThan(after.revision);
  });

  it('leaves later edits to other sets, and sets the coach changed after Mark all', () => {
    const before = start();
    const after = completeAllSets(before, before.blocks[0]!.id, () => [], T1);
    const marked = markedSets(before, after);
    const [first, second] = setsOf(after, 0);
    // Later edits: another block's set, one ticked set's weight.
    let cur = updateActual(after, setsOf(after, 1)[0]!.id, { actualReps: 99 });
    cur = updateActual(cur, second!.id, { actualWeightKg: 77 });
    const undone = undoMarked(cur, marked);
    expect(setsOf(undone, 1)[0]!.actualReps).toBe(99);
    expect(setsOf(undone, 0)[1]!.actualWeightKg).toBe(77);
    expect(setsOf(undone, 0)[1]!.completedAt).toBe(T1);
    expect(setsOf(undone, 0)[0]).toEqual(setsOf(before, 0)[0]);
    expect(first).toBeDefined();
  });

  it('is the same log back when Undo is pressed twice, and when nothing changed', () => {
    const before = start();
    const none = completeAllSets(before, before.blocks[0]!.id, () => [], T1);
    const marked = markedSets(before, none);
    const once = undoMarked(none, marked);
    expect(undoMarked(once, marked)).toBe(once);
    expect(markedSets(before, before)).toEqual([]);
  });
});
