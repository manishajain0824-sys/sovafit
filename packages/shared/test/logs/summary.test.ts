import { describe, expect, it } from 'vitest';
import type { LogSetDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import {
  AUTO_FINISH_IDLE_MS,
  REMINDER_DELAY_MS,
  REOPEN_WINDOW_MS,
  autoFinish,
  autoFinishTime,
  canReopen,
  completedSetCount,
  hasTypedData,
  ADD_EXERCISE_LIMIT,
  addExerciseLine,
  addToSupersetLine,
  canAddLogExercise,
  addedLabel,
  isAddedExercise,
  isPlannedLog,
  withoutUntouchedAdded,
  logDurationS,
  logVolumeKg,
  shouldAutoFinish,
} from '../../src/logs/summary';
import { MAX_LOG_BLOCKS } from '../../src/logs/schema';
import { reopenLog } from '../../src/logs/ops';
import { fixtureWorkout, uuid } from './fixture';

const T0 = '2026-11-05T10:00:00.000Z';
const H = 60 * 60 * 1000;
const M = 60 * 1000;
const at = (iso: string, plusMs: number) => new Date(Date.parse(iso) + plusMs).toISOString();

const base = () => startLogFromWorkout(fixtureWorkout(), uuid, T0);

/** Replace the straight exercise's sets, and optionally add a reps-only exercise, with explicit actuals. */
function withSets(sets: Partial<LogSetDoc>[], extra?: Partial<LogSetDoc>[]): WorkoutLogDoc {
  const log = base();
  const ex = log.blocks[0]!.exercises[0]!;
  ex.sets = sets.map((s, i) => ({ ...ex.sets[Math.min(i, ex.sets.length - 1)]!, id: uuid(), setType: 'normal' as const, ...s }));
  if (extra) {
    const ex2 = log.blocks[1]!.exercises[0]!;
    ex2.trackingType = 'reps';
    ex2.sets = extra.map((s) => ({ ...ex2.sets[0]!, id: uuid(), ...s }));
  }
  return log;
}

const done = (reps: number, kg: number, completedAt = at(T0, 5 * M)): Partial<LogSetDoc> => ({
  actualReps: reps,
  actualWeightKg: kg,
  completedAt,
});

describe('log summary', () => {
  it('exposes the timing constants', () => {
    expect(AUTO_FINISH_IDLE_MS).toBe(3 * H);
    expect(REMINDER_DELAY_MS).toBe(20 * M);
    expect(REOPEN_WINDOW_MS).toBe(24 * H);
  });

  it('volume counts only completed weight_reps sets', () => {
    const log = withSets(
      [done(10, 60), done(10, 60), done(10, 60), { actualReps: 10, actualWeightKg: 60, completedAt: null }],
      [{ actualReps: 15, actualWeightKg: null, completedAt: at(T0, 6 * M) }],
    );
    expect(logVolumeKg(log)).toBe(1800);
    expect(completedSetCount(log)).toBe(4);
  });

  it('volume counts warm-ups and drops', () => {
    const log = withSets([
      { ...done(10, 20), setType: 'warmup' },
      done(8, 60),
      { ...done(6, 40), setType: 'drop' },
    ]);
    expect(logVolumeKg(log)).toBe(920);
    expect(logVolumeKg(withSets([{ ...done(10, 20), setType: 'warmup' }]))).toBe(200);
  });

  it('volume treats null reps or weight as zero and rounds to 1 decimal', () => {
    const log = withSets([done(3, 33.333), { actualReps: null, actualWeightKg: 50, completedAt: at(T0, 5 * M) }]);
    expect(logVolumeKg(log)).toBe(100);
  });

  it('duration uses finishedAt when set, lastActivityAt while in progress', () => {
    const finished = { ...base(), status: 'completed' as const, finishedAt: at(T0, 45 * M) };
    expect(logDurationS(finished)).toBe(2700);
    const live = { ...base(), lastActivityAt: at(T0, 10 * M + 500) };
    expect(logDurationS(live)).toBe(600);
  });

  it('shouldAutoFinish is false at 2h59m and true at 3h, and only when in progress', () => {
    const log = { ...base(), lastActivityAt: T0 };
    expect(shouldAutoFinish(log, Date.parse(T0) + 3 * H - M)).toBe(false);
    expect(shouldAutoFinish(log, Date.parse(T0) + 3 * H)).toBe(true);
    expect(shouldAutoFinish({ ...log, status: 'completed' }, Date.parse(T0) + 4 * H)).toBe(false);
  });

  it('autoFinish completes at the last completedAt with revision + 1', () => {
    const log = { ...withSets([done(10, 60, '2026-11-05T10:05:00.000Z'), done(10, 60, '2026-11-05T10:40:00.000Z')]), revision: 4 };
    expect(autoFinishTime(log)).toBe('2026-11-05T10:40:00.000Z');
    const out = autoFinish(log);
    expect(out.status).toBe('completed');
    expect(out.autoFinished).toBe(true);
    expect(out.finishedAt).toBe('2026-11-05T10:40:00.000Z');
    expect(out.revision).toBe(5);
    expect(log.status).toBe('in_progress');
  });

  it('autoFinish with no completed sets discards, and autoFinishTime falls back to startedAt', () => {
    const log = base();
    expect(autoFinishTime(log)).toBe(T0);
    const out = autoFinish(log);
    expect(out.status).toBe('discarded');
    // Marked automatic like the server job's discard, so both say the same about what happened.
    expect(out.autoFinished).toBe(true);
    expect(out.finishedAt).toBeNull();
    expect(out.revision).toBe(log.revision + 1);
  });

  it('canReopen is true at 23h59m, false at 24h, false when not auto-finished', () => {
    const fin = '2026-11-05T12:00:00.000Z';
    const log: WorkoutLogDoc = { ...base(), status: 'completed', autoFinished: true, finishedAt: fin };
    expect(canReopen(log, Date.parse(fin) + 24 * H - M)).toBe(true);
    expect(canReopen(log, Date.parse(fin) + 24 * H)).toBe(false);
    expect(canReopen({ ...log, autoFinished: false }, Date.parse(fin) + H)).toBe(false);
    expect(canReopen({ ...log, status: 'discarded' }, Date.parse(fin) + H)).toBe(false);
  });

  // Audit R1 (19 Dec 2026): typed but unticked sets are never thrown away.
  it('hasTypedData: numbers in any set (ticked or not) or a note; planned targets alone are not typed', () => {
    expect(hasTypedData(base())).toBe(false);
    expect(hasTypedData(withSets([{ actualReps: 8, completedAt: null }]))).toBe(true);
    expect(hasTypedData(withSets([{ actualWeightKg: 40, completedAt: null }]))).toBe(true);
    expect(hasTypedData(withSets([], [{ actualDurationS: 30, completedAt: null }]))).toBe(true);
    expect(hasTypedData(withSets([{ actualInclinePct: 4, completedAt: null }]))).toBe(true);
    expect(hasTypedData(withSets([{ actualLevel: 6, completedAt: null }]))).toBe(true);
    expect(hasTypedData({ ...base(), notes: 'knee sore' })).toBe(true);
    expect(hasTypedData({ ...base(), notes: '   ' })).toBe(false);
  });

  it('a workout set aside with typed, unticked sets keeps its numbers and stays reopenable for 24 h', () => {
    const typed = withSets([{ actualReps: 8, actualWeightKg: 60, completedAt: null }]);
    const out = autoFinish(typed);
    expect(out.status).toBe('discarded');
    expect(out.blocks[0]!.exercises[0]!.sets[0]!.actualReps).toBe(8);
    const setAside = Date.parse(out.lastActivityAt) + AUTO_FINISH_IDLE_MS;
    expect(canReopen(out, setAside + H)).toBe(true);
    expect(canReopen(out, setAside + 24 * H - M)).toBe(true);
    expect(canReopen(out, setAside + 24 * H)).toBe(false);
    // Nothing typed: nothing to keep, as before.
    expect(canReopen(autoFinish(base()), setAside + H)).toBe(false);
    // A discard the client chose (not automatic) is never offered.
    expect(canReopen({ ...out, autoFinished: false }, setAside + H)).toBe(false);
  });

  it('reopenLog takes a set-aside log back to in progress with its numbers', () => {
    const out = autoFinish(withSets([{ actualReps: 8, completedAt: null }]));
    const now = new Date(Date.parse(out.lastActivityAt) + AUTO_FINISH_IDLE_MS + H).toISOString();
    const back = reopenLog(out, now);
    expect(back.status).toBe('in_progress');
    expect(back.autoFinished).toBe(false);
    expect(back.blocks[0]!.exercises[0]!.sets[0]!.actualReps).toBe(8);
    expect(back.revision).toBe(out.revision + 1);
  });
});

describe('planned or not', () => {
  it('a log from a plan is planned, and only its exercises with no planned link are added', () => {
    const log = base();
    expect(isPlannedLog(log)).toBe(true);
    const ex = log.blocks[0]!.exercises[0]!;
    expect(isAddedExercise(log, ex)).toBe(false);
    const added = { ...ex, id: uuid(), plannedWorkoutExerciseId: null };
    expect(isAddedExercise(log, added)).toBe(true);
  });

  it('stays planned after the plan is deleted (workoutId null), since its exercises keep their planned link', () => {
    const log = { ...base(), workoutId: null };
    expect(isPlannedLog(log)).toBe(true);
    expect(isAddedExercise(log, log.blocks[0]!.exercises[0]!)).toBe(false);
  });

  it('a log with no planned exercise is unplanned, and nothing in it counts as added', () => {
    const log = base();
    const blocks = log.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((e) => ({ ...e, plannedWorkoutExerciseId: null })),
    }));
    const unplanned = { ...log, workoutId: null, blocks };
    expect(isPlannedLog(unplanned)).toBe(false);
    expect(isAddedExercise(unplanned, blocks[0]!.exercises[0]!)).toBe(false);
    expect(isPlannedLog({ ...unplanned, blocks: [] })).toBe(false);
  });

  it('addedLabel: "Added today" while the workout is going, "Added" once it is over, null for a planned exercise', () => {
    const log = base();
    const ex = log.blocks[0]!.exercises[0]!;
    const added = { ...ex, id: uuid(), plannedWorkoutExerciseId: null };
    expect(addedLabel(log, added)).toBe('Added today');
    expect(addedLabel({ ...log, status: 'completed' }, added)).toBe('Added');
    expect(addedLabel(log, ex)).toBeNull();
  });
  it('withoutUntouchedAdded drops an added exercise with no ticked set, and keeps one that was started', () => {
    const log = base();
    const ex = log.blocks[0]!.exercises[0]!;
    const addedEx = { ...ex, id: uuid(), plannedWorkoutExerciseId: null, sets: ex.sets.map((s) => ({ ...s, id: uuid(), completedAt: null })) };
    const block = { ...log.blocks[0]!, id: uuid(), exercises: [addedEx] };
    const withAdded = { ...log, blocks: [log.blocks[0]!, block, ...log.blocks.slice(1)] };
    expect(withoutUntouchedAdded(withAdded).blocks).toEqual(log.blocks);
    const started = { ...block, exercises: [{ ...addedEx, sets: addedEx.sets.map((s, i) => (i === 0 ? { ...s, completedAt: T0 } : s)) }] };
    const withStarted = { ...log, blocks: [log.blocks[0]!, started, ...log.blocks.slice(1)] };
    expect(withoutUntouchedAdded(withStarted)).toBe(withStarted);
    expect(withoutUntouchedAdded(log)).toBe(log);
  });

  it('withoutUntouchedAdded drops an untouched exercise added into a superset, keeping the superset', () => {
    const log = base();
    const ss = log.blocks[1]!;
    const addedEx = { ...ss.exercises[0]!, id: uuid(), plannedWorkoutExerciseId: null, sets: ss.exercises[0]!.sets.map((s) => ({ ...s, id: uuid(), completedAt: null })) };
    const withAdded = { ...log, blocks: [log.blocks[0]!, { ...ss, exercises: [...ss.exercises, addedEx] }] };
    expect(withoutUntouchedAdded(withAdded).blocks).toEqual(log.blocks);
    // A superset left with one exercise counts as a straight one.
    const lone = { ...log, blocks: [log.blocks[0]!, { ...ss, exercises: [ss.exercises[0]!, addedEx] }] };
    expect(withoutUntouchedAdded(lone).blocks[1]).toMatchObject({ kind: 'straight', exercises: [ss.exercises[0]] });
  });

  it('addToSupersetLine says who the new exercise joins and for how many rounds', () => {
    const log = base();
    const ss = log.blocks[1]!;
    const names = `${ss.exercises[0]!.exerciseName} + ${ss.exercises[1]!.exerciseName}`;
    expect(addToSupersetLine(log, ss.id)).toBe(`For this session only: joins ${names} for 3 rounds. The plan doesn't change.`);
    const unplanned = { ...log, blocks: log.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, plannedWorkoutExerciseId: null })) })) };
    expect(addToSupersetLine(unplanned, ss.id)).toBe(`Joins ${names} for 3 rounds.`);
    expect(addToSupersetLine(log, log.blocks[0]!.id)).toBeNull();
  });

  it('addExerciseLine names where the new exercise goes', () => {
    const log = base();
    expect(addExerciseLine(log, log.blocks[0]!.id)).toBe(
      `For this session only, after ${log.blocks[0]!.exercises[0]!.exerciseName}. The plan doesn't change.`,
    );
    const ss = log.blocks[1]!;
    expect(addExerciseLine(log, ss.id)).toBe(
      `For this session only, after ${ss.exercises[0]!.exerciseName} + ${ss.exercises[1]!.exerciseName}. The plan doesn't change.`,
    );
    expect(addExerciseLine(log, null)).toBe("For this session only. The plan doesn't change.");
  });

  it('addExerciseLine in an unplanned workout says only where (there is no plan to keep)', () => {
    const planned = base();
    const log = {
      ...planned,
      workoutId: null,
      blocks: planned.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, plannedWorkoutExerciseId: null })) })),
    };
    expect(addExerciseLine(log, log.blocks[0]!.id)).toBe(`After ${log.blocks[0]!.exercises[0]!.exerciseName}.`);
    expect(addExerciseLine(log, null)).toBeNull();
  });

  it('canAddLogExercise: a session holds at most 30 exercises (pages)', () => {
    const log = base();
    expect(canAddLogExercise(log)).toBe(true);
    const full = { ...log, blocks: Array.from({ length: MAX_LOG_BLOCKS }, (_, i) => ({ ...log.blocks[0]!, id: `${i}` })) };
    expect(canAddLogExercise(full)).toBe(false);
    expect(ADD_EXERCISE_LIMIT).toBe('A session holds at most 30 exercises.');
  });

});
