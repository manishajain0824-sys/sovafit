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
