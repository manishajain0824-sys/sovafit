import { describe, expect, it } from 'vitest';
import {
  addLogExercise,
  canSplitFromSuperset,
  completeSet,
  setExerciseNote,
  splitFromSuperset,
  supersetPartners,
  supersetWith,
  supersetWithNext,
  supersetWithNextName,
  supersetWithNextTarget,
  updateActual,
} from '../../src/logs/ops';
import { MAX_LOG_BLOCKS, WorkoutLogDoc } from '../../src/logs/schema';
import { blockSteps, supersetRoundSets } from '../../src/logs/flow';
import { exerciseStop } from '../../src/logs/logger-v2';
import { startLogFromWorkout } from '../../src/logs/start';
import { MAX_SUPERSET_EXERCISES } from '../../src/workouts/superset-marks';
import { fixtureSectionedWorkout, fixtureWorkout, uuid } from './fixture';

const T0 = '2026-12-02T10:00:00.000Z';
const T1 = '2026-12-02T10:05:00.000Z';

let counter = 9000;
const makeId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

const deepFreeze = <T>(o: T): T => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
};

const lib = (name: string) => ({ id: uuid(), name, trackingType: 'weight_reps' as const });

/** Straight (W + 3 + drop), superset of 2 x 3, then two straight library exercises of 3 sets each. */
function workout(): WorkoutLogDoc {
  let log = startLogFromWorkout(fixtureWorkout(), uuid, T0);
  log = addLogExercise(log, lib('Thigh Abductor'), makeId, T0);
  log = addLogExercise(log, lib('Leg Press'), makeId, T0);
  return deepFreeze(log);
}

const valid = (log: WorkoutLogDoc) => expect(WorkoutLogDoc.safeParse(log).success).toBe(true);

