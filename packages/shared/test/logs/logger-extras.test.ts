import { describe, expect, it } from 'vitest';
import { addLogExercise, canSupersetWithNew, setEachSide, supersetWithNewExercise } from '../../src/logs/ops';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { blockSteps } from '../../src/logs/flow';
import { startLogFromWorkout } from '../../src/logs/start';
import { fixtureWorkout, uuid } from './fixture';

const T0 = '2026-12-08T10:00:00.000Z';
const T1 = '2026-12-08T10:05:00.000Z';

let counter = 7000;
const makeId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
};

const lib = (name: string) => ({ id: uuid(), name, trackingType: 'weight_reps' as const });

/** The fixture (straight W + 3 + drop, a 2 x 3 superset), then a straight library exercise of 3 sets. */
function workout(): WorkoutLogDoc {
  let log = startLogFromWorkout(fixtureWorkout(), uuid, T0);
  log = addLogExercise(log, lib('Thigh Abductor'), makeId, T0);
  return deepFreeze(log);
}

const valid = (log: WorkoutLogDoc) => expect(WorkoutLogDoc.safeParse(log).success).toBe(true);

describe('supersetWithNewExercise (exercise ••• "Superset with a new exercise")', () => {
  it('a single exercise and a library exercise become a superset in its place; the next block is untouched', () => {
    const log = workout();
    const single = log.blocks[2]!;
    expect(canSupersetWithNew(log, single.id)).toBe(true);
    const out = supersetWithNewExercise(log, lib('Face Pull'), single.id, makeId, T1);
    expect(out.blocks).toHaveLength(log.blocks.length);
    const merged = out.blocks[2]!;
    expect(merged).toMatchObject({ id: single.id, kind: 'superset', sectionId: single.sectionId, pickedExerciseId: null });
    expect(merged.exercises).toHaveLength(2);
    expect(merged.exercises[0]).toEqual(single.exercises[0]);
    expect(merged.exercises[1]).toMatchObject({ exerciseName: 'Face Pull', plannedWorkoutExerciseId: null, swappedFromExerciseId: null });
    // One open working set per round, so the two line up: A1, B1, A2, B2, A3, B3.
    expect(merged.exercises[1]!.sets.map((s) => s.setType)).toEqual(['normal', 'normal', 'normal']);
    expect(merged.exercises[1]!.sets.every((s) => s.completedAt === null && s.actualWeightKg === null)).toBe(true);
    expect(blockSteps(merged).map((s) => `${s.exerciseIndex}:${s.round}`)).toEqual(['0:1', '1:1', '0:2', '1:2', '0:3', '1:3']);
    expect(out.revision).toBe(log.revision + 1);
    expect(out.lastActivityAt).toBe(T1);
    valid(out);
  });

  it('copies each round’s rest and reps target from the exercise it joins', () => {
    const log = deepFreeze(startLogFromWorkout(fixtureWorkout(), uuid, T0));
    const first = log.blocks[0]!;
    const working = first.exercises[0]!.sets.filter((s) => s.setType === 'normal');
    const out = supersetWithNewExercise(log, lib('Plank Row'), first.id, makeId, T1);
    const added = out.blocks[0]!.exercises[1]!;
    expect(added.sets).toHaveLength(working.length);
    added.sets.forEach((s, i) => {
      expect(s.target.restSeconds).toBe(working[i]!.target.restSeconds);
      expect(s.target.repsMin).toBe(working[i]!.target.repsMin);
      expect(s.target.weightKg).toBeNull();
    });
    valid(out);
  });

  it('is refused for a superset (that has "Add to this superset") or an unknown block', () => {
    const log = workout();
    const ss = log.blocks[1]!;
    expect(ss.kind).toBe('superset');
    expect(canSupersetWithNew(log, ss.id)).toBe(false);
    expect(supersetWithNewExercise(log, lib('X'), ss.id, makeId, T1)).toBe(log);
    expect(canSupersetWithNew(log, 'nope')).toBe(false);
    expect(supersetWithNewExercise(log, lib('X'), 'nope', makeId, T1)).toBe(log);
  });

  it('keeps the library’s per-side wording on the new exercise', () => {
    const log = workout();
    const out = supersetWithNewExercise(log, { ...lib('Split Squat'), perSide: 'leg' as const }, log.blocks[2]!.id, makeId, T1);
    expect(out.blocks[2]!.exercises[1]!.perSide).toBe('leg');
  });
});

describe('setEachSide (set ••• "Per side")', () => {
  it('turns Each side on and off for that exercise only', () => {
    const log = workout();
    const ex = log.blocks[2]!.exercises[0]!;
    const on = setEachSide(log, ex.id, true, T1);
    expect(on.blocks[2]!.exercises[0]!.eachSide).toBe(true);
    expect(on.blocks[0]!.exercises[0]!.eachSide).toBe(log.blocks[0]!.exercises[0]!.eachSide);
    expect(on.revision).toBe(log.revision + 1);
    expect(on.lastActivityAt).toBe(T1);
    valid(on);
    const off = setEachSide(deepFreeze(on), ex.id, false, T1);
    expect(off.blocks[2]!.exercises[0]!.eachSide).toBe(false);
  });

  it('no change (already so, or an unknown exercise) gives the same object back', () => {
    const log = workout();
    const ex = log.blocks[2]!.exercises[0]!;
    const on = deepFreeze(setEachSide(log, ex.id, true, T1));
    expect(setEachSide(on, ex.id, true, T1)).toBe(on);
    expect(setEachSide(log, 'nope', true, T1)).toBe(log);
  });
});
