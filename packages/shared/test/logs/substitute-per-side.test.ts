import { describe, expect, it } from 'vitest';
import { chooseSubstitute, clearSubstitute } from '../../src/logs/substitutes';
import { completeSet, updateActual } from '../../src/logs/ops';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { logVolumeKg } from '../../src/logs/summary';
import { setLiftedKg } from '../../src/logs/volume';
import { addStraightBlock, addSubstitute } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { emptyWorkout } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import { WORKOUT_TREE_SELECT, workoutRowToDoc } from '../../src/workouts/tree';
import { uuid } from './fixture';

const T0 = '2026-12-24T10:00:00.000Z';
const T1 = '2026-12-24T10:05:00.000Z';
const BAR: ExercisePick = { id: uuid(), name: 'Barbell Row', trackingType: 'weight_reps', equipment: 'Barbell', perSide: null };
const DB: ExercisePick = { id: uuid(), name: 'Dumbbell Row', trackingType: 'weight_reps', equipment: 'Dumbbell', perSide: 'side' };
const GOBLET: ExercisePick = { id: uuid(), name: 'Goblet Squat', trackingType: 'weight_reps', equipment: 'Kettlebell', perSide: null };
const BARBELL_SUB: ExercisePick = { id: uuid(), name: 'Cable Row', trackingType: 'weight_reps', equipment: 'Cable', perSide: null };
const NOEQ: ExercisePick = { id: uuid(), name: 'Dumbbell Curl', trackingType: 'weight_reps' };

function plan(planned: ExercisePick, subs: ExercisePick[]): WorkoutDoc {
  let d = addStraightBlock(emptyWorkout(uuid, 'Back'), planned, uuid);
  const b = d.blocks[0]!;
  for (const s of subs) d = addSubstitute(d, b.id, b.exercises[0]!.id, s, uuid);
  return WorkoutDoc.parse(d);
}
const ex = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const subIdOf = (l: WorkoutLogDoc, name: string) => ex(l).substituteOptions.find((o) => o.exerciseName === name)!.substituteId;

