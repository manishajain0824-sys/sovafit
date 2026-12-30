import { describe, expect, it } from 'vitest';
import { endAmrap, pauseAmrap, setRoundReps, startAmrap, tapRound } from '../../src/logs/amrap';
import { WorkoutLogDoc, parseWorkoutLogDocLenient } from '../../src/logs/schema';
import { LOG_TREE_SELECT, logRowToDoc, type LogTreeRow } from '../../src/logs/tree';
import { WORKOUT_BUILDER_SELECT, WORKOUT_TREE_SELECT, workoutRowToDoc, type WorkoutTreeRow } from '../../src/workouts/tree';
import type { WorkoutDoc } from '../../src/workouts/schema';
import { T0, amrapLog, amrapWorkout, iso } from './amrap-fixture';

const S = 1000;

/** The rows the server stores for `log` (what save_workout_log writes and LOG_TREE_SELECT reads back). */
function rowOf(log: WorkoutLogDoc, withAmrapColumns = true): LogTreeRow {
  return {
    id: log.id,
    workout_id: log.workoutId,
    name: log.name,
    status: log.status,
    started_at: log.startedAt,
    finished_at: log.finishedAt,
    last_activity_at: log.lastActivityAt,
    auto_finished: log.autoFinished,
    revision: log.revision,
    notes: log.notes,
    log_blocks: log.blocks.map((b, bi) => ({
      id: b.id,
      position: bi,
      kind: b.kind,
      section_id: b.sectionId,
      section_name: null,
      picked_exercise_id: b.pickedExerciseId,
      ...(withAmrapColumns
        ? {
            amrap_seconds: b.amrap?.seconds ?? null,
            amrap_name: b.amrap?.name ?? null,
            amrap_rounds: b.amrap?.rounds ?? null,
            // jsonb comes back as parsed JSON.
            amrap_state: b.amrap?.state ? (JSON.parse(JSON.stringify(b.amrap.state)) as unknown) : null,
          }
        : {}),
      log_exercises: b.exercises.map((e, ei) => ({
        id: e.id,
        position: ei,
        exercise_id: e.exerciseId,
        planned_workout_exercise_id: e.plannedWorkoutExerciseId,
        swapped_from_exercise_id: e.swappedFromExerciseId,
        note: e.note,
        tracking_type: null,
        each_side: e.eachSide ?? false,
        weight_per_side: e.weightPerSide ?? false,
        tempo: e.tempo ?? null,
        exercises: { name: e.exerciseName, tracking_type: e.trackingType },
        log_sets: e.sets.map((s, si) => ({
          id: s.id,
          position: si,
          set_type: s.setType,
          target_reps_min: s.target.repsMin,
          target_reps_max: s.target.repsMax,
          target_weight_kg: s.target.weightKg,
          target_duration_s: s.target.durationS,
          target_distance_m: s.target.distanceM,
          to_failure: s.target.toFailure,
          rest_seconds: s.target.restSeconds,
          actual_reps: s.actualReps,
          actual_weight_kg: s.actualWeightKg,
          actual_duration_s: s.actualDurationS,
          actual_distance_m: s.actualDistanceM,
          completed_at: s.completedAt,
        })),
      })),
    })),
  };
}

/** A running AMRAP with 3 rounds, own reps from round 4 on, in a workout with a normal bench block first. */
function midway() {
  const { log, blockId } = amrapLog({ withStraight: true });
  let l = startAmrap(log, blockId, T0);
  for (const t of [60, 120, 180]) l = tapRound(l, blockId, T0 + t * S);
  l = setRoundReps(l, blockId, [3, 10, 15], T0 + 190 * S);
  return { log: l, blockId };
}

