import { describe, expect, it } from 'vitest';
import { amrapDone, endAmrap, saveAmrap, startAmrap, tapRound } from '../../src/logs/amrap';
import { completeAllSets } from '../../src/logs/coach-session';
import { addDropSet, supersetDropState } from '../../src/logs/drops';
import { afterDone, isBlockDone, nextOpenBlock } from '../../src/logs/flow';
import { blockHeading, whereTheyAre } from '../../src/logs/live';
import { exerciseStop, loggerStops, skipSupersetStop } from '../../src/logs/logger-v2';
import {
  addLogDrop,
  addLogExerciseToSuperset,
  addLogSet,
  canAddToSuperset,
  canSplitFromSuperset,
  canSupersetWithNew,
  completeSet,
  removeLogExercise,
  removeLogSet,
  stepActual,
  supersetPartners,
  supersetWith,
  supersetWithNextTarget,
  swapLogExercise,
  toggleSet,
  uncompleteSet,
  updateActual,
} from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { WorkoutLogDoc as LogSchema } from '../../src/logs/schema';
import { addLogRound, roundRemoval } from '../../src/logs/set-removal';
import { addToSupersetLine } from '../../src/logs/summary';
import { loggedWorkoutDoc } from '../../src/logs/to-library';
import { swapLogFromPast } from '../../src/logs/workout-swap';
import {
  addDrop,
  addExerciseToSuperset,
  addRound,
  addSet,
  canAddRound,
  canJoinWithNext,
  joinWithNext,
  removeRound,
  removeSet,
  splitSuperset,
} from '../../src/workouts/doc-ops';
import { duplicateWorkoutDoc } from '../../src/workouts/duplicate';
import { plannerColumn, setSetsAndReps } from '../../src/workouts/planner';
import { workoutPreview } from '../../src/workouts/preview';
import { programAnalytics } from '../../src/workouts/program-analytics';
import { restoreRemoved } from '../../src/workouts/restore-removed';
import { WorkoutDoc } from '../../src/workouts/schema';
import { T0, amrapBlockOf, amrapLog, amrapWorkout, iso } from './amrap-fixture';
import { uuid } from './fixture';

// The plan's "changed files" list: an AMRAP is one stop, and no superset, set or swap change can reshape it.

const MIN = 60_000;
const NOW = iso(T0 + 30 * MIN);
const pick = { id: uuid(), name: 'Row', trackingType: 'reps' as const };

/** Bench, then Cindy started with `rounds` rounds tapped (a minute apart). */
function running(rounds = 0) {
  const { log: l, blockId } = amrapLog({ withStraight: true });
  let log = startAmrap(l, blockId, T0);
  for (let m = 1; m <= rounds; m += 1) log = tapRound(log, blockId, T0 + m * MIN);
  return { log, blockId, block: amrapBlockOf(log), blockIndex: log.blocks.findIndex((b) => b.id === blockId) };
}

function ended(rounds = 3) {
  const r = running(rounds);
  const log = saveAmrap(endAmrap(r.log, r.blockId, T0 + 20 * MIN), r.blockId, T0 + 20 * MIN);
  return { ...r, log: { ...log, status: 'completed' as const, finishedAt: iso(T0 + 21 * MIN) } as WorkoutLogDoc };
}

