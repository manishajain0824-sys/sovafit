import { describe, expect, it } from 'vitest';
import {
  addLoggerDrop,
  addedWeightBox,
  bodyweightDropPlan,
  currentRound,
  fillAddedWeights,
  fillFromPast,
  formatBodyweightLoad,
  formatBodyweightSet,
  hasAddedWeight,
  isBodyweightLoad,
  loggerDropButton,
  loggerNextLabel,
  loggerRowCanDrop,
  loggerSetValues,
  loggerStops,
  loggerStrip,
  nextStop,
  pastSummary,
  prevStop,
  progressContext,
  settleStop,
  tickedSetStop,
  topSetTrend,
  workoutSetProgress,
} from '../../src/logs/logger-v2';
import type { ResultSet } from '../../src/logs/format';
import { completeSet, completeSetWith, updateActual } from '../../src/logs/ops';
import { resolveSetValues } from '../../src/logs/prefill';
import type { LogExerciseDoc, WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { toKg } from '../../src/units/units';
import { fixtureWorkout, uuid } from './fixture';

const T = (m: number) => `2026-11-05T10:${String(m).padStart(2, '0')}:00.000Z`;
/** Block 0: straight (W, 1, 2, 3, ↓). Block 1: superset of 2 exercises × 3 rounds. */
const fresh = () => startLogFromWorkout(fixtureWorkout(), uuid, T(0));
const ORDER = [0, 1];
const setId = (l: WorkoutLogDoc, b: number, e: number, s: number) => l.blocks[b]!.exercises[e]!.sets[s]!.id;
const tick = (l: WorkoutLogDoc, b: number, e: number, s: number, m = 1) => completeSet(l, setId(l, b, e, s), T(m));

/** The straight exercise turned into a bodyweight one (reps only), sets W, 1, 2, 3 (the fixture's drop removed). */
function bodyweight(name = 'Push-Up', trackingType: LogExerciseDoc['trackingType'] = 'reps'): WorkoutLogDoc {
  const l = fresh();
  const ex = l.blocks[0]!.exercises[0]!;
  const sets = ex.sets.slice(0, 4).map((s) => ({ ...s, target: { ...s.target, weightKg: null } }));
  return { ...l, blocks: [{ ...l.blocks[0]!, exercises: [{ ...ex, exerciseName: name, trackingType, sets }] }, l.blocks[1]!] };
}
const ex0 = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;
const r = (setType: ResultSet['setType'], w: number | null, reps: number | null): ResultSet => ({
  setType,
  actualWeightKg: w,
  actualReps: reps,
  actualDurationS: null,
  actualDistanceM: null,
});

describe('bodyweight: which exercises get the optional +LB column', () => {
  it('every reps-only exercise, and weight-and-reps ones named as bodyweight', () => {
    expect(isBodyweightLoad({ trackingType: 'reps', exerciseName: 'Hanging Leg Raise' })).toBe(true);
    expect(isBodyweightLoad({ trackingType: 'reps', exerciseName: 'Crunch' })).toBe(true);
    expect(isBodyweightLoad({ trackingType: 'weight_reps', exerciseName: 'Weighted Pull-up' })).toBe(true);
    expect(isBodyweightLoad({ trackingType: 'weight_reps', exerciseName: 'Dips' })).toBe(true);
  });
  it('not a loaded lift, an assisted one, or a timed one', () => {
    expect(isBodyweightLoad({ trackingType: 'weight_reps', exerciseName: 'Barbell Squat' })).toBe(false);
    expect(isBodyweightLoad({ trackingType: 'reps', exerciseName: 'Assisted Pull-up' })).toBe(false);
    expect(isBodyweightLoad({ trackingType: 'weight_reps', exerciseName: 'Dip Machine' })).toBe(false);
    expect(isBodyweightLoad({ trackingType: 'time', exerciseName: 'Plank' })).toBe(false);
  });
  it('an unknown tracking type reads as the fallback (reps): bodyweight', () => {
    expect(isBodyweightLoad({ trackingType: 'something_new' as LogExerciseDoc['trackingType'], exerciseName: 'Thing' })).toBe(true);
  });
});

describe('bodyweight wording', () => {
  it('the box: empty for none (faint BW shows), "+25" with added weight', () => {
    expect(addedWeightBox(null, 'lb')).toBe('');
    expect(addedWeightBox(0, 'lb')).toBe('');
    expect(addedWeightBox(toKg(25, 'lb'), 'lb')).toBe('+25');
    expect(addedWeightBox(10, 'kg')).toBe('+10');
    expect(addedWeightBox(2.5, 'kg')).toBe('+2.5');
  });
  it('history and Last time: "BW × 12", "BW +25 × 8"', () => {
    expect(formatBodyweightLoad(null, 'lb')).toBe('BW');
    expect(formatBodyweightLoad(toKg(25, 'lb'), 'lb')).toBe('BW +25');
    expect(formatBodyweightSet({ actualWeightKg: null, actualReps: 12 }, 'lb')).toBe('BW × 12');
    expect(formatBodyweightSet({ actualWeightKg: 0, actualReps: 12 }, 'lb')).toBe('BW × 12');
    expect(formatBodyweightSet({ actualWeightKg: toKg(25, 'lb'), actualReps: 8 }, 'lb')).toBe('BW +25 × 8');
  });
  it('no reps: the load alone when weighted, else nothing', () => {
    expect(formatBodyweightSet({ actualWeightKg: toKg(25, 'lb'), actualReps: null }, 'lb')).toBe('BW +25');
    expect(formatBodyweightSet({ actualWeightKg: null, actualReps: null }, 'lb')).toBeNull();
  });
});

describe('drop set rules', () => {
  it('a bodyweight exercise with every set at BW: no Drop set button, no row "Add drop set"', () => {
    const l = bodyweight();
    expect(hasAddedWeight(ex0(l))).toBe(false);
    expect(loggerDropButton(ex0(l), 'lb', [])).toEqual({ show: false });
    for (const s of ex0(l).sets) expect(loggerRowCanDrop(ex0(l), s.id, 'lb', [])).toBe(false);
  });
  it('appears once a set has added weight, after the last working set', () => {
    const b = bodyweight();
    const withWeight = updateActual(b, setId(b, 0, 0, 1), { actualWeightKg: toKg(25, 'lb'), actualReps: 8 });
    expect(loggerDropButton(ex0(withWeight), 'lb', [])).toEqual({ show: true, afterSetId: setId(withWeight, 0, 0, 3) });
    // Not on a warm-up.
    expect(loggerRowCanDrop(ex0(withWeight), setId(withWeight, 0, 0, 0), 'lb', [])).toBe(false);
    expect(loggerRowCanDrop(ex0(withWeight), setId(withWeight, 0, 0, 1), 'lb', [])).toBe(true);
  });
  it('a bodyweight drop takes 75% of the added weight on the plate grid, the same reps', () => {
    const b = bodyweight('Weighted Pull-up', 'weight_reps');
    const l = updateActual(b, setId(b, 0, 0, 1), { actualWeightKg: toKg(25, 'lb'), actualReps: 8 });
    const plan = bodyweightDropPlan(ex0(l), setId(l, 0, 0, 1), 'lb');
    expect(plan).toMatchObject({ parentId: setId(l, 0, 0, 1), afterId: setId(l, 0, 0, 1), weightKg: toKg(15, 'lb'), reps: 8 });
    const dropId = uuid();
    const after = addLoggerDrop(l, ex0(l).id, setId(l, 0, 0, 1), dropId, 'lb', [], T(2));
    const drop = ex0(after).sets[2]!;
    expect(drop).toMatchObject({ id: dropId, setType: 'drop', actualWeightKg: toKg(15, 'lb'), actualReps: 8 });
  });
  it('drops to bodyweight alone when 75% is under one plate (+5 → BW)', () => {
    const b = bodyweight();
    const l = updateActual(b, setId(b, 0, 0, 1), { actualWeightKg: toKg(5, 'lb'), actualReps: 10 });
    const dropId = uuid();
    const after = addLoggerDrop(l, ex0(l).id, setId(l, 0, 0, 1), dropId, 'lb', [], T(2));
    expect(ex0(after).sets[2]).toMatchObject({ id: dropId, setType: 'drop', actualWeightKg: null, actualReps: 10 });
  });
  it('a second drop goes after the first, from its weight', () => {
    const b = bodyweight();
    let l = updateActual(b, setId(b, 0, 0, 3), { actualWeightKg: toKg(40, 'lb'), actualReps: 6 });
    l = addLoggerDrop(l, ex0(l).id, setId(l, 0, 0, 3), uuid(), 'lb', [], T(2));
    l = addLoggerDrop(l, ex0(l).id, setId(l, 0, 0, 3), uuid(), 'lb', [], T(3));
    const kinds = ex0(l).sets.map((s) => s.setType);
    expect(kinds).toEqual(['warmup', 'normal', 'normal', 'normal', 'drop', 'drop']);
    expect(ex0(l).sets[4]!.actualWeightKg).toBeCloseTo(toKg(30, 'lb'));
    expect(ex0(l).sets[5]!.actualWeightKg).toBeCloseTo(toKg(20, 'lb'));
  });
  it('a loaded lift keeps the shared rule, and hides (not greys) the button when no drop fits', () => {
    const l = fresh();
    expect(loggerDropButton(ex0(l), 'kg', [])).toEqual({ show: true, afterSetId: setId(l, 0, 0, 3) });
    // The last set's chain ends on its drop: at 0 kg there is nothing to drop from.
    const light = updateActual(l, setId(l, 0, 0, 4), { actualWeightKg: 0 });
    expect(loggerDropButton(ex0(light), 'kg', [])).toEqual({ show: false });
  });
  it('a timed exercise never shows it', () => {
    const l = fresh();
    const ex = { ...ex0(l), exerciseName: 'Plank', trackingType: 'time' as const };
    expect(loggerDropButton(ex, 'kg', [])).toEqual({ show: false });
    expect(loggerRowCanDrop(ex, ex.sets[1]!.id, 'kg', [])).toBe(false);
  });
  it('an unknown exercise id changes nothing', () => {
    const l = fresh();
    expect(addLoggerDrop(l, uuid(), setId(l, 0, 0, 1), uuid(), 'kg', [], T(1))).toBe(l);
  });
});

describe('added weight pre-fills like a weight (bodyweight)', () => {
  it('from the plan, else carried forward from an earlier set, else last time', () => {
    const b = bodyweight();
    // Plan: set 1 planned at +10 lb.
    const planned: WorkoutLogDoc = {
      ...b,
      blocks: [
        { ...b.blocks[0]!, exercises: [{ ...ex0(b), sets: ex0(b).sets.map((s, i) => (i === 1 ? { ...s, target: { ...s.target, weightKg: toKg(10, 'lb') } } : s)) }] },
        b.blocks[1]!,
      ],
    };
    expect(loggerSetValues(ex0(planned), setId(planned, 0, 0, 1), [], 'lb').weightKg).toBeCloseTo(toKg(10, 'lb'));
    // Typed +25 on set 1 carries to set 2.
    const typed = updateActual(b, setId(b, 0, 0, 1), { actualWeightKg: toKg(25, 'lb') });
    expect(loggerSetValues(ex0(typed), setId(typed, 0, 0, 2), [], 'lb').weightKg).toBeCloseTo(toKg(25, 'lb'));
    // Nothing typed or planned: last time's matching set.
    const last = [r('warmup', null, 10), r('normal', toKg(20, 'lb'), 8)];
    expect(loggerSetValues(ex0(b), setId(b, 0, 0, 1), last, 'lb').weightKg).toBeCloseTo(toKg(20, 'lb'));
    // Bodyweight last time (0 or none): none.
    expect(loggerSetValues(ex0(b), setId(b, 0, 0, 1), [r('normal', 0, 8)], 'lb').weightKg).toBeNull();
  });
  it('a loaded lift: exactly the shared pre-fill', () => {
    const l = fresh();
    expect(loggerSetValues(ex0(l), setId(l, 0, 0, 1), [], 'kg')).toEqual(resolveSetValues(ex0(l), setId(l, 0, 0, 1), [], 'kg'));
  });
  it('fillAddedWeights gives bulk-ticked bodyweight sets their pre-fill, leaving typed and other sets alone', () => {
    const b = bodyweight();
    let l = updateActual(b, setId(b, 0, 0, 1), { actualWeightKg: toKg(25, 'lb') });
    const ids = ex0(l).sets.map((s) => s.id);
    for (const id of ids) l = completeSet(l, id, T(2));
    const out = fillAddedWeights(l, ids, () => [], 'lb');
    expect(ex0(out).sets.map((s) => (s.actualWeightKg === null ? null : Math.round(s.actualWeightKg * 100)))).toEqual([
      null,
      Math.round(toKg(25, 'lb') * 100),
      Math.round(toKg(25, 'lb') * 100),
      Math.round(toKg(25, 'lb') * 100),
    ]);
    // A loaded lift is never touched.
    const f = fresh();
    expect(fillAddedWeights(f, [setId(f, 0, 0, 1)], () => [], 'lb')).toBe(f);
  });
});

describe('progress: one bar for the whole workout', () => {
  it('counts every set of the workout, not only the page', () => {
    let l = fresh();
    // 5 straight sets + 6 superset sets.
    expect(workoutSetProgress(l)).toMatchObject({ done: 0, total: 11, label: '0 of 11 sets', fraction: 0 });
    l = tick(tick(l, 0, 0, 0), 1, 1, 0, 2);
    expect(workoutSetProgress(l)).toMatchObject({ done: 2, total: 11, label: '2 of 11 sets' });
    expect(workoutSetProgress(l).fraction).toBeCloseTo(2 / 11);
  });
  it('the second line: "Superset A · Round 2 of 3", else "Exercise 1 of 2"', () => {
    let l = fresh();
    expect(progressContext(l, ORDER, 0, null)).toBe('Exercise 1 of 2');
    expect(progressContext(l, ORDER, 1, 'A')).toBe('Superset A · Round 1 of 3');
    l = tick(tick(l, 1, 0, 0, 1), 1, 1, 0, 2);
    expect(currentRound(l.blocks[1]!)).toBe(2);
    expect(progressContext(l, ORDER, 1, 'A')).toBe('Superset A · Round 2 of 3');
  });
  it('all done: the last round', () => {
    let l = fresh();
    for (let s = 0; s < 3; s += 1) l = tick(tick(l, 1, 0, s, s * 2 + 1), 1, 1, s, s * 2 + 2);
    expect(currentRound(l.blocks[1]!)).toBe(3);
    expect(progressContext(l, ORDER, 1, 'A')).toBe('Superset A · Round 3 of 3');
  });
});

describe('the exercise strip and Next', () => {
  it('stops: one per straight page, one per superset exercise', () => {
    expect(loggerStops(fresh(), ORDER)).toEqual([
      { blockIndex: 0, exerciseIndex: 0 },
      { blockIndex: 1, exerciseIndex: 0 },
      { blockIndex: 1, exerciseIndex: 1 },
    ]);
  });
  it('a straight exercise: next is the next page; the first has no left tab', () => {
    const l = fresh();
    const strip = loggerStrip(l, ORDER, { blockIndex: 0, exerciseIndex: 0 });
    expect(strip.prev).toBeNull();
    expect(strip.next).toMatchObject({ blockIndex: 1, exerciseIndex: 0, number: 1, nextRound: false });
    expect(strip.current).toMatchObject({ name: 'Bench press', number: null });
  });
  it('following a tick made elsewhere: the exercise that holds the set, on this page or another', () => {
    const l = tick(fresh(), 1, 1, 0);
    // The coach ticks exercise 2's set of round 1 while the client's strip is on exercise 1.
    expect(tickedSetStop(l, ORDER, setId(l, 1, 1, 0))).toEqual({ blockIndex: 1, exerciseIndex: 1 });
    expect(tickedSetStop(l, ORDER, setId(l, 1, 0, 1))).toEqual({ blockIndex: 1, exerciseIndex: 0 });
    // A tick on a different page: that page's exercise (the screen goes there too).
    expect(tickedSetStop(l, ORDER, setId(l, 0, 0, 1))).toEqual({ blockIndex: 0, exerciseIndex: 0 });
    // A set on no page, a missing set, or none: no move.
    expect(tickedSetStop(l, [1], setId(l, 0, 0, 1))).toBeNull();
    expect(tickedSetStop(l, ORDER, 'gone')).toBeNull();
    expect(tickedSetStop(l, ORDER, null)).toBeNull();
  });
  it('a superset goes one exercise at a time, then loops back to exercise 1 for the next round', () => {
    const l = fresh();
    expect(nextStop(l, ORDER, { blockIndex: 1, exerciseIndex: 0 })).toEqual({ blockIndex: 1, exerciseIndex: 1 });
    expect(nextStop(l, ORDER, { blockIndex: 1, exerciseIndex: 1 })).toEqual({ blockIndex: 1, exerciseIndex: 0 });
    const strip = loggerStrip(l, ORDER, { blockIndex: 1, exerciseIndex: 1 });
    expect(strip.next).toMatchObject({ exerciseIndex: 0, nextRound: true });
  });
  it('exercise 1 of a superset shows the previous page (never a wrap to its own last exercise)', () => {
    const l = fresh();
    expect(prevStop(l, ORDER, { blockIndex: 1, exerciseIndex: 0 })).toEqual({ blockIndex: 0, exerciseIndex: 0 });
    expect(prevStop(l, ORDER, { blockIndex: 1, exerciseIndex: 1 })).toEqual({ blockIndex: 1, exerciseIndex: 0 });
    expect(loggerStrip(l, ORDER, { blockIndex: 1, exerciseIndex: 0 }).prev).toMatchObject({ blockIndex: 0, name: 'Bench press', number: null });
  });
  it('the workout’s first exercise has no left tab, a superset’s included', () => {
    expect(prevStop(fresh(), [1, 0], { blockIndex: 1, exerciseIndex: 0 })).toBeNull();
  });
  it('in the last round, the last exercise goes on (here: Finish workout)', () => {
    let l = fresh();
    for (let s = 0; s < 2; s += 1) l = tick(tick(l, 1, 0, s, s * 2 + 1), 1, 1, s, s * 2 + 2);
    l = tick(l, 1, 0, 2, 9);
    // Round 3: exercise 2's set still open, but no round after it.
    expect(nextStop(l, ORDER, { blockIndex: 1, exerciseIndex: 1 })).toBeNull();
    expect(loggerNextLabel(l, ORDER, { blockIndex: 1, exerciseIndex: 1 })).toBe('Finish workout');
  });
  it('a superset before another page goes on to it after its last round', () => {
    let l = fresh();
    for (let s = 0; s < 3; s += 1) l = tick(tick(l, 1, 0, s, s * 2 + 1), 1, 1, s, s * 2 + 2);
    expect(nextStop(l, [1, 0], { blockIndex: 1, exerciseIndex: 1 })).toEqual({ blockIndex: 0, exerciseIndex: 0 });
    expect(loggerNextLabel(l, [1, 0], { blockIndex: 1, exerciseIndex: 1 })).toBe('Next: Bench press');
  });
  it('the previous page of a straight exercise after a superset is its last exercise', () => {
    expect(prevStop(fresh(), [1, 0], { blockIndex: 0, exerciseIndex: 0 })).toEqual({ blockIndex: 1, exerciseIndex: 1 });
  });
  it('a tab is ✓ once its sets of the current round are ticked', () => {
    const l = tick(fresh(), 1, 0, 0);
    const strip = loggerStrip(l, ORDER, { blockIndex: 1, exerciseIndex: 1 });
    expect(strip.prev).toMatchObject({ exerciseIndex: 0, doneThisRound: true });
    expect(strip.current.doneThisRound).toBe(false);
  });
  it('the loop-forward tab never shows ✓ (its round has not started)', () => {
    // Round 1: exercise 1 ticked, on exercise 2; the right tab loops to exercise 1 for round 2.
    const l = tick(fresh(), 1, 0, 0);
    const strip = loggerStrip(l, ORDER, { blockIndex: 1, exerciseIndex: 1 });
    expect(strip.next).toMatchObject({ exerciseIndex: 0, nextRound: true, doneThisRound: false });
  });
  it('the label names the next exercise', () => {
    expect(loggerNextLabel(fresh(), ORDER, { blockIndex: 0, exerciseIndex: 0 })).toBe('Next: Bench press');
  });
  it('settleStop keeps the exercise, else falls back to its page', () => {
    const l = fresh();
    expect(settleStop(l, ORDER, { blockIndex: 1, exerciseIndex: 1 })).toEqual({ blockIndex: 1, exerciseIndex: 1 });
    expect(settleStop(l, ORDER, { blockIndex: 1, exerciseIndex: 7 })).toEqual({ blockIndex: 1, exerciseIndex: 0 });
    expect(settleStop(l, ORDER, { blockIndex: 9, exerciseIndex: 0 })).toEqual({ blockIndex: 0, exerciseIndex: 0 });
  });
});

describe('Use these numbers (owner-approved rule)', () => {
  // The straight exercise: W, 1, 2, 3, ↓.
  it('fills today’s sets in order, one for one', () => {
    const l = fresh();
    const past = [r('warmup', 20, 10), r('normal', 60, 8), r('normal', 62.5, 8), r('normal', 65, 6), r('drop', 45, 10)];
    const { log, filledSetIds } = fillFromPast(l, ex0(l).id, past);
    expect(filledSetIds).toHaveLength(5);
    expect(ex0(log).sets.map((s) => [s.actualWeightKg, s.actualReps])).toEqual([
      [20, 10],
      [60, 8],
      [62.5, 8],
      [65, 6],
      [45, 10],
    ]);
  });
  it('today has more sets: the extras keep the coach’s planned numbers (untouched)', () => {
    const l = fresh();
    const { log, filledSetIds } = fillFromPast(l, ex0(l).id, [r('warmup', 20, 10), r('normal', 70, 5)]);
    expect(filledSetIds).toEqual([setId(l, 0, 0, 0), setId(l, 0, 0, 1)]);
    expect(ex0(log).sets.slice(2)).toEqual(ex0(l).sets.slice(2));
  });
  it('last time had more sets: no set is added', () => {
    const l = fresh();
    const past = Array.from({ length: 8 }, () => r('normal', 50, 10));
    const { log } = fillFromPast(l, ex0(l).id, past);
    expect(ex0(log).sets).toHaveLength(5);
  });
  it('never changes a ticked set, and keeps pairing by position after it', () => {
    let l = fresh();
    l = completeSetWith(l, setId(l, 0, 0, 1), { reps: 9, weightKg: 55, durationS: null, distanceM: null }, T(3));
    const past = [r('warmup', 20, 10), r('normal', 60, 8), r('normal', 62.5, 7)];
    const { log, filledSetIds } = fillFromPast(l, ex0(l).id, past);
    expect(ex0(log).sets[1]).toEqual(ex0(l).sets[1]);
    expect(filledSetIds).not.toContain(setId(l, 0, 0, 1));
    expect(ex0(log).sets[2]).toMatchObject({ actualWeightKg: 62.5, actualReps: 7 });
  });
  it('a number missing from last time leaves today’s as it is', () => {
    let l = fresh();
    l = updateActual(l, setId(l, 0, 0, 1), { actualReps: 9 });
    const { log } = fillFromPast(l, ex0(l).id, [r('warmup', null, null), r('normal', 60, null)]);
    expect(ex0(log).sets[0]).toEqual(ex0(l).sets[0]);
    expect(ex0(log).sets[1]).toMatchObject({ actualWeightKg: 60, actualReps: 9 });
  });
  it('copies only what the exercise logs, plus a bodyweight exercise’s added weight', () => {
    const b = bodyweight();
    const { log } = fillFromPast(b, ex0(b).id, [
      { setType: 'warmup', actualWeightKg: null, actualReps: 10, actualDurationS: 30, actualDistanceM: null },
      r('normal', toKg(25, 'lb'), 8),
    ]);
    expect(ex0(log).sets[0]).toMatchObject({ actualReps: 10, actualDurationS: null });
    expect(ex0(log).sets[1]).toMatchObject({ actualWeightKg: toKg(25, 'lb'), actualReps: 8 });
  });
  it('the same doc when nothing changes (empty session, unknown exercise, same numbers)', () => {
    const l = fresh();
    expect(fillFromPast(l, ex0(l).id, []).log).toBe(l);
    expect(fillFromPast(l, uuid(), [r('normal', 1, 1)]).log).toBe(l);
    const once = fillFromPast(l, ex0(l).id, [r('warmup', 20, 10)]).log;
    const twice = fillFromPast(once, ex0(once).id, [r('warmup', 20, 10)]);
    expect(twice.log).toBe(once);
    expect(twice.filledSetIds).toEqual([]);
  });
  it('bumps the revision so the change syncs', () => {
    const l = fresh();
    const { log } = fillFromPast(l, ex0(l).id, [r('warmup', 20, 10)]);
    expect(log.revision).toBeGreaterThan(l.revision);
  });
});

describe('Last time: a past session in short', () => {
  const lifted = { trackingType: 'weight_reps' as const, exerciseName: 'Barbell Squat' };
  it('rows in the Sets card style, the heaviest set marked, the total', () => {
    const lb = (n: number) => toKg(n, 'lb');
    const s = pastSummary(lifted, [r('warmup', lb(95), 10), r('normal', lb(125), 8), r('normal', lb(130), 8), r('normal', lb(135), 6), r('drop', lb(100), 10)], 'lb');
    expect(s.rows).toEqual([
      { tag: 'W', load: '95', reps: '10', best: false },
      { tag: '1', load: '125', reps: '8', best: false },
      { tag: '2', load: '130', reps: '8', best: false },
      { tag: '3', load: '135', reps: '6', best: true },
      { tag: '↓', load: '100', reps: '10', best: false },
    ]);
    // Warm-up left out: 1000 + 1040 + 810 + 1000.
    expect(s.total).toEqual({ label: 'Total', text: '3,850 lb' });
  });
  it('a tie in weight goes to more reps', () => {
    const s = pastSummary(lifted, [r('normal', 60, 6), r('normal', 60, 8)], 'kg');
    expect(s.rows.map((x) => x.best)).toEqual([false, true]);
  });
  it('bodyweight: BW / "BW +20", "Added weight" total', () => {
    const lb = (n: number) => toKg(n, 'lb');
    const s = pastSummary({ trackingType: 'reps', exerciseName: 'Pull-up' }, [r('normal', lb(20), 8), r('normal', lb(20), 7), r('drop', null, 6)], 'lb');
    expect(s.rows.map((x) => x.load)).toEqual(['BW +20', 'BW +20', 'BW']);
    expect(s.rows[0]!.best).toBe(true);
    expect(s.total).toEqual({ label: 'Added weight', text: '300 lb' });
  });
  it('all BW: the most reps is best, and no total', () => {
    const s = pastSummary({ trackingType: 'reps', exerciseName: 'Push-Up' }, [r('normal', null, 12), r('normal', null, 15)], 'lb');
    expect(s.rows.map((x) => [x.load, x.best])).toEqual([
      ['BW', false],
      ['BW', true],
    ]);
    expect(s.total).toBeNull();
  });
  it('trend of the top set against the session before', () => {
    const lb = (n: number) => toKg(n, 'lb');
    const now = pastSummary(lifted, [r('normal', lb(135), 6)], 'lb');
    const before = pastSummary(lifted, [r('normal', lb(130), 6)], 'lb');
    expect(topSetTrend(now, before, 'lb')).toEqual({ text: 'Top set ↑ 5 lb', dir: 'up' });
    expect(topSetTrend(before, now, 'lb')).toEqual({ text: 'Top set ↓ 5 lb', dir: 'down' });
    expect(topSetTrend(now, now, 'lb')).toEqual({ text: 'Top set same', dir: 'same' });
    expect(topSetTrend(now, null, 'lb')).toBeNull();
  });
  it('reps-only trend in reps', () => {
    const bw = { trackingType: 'reps' as const, exerciseName: 'Push-Up' };
    const now = pastSummary(bw, [r('normal', null, 15)], 'lb');
    const before = pastSummary(bw, [r('normal', null, 12)], 'lb');
    expect(topSetTrend(now, before, 'lb')).toEqual({ text: 'Top set ↑ 3 reps', dir: 'up' });
    // Mixed (added weight now, none before): nothing comparable.
    const weighted = pastSummary(bw, [r('normal', 10, 8)], 'lb');
    expect(topSetTrend(weighted, before, 'lb')).toBeNull();
  });
});
