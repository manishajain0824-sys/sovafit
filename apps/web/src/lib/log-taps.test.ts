import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addLogSet,
  addStraightBlock,
  addSubstitute,
  addSuperset,
  emptyWorkout,
  startLogFromWorkout,
  type ExercisePick,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { addExerciseTap, addRoundTap, addSetTap, switchTap } from './log-taps';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const T = '2026-12-22T10:00:00.000Z';
const pick = (name: string): ExercisePick => ({ id: uuid(), name, trackingType: 'weight_reps' });
const ids = (l: WorkoutLogDoc) => [...l.blocks.map((b) => b.id), ...l.blocks.flatMap((b) => b.exercises.flatMap((e) => [e.id, ...e.sets.map((s) => s.id)]))];
const noDuplicateIds = (l: WorkoutLogDoc) => new Set(ids(l)).size === ids(l).length;
const setCount = (l: WorkoutLogDoc, b: number, e: number) => l.blocks[b]!.exercises[e]!.sets.length;

/** A straight exercise, then a superset of A and B with 3 rounds. */
function base(): WorkoutLogDoc {
  let d = emptyWorkout(uuid, 'Day');
  d = addStraightBlock(d, pick('Squat'), uuid, 3);
  d = addSuperset(d, [pick('A'), pick('B')], uuid, 3);
  return startLogFromWorkout(d, uuid, T);
}
/** One more set on B only: A has 3, B has 4 (uneven). */
const uneven = () => {
  const l = base();
  return addLogSet(l, l.blocks[1]!.exercises[1]!.id, uuid, T);
};
/** The page re-applies a tap's edit on the server's copy after a lost reply. */
const retry = (edit: (l: WorkoutLogDoc) => WorkoutLogDoc, server: WorkoutLogDoc) => edit(server);

describe('Add set tap', () => {
  it('a retry on a copy that already has it adds nothing; a new tap adds one more', () => {
    const l = base();
    const ex = l.blocks[0]!.exercises[0]!;
    const edit = addSetTap(ex, uuid, T);
    const landed = edit(l);
    expect(setCount(retry(edit, landed), 0, 0)).toBe(ex.sets.length + 1);
    expect(setCount(addSetTap(ex, uuid, T)(landed), 0, 0)).toBe(ex.sets.length + 2);
  });
  it("another person's edit between the lost save and the retry is kept, the set is still added once", () => {
    const l = base();
    const ex = l.blocks[0]!.exercises[0]!;
    const edit = addSetTap(ex, uuid, T);
    const server = addLogSet(edit(l), l.blocks[1]!.exercises[0]!.id, uuid, T);
    const retried = retry(edit, server);
    expect(setCount(retried, 0, 0)).toBe(ex.sets.length + 1);
    expect(setCount(retried, 1, 0)).toBe(setCount(l, 1, 0) + 1);
  });
  it('Add set then Switch both landed, reply lost: the retry does not add a set to the substitute', () => {
    let d = emptyWorkout(uuid, 'Day');
    const P = pick('Split');
    d = addStraightBlock(d, P, uuid, 3);
    d = addSubstitute(d, d.blocks[0]!.id, d.blocks[0]!.exercises[0]!.id, pick('Lunge'), uuid);
    const l = startLogFromWorkout(d, uuid, T);
    const ex = l.blocks[0]!.exercises[0]!;
    const add = addSetTap(ex, uuid, T);
    const sw = switchTap(ex.id, ex.substituteOptions[1]!.substituteId, uuid, T);
    const server = sw(add(l));
    const subSets = setCount(server, 0, 0);
    expect(setCount(retry(add, server), 0, 0)).toBe(subSets);
  });
});