describe('ops: no set, tick, superset or swap change inside an AMRAP', () => {
  it('refuses with the same object', () => {
    const { log, block, blockId } = running(2);
    const ex = block.exercises[0]!;
    const set = ex.sets[0]!;
    expect(addLogSet(log, ex.id, uuid, NOW)).toBe(log);
    expect(addLogDrop(log, ex.id, set.id, uuid, NOW)).toBe(log);
    expect(removeLogSet(log, ex.id, set.id, NOW)).toBe(log);
    expect(swapLogExercise(log, ex.id, pick, NOW)).toBe(log);
    expect(removeLogExercise(log, ex.id, NOW)).toBe(log);
    expect(completeSet(log, block.exercises[1]!.sets[0]!.id, NOW)).toBe(log);
    expect(uncompleteSet(log, set.id, NOW)).toBe(log);
    expect(updateActual(log, set.id, { actualReps: 99 })).toBe(log);
    expect(stepActual(log, set.id, 'reps', 1, 'kg', 10)).toBe(log);
    expect(toggleSet(log, set.id, NOW)).toEqual({ log, completed: null });
    expect(canAddToSuperset(log, blockId)).toBe(false);
    expect(addLogExerciseToSuperset(log, pick, blockId, uuid, NOW)).toBe(log);
    expect(canSupersetWithNew(log, blockId)).toBe(false);
    expect(canSplitFromSuperset(log, blockId, ex.id)).toBe(false);
    expect(supersetPartners(log, blockId)).toEqual([]);
    expect(addLogRound(log, blockId, uuid, NOW)).toBe(log);
    expect(roundRemoval(block, 1)).toBeNull();
    // Even an AMRAP exercise counted by weight gets no drop set.
    const weighted = { ...block, exercises: block.exercises.map((e) => ({ ...e, trackingType: 'weight_reps' as const })) };
    expect(supersetDropState(weighted, 'kg', () => [])).toEqual({ kind: 'blocked', reason: 'not_weighted' });
    expect(addDropSet(log, ex.id, set.id, uuid(), 'kg', [], NOW)).toBe(log);
  });

  it('never joins a normal exercise into an AMRAP from outside', () => {
    const { log } = running(1);
    const bench = log.blocks[0]!;
    expect(supersetWithNextTarget(log, bench.id)).toBeNull();
    expect(supersetPartners(log, bench.id)).toEqual([]);
    const amrapEx = amrapBlockOf(log).exercises[0]!;
    expect(supersetWith(log, bench.id, amrapEx.id, NOW)).toBe(log);
  });

  it('leaves the normal exercises as they were', () => {
    const { log } = running(1);
    const bench = log.blocks[0]!.exercises[0]!;
    expect(addLogSet(log, bench.id, uuid, NOW)).not.toBe(log);
    expect(completeSet(log, bench.sets[0]!.id, NOW)).not.toBe(log);
  });
});

describe('doc-ops: the builder cannot reshape an AMRAP', () => {
  const doc = amrapWorkout({ withStraight: true });
  const b = doc.blocks[1]!;
  const ex = b.exercises[0]!;
  it('refuses with the same object', () => {
    expect(addExerciseToSuperset(doc, b.id, pick, uuid)).toBe(doc);
    expect(addSet(doc, b.id, ex.id, uuid)).toBe(doc);
    expect(canAddRound(b)).toBe(false);
    expect(addRound(doc, b.id, uuid)).toBe(doc);
    expect(removeRound(doc, b.id)).toBe(doc);
    expect(addDrop(doc, b.id, ex.id, ex.sets[0]!.id, uuid)).toBe(doc);
    expect(removeSet(doc, b.id, ex.id, ex.sets[0]!.id)).toBe(doc);
    expect(canJoinWithNext(doc, doc.blocks[0]!.id)).toBe(false);
    expect(joinWithNext(doc, doc.blocks[0]!.id, uuid)).toBe(doc);
    expect(splitSuperset(doc, b.id, 1, uuid)).toBe(doc);
    expect(setSetsAndReps(doc, b.id, ex.id, { sets: 3, reps: '8' }, uuid)).toBe(doc);
  });

  it('puts back a removed exercise up to the AMRAP limit of 8, not the superset limit of 4', () => {
    const big = amrapWorkout({ reps: [1, 2, 3, 4, 5], lib: [uuid(), uuid(), uuid(), uuid(), uuid()] });
    const block = big.blocks[0]!;
    const without: WorkoutDoc = { ...big, blocks: [{ ...block, exercises: block.exercises.slice(0, 4) }] };
    const back = restoreRemoved(without, big, block.id, block.exercises[4]!.id);
    expect(back.blocks[0]!.exercises).toHaveLength(5);
    expect(back.blocks[0]!.amrap).toEqual(block.amrap);
  });
});

describe('flow and logger: an AMRAP is one stop, open until its clock ends', () => {
  it('stays open after a round and is done once ended', () => {
    const r = running(1);
    expect(isBlockDone(r.block)).toBe(false);
    expect(amrapDone(r.block)).toBe(false);
    expect(nextOpenBlock(r.log, 0)).toBe(r.blockIndex);
    // Ticking the bench's last set is not "last" while the AMRAP runs.
    expect(afterDone(r.log, 0, r.log.blocks[0]!.exercises[0]!.sets[0]!.id).kind).not.toBe('last');
    const e = ended(1);
    expect(isBlockDone(amrapBlockOf(e.log))).toBe(true);
  });

  it('has one stop, on its first exercise', () => {
    const r = running(2);
    const stops = loggerStops(r.log, [0, 1]).filter((s) => s.blockIndex === r.blockIndex);
    expect(stops).toEqual([{ blockIndex: r.blockIndex, exerciseIndex: 0, round: 1 }]);
    expect(exerciseStop(r.log, r.blockIndex, 2)).toEqual(stops[0]);
    expect(skipSupersetStop(r.log, [0, 1], stops[0]!)).toBeNull();
  });
});