describe('supersetWithNext', () => {
  it('merges two single exercises into a superset, keeping ids, sets, ticks and notes; the next block goes', () => {
    let log = workout();
    const [a, b] = [log.blocks[2]!, log.blocks[3]!];
    log = completeSet(log, a.exercises[0]!.sets[0]!.id, T0);
    log = updateActual(log, a.exercises[0]!.sets[0]!.id, { actualReps: 12, actualWeightKg: 40 });
    log = setExerciseNote(log, b.exercises[0]!.id, 'seat 4', T0);
    log = deepFreeze(log);
    expect(supersetWithNextTarget(log, a.id)?.id).toBe(b.id);
    expect(supersetWithNextName(log, a.id)).toBe('Leg Press');

    const out = supersetWithNext(log, a.id, T1);
    expect(out.blocks).toHaveLength(log.blocks.length - 1);
    const merged = out.blocks[2]!;
    expect(merged).toMatchObject({ id: a.id, kind: 'superset', sectionId: a.sectionId, pickedExerciseId: null });
    expect(merged.exercises.map((e) => e.id)).toEqual([a.exercises[0]!.id, b.exercises[0]!.id]);
    expect(merged.exercises[0]!.sets[0]).toMatchObject({ completedAt: T0, actualReps: 12, actualWeightKg: 40 });
    expect(merged.exercises[1]!.note).toBe('seat 4');
    expect(merged.exercises[1]!.sets).toEqual(log.blocks[3]!.exercises[0]!.sets);
    expect(out.revision).toBe(log.revision + 1);
    expect(out.lastActivityAt).toBe(T1);
    valid(out);
    // Round by round: A1, B1, A2, B2, A3, B3.
    expect(blockSteps(merged).map((s) => `${s.exerciseIndex}:${s.round}`)).toEqual(['0:1', '1:1', '0:2', '1:2', '0:3', '1:3']);
  });

  it('unequal set counts and drops: warm-up rides in round 1, the drop stays with its set, the shorter one sits out', () => {
    // Block 0 (W + 3 working + drop) is followed by a superset; take a log where a short single exercise follows it.
    let log = startLogFromWorkout(fixtureWorkout(), uuid, T0);
    log = addLogExercise(log, lib('Curl'), makeId, T0, log.blocks[0]!.id);
    log = deepFreeze(log);
    const out = supersetWithNext(log, log.blocks[0]!.id, T1);
    const merged = out.blocks[0]!;
    expect(merged.kind).toBe('superset');
    expect(merged.exercises[0]!.sets.map((s) => s.setType)).toEqual(['warmup', 'normal', 'normal', 'normal', 'drop']);
    valid(out);
    const rounds = supersetRoundSets(merged);
    expect(rounds).toHaveLength(3);
    expect(rounds[0]!.entries).toEqual([
      { exerciseIndex: 0, setIndexes: [0, 1] },
      { exerciseIndex: 1, setIndexes: [0] },
    ]);
    expect(rounds[2]!.entries[0]).toEqual({ exerciseIndex: 0, setIndexes: [3, 4] });

    // A 5-set exercise with a 3-set one: rounds 4 and 5 have only the longer one.
    const long = workout();
    const five = {
      ...long,
      blocks: long.blocks.map((b, i) =>
        i === 2 ? { ...b, exercises: [{ ...b.exercises[0]!, sets: [...b.exercises[0]!.sets, { ...b.exercises[0]!.sets[0]!, id: makeId() }, { ...b.exercises[0]!.sets[0]!, id: makeId() }] }] } : b,
      ),
    };
    const m = supersetWithNext(five, five.blocks[2]!.id, T1).blocks[2]!;
    const r = supersetRoundSets(m);
    expect(r.length).toBe(5);
    expect(r[4]!.entries.map((e) => e.exerciseIndex)).toEqual([0]);
  });

  it('joins the next superset as its first exercise, up to the superset limit', () => {
    let log = startLogFromWorkout(fixtureWorkout(), uuid, T0);
    log = deepFreeze(log);
    const ss = log.blocks[1]!;
    expect(supersetWithNextName(log, log.blocks[0]!.id)).toBe('Bench press + Bench press');
    const out = supersetWithNext(log, log.blocks[0]!.id, T1);
    expect(out.blocks).toHaveLength(1);
    expect(out.blocks[0]!.id).toBe(log.blocks[0]!.id);
    expect(out.blocks[0]!.exercises.map((e) => e.id)).toEqual([log.blocks[0]!.exercises[0]!.id, ...ss.exercises.map((e) => e.id)]);
    valid(out);

    // A full superset next: refused.
    const full = deepFreeze({
      ...log,
      blocks: [
        log.blocks[0]!,
        {
          ...ss,
          exercises: Array.from({ length: MAX_SUPERSET_EXERCISES }, () => ({ ...ss.exercises[0]!, id: makeId(), sets: ss.exercises[0]!.sets.map((s) => ({ ...s, id: makeId() })) })),
        },
      ],
    });
    expect(supersetWithNextTarget(full, full.blocks[0]!.id)).toBeNull();
    expect(supersetWithNext(full, full.blocks[0]!.id, T1)).toBe(full);
  });

  it('is refused for the last block, a superset, an unknown block, a pick-one group and across sections', () => {
    const log = workout();
    expect(supersetWithNext(log, log.blocks[3]!.id, T1)).toBe(log);
    expect(supersetWithNextName(log, log.blocks[3]!.id)).toBeNull();
    expect(supersetWithNext(log, log.blocks[1]!.id, T1)).toBe(log);
    expect(supersetWithNext(log, 'nope', T1)).toBe(log);

    // Warm-Up [0], Resistance [1 straight, 2 pick-one, 3 straight], Core [4], Finisher [5].
    const sec = deepFreeze(startLogFromWorkout(fixtureSectionedWorkout(), uuid, T0));
    expect(sec.blocks[2]!.kind).toBe('choice');
    expect(supersetWithNextTarget(sec, sec.blocks[0]!.id)).toBeNull(); // next is in another section
    expect(supersetWithNextTarget(sec, sec.blocks[1]!.id)).toBeNull(); // next is a pick-one group
    expect(supersetWithNextTarget(sec, sec.blocks[2]!.id)).toBeNull(); // a pick-one group itself
    expect(supersetWithNextTarget(sec, sec.blocks[3]!.id)).toBeNull(); // next is in another section
    // Within a section it works.
    const two = deepFreeze(addLogExercise(sec, lib('Plank 2'), makeId, T0, sec.blocks[4]!.id));
    const out = supersetWithNext(two, two.blocks[4]!.id, T1);
    expect(out.blocks[4]!.kind).toBe('superset');
    expect(out.blocks[4]!.sectionId).toBe(sec.blocks[4]!.sectionId);
    valid(out);
  });
});