describe('Add round tap', () => {
  it('even superset: the retry adds no second round', () => {
    const l = base();
    const edit = addRoundTap(l.blocks[1]!, uuid, T);
    const landed = edit(l);
    expect(setCount(landed, 1, 0)).toBe(4);
    const retried = retry(edit, landed);
    expect(setCount(retried, 1, 0)).toBe(4);
    expect(setCount(retried, 1, 1)).toBe(4);
  });
  it('uneven superset (A 3, B 4): same counts after a retry, and no id appears twice (the server refuses a repeated id)', () => {
    const l = uneven();
    const edit = addRoundTap(l.blocks[1]!, uuid, T);
    const landed = edit(l);
    expect([setCount(landed, 1, 0), setCount(landed, 1, 1)]).toEqual([5, 5]);
    const retried = retry(edit, landed);
    expect([setCount(retried, 1, 0), setCount(retried, 1, 1)]).toEqual([5, 5]);
    expect(noDuplicateIds(landed)).toBe(true);
    expect(noDuplicateIds(retried)).toBe(true);
  });
  it('the retry on a copy that did NOT get the round builds the same ids as the first run', () => {
    const l = uneven();
    const edit = addRoundTap(l.blocks[1]!, uuid, T);
    expect(ids(edit(l))).toEqual(ids(retry(edit, l)));
  });
  it("another person's edit between: kept, round still added once", () => {
    const l = base();
    const edit = addRoundTap(l.blocks[1]!, uuid, T);
    const server = addLogSet(edit(l), l.blocks[0]!.exercises[0]!.id, uuid, T);
    const retried = retry(edit, server);
    expect(setCount(retried, 1, 0)).toBe(4);
    expect(setCount(retried, 0, 0)).toBe(setCount(l, 0, 0) + 1);
  });
  it('a second tap adds a second round', () => {
    const l = base();
    const a = addRoundTap(l.blocks[1]!, uuid, T)(l);
    const b = addRoundTap(a.blocks[1]!, uuid, T)(a);
    expect(setCount(b, 1, 0)).toBe(5);
  });
});

describe('Add exercise tap', () => {
  it('a retry adds one exercise; a new tap adds another', () => {
    const l = base();
    const edit = addExerciseTap(pick('Row'), null, uuid, T);
    const landed = edit(l);
    expect(retry(edit, landed).blocks).toHaveLength(l.blocks.length + 1);
    expect(addExerciseTap(pick('Row'), null, uuid, T)(landed).blocks).toHaveLength(l.blocks.length + 2);
  });
});

describe('the buttons use the taps (fails if the web changes are undone)', () => {
  const dir = 'src/app/(coach)/clients/[clientId]/log/[workoutId]/';
  const src = (f: string) => readFileSync(dir + f, 'utf8');
  it('Add set, Add exercise, Add round and both Switch buttons go through log-taps', () => {
    expect(src('session-logger.tsx')).toContain('addSetTap(exercise');
    expect(src('session-logger.tsx')).toContain('addExerciseTap(pick');
    expect(src('session-logger.tsx')).toContain('switchTap(swapping.id');
    expect(src('log-parts.tsx')).toContain('switchTap(exercise.id');
    expect(src('superset-grid.tsx')).toContain('addRoundTap(block');
  });
  it('and no button makes its ids inside the edit again', () => {
    for (const f of ['session-logger.tsx', 'log-parts.tsx', 'superset-grid.tsx']) {
      expect(src(f)).not.toMatch(/addLogSet\(l, [^)]*uuid|addLogRound\(l, [^)]*uuid|chooseSubstitute\(l, [^)]*uuid|addLogExercise\(l, [^)]*uuid/);
    }
  });
});