describe('live, coach session and summary', () => {
  it('names the AMRAP and gives no superset round', () => {
    const r = running(2);
    expect(blockHeading(r.block)).toBe('AMRAP · 20 MIN');
    const at = whereTheyAre({ ...r.log, blocks: [r.log.blocks[1]!] });
    expect(at).toMatchObject({ round: null, rounds: null });
    expect(addToSupersetLine(r.log, r.blockId)).toBeNull();
  });

  it('Mark all leaves the AMRAP alone', () => {
    const { log: l, blockId } = amrapLog();
    expect(completeAllSets(l, blockId, () => [], NOW)).toBe(l);
  });
});

describe('planner, analytics and preview', () => {
  const doc = amrapWorkout({ withStraight: true });
  it('shows the AMRAP rows as not editable, with the time', () => {
    const rows = plannerColumn(doc, 'kg').sections.flatMap((s) => s.rows).filter((r) => r.blockId === doc.blocks[1]!.id);
    expect(rows.map((r) => r.prescription)).toEqual(['AMRAP · 20 min · 5', 'AMRAP · 20 min · 10', 'AMRAP · 20 min · 15']);
    expect(rows.every((r) => !r.repsEditable)).toBe(true);
    expect(workoutPreview(doc, 'kg').lines[1]!.text).toBe('AMRAP · 20 min · Cindy: Pull-up, Push-up, Air squat');
  });

  it('leaves the AMRAP out of the muscle analytics', () => {
    const a = programAnalytics({ scope: 'picked', docs: [{ doc, occurrences: 1 }], exerciseMuscles: new Map() });
    const benchOnly = programAnalytics({ scope: 'picked', docs: [{ doc: { ...doc, blocks: [doc.blocks[0]!] }, occurrences: 1 }], exerciseMuscles: new Map() });
    expect(a.totals).toEqual(benchOnly.totals);
  });
});

describe('copies carry the plan and drop the score', () => {
  it('duplicate keeps time and name', () => {
    const doc = amrapWorkout();
    const copy = duplicateWorkoutDoc(doc, uuid);
    expect(copy.blocks[0]!.amrap).toEqual({ seconds: 1200, name: 'Cindy' });
    expect(WorkoutDoc.parse(copy)).toEqual(copy);
  });

  it('save to Library keeps the coach reps, not the totals', () => {
    const { log } = ended(3);
    const res = loggedWorkoutDoc(log, uuid);
    if (!res.ok) throw new Error('nothing done');
    const b = res.doc.blocks.find((x) => x.amrap)!;
    expect(b.amrap).toEqual({ seconds: 1200, name: 'Cindy' });
    expect(b.kind).toBe('superset');
    expect(b.exercises.map((e) => e.sets.map((s) => [s.targetRepsMin, s.targetRepsMax, s.targetWeightKg]))).toEqual([
      [[5, 5, null]],
      [[10, 10, null]],
      [[15, 15, null]],
    ]);
    expect(WorkoutDoc.parse(res.doc)).toEqual(res.doc);
  });

  it('a workout swap from a past log copies the plan, with no rounds, state or ticks', () => {
    const { log } = ended(3);
    const swapped = swapLogFromPast(log, null, uuid, NOW);
    const b = amrapBlockOf(swapped);
    expect(b.amrap).toEqual({ seconds: 1200, name: 'Cindy', rounds: null, state: null });
    expect(b.exercises.map((e) => e.sets.map((s) => [s.target.repsMin, s.completedAt, s.actualReps]))).toEqual([
      [[5, null, null]],
      [[10, null, null]],
      [[15, null, null]],
    ]);
    expect(LogSchema.parse(swapped)).toEqual(swapped);
  });

  it('a swap that cannot use every exercise copies the usable ones as plain sets', () => {
    const { log } = ended(3);
    const block = amrapBlockOf(log);
    const gone = block.exercises[2]!.exerciseId;
    const swapped = swapLogFromPast(log, null, uuid, NOW, (id) => id !== gone);
    const copy = swapped.blocks.find((b) => b.exercises.some((e) => e.exerciseId === block.exercises[0]!.exerciseId))!;
    expect(copy.amrap ?? null).toBeNull();
    expect(copy.exercises).toHaveLength(2);
  });
});