describe('LOG_TREE_SELECT and logRowToDoc with AMRAP (PR 4)', () => {
  it('selects the four AMRAP columns of each block', () => {
    expect(LOG_TREE_SELECT).toContain('picked_exercise_id, amrap_seconds, amrap_name, amrap_rounds, amrap_state, log_exercises(');
  });

  it('reads a running AMRAP back exactly as the phone saved it (time, name, score, clock, own reps)', () => {
    const { log, blockId } = midway();
    const back = logRowToDoc(rowOf(log));
    const block = back.blocks.find((b) => b.id === blockId)!;
    expect(block.amrap).toEqual(log.blocks.find((b) => b.id === blockId)!.amrap);
    expect(WorkoutLogDoc.safeParse(back).success).toBe(true);
    expect(parseWorkoutLogDocLenient(back).amrapDropped).toEqual([]);
  });

  it('reads an ended and a paused clock back as stored', () => {
    const { log, blockId } = midway();
    const paused = pauseAmrap(log, blockId, T0 + 200 * S);
    expect(logRowToDoc(rowOf(paused)).blocks.find((b) => b.id === blockId)!.amrap).toEqual(paused.blocks.find((b) => b.id === blockId)!.amrap);
    const ended = endAmrap(log, blockId, T0 + 1300 * S);
    const back = logRowToDoc(rowOf(ended)).blocks.find((b) => b.id === blockId)!.amrap!;
    expect(back.state!.endedAt).toBe(T0 + 1200 * S);
    expect(back.rounds).toBe(3);
  });

  it('a normal block leaves `amrap` out (not null), so a doc read back equals the one saved', () => {
    const { log } = midway();
    const back = logRowToDoc(rowOf(log));
    const bench = back.blocks[0]!;
    expect('amrap' in bench).toBe(false);
    // And a log with no AMRAP at all reads exactly as it did before.
    const plain = logRowToDoc(rowOf({ ...log, blocks: [log.blocks[0]!] }));
    expect(plain.blocks.every((b) => !('amrap' in b))).toBe(true);
  });

  it('a row selected without the AMRAP columns (older select) has no `amrap` key, so a save keeps the stored one', () => {
    const { log, blockId } = midway();
    const back = logRowToDoc(rowOf(log, false));
    expect('amrap' in back.blocks.find((b) => b.id === blockId)!).toBe(false);
  });

  it('an AMRAP this build cannot read is left out (key absent = the server keeps it), never the log', () => {
    const { log, blockId } = midway();
    const row = rowOf(log);
    const b = row.log_blocks.find((x) => x.id === blockId)!;
    b.amrap_state = { ...(b.amrap_state as object), laps: 'not a list' };
    const back = logRowToDoc(row);
    expect('amrap' in back.blocks.find((x) => x.id === blockId)!).toBe(false);
    expect(back.blocks).toHaveLength(2);
    // The rounds must match the laps too.
    const row2 = rowOf(log);
    row2.log_blocks.find((x) => x.id === blockId)!.amrap_rounds = 7;
    expect('amrap' in logRowToDoc(row2).blocks.find((x) => x.id === blockId)!).toBe(false);
  });

  it('an AMRAP with plan reps per round over 100 (the log check refuses it) is left out, never the log (PR 3 fix round 1)', () => {
    const { log, blockId } = midway();
    const row = rowOf(log);
    const b = row.log_blocks.find((x) => x.id === blockId)!;
    b.log_exercises[0]!.log_sets[0]!.target_reps_min = 101;
    b.log_exercises[0]!.log_sets[0]!.target_reps_max = 101;
    const back = logRowToDoc(row);
    expect('amrap' in back.blocks.find((x) => x.id === blockId)!).toBe(false);
    expect(back.blocks).toHaveLength(2);
    expect(WorkoutLogDoc.safeParse(back).success).toBe(true);
  });

  it('an AMRAP scored in person (no clock) reads back with its rounds', () => {
    const { log, blockId } = amrapLog();
    const scored = { ...log, blocks: log.blocks.map((b) => (b.id === blockId ? { ...b, amrap: { ...b.amrap!, rounds: 9 } } : b)) };
    expect(logRowToDoc(rowOf(scored)).blocks[0]!.amrap).toEqual({ seconds: 1200, name: 'Cindy', rounds: 9, state: null });
  });
});

/** The rows the server stores for a planned workout. */
function workoutRowOf(doc: WorkoutDoc, withAmrapColumns = true): WorkoutTreeRow {
  return {
    id: doc.id,
    name: doc.name,
    notes: doc.notes,
    client_id: null,
    scheduled_on: null,
    workout_blocks: doc.blocks.map((b, bi) => ({
      id: b.id,
      position: bi,
      kind: b.kind,
      section_id: b.sectionId,
      section_name: null,
      ...(withAmrapColumns ? { amrap_seconds: b.amrap?.seconds ?? null, amrap_name: b.amrap?.name ?? null } : {}),
      workout_exercises: b.exercises.map((e, ei) => ({
        id: e.id,
        position: ei,
        exercise_id: e.exerciseId,
        note: e.note,
        tracking_type: null,
        each_side: false,
        weight_per_side: false,
        tempo: null,
        exercises: { name: e.exerciseName, tracking_type: e.trackingType },
        workout_sets: e.sets.map((s, si) => ({
          id: s.id,
          position: si,
          set_type: s.setType,
          target_reps_min: s.targetRepsMin,
          target_reps_max: s.targetRepsMax,
          target_weight_kg: s.targetWeightKg,
          target_duration_s: s.targetDurationS,
          target_distance_m: s.targetDistanceM,
          to_failure: s.toFailure,
          rest_seconds: s.restSeconds,
          note: s.note,
        })),
        workout_substitutes: [],
      })),
    })),
  };
}

describe('WORKOUT_TREE_SELECT and workoutRowToDoc with AMRAP (PR 4)', () => {
  it('selects the AMRAP time and name of each block, also in the builder select', () => {
    expect(WORKOUT_TREE_SELECT).toContain('workout_blocks(id, position, kind, section_id, section_name, amrap_seconds, amrap_name, ');
    expect(WORKOUT_BUILDER_SELECT).toContain('amrap_seconds, amrap_name');
  });

  it('reads the plan’s AMRAP; a normal block leaves `amrap` out', () => {
    const plan = amrapWorkout({ withStraight: true, name: null });
    const doc = workoutRowToDoc(workoutRowOf(plan));
    expect(doc.blocks[1]!.amrap).toEqual({ seconds: 1200, name: null });
    expect('amrap' in doc.blocks[0]!).toBe(false);
    expect('amrap' in workoutRowToDoc(workoutRowOf(plan, false)).blocks[1]!).toBe(false);
  });

  it('a log started from the read plan is an AMRAP with its time and name and no score yet', async () => {
    const { startLogFromWorkout } = await import('../../src/logs/start');
    const plan = amrapWorkout();
    let n = 0;
    const log = startLogFromWorkout(workoutRowToDoc(workoutRowOf(plan)), () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, iso(T0));
    expect(log.blocks[0]!.amrap).toEqual({ seconds: 1200, name: 'Cindy', rounds: null, state: null });
  });
});