describe('Add round tap with a Switch (review 9ca6ea6e)', () => {
  /** A superset of A (with a substitute) and B, 3 rounds. */
  function withSub(): WorkoutLogDoc {
    let d = emptyWorkout(uuid, 'Day');
    d = addSuperset(d, [pick('A'), pick('B')], uuid, 3);
    const b = d.blocks[0]!;
    d = addSubstitute(d, b.id, b.exercises[0]!.id, pick('A2'), uuid);
    return startLogFromWorkout(d, uuid, T);
  }
  const subOf = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!.substituteOptions[1]!.substituteId;

  it('A was switched since the tap: only A is skipped; B still gets its new set and keeps what was ticked on it', () => {
    const l = withSub();
    const edit = addRoundTap(l.blocks[0]!, uuid, T);
    const a = l.blocks[0]!.exercises[0]!;
    const b = l.blocks[0]!.exercises[1]!;
    // The server's copy: A switched (another tab / the take over), and a tick on B's first set.
    const switched = switchTap(a.id, subOf(l), uuid, T)(l);
    const server = { ...switched, blocks: [{ ...switched.blocks[0]!, exercises: switched.blocks[0]!.exercises.map((e) => (e.id === b.id ? { ...e, sets: e.sets.map((s, i) => (i === 0 ? { ...s, completedAt: T, actualReps: 8 } : s)) } : e)) }] };
    const out = retry(edit, server);
    expect(out.blocks[0]!.exercises[0]!.sets).toHaveLength(switched.blocks[0]!.exercises[0]!.sets.length);
    expect(out.blocks[0]!.exercises[1]!.sets).toHaveLength(b.sets.length + 1);
    expect(out.blocks[0]!.exercises[1]!.sets[0]!.completedAt).toBe(T);
    expect(noDuplicateIds(out)).toBe(true);
  });
  it('Add round then Switch both landed, reply lost: the retry adds nothing', () => {
    const l = withSub();
    const edit = addRoundTap(l.blocks[0]!, uuid, T);
    const server = switchTap(l.blocks[0]!.exercises[0]!.id, subOf(l), uuid, T)(edit(l));
    expect(ids(retry(edit, server))).toEqual(ids(server));
  });
});

describe('Add round tap, other shapes (review 9ca6ea6e)', () => {
  const superset = (rounds: number[]) => {
    let d = emptyWorkout(uuid, 'Day');
    d = addSuperset(d, rounds.map((_, i) => pick(`E${i}`)), uuid, 2);
    let l = startLogFromWorkout(d, uuid, T);
    rounds.forEach((r, i) => {
      for (let k = l.blocks[0]!.exercises[i]!.sets.length; k < r; k += 1) l = addLogSet(l, l.blocks[0]!.exercises[i]!.id, uuid, T);
    });
    return l;
  };
  const counts = (l: WorkoutLogDoc) => l.blocks[0]!.exercises.map((e) => e.sets.length);
  it('A longer (A 4, B 3): everyone ends on 5, a retry changes nothing', () => {
    const l = superset([4, 3]);
    const edit = addRoundTap(l.blocks[0]!, uuid, T);
    const landed = edit(l);
    expect(counts(landed)).toEqual([5, 5]);
    expect(ids(retry(edit, landed))).toEqual(ids(landed));
    expect(noDuplicateIds(landed)).toBe(true);
  });
  it('three uneven exercises (2, 3, 4): everyone ends on 5, a retry changes nothing', () => {
    const l = superset([2, 3, 4]);
    const edit = addRoundTap(l.blocks[0]!, uuid, T);
    const landed = edit(l);
    expect(counts(landed)).toEqual([5, 5, 5]);
    expect(ids(retry(edit, landed))).toEqual(ids(landed));
    expect(noDuplicateIds(landed)).toBe(true);
  });
  it('one new set was deleted before the retry: it stays deleted, nothing is added back', () => {
    const l = superset([3, 3]);
    const edit = addRoundTap(l.blocks[0]!, uuid, T);
    const landed = edit(l);
    const ex = landed.blocks[0]!.exercises[1]!;
    const server = { ...landed, blocks: [{ ...landed.blocks[0]!, exercises: landed.blocks[0]!.exercises.map((e) => (e.id === ex.id ? { ...e, sets: e.sets.slice(0, -1) } : e)) }] };
    expect(counts(retry(edit, server))).toEqual(counts(server));
  });
});
