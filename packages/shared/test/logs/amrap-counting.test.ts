import { describe, expect, it } from 'vitest';
import { planAward } from '../../src/awards/award';
import { awardedStickers } from '../../src/awards/history';
import { liftsByExercise } from '../../src/awards/prs';
import { firstsEarned, usedSuperset } from '../../src/awards/set2';
import { endAmrap, saveAmrap, setRoundReps, startAmrap, tapRound } from '../../src/logs/amrap';
import { liveStats } from '../../src/logs/live';
import { completeSetWith, finishLog } from '../../src/logs/ops';
import type { WorkoutLogDoc } from '../../src/logs/schema';
import { completedSetCount, logVolumeKg, openSetCount } from '../../src/logs/summary';
import { exerciseTallies, totalOf } from '../../src/progress/recap';
import { plannerColumn } from '../../src/workouts/planner';
import { workoutPreview } from '../../src/workouts/preview';
import { logSetCount, planSetRange, skippedSetCount } from '../../src/workouts/set-count';
import { LIB, T0, amrapBlockOf, amrapLog, amrapWorkout, iso } from './amrap-fixture';
import { stats } from '../awards/helpers';

// Plan group 10 (counting): an AMRAP adds its real reps, never a record, a tally or the superset sticker, and is 1 set.

const MIN = 60_000;

/** Cindy after a bench set: 3 rounds of 5/10/15, then 2 rounds of 3/6/9; ended, saved and finished. */
function finishedCindy(): { log: WorkoutLogDoc; blockId: string } {
  const { log: start, blockId } = amrapLog({ withStraight: true });
  const bench = start.blocks[0]!.exercises[0]!.sets[0]!;
  let log = completeSetWith(start, bench.id, { weightKg: 60, reps: 8, durationS: null, distanceM: null }, iso(T0 - MIN));
  log = startAmrap(log, blockId, T0);
  for (const m of [1, 2, 3]) log = tapRound(log, blockId, T0 + m * MIN);
  log = setRoundReps(log, blockId, [3, 6, 9], T0 + 3 * MIN + 1000);
  for (const m of [4, 5]) log = tapRound(log, blockId, T0 + m * MIN);
  log = endAmrap(log, blockId, T0 + 6 * MIN);
  log = saveAmrap(log, blockId, T0 + 6 * MIN);
  log = finishLog(log, iso(T0 + 7 * MIN));
  return { log, blockId };
}

const withoutAmrap = (log: WorkoutLogDoc): WorkoutLogDoc => ({ ...log, blocks: log.blocks.filter((b) => !b.amrap) });

describe('AMRAP counting (plan group 10)', () => {
  it('adds up the real reps when the rounds had different reps', () => {
    const { log } = finishedCindy();
    const totals = amrapBlockOf(log).exercises.map((e) => e.sets[0]!.actualReps);
    expect(totals).toEqual([3 * 5 + 2 * 3, 3 * 10 + 2 * 6, 3 * 15 + 2 * 9]);
    expect(totalOf(log, 'reps')).toBe(8 + 21 + 42 + 63);
  });

  it('gives no record and no tally, even if a weight were stored by mistake', () => {
    const { log } = finishedCindy();
    const weighted: WorkoutLogDoc = {
      ...log,
      blocks: log.blocks.map((b) =>
        b.amrap
          ? { ...b, exercises: b.exercises.map((e) => ({ ...e, trackingType: 'weight_reps', sets: e.sets.map((s) => ({ ...s, actualWeightKg: 20 })) })) }
          : b,
      ),
    };
    for (const l of [log, weighted]) {
      for (const id of LIB) {
        expect(liftsByExercise(l).has(id)).toBe(false);
        expect(exerciseTallies(l).has(id)).toBe(false);
      }
      expect(liftsByExercise(l).size).toBe(1); // the bench press still counts
    }
  });

  it('is not a superset for the sticker, and gives as many stickers as the workout without it', () => {
    const { log } = finishedCindy();
    expect(amrapBlockOf(log).kind).toBe('superset');
    expect(usedSuperset(log)).toBe(false);
    expect(firstsEarned(log, { coachLogged: false, timeZone: 'UTC' }, new Set())).not.toContain('otter-pair');
    const award = (l: WorkoutLogDoc) =>
      awardedStickers(
        planAward({
          log: l,
          owned: new Map(),
          prHistory: [],
          firstLogOfExercise: new Set(),
          statsBefore: stats(),
          statsAfter: stats(),
          rng: () => 0.5,
          ladderHistory: [],
          keepLadder: null,
          oneStickerFrom: '2026-01-01T00:00:00.000Z',
        }).award,
      ).length;
    expect(award(log)).toBe(award(withoutAmrap(log)));
    expect(award(log)).toBeLessThanOrEqual(1);
  });

  it('counts an AMRAP as 1 set everywhere', () => {
    const doc = amrapWorkout({ withStraight: true });
    expect(planSetRange(doc.blocks)).toEqual({ min: 2, max: 2 });
    expect(plannerColumn(doc, 'kg').sets).toBe('2');
    const only = amrapWorkout();
    expect(planSetRange(only.blocks)).toEqual({ min: 1, max: 1 });

    const { log: fresh, blockId } = amrapLog({ withStraight: true });
    expect(logSetCount(fresh)).toEqual({ done: 0, total: { min: 2, max: 2 } });
    expect(openSetCount(fresh)).toBe(2);
    expect(completedSetCount(fresh)).toBe(0);

    // One round in: the AMRAP is the one done set, however many exercises it has.
    const one = tapRound(startAmrap(fresh, blockId, T0), blockId, T0 + MIN);
    expect(logSetCount(one)).toEqual({ done: 1, total: { min: 2, max: 2 } });
    expect(openSetCount(one)).toBe(1);
    expect(completedSetCount(one)).toBe(1);

    const { log } = finishedCindy();
    expect(logSetCount(log)).toEqual({ done: 2, total: { min: 2, max: 2 } });
    expect(completedSetCount(log)).toBe(2);
    expect(skippedSetCount(log)).toBe(0);
    expect(liveStats(log, null)).toMatchObject({ done: 2, total: 2 });
    expect(workoutPreview(doc, 'kg').lines).toHaveLength(2);
  });

  it('adds no volume and keeps the weight null, not 0', () => {
    const { log } = finishedCindy();
    expect(logVolumeKg(log)).toBe(480);
    expect(logVolumeKg(withoutAmrap(log))).toBe(480);
    for (const e of amrapBlockOf(log).exercises) expect(e.sets[0]!.actualWeightKg).toBeNull();
  });
});
