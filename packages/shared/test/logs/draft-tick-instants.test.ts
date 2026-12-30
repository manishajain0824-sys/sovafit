import { describe, expect, it } from 'vitest';
import { draftConflicts } from '../../src/logs/draft-edits';
import { completeSet, uncompleteSet } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { fixtureWorkout, uuid } from './fixture';

const T0 = '2026-11-06T10:00:00.000Z';
const Z = '2026-11-06T10:05:00.000Z';
const PLUS = '2026-11-06T10:05:00.000+00:00';
const OTHER = '2026-11-06T10:06:00.000Z';
const sets = (log: WorkoutLogDoc) => log.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets));
const withTick = (log: WorkoutLogDoc, id: string, at: string | null): WorkoutLogDoc => ({
  ...log,
  blocks: log.blocks.map((bl) => ({ ...bl, exercises: bl.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => (s.id === id ? { ...s, completedAt: at } : s)) })) })),
});
const base = (): WorkoutLogDoc => ({ ...startLogFromWorkout(fixtureWorkout(), uuid, T0), revision: 5 });

describe('draftConflicts: tick times compare as moments, not as text', () => {
  it('the server copy says "+00:00", the phone ticked the same moment as "Z": no conflict', () => {
    const b = base();
    const id = sets(b)[0]!.id;
    const draft = completeSet(b, id, Z);
    expect(draftConflicts(b, draft, withTick(b, id, PLUS))).toBe(false);
  });

  it('the server copy is the phone\'s starting tick in the other spelling: the untick applies', () => {
    const b0 = base();
    const id = sets(b0)[0]!.id;
    const b = withTick(b0, id, Z);
    const draft = uncompleteSet(b, id, OTHER);
    expect(draftConflicts(b, draft, withTick(b, id, PLUS))).toBe(false);
  });

  it('a retick at a different moment still conflicts', () => {
    const b0 = base();
    const id = sets(b0)[0]!.id;
    const b = withTick(b0, id, Z);
    const draft = completeSet(uncompleteSet(b, id, Z), id, OTHER);
    expect(draftConflicts(b, draft, withTick(b, id, '2026-11-06T10:09:00.000+00:00'))).toBe(true);
  });

  it('null cases: both unticked is fine; ticked on one side only conflicts', () => {
    const b = base();
    const id = sets(b)[0]!.id;
    const draft = completeSet(b, id, Z);
    expect(draftConflicts(b, draft, b)).toBe(false);
    const ticked = withTick(b, id, OTHER);
    expect(draftConflicts(b, draft, ticked)).toBe(true);
    const bTicked = withTick(b, id, Z);
    expect(draftConflicts(bTicked, uncompleteSet(bTicked, id, OTHER), b)).toBe(false);
    expect(draftConflicts(bTicked, uncompleteSet(bTicked, id, OTHER), withTick(b, id, OTHER))).toBe(true);
  });
});