describe('splitFromSuperset', () => {
  it('takes an exercise out to its own single block right after; a superset of two becomes a single exercise', () => {
    let log = startLogFromWorkout(fixtureWorkout(), uuid, T0);
    const ss = log.blocks[1]!;
    log = completeSet(log, ss.exercises[0]!.sets[0]!.id, T0);
    log = deepFreeze(log);
    expect(canSplitFromSuperset(log, ss.id, ss.exercises[0]!.id)).toBe(true);
    const out = splitFromSuperset(log, ss.id, ss.exercises[0]!.id, makeId, T1);
    expect(out.blocks).toHaveLength(3);
    expect(out.blocks[1]).toMatchObject({ id: ss.id, kind: 'straight' });
    expect(out.blocks[1]!.exercises.map((e) => e.id)).toEqual([ss.exercises[1]!.id]);
    expect(out.blocks[2]!.kind).toBe('straight');
    expect(out.blocks[2]!.sectionId).toBe(ss.sectionId);
    expect(out.blocks[2]!.exercises[0]).toEqual(log.blocks[1]!.exercises[0]);
    expect(out.revision).toBe(log.revision + 1);
    valid(out);
  });

  it('round-trips with supersetWithNext, and leaves a bigger superset a superset', () => {
    const log = workout();
    const merged = supersetWithNext(log, log.blocks[2]!.id, T1);
    const back = splitFromSuperset(merged, merged.blocks[2]!.id, merged.blocks[2]!.exercises[1]!.id, () => log.blocks[3]!.id, T1);
    expect(back.blocks).toEqual(log.blocks);

    const base = deepFreeze(startLogFromWorkout(fixtureWorkout(), uuid, T0));
    const big = supersetWithNext(base, base.blocks[0]!.id, T1);
    const out = splitFromSuperset(big, big.blocks[0]!.id, big.blocks[0]!.exercises[2]!.id, makeId, T1);
    expect(out.blocks[0]!.kind).toBe('superset');
    expect(out.blocks[0]!.exercises).toHaveLength(2);
    expect(out.blocks[1]!.exercises[0]!.id).toBe(big.blocks[0]!.exercises[2]!.id);
    valid(out);
  });

  it('is refused for a single exercise, an exercise of another block, and a full workout', () => {
    const log = workout();
    const ss = log.blocks[1]!;
    expect(splitFromSuperset(log, log.blocks[2]!.id, log.blocks[2]!.exercises[0]!.id, makeId, T1)).toBe(log);
    expect(splitFromSuperset(log, ss.id, log.blocks[2]!.exercises[0]!.id, makeId, T1)).toBe(log);
    const full = deepFreeze({
      ...log,
      blocks: [...log.blocks, ...Array.from({ length: MAX_LOG_BLOCKS - log.blocks.length }, () => ({ ...log.blocks[3]!, id: makeId() }))],
    });
    expect(canSplitFromSuperset(full, ss.id, ss.exercises[0]!.id)).toBe(false);
    expect(splitFromSuperset(full, ss.id, ss.exercises[0]!.id, makeId, T1)).toBe(full);
  });
});

describe('exerciseStop (the screen stays on the same exercise after merging)', () => {
  it('lands on the round of the first set not ticked, the last round once all are ticked', () => {
    let log = workout();
    const a = log.blocks[2]!.exercises[0]!;
    log = completeSet(log, a.sets[0]!.id, T0);
    const merged = supersetWithNext(log, log.blocks[2]!.id, T1);
    expect(exerciseStop(merged, 2, 0)).toEqual({ blockIndex: 2, exerciseIndex: 0, round: 2 });
    expect(exerciseStop(merged, 2, 1)).toEqual({ blockIndex: 2, exerciseIndex: 1, round: 1 });
    let all = merged;
    for (const s of a.sets) all = completeSet(all, s.id, T1);
    expect(exerciseStop(all, 2, 0)).toEqual({ blockIndex: 2, exerciseIndex: 0, round: 3 });
    expect(exerciseStop(log, 3, 0)).toEqual({ blockIndex: 3, exerciseIndex: 0, round: 1 });
  });
});

describe('supersetWith (Superset with… any exercise)', () => {
  it('pairs a single exercise with a later single one: superset at its place, partner block gone', () => {
    const log = workout();
    const a = log.blocks[0]!;
    const far = log.blocks[log.blocks.length - 1]!;
    const partners = supersetPartners(log, a.id);
    expect(partners.map((p) => p.logExerciseId)).toContain(far.exercises[0]!.id);
    const next = supersetWith(log, a.id, far.exercises[0]!.id, T1);
    valid(next);
    expect(next.blocks.length).toBe(log.blocks.length - 1);
    expect(next.blocks[0]!.id).toBe(a.id);
    expect(next.blocks[0]!.kind).toBe('superset');
    expect(next.blocks[0]!.exercises.map((e) => e.id)).toEqual([a.exercises[0]!.id, far.exercises[0]!.id]);
    expect(next.blocks.some((b) => b.id === far.id)).toBe(false);
  });

  it('flags exercises in another superset and moves just that one; a superset left with one becomes single', () => {
    const log = workout();
    const sup = log.blocks.find((b) => b.kind === 'superset')!;
    const single = log.blocks.find((b) => b.kind === 'straight' && b.sectionId === sup.sectionId)!;
    const p = supersetPartners(log, single.id).find((x) => x.blockId === sup.id)!;
    expect(p.inSuperset).toBe(true);
    const next = supersetWith(log, single.id, p.logExerciseId, T1);
    valid(next);
    const left = next.blocks.find((b) => b.id === sup.id)!;
    expect(left.exercises.length).toBe(sup.exercises.length - 1);
    expect(left.kind).toBe(left.exercises.length === 1 ? 'straight' : 'superset');
    expect(next.blocks.find((b) => b.id === single.id)!.exercises.length).toBe(2);
  });

  it('refuses itself, a full superset, other sections and unknown ids (same object back)', () => {
    const log = workout();
    const a = log.blocks[0]!;
    expect(supersetWith(log, a.id, a.exercises[0]!.id, T1)).toBe(log);
    expect(supersetWith(log, a.id, 'nope', T1)).toBe(log);
    expect(supersetPartners(log, 'nope')).toEqual([]);
  });
});
