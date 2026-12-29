import { describe, expect, it } from 'vitest';
import {
  addLoggerDrop,
  addedWeightBox,
  advanceAfterTick,
  bodyweightDropPlan,
  exerciseSetProgress,
  fillAddedWeights,
  fillFromPast,
  formatBodyweightLoad,
  formatBodyweightSet,
  hasAddedWeight,
  isBodyweightLoad,
  jumpStop,
  loggerDropButton,
  loggerNextLabel,
  loggerRowCanDrop,
  loggerSetValues,
  loggerStops,
  moveName,
  nextStop,
  openingStop,
  pastSummary,
  prevStop,
  settleStop,
  sideCards,
  skipSupersetStop,
  stopPosition,
  stopRounds,
  stopSetIds,
  stopSetIndexes,
  tickedSetStop,
  topSetTrend,
  workoutSetProgress,
} from '../../src/logs/logger-v2';
import type { ResultSet } from '../../src/logs/format';
import { completeSet, completeSetWith, updateActual } from '../../src/logs/ops';
import { resolveSetValues } from '../../src/logs/prefill';
import { removeLogSets, restoreLogSets, setRemoval } from '../../src/logs/set-removal';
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

describe('moveName ("Moving to …")', () => {
  it('names the exercise it moves to, or the round when the exercise stays the same', () => {
    const l = fresh();
    const at = { blockIndex: 1, exerciseIndex: 0, round: 3 };
    expect(moveName(l, at, { blockIndex: 1, exerciseIndex: 1, round: 3 })).toBe(l.blocks[1]!.exercises[1]!.exerciseName);
    expect(moveName(l, at, { blockIndex: 0, exerciseIndex: 0, round: 1 })).toBe(l.blocks[0]!.exercises[0]!.exerciseName);
    expect(moveName(l, at, { blockIndex: 1, exerciseIndex: 0, round: 1 })).toBe('round 1');
  });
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
  it('goes directly under the set ticked last, not at the end (Luis: 1, 1↓, 2, 3)', () => {
    // Straight fixture: W, 1, 2, 3, ↓(of 3). Tick set 1, then Drop set.
    let l = tick(fresh(), 0, 0, 1);
    const btn = loggerDropButton(ex0(l), 'kg', []);
    expect(btn).toEqual({ show: true, afterSetId: setId(l, 0, 0, 1) });
    const dropId = uuid();
    l = addLoggerDrop(l, ex0(l).id, setId(l, 0, 0, 1), dropId, 'kg', [], T(2));
    expect(ex0(l).sets.map((s) => (s.id === dropId ? 'new↓' : s.setType))).toEqual(['warmup', 'normal', 'new↓', 'normal', 'normal', 'drop']);
    // Ticking set 2 later: the next drop goes under set 2.
    l = tick(l, 0, 0, 3, 3);
    expect(loggerDropButton(ex0(l), 'kg', [])).toEqual({ show: true, afterSetId: setId(l, 0, 0, 3) });
  });
  it('a ticked drop counts as the last set: the next drop goes after it, in the same chain', () => {
    let l = tick(fresh(), 0, 0, 1);
    const first = uuid();
    l = addLoggerDrop(l, ex0(l).id, setId(l, 0, 0, 1), first, 'kg', [], T(2));
    l = completeSet(l, first, T(3));
    expect(loggerDropButton(ex0(l), 'kg', [])).toEqual({ show: true, afterSetId: first });
    const second = uuid();
    l = addLoggerDrop(l, ex0(l).id, first, second, 'kg', [], T(4));
    expect(ex0(l).sets.slice(1, 4).map((s) => s.id)).toEqual([setId(l, 0, 0, 1), first, second]);
  });
  it('a superset step drops from its round’s set (`from`), even with nothing ticked', () => {
    const l = fresh();
    const ex = l.blocks[1]!.exercises[0]!;
    expect(loggerDropButton(ex, 'kg', [], ex.sets[1]!.id)).toEqual({ show: true, afterSetId: ex.sets[1]!.id });
    const dropId = uuid();
    const after = addLoggerDrop(l, ex.id, ex.sets[1]!.id, dropId, 'kg', [], T(2));
    expect(after.blocks[1]!.exercises[0]!.sets.map((s) => s.id)).toEqual([ex.sets[0]!.id, ex.sets[1]!.id, dropId, ex.sets[2]!.id]);
  });
  it('a superset step whose later sets were ticked on it drops from the set ticked there last, not the round’s set', () => {
    // Production (3 Dec): on "Round 1 of 3" the coach logged all three sets (and a drop under set 2), then tapped
    // "↓ Drop set" after set 3: the drop landed under set 1 (round 1’s set) instead of under set 3.
    const at = { blockIndex: 1, exerciseIndex: 0, round: 1 };
    let l = tick(tick(fresh(), 1, 0, 0, 1), 1, 0, 1, 2);
    const early = uuid();
    l = completeSet(addLoggerDrop(l, l.blocks[1]!.exercises[0]!.id, setId(l, 1, 0, 1), early, 'kg', [], T(3)), early, T(3));
    l = tick(l, 1, 0, 3, 4);
    const ex = l.blocks[1]!.exercises[0]!;
    const [s1, s2, , s3] = ex.sets.map((s) => s.id);
    const round = stopSetIds(l, at).find((id) => ex.sets.find((x) => x.id === id)?.setType === 'normal');
    // The page remembers set 3 as the set last ticked on this step.
    expect(loggerDropButton(ex, 'kg', [], round, s3)).toEqual({ show: true, afterSetId: s3 });
    // After an app restart nothing is remembered: the round set, as before.
    expect(loggerDropButton(ex, 'kg', [], round)).toEqual({ show: true, afterSetId: s1 });
    const dropId = uuid();
    l = addLoggerDrop(l, ex.id, s3!, dropId, 'kg', [], T(5));
    expect(l.blocks[1]!.exercises[0]!.sets.map((s) => s.id)).toEqual([s1, s2, early, s3, dropId]);
    // Deleting that drop and tapping Undo puts it back under set 3.
    const removed = setRemoval(l.blocks[1]!.exercises[0]!, dropId)!;
    const back = restoreLogSets(removeLogSets(l, [removed], T(6)), [removed], T(7));
    expect(back.blocks[1]!.exercises[0]!.sets.map((s) => s.id)).toEqual([s1, s2, early, s3, dropId]);
  });
  it('rounds ticked on their own steps, then back to round 1: the drop goes under set 1, not the set ticked last', () => {
    // Review of #180: set 3 is ticked last (on round 3's step); Prev to Round 1 for a forgotten drop must not use it.
    const l = tick(tick(tick(fresh(), 1, 0, 0, 1), 1, 0, 1, 2), 1, 0, 2, 3);
    const ex = l.blocks[1]!.exercises[0]!;
    const [s1, s2, s3] = ex.sets.map((s) => s.id);
    // Round 1's step remembers set 1, round 2's set 2: each round's drop stays in its round.
    expect(loggerDropButton(ex, 'kg', [], s1, s1)).toEqual({ show: true, afterSetId: s1 });
    expect(loggerDropButton(ex, 'kg', [], s2, s2)).toEqual({ show: true, afterSetId: s2 });
    expect(loggerDropButton(ex, 'kg', [], s1)).toEqual({ show: true, afterSetId: s1 });
    // A set ticked on this step, then unticked, no longer counts.
    const unticked = { ...ex, sets: ex.sets.map((s) => (s.id === s3 ? { ...s, completedAt: null } : s)) };
    expect(loggerDropButton(unticked, 'kg', [], s1, s3)).toEqual({ show: true, afterSetId: s1 });
  });
  it('a superset step whose round set is not yet ticked still drops from it, not from an earlier round', () => {
    const l = tick(fresh(), 1, 0, 0);
    const ex = l.blocks[1]!.exercises[0]!;
    expect(loggerDropButton(ex, 'kg', [], ex.sets[1]!.id)).toEqual({ show: true, afterSetId: ex.sets[1]!.id });
  });
  it('a superset step with no working set (`from` null) hides it, never falling back to another round', () => {
    const l = tick(fresh(), 1, 0, 0);
    const ex = l.blocks[1]!.exercises[0]!;
    expect(loggerDropButton(ex, 'kg', [], null)).toEqual({ show: false });
    expect(loggerDropButton(ex, 'kg', [])).toEqual({ show: true, afterSetId: ex.sets[0]!.id });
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

describe('progress: one count for the whole workout', () => {
  it('counts every set of the workout, not only the page', () => {
    let l = fresh();
    // 5 straight sets + 6 superset sets.
    expect(workoutSetProgress(l)).toMatchObject({ done: 0, total: 11, label: '0 of 11 sets', fraction: 0 });
    l = tick(tick(l, 0, 0, 0), 1, 1, 0, 2);
    expect(workoutSetProgress(l)).toMatchObject({ done: 2, total: 11, label: '2 of 11 sets' });
    expect(workoutSetProgress(l).fraction).toBeCloseTo(2 / 11);
  });
});

/** Adds a third exercise (3 sets) to the fixture's superset. */
function threeWay(): WorkoutLogDoc {
  const l = fresh();
  const ss = l.blocks[1]!;
  const third = { ...ss.exercises[1]!, id: uuid(), exerciseName: 'Triceps Pushdown', sets: ss.exercises[1]!.sets.map((s) => ({ ...s, id: uuid() })) };
  return { ...l, blocks: [l.blocks[0]!, { ...ss, exercises: [...ss.exercises, third] }] };
}
const S = (blockIndex: number, exerciseIndex: number, round: number) => ({ blockIndex, exerciseIndex, round });

/** Walks Next from the first step to the end, and Prev back; returns both walks. */
function walk(l: WorkoutLogDoc, order: number[]) {
  const all = loggerStops(l, order);
  const fwd = [all[0]!];
  for (let s = nextStop(l, order, all[0]!); s; s = nextStop(l, order, s)) {
    fwd.push(s);
    if (fwd.length > 200) throw new Error('Next never ends');
  }
  const back = [fwd[fwd.length - 1]!];
  for (let s = prevStop(l, order, back[0]!); s; s = prevStop(l, order, s)) {
    back.push(s);
    if (back.length > 200) throw new Error('Prev never ends');
  }
  return { all, fwd, back };
}

describe('steps: the fixed path (approved mock-up v16)', () => {
  it('one step per single page; a superset 1 → 2 each round, then the next round', () => {
    expect(loggerStops(fresh(), ORDER)).toEqual([S(0, 0, 1), S(1, 0, 1), S(1, 1, 1), S(1, 0, 2), S(1, 1, 2), S(1, 0, 3), S(1, 1, 3)]);
  });
  it('a 3-exercise superset goes 1 → 2 → 3 each round, never 1 → 2 → 1', () => {
    const steps = loggerStops(threeWay(), [1]).map((s) => `${s.exerciseIndex + 1}r${s.round}`);
    expect(steps).toEqual(['1r1', '2r1', '3r1', '1r2', '2r2', '3r2', '1r3', '2r3', '3r3']);
  });
  it('an exercise with fewer sets sits the later rounds out; the longer one\'s extra rounds are one screen (22 Dec)', () => {
    const l = fresh();
    const ss = l.blocks[1]!;
    const short = { ...ss, exercises: [ss.exercises[0]!, { ...ss.exercises[1]!, sets: ss.exercises[1]!.sets.slice(0, 1) }] };
    const m = { ...l, blocks: [l.blocks[0]!, short] };
    expect(loggerStops(m, [1])).toEqual([S(1, 0, 1), S(1, 1, 1), S(1, 0, 2)]);
  });
  it('EVERY step is reachable with Next and with Prev, with nothing ticked (the 30 Nov dead end)', () => {
    for (const l of [fresh(), threeWay()]) {
      for (const order of [ORDER, [1, 0]]) {
        const { all, fwd, back } = walk(l, order);
        expect(fwd).toEqual(all);
        expect(back).toEqual([...all].reverse());
      }
    }
  });
  it('EVERY step is reachable whatever is ticked (ticks never change the path)', () => {
    let l = threeWay();
    const before = loggerStops(l, [1, 0]);
    l = tick(tick(tick(l, 1, 2, 0, 1), 1, 0, 1, 2), 0, 0, 3, 3);
    const { all, fwd, back } = walk(l, [1, 0]);
    expect(all).toEqual(before);
    expect(fwd).toEqual(all);
    expect(back).toEqual([...all].reverse());
  });
  it('from a superset, Next leaves it after the last round (here the straight exercise after it)', () => {
    const l = fresh();
    expect(nextStop(l, [1, 0], S(1, 1, 1))).toEqual(S(1, 0, 2));
    expect(nextStop(l, [1, 0], S(1, 1, 3))).toEqual(S(0, 0, 1));
    expect(loggerNextLabel(l, [1, 0], S(1, 1, 3))).toBe('Next: Bench press');
    expect(prevStop(l, [1, 0], S(0, 0, 1))).toEqual(S(1, 1, 3));
  });
  it('the ends: no Prev on the first step, Finish workout on the last', () => {
    const l = fresh();
    expect(prevStop(l, ORDER, S(0, 0, 1))).toBeNull();
    expect(nextStop(l, ORDER, S(1, 1, 3))).toBeNull();
    expect(loggerNextLabel(l, ORDER, S(1, 1, 3))).toBe('Finish workout');
    expect(loggerNextLabel(l, ORDER, S(0, 0, 1))).toBe('Next: Bench press');
  });
  it('position and rounds', () => {
    const l = fresh();
    expect(stopPosition(l, ORDER, S(1, 0, 2))).toEqual({ index: 4, count: 7 });
    expect(stopRounds(l, S(1, 0, 2))).toEqual({ round: 2, rounds: 3 });
  });
  it('a step’s sets: its round in a superset, every set elsewhere', () => {
    const l = fresh();
    expect(stopSetIndexes(l, S(1, 1, 2))).toEqual([1]);
    expect(stopSetIds(l, S(1, 1, 2))).toEqual([setId(l, 1, 1, 1)]);
    expect(stopSetIndexes(l, S(0, 0, 1))).toEqual([0, 1, 2, 3, 4]);
  });
});

describe('superset side cards (same superset only, no wrap-around)', () => {
  it('2 exercises: only the NEXT card, on the right; never the same exercise on both sides', () => {
    const l = fresh();
    expect(sideCards(l, ORDER, S(1, 0, 1))).toMatchObject({ left: null, right: { exerciseIndex: 1, round: 1, number: 2 } });
    expect(sideCards(l, ORDER, S(1, 1, 1))).toMatchObject({ left: null, right: { exerciseIndex: 0, round: 2, number: 1 } });
    for (const s of loggerStops(l, ORDER).filter((x) => x.blockIndex === 1)) {
      const c = sideCards(l, ORDER, s);
      expect(c.left).toBeNull();
      if (c.right) expect(c.right.exerciseIndex).not.toBe(s.exerciseIndex);
    }
  });
  it('2 exercises: nothing on the right after the last round, nothing from the next page', () => {
    const l = fresh();
    expect(sideCards(l, [1, 0], S(1, 1, 3))).toEqual({ left: null, right: null });
  });
  it('3 exercises: previous on the left and next on the right', () => {
    const l = threeWay();
    const c = sideCards(l, ORDER, S(1, 1, 2));
    expect(c.left).toMatchObject({ exerciseIndex: 0, round: 2, name: 'Bench press', number: 1 });
    expect(c.right).toMatchObject({ exerciseIndex: 2, round: 2, name: 'Triceps Pushdown', number: 3 });
  });
  it('3 exercises: the first step has nothing on the left (not the last exercise, not the page before)', () => {
    const l = threeWay();
    expect(sideCards(l, ORDER, S(1, 0, 1)).left).toBeNull();
    expect(sideCards(l, ORDER, S(1, 0, 1)).right).toMatchObject({ exerciseIndex: 1, round: 1 });
    expect(sideCards(l, ORDER, S(1, 2, 3)).right).toBeNull();
    expect(sideCards(l, ORDER, S(1, 2, 3)).left).toMatchObject({ exerciseIndex: 1, round: 3 });
  });
  it('a single exercise has no side cards', () => {
    expect(sideCards(fresh(), ORDER, S(0, 0, 1))).toEqual({ left: null, right: null });
  });
  it('a card is ✓ once its sets of that round are ticked', () => {
    const l = tick(threeWay(), 1, 0, 0);
    expect(sideCards(l, ORDER, S(1, 1, 1)).left).toMatchObject({ exerciseIndex: 0, done: true });
    expect(sideCards(l, ORDER, S(1, 1, 1)).right).toMatchObject({ exerciseIndex: 2, done: false });
  });
});

describe('opening, settling and following ticks', () => {
  it('a superset opens at the step after the last tick', () => {
    let l = fresh();
    expect(openingStop(l, ORDER, 1)).toEqual(S(1, 0, 1));
    l = tick(tick(l, 1, 0, 0, 1), 1, 1, 0, 2);
    expect(openingStop(l, ORDER, 1)).toEqual(S(1, 0, 2));
    l = tick(l, 1, 0, 1, 3);
    expect(openingStop(l, ORDER, 1)).toEqual(S(1, 1, 2));
    expect(openingStop(l, ORDER, 0)).toEqual(S(0, 0, 1));
  });
  it('following a tick made elsewhere: the step that holds the set, on this page or another', () => {
    const l = tick(fresh(), 1, 1, 0);
    expect(tickedSetStop(l, ORDER, setId(l, 1, 1, 0))).toEqual(S(1, 1, 1));
    expect(tickedSetStop(l, ORDER, setId(l, 1, 0, 1))).toEqual(S(1, 0, 2));
    expect(tickedSetStop(l, ORDER, setId(l, 0, 0, 1))).toEqual(S(0, 0, 1));
    expect(tickedSetStop(l, [1], setId(l, 0, 0, 1))).toBeNull();
    expect(tickedSetStop(l, ORDER, 'gone')).toBeNull();
    expect(tickedSetStop(l, ORDER, null)).toBeNull();
  });
  it('settleStop keeps the step; a deleted round falls back to that exercise’s last round', () => {
    const l = fresh();
    expect(settleStop(l, ORDER, S(1, 1, 2))).toEqual(S(1, 1, 2));
    const ss = l.blocks[1]!;
    const m = { ...l, blocks: [l.blocks[0]!, { ...ss, exercises: [ss.exercises[0]!, { ...ss.exercises[1]!, sets: ss.exercises[1]!.sets.slice(0, 2) }] }] };
    expect(settleStop(m, ORDER, S(1, 1, 3))).toEqual(S(1, 1, 2));
    expect(settleStop(l, ORDER, S(1, 7, 1))).toEqual(S(1, 1, 1));
    expect(settleStop(l, ORDER, S(9, 0, 1))).toEqual(S(0, 0, 1));
  });
});

describe('moving on after a tick (superset only)', () => {
  it('ticking the round’s set moves to the next step; another round’s set does not', () => {
    let l = tick(fresh(), 1, 0, 0);
    expect(advanceAfterTick(l, ORDER, S(1, 0, 1), setId(l, 1, 0, 0))).toEqual(S(1, 1, 1));
    l = tick(l, 1, 0, 2, 2);
    expect(advanceAfterTick(l, ORDER, S(1, 0, 1), setId(l, 1, 0, 2))).toBeNull();
  });
  it('the last exercise of a round moves on to round + 1 at exercise 1', () => {
    const l = tick(tick(fresh(), 1, 0, 0), 1, 1, 0);
    expect(advanceAfterTick(l, ORDER, S(1, 1, 1), setId(l, 1, 1, 0))).toEqual(S(1, 0, 2));
  });
  it('an open set (the tick was undone) does not move', () => {
    const l = fresh();
    expect(advanceAfterTick(l, ORDER, S(1, 0, 1), setId(l, 1, 0, 0))).toBeNull();
  });
  it('a single exercise stays; the last step of a finished superset stays', () => {
    let l = tick(fresh(), 0, 0, 1);
    expect(advanceAfterTick(l, ORDER, S(0, 0, 1), setId(l, 0, 0, 1))).toBeNull();
    for (const [e, s] of [[0, 0], [1, 0], [0, 1], [1, 1], [0, 2], [1, 2]] as const) l = tick(l, 1, e, s, 3);
    expect(advanceAfterTick(l, ORDER, S(1, 1, 3), setId(l, 1, 1, 2))).toBeNull();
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
  it('a set done on another exercise before a swap is not copied, and the others keep their place', () => {
    const l = fresh();
    const past = [r('warmup', 20, 10), { ...r('normal', 100, 5), beforeSwap: true }, r('normal', 40, 12)];
    const { log, filledSetIds } = fillFromPast(l, ex0(l).id, past);
    expect(filledSetIds).toEqual([setId(l, 0, 0, 0), setId(l, 0, 0, 2)]);
    expect(ex0(log).sets[1]).toEqual(ex0(l).sets[1]);
    expect(ex0(log).sets[2]).toMatchObject({ actualWeightKg: 40, actualReps: 12 });
    expect(fillFromPast(l, ex0(l).id, [{ ...r('normal', 100, 5), beforeSwap: true }])).toEqual({ log: l, filledSetIds: [] });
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
    // Warm-up counts: 950 + 1000 + 1040 + 810 + 1000.
    expect(s.total).toEqual({ label: 'Total', text: '4,800 lb' });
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

describe('Last time: an assisted exercise (the weight is help; top set = least help)', () => {
  const lb = (n: number) => toKg(n, 'lb');
  const assisted = { trackingType: 'weight_reps' as const, exerciseName: 'Assisted Pull-Up' };
  it('the top set is the LEAST help (more reps break a tie), no total', () => {
    const s = pastSummary(assisted, [r('normal', lb(50), 8), r('normal', lb(40), 6), r('normal', lb(40), 8)], 'lb');
    expect(s.rows.map((x) => x.best)).toEqual([false, false, true]);
    expect(s.total).toBeNull();
    expect(s.bestKg).toBeCloseTo(lb(40));
    expect(s.assisted).toBe(true);
  });
  it('a set without a weight is never the top set when another has one', () => {
    const s = pastSummary(assisted, [r('normal', null, 8), r('normal', lb(50), 8)], 'lb');
    expect(s.rows.map((x) => x.best)).toEqual([false, true]);
  });
  it('no help at all (0) is the least help; a drop set can be the top set, a warm-up never', () => {
    const zero = pastSummary(assisted, [r('normal', lb(20), 8), r('normal', 0, 5)], 'lb');
    expect(zero.rows.map((x) => x.best)).toEqual([false, true]);
    const drop = pastSummary(assisted, [r('warmup', lb(5), 8), r('normal', lb(40), 8), r('drop', lb(30), 6)], 'lb');
    expect(drop.rows.map((x) => x.best)).toEqual([false, false, true]);
  });
  it('a set done before a swap is never the top set', () => {
    const s = pastSummary(assisted, [{ ...r('normal', lb(10), 8), beforeSwap: true }, r('normal', lb(40), 8)], 'lb');
    expect(s.rows.map((x) => x.best)).toEqual([false, true]);
  });
  it('trend: less help is progress (up, no arrow), more help is neutral (down)', () => {
    const now = pastSummary(assisted, [r('normal', lb(40), 8)], 'lb');
    const before = pastSummary(assisted, [r('normal', lb(50), 8)], 'lb');
    expect(topSetTrend(now, before, 'lb')).toEqual({ text: 'Top set: 10 lb less help', dir: 'up' });
    expect(topSetTrend(before, now, 'lb')).toEqual({ text: 'Top set: 10 lb more help', dir: 'down' });
    expect(topSetTrend(now, now, 'lb')).toEqual({ text: 'Top set same', dir: 'same' });
    expect(topSetTrend(now, null, 'lb')).toBeNull();
  });
  it('kg wording', () => {
    const now = pastSummary(assisted, [r('normal', 30, 8)], 'kg');
    const before = pastSummary(assisted, [r('normal', 35, 8)], 'kg');
    expect(topSetTrend(now, before, 'kg')).toEqual({ text: 'Top set: 5 kg less help', dir: 'up' });
  });
  it('every other exercise keeps its words, numbers and arrows', () => {
    const lifted = { trackingType: 'weight_reps' as const, exerciseName: 'Barbell Squat' };
    const bw = { trackingType: 'reps' as const, exerciseName: 'Pull-up' };
    const added = { trackingType: 'weight_reps' as const, exerciseName: 'Weighted Pull-Up' };
    for (const ex of [lifted, bw, added]) {
      const lo = pastSummary(ex, [r('normal', lb(30), 8), r('normal', lb(40), 6)], 'lb');
      expect(lo.assisted).toBeUndefined();
      expect(lo.rows.map((x) => x.best)).toEqual([false, true]); // heaviest is still the top set
    }
    const a = pastSummary(lifted, [r('normal', lb(135), 6)], 'lb');
    const b = pastSummary(lifted, [r('normal', lb(130), 6)], 'lb');
    expect(topSetTrend(a, b, 'lb')).toEqual({ text: 'Top set ↑ 5 lb', dir: 'up' });
    expect(topSetTrend(b, a, 'lb')).toEqual({ text: 'Top set ↓ 5 lb', dir: 'down' });
  });
});

describe('overview: tap an exercise to jump to it', () => {
  it('a single: its one step, ticked or not', () => {
    expect(jumpStop(fresh(), ORDER, 0, 0)).toEqual(S(0, 0, 1));
    expect(jumpStop(tick(fresh(), 0, 0, 0), ORDER, 0, 0)).toEqual(S(0, 0, 1));
  });
  it('a superset exercise: the round of its first unticked set', () => {
    let l = fresh();
    expect(jumpStop(l, ORDER, 1, 1)).toEqual(S(1, 1, 1));
    l = tick(tick(l, 1, 1, 0, 1), 1, 1, 1, 2);
    expect(jumpStop(l, ORDER, 1, 1)).toEqual(S(1, 1, 3));
    // The other exercise is untouched: still its round 1.
    expect(jumpStop(l, ORDER, 1, 0)).toEqual(S(1, 0, 1));
  });
  it('a gap counts: an unticked earlier round wins over later ticked ones', () => {
    const l = tick(tick(fresh(), 1, 0, 0, 1), 1, 0, 2, 2);
    expect(jumpStop(l, ORDER, 1, 0)).toEqual(S(1, 0, 2));
  });
  it('all ticked: its first step', () => {
    const l = tick(tick(tick(fresh(), 1, 0, 0, 1), 1, 0, 1, 2), 1, 0, 2, 3);
    expect(jumpStop(l, ORDER, 1, 0)).toEqual(S(1, 0, 1));
  });
  it('an exercise on no page: null', () => {
    expect(jumpStop(fresh(), [1], 0, 0)).toBeNull();
    expect(jumpStop(fresh(), ORDER, 1, 9)).toBeNull();
  });
});

describe('overview: each exercise’s progress', () => {
  it('counts every row ticked of all its rows, like the footer', () => {
    const l = fresh();
    const total = l.blocks[0]!.exercises[0]!.sets.length;
    expect(exerciseSetProgress(ex0(l))).toEqual({ done: 0, total, started: false, complete: false });
    const one = tick(l, 0, 0, 1);
    expect(exerciseSetProgress(ex0(one))).toMatchObject({ done: 1, total, started: true, complete: false });
    let all = l;
    for (let i = 0; i < total; i += 1) all = tick(all, 0, 0, i, i + 1);
    expect(exerciseSetProgress(ex0(all))).toMatchObject({ done: total, complete: true });
  });
  it('the exercises add up to the footer’s count', () => {
    const l = tick(tick(fresh(), 1, 0, 0, 1), 0, 0, 2, 2);
    const sum = l.blocks.flatMap((b) => b.exercises).reduce((a, e) => ({ done: a.done + exerciseSetProgress(e).done, total: a.total + exerciseSetProgress(e).total }), { done: 0, total: 0 });
    expect(sum).toEqual({ done: workoutSetProgress(l).done, total: workoutSetProgress(l).total });
  });
  it('no sets: never complete', () => {
    expect(exerciseSetProgress({ sets: [] })).toEqual({ done: 0, total: 0, started: false, complete: false });
  });
});

describe('Skip superset: on to the next page, no wrap', () => {
  it('from any step of a superset: the first step of the page after it', () => {
    const l = fresh();
    expect(skipSupersetStop(l, [1, 0], S(1, 0, 1))).toEqual(S(0, 0, 1));
    expect(skipSupersetStop(l, [1, 0], S(1, 1, 2))).toEqual(S(0, 0, 1));
    expect(skipSupersetStop(threeWay(), [1, 0], S(1, 2, 3))).toEqual(S(0, 0, 1));
  });
  it('leaves the superset\'s sets unticked', () => {
    const l = tick(fresh(), 1, 0, 0);
    skipSupersetStop(l, [1, 0], S(1, 0, 1));
    expect(workoutSetProgress(l).done).toBe(1);
  });
  it('the superset is the last page: null', () => {
    expect(skipSupersetStop(fresh(), ORDER, S(1, 0, 1))).toBeNull();
    expect(skipSupersetStop(fresh(), ORDER, S(1, 1, 3))).toBeNull();
  });
  it('a single exercise or an unknown step: null', () => {
    expect(skipSupersetStop(fresh(), [1, 0], S(0, 0, 1))).toBeNull();
    expect(skipSupersetStop(fresh(), [1, 0], S(1, 9, 1))).toBeNull();
  });
});
