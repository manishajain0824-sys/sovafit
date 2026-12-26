// The staging check (ota-4) read "5 of 9 sets" after Mark all on both exercises of a 2 × 3 superset plus a 3-set
// Squat. These run the real paths the logger takes (log-flow-model markAll + shared fillAddedWeights, then the footer's
// workoutSetProgress) to pin the count down.
import {
  WorkoutDoc,
  completeSetWith,
  fillAddedWeights,
  startLogFromWorkout,
  swapLogExercise,
  toggleSet,
  workoutSetProgress,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { describe, expect, it } from 'vitest';
import { boxPlaceholder, cellPlaceholder, markAll, newlyTicked, prefillSets, undoMarkAllStack, stackMarkAllUndo, markAllPlan } from './log-flow-model';
import { setsCard } from './logger-v2-rows';

let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const NOW = '2026-12-01T10:00:00.000Z';

const set = (setType = 'normal', over: Record<string, unknown> = {}) => ({
  id: uuid(),
  setType,
  targetRepsMin: 10,
  targetRepsMax: 10,
  targetWeightKg: 20,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 60,
  note: null,
  ...over,
});
const exercise = (name: string, sets: unknown[], trackingType = 'weight_reps') => ({
  id: uuid(),
  exerciseId: uuid(),
  exerciseName: name,
  trackingType,
  eachSide: false,
  weightPerSide: false,
  tempo: null,
  substituteId: null,
  substituteOptions: [],
  note: null,
  sets,
});

/** Superset A: Bench + Row, 3 rounds; then Squat 3 sets (9 sets). `extra` adds rows to the superset's exercises. */
function log(extra: { warmups?: boolean; drops?: boolean } = {}): WorkoutLogDoc {
  const sec = uuid();
  const pre = extra.warmups ? [set('warmup')] : [];
  const drop = extra.drops ? [set('drop', { targetWeightKg: 15, restSeconds: 0 })] : [];
  const w = WorkoutDoc.parse({
    id: uuid(),
    name: 'Upper Superset',
    notes: null,
    sections: [{ id: sec, name: 'Main' }],
    blocks: [
      { id: uuid(), sectionId: sec, kind: 'superset', exercises: [exercise('Bench Press', [...pre, set(), set(), set(), ...drop]), exercise('Seated Row', [...pre, set(), set(), set()])] },
      { id: uuid(), sectionId: sec, kind: 'straight', exercises: [exercise('Barbell Squat', [set(), set(), set()])] },
    ],
  });
  return startLogFromWorkout(w, uuid, NOW);
}

const units = 'lb' as const;
const progression = { history: {}, units };
const exId = (l: WorkoutLogDoc, b: number, e: number) => l.blocks[b].exercises[e].id;

/** What the logger does on Mark all for one exercise (index.tsx markAllNow with v2 on). */
function markAllV2(l: WorkoutLogDoc, ids: string[]): WorkoutLogDoc {
  const after = markAll(l, ids, {}, NOW, progression);
  return after === l ? after : fillAddedWeights(after, newlyTicked(l, after), (doc) => prefillSets(doc, {}, progression), units);
}

describe('logger v2 footer count after Mark all', () => {
  it('Mark all on each superset exercise, then the Squat page reads 6 of 9', () => {
    let l = log();
    l = markAllV2(l, [exId(l, 0, 0)]);
    expect(workoutSetProgress(l).label).toBe('3 of 9 sets');
    l = markAllV2(l, [exId(l, 0, 1)]);
    expect(workoutSetProgress(l).label).toBe('6 of 9 sets');
  });
  it('a second Mark all joined to the first Undo bar: still 6; Undo takes both back to 0', () => {
    let l = log();
    const a = l;
    l = markAllV2(l, [exId(l, 0, 0)]);
    const u1 = stackMarkAllUndo(null, { before: a, after: l, ticked: newlyTicked(a, l) }, markAllPlan(a, [exId(a, 0, 0)], {}, progression), 1);
    const b = l;
    l = markAllV2(l, [exId(l, 0, 1)]);
    const u2 = stackMarkAllUndo(u1, { before: b, after: l, ticked: newlyTicked(b, l) }, markAllPlan(b, [exId(b, 0, 1)], {}, progression), 2);
    expect(workoutSetProgress(l).done).toBe(6);
    expect(workoutSetProgress(undoMarkAllStack(l, u2, NOW)).done).toBe(0);
  });
  it('a set already ticked by hand, or unticked after, counts once: 6, and 5 after one untick', () => {
    let l = log();
    const first = l.blocks[0].exercises[1].sets[0].id;
    l = completeSetWith(l, first, { reps: 10, weightKg: 20, durationS: null, distanceM: null }, NOW);
    l = markAllV2(l, [exId(l, 0, 0)]);
    l = markAllV2(l, [exId(l, 0, 1)]);
    expect(workoutSetProgress(l).label).toBe('6 of 9 sets');
    // The only way to 5 of 9: one superset set unticked afterwards (the tester's suspicion).
    l = toggleSet(l, first, NOW).log;
    expect(workoutSetProgress(l).label).toBe('5 of 9 sets');
  });
  it('warm-ups and drops are tickable rows: each counts, done and total alike', () => {
    let l = log({ warmups: true, drops: true });
    expect(workoutSetProgress(l).label).toBe('0 of 12 sets');
    l = markAllV2(l, [exId(l, 0, 0)]);
    l = markAllV2(l, [exId(l, 0, 1)]);
    expect(workoutSetProgress(l).label).toBe('9 of 12 sets');
  });
  it('a set with no numbers to save is skipped by Mark all, and stays in the total', () => {
    let l = log();
    // Row has no plan and no last time: nothing to save, so Mark all ticks none of it ("Nothing to tick yet").
    // (One empty set after a planned one is NOT skipped: the earlier set's numbers carry into it.)
    l = {
      ...l,
      blocks: l.blocks.map((b, bi) =>
        bi !== 0 ? b : { ...b, exercises: b.exercises.map((e, ei) => (ei !== 1 ? e : { ...e, sets: e.sets.map((x) => ({ ...x, target: { ...x.target, repsMin: null, repsMax: null, weightKg: null } })) })) },
      ),
    };
    expect(markAllPlan(l, [exId(l, 0, 1)], {}, progression)).toMatchObject({ tick: 0, skip: 3 });
    l = markAllV2(l, [exId(l, 0, 0)]);
    l = markAllV2(l, [exId(l, 0, 1)]);
    expect(workoutSetProgress(l).label).toBe('3 of 9 sets');
  });
  it('after a swap to a bodyweight exercise (set 1 ticked before), Mark all still reaches 6 of 9', () => {
    let l = log();
    const row = l.blocks[0].exercises[1];
    l = completeSetWith(l, row.sets[0].id, { reps: 10, weightKg: 20, durationS: null, distanceM: null }, NOW);
    l = swapLogExercise(l, row.id, { id: uuid(), name: 'Push-Up', trackingType: 'reps' }, NOW);
    l = markAllV2(l, [exId(l, 0, 0)]);
    l = markAllV2(l, [exId(l, 0, 1)]);
    expect(workoutSetProgress(l).label).toBe('6 of 9 sets');
  });
});

describe('logger v2: BW in a ticked bodyweight set (ota-4 finding 2)', () => {
  const addedCell = (l: WorkoutLogDoc, setIndex: number) => {
    const ex = l.blocks[0].exercises[1];
    return { cell: setsCard(ex, units, []).rows[setIndex].cells.find((c) => c.field === 'weight')!, done: ex.sets[setIndex].completedAt !== null };
  };
  it('a set ticked before a swap to a bodyweight exercise reads "BW", not a blank box', () => {
    let l = log();
    const row = l.blocks[0].exercises[1];
    l = completeSetWith(l, row.sets[0].id, { reps: 10, weightKg: 20, durationS: null, distanceM: null }, NOW);
    l = swapLogExercise(l, row.id, { id: uuid(), name: 'Push-Up', trackingType: 'reps' }, NOW);
    const { cell, done } = addedCell(l, 0);
    expect(done).toBe(true);
    expect(cell.value).toBe('');
    expect(cellPlaceholder(cell, done)).toBe('BW');
  });
  it('a ticked bodyweight set saved with 0 added reads "BW"; with +25, its number', () => {
    let l = log();
    const row = l.blocks[0].exercises[1];
    l = swapLogExercise(l, row.id, { id: uuid(), name: 'Push-Up', trackingType: 'reps' }, NOW);
    const [s1, s2] = l.blocks[0].exercises[1].sets;
    l = completeSetWith(l, s1.id, { reps: 10, weightKg: 0, durationS: null, distanceM: null }, NOW);
    l = completeSetWith(l, s2.id, { reps: 10, weightKg: 25 * 0.45359237, durationS: null, distanceM: null }, NOW);
    const a = addedCell(l, 0);
    expect(cellPlaceholder(a.cell, a.done)).toBe('BW');
    expect(a.cell.value).toBe('');
    expect(addedCell(l, 1).cell.value).toBe('25');
  });
  it('other ticked boxes still show only what was saved (no faint plan)', () => {
    expect(cellPlaceholder({ placeholder: '45' }, true)).toBe('');
    expect(cellPlaceholder({ placeholder: '45' }, false)).toBe('45');
  });
  it('an empty box reads \u201c\u2013\u201d, ticked or not (a set ticked with help, back on the squat, is not a blank box)', () => {
    expect(boxPlaceholder({ placeholder: '' }, true)).toBe('\u2013');
    expect(boxPlaceholder({ placeholder: '' }, false)).toBe('\u2013');
    expect(boxPlaceholder({ placeholder: '45' }, false)).toBe('45');
    // A ticked set shows only what was saved: no suggestion in an empty box.
    expect(boxPlaceholder({ placeholder: '45' }, true)).toBe('\u2013');
    // The added-weight box keeps its "BW".
    expect(boxPlaceholder({ placeholder: 'BW', prefix: '+' }, true)).toBe('BW');
  });
});