describe('a coach substitute follows the same each / per-side rule as a planned exercise', () => {
  it('a dumbbell substitute counts both dumbbells: 30 x 10 = 600, and reads each', () => {
    let log = startLogFromWorkout(plan(BAR, [DB]), uuid, T0);
    expect(ex(log).weightPerSide).toBe(false);
    log = chooseSubstitute(log, ex(log).id, subIdOf(log, 'Dumbbell Row'), uuid, T0);
    expect(ex(log).weightPerSide).toBe(true);
    const id = ex(log).sets[0]!.id;
    log = completeSet(updateActual(log, id, { actualWeightKg: 30, actualReps: 10 }), id, T1);
    expect(setLiftedKg(ex(log), ex(log).sets[0]!)).toBe(600);
    expect(logVolumeKg(log)).toBe(600);
    expect(WorkoutLogDoc.safeParse(log).success).toBe(true);
  });

  it('a one-implement kettlebell substitute (goblet) is not doubled', () => {
    const log = startLogFromWorkout(plan(BAR, [GOBLET]), uuid, T0);
    const out = chooseSubstitute(log, ex(log).id, subIdOf(log, 'Goblet Squat'), uuid, T0);
    expect(ex(out).weightPerSide).toBe(false);
  });

  it('a cable substitute is a total weight', () => {
    const log = startLogFromWorkout(plan(DB, [BARBELL_SUB]), uuid, T0);
    expect(ex(log).weightPerSide).toBe(true);
    const out = chooseSubstitute(log, ex(log).id, subIdOf(log, 'Cable Row'), uuid, T0);
    expect(ex(out).weightPerSide).toBe(false);
  });

  it('a substitute with no equipment known stays a total weight (safe: never doubles on a guess)', () => {
    const log = startLogFromWorkout(plan(BAR, [NOEQ]), uuid, T0);
    const out = chooseSubstitute(log, ex(log).id, subIdOf(log, 'Dumbbell Curl'), uuid, T0);
    expect(ex(out).weightPerSide).toBe(false);
  });

  it('choosing the planned exercise again brings its own weight meaning back', () => {
    let log = startLogFromWorkout(plan(DB, [BARBELL_SUB]), uuid, T0);
    log = chooseSubstitute(log, ex(log).id, subIdOf(log, 'Cable Row'), uuid, T0);
    log = clearSubstitute(log, ex(log).id, uuid, T1);
    expect(ex(log).weightPerSide).toBe(true);
  });

  it('reads the "/ side" or "/ leg" wording from the exercise being done, both ways', () => {
    let log = startLogFromWorkout(plan({ ...BAR, perSide: 'leg' }, [DB, BARBELL_SUB]), uuid, T0);
    const e0 = ex(log);
    log = { ...log, blocks: [{ ...log.blocks[0]!, exercises: [{ ...e0, perSide: 'leg' }] }] };
    log = chooseSubstitute(log, e0.id, subIdOf(log, 'Dumbbell Row'), uuid, T0);
    expect(ex(log).perSide).toBe('side');
    log = chooseSubstitute(log, e0.id, subIdOf(log, 'Cable Row'), uuid, T0);
    expect(ex(log).perSide ?? null).toBeNull();
    log = clearSubstitute(log, e0.id, uuid, T1);
    expect(ex(log).perSide).toBe('leg');
  });

  it('an older in-progress log (options saved without the new fields) keeps today\'s numbers and still returns the planned wording', () => {
    let log = startLogFromWorkout(plan(BAR, [DB]), uuid, T0);
    const e0 = ex(log);
    const old = { ...e0, perSide: 'leg' as const, substituteOptions: e0.substituteOptions.map(({ perSide: _p, ...o }) => ({ ...o, weightPerSide: o.substituteId === null ? false : false })) };
    log = { ...log, blocks: [{ ...log.blocks[0]!, exercises: [old] }] };
    log = chooseSubstitute(log, e0.id, subIdOf(log, 'Dumbbell Row'), uuid, T0);
    expect(ex(log).weightPerSide).toBe(false);
    log = clearSubstitute(log, e0.id, uuid, T1);
    expect(ex(log).perSide).toBe('leg');
  });

  it('reopening a saved log does not change its numbers: the chosen exercise keeps its saved weightPerSide', () => {
    const log = startLogFromWorkout(plan(BAR, [DB]), uuid, T0);
    const saved = { ...ex(log), exerciseId: DB.id, weightPerSide: false, substituteId: subIdOf(log, 'Dumbbell Row') };
    const doc = { ...log, blocks: [{ ...log.blocks[0]!, exercises: [saved] }] };
    expect(WorkoutLogDoc.parse(doc).blocks[0]!.exercises[0]!.weightPerSide).toBe(false);
  });
});

describe('the plan reads the substitute exercise equipment and wording', () => {
  it('the tree select asks for them', () => {
    expect(WORKOUT_TREE_SELECT).toContain('workout_substitutes(id, position, exercise_id, note, sets, exercises(name, tracking_type, tracking_type_v2, per_side, equipment))');
  });
  it('workoutRowToDoc carries equipment and perSide of a substitute; missing stays undefined', () => {
    const sets = [{ id: uuid(), setType: 'normal', targetRepsMin: 6, targetRepsMax: 8, targetWeightKg: 20, targetDurationS: null, targetDistanceM: null, toFailure: false, restSeconds: 90, note: null }];
    const mk = (exercises: Record<string, unknown>) =>
      workoutRowToDoc({
        id: uuid(), name: 'W', notes: null, client_id: null, scheduled_on: null,
        workout_blocks: [{ id: uuid(), position: 0, kind: 'straight', section_id: null, section_name: null, workout_exercises: [{
          id: uuid(), position: 0, exercise_id: BAR.id, note: null, exercises: { name: 'Barbell Row', tracking_type: 'weight_reps', equipment: 'Barbell' },
          workout_sets: [{ id: uuid(), position: 0, set_type: 'normal', target_reps_min: 8, target_reps_max: 10, target_weight_kg: '50', target_duration_s: null, target_distance_m: null, to_failure: false, rest_seconds: 90, note: null }],
          workout_substitutes: [{ id: uuid(), position: 0, exercise_id: DB.id, note: null, sets, exercises: { name: 'Dumbbell Row', tracking_type: 'weight_reps', ...exercises } }],
        }] }],
      } as never).blocks[0]!.exercises[0]!.substitutes[0]!;
    expect(mk({ equipment: 'Dumbbell', per_side: 'side' })).toMatchObject({ equipment: 'Dumbbell', perSide: 'side' });
    const bare = mk({});
    expect(bare.equipment).toBeUndefined();
    expect(bare.perSide).toBeUndefined();
  });
});
