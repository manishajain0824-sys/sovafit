import { describe, expect, it } from 'vitest';
import {
  autoFillSource,
  exercisesWithoutValues,
  fillEmptySets,
  filledToast,
  followerHint,
  followsSource,
  markClientPicks,
  missingValuesText,
  showsAutoFilled,
  showsClientPicks,
} from '../../src/workouts/autofill';
import { addRound, addSet, addStraightBlock, addSuperset, addSubstitute, editSet, emptyWorkout, replaceExercise } from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { WorkoutDoc } from '../../src/workouts/schema';
import type { WorkoutSetDoc } from '../../src/workouts/schema';
import { weightIsEach, withWeightBasis } from '../../src/workouts/weight-basis';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let counter = 5000;
const makeId = () => ID(++counter);
const pick = (n: number, extra: Partial<ExercisePick> = {}): ExercisePick => ({ id: ID(n), name: `Exercise ${n}`, trackingType: 'weight_reps', ...extra });

/** A doc with one straight exercise of `sets` new sets (the first is the source, the rest follow it). */
function oneExercise(sets = 3, extra: Partial<ExercisePick> = {}) {
  const doc = addStraightBlock(emptyWorkout(makeId, 'W'), pick(1, extra), makeId, sets);
  const b = doc.blocks[0]!;
  return { doc, blockId: b.id, exId: b.exercises[0]!.id };
}
const setsOf = (d: WorkoutDoc) => d.blocks[0]!.exercises[0]!.sets;
const values = (s: WorkoutSetDoc) => [s.targetRepsMax, s.targetWeightKg];

describe('auto-fill from set 1 (WB1)', () => {
  it('new sets after the first follow it', () => {
    const { doc } = oneExercise();
    expect(setsOf(doc).map((s) => s.autoFilled === true)).toEqual([false, true, true]);
  });

  it('typing into set 1 fills every untouched later set', () => {
    const { doc, blockId, exId } = oneExercise();
    const s1 = setsOf(doc)[0]!.id;
    let d = editSet(doc, blockId, exId, s1, { targetRepsMin: 12, targetRepsMax: 12 });
    d = editSet(d, blockId, exId, s1, { targetWeightKg: 31.75 });
    expect(setsOf(d).map(values)).toEqual([[12, 31.75], [12, 31.75], [12, 31.75]]);
    expect(showsAutoFilled(setsOf(d), 1, 'weight_reps')).toBe(true);
    expect(showsAutoFilled(setsOf(d), 0, 'weight_reps')).toBe(false);
  });

  it('an edited set is its own and is never overwritten', () => {
    const { doc, blockId, exId } = oneExercise();
    const [s1, , s3] = setsOf(doc).map((s) => s.id);
    let d = editSet(doc, blockId, exId, s1!, { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: 30 });
    d = editSet(d, blockId, exId, s3!, { targetWeightKg: 27 });
    d = editSet(d, blockId, exId, s1!, { targetWeightKg: 32 });
    expect(setsOf(d).map(values)).toEqual([[12, 32], [12, 32], [12, 27]]);
    expect(followsSource(setsOf(d), 2)).toBe(false);
    expect(followerHint(setsOf(d))).toBe('Set 2 copies set 1 until you change it');
  });

  it('time, distance and to failure copy like reps', () => {
    const { doc, blockId, exId } = oneExercise(3, { trackingType: 'time' });
    const d = editSet(doc, blockId, exId, setsOf(doc)[0]!.id, { targetDurationS: 45 });
    expect(setsOf(d).map((s) => s.targetDurationS)).toEqual([45, 45, 45]);
    const r = oneExercise();
    const failed = editSet(r.doc, r.blockId, r.exId, setsOf(r.doc)[0]!.id, { toFailure: true });
    expect(setsOf(failed).map((s) => s.toFailure)).toEqual([true, true, true]);
  });

  it('warm-ups and drops are never copied to or from', () => {
    const { doc, blockId, exId } = oneExercise();
    const [s1, s2] = setsOf(doc).map((s) => s.id);
    // Set 1 becomes a warm-up: set 2 is now the first working set (the source).
    let d = editSet(doc, blockId, exId, s1!, { setType: 'warmup', targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 20 });
    expect(autoFillSource(setsOf(d))).toBe(1);
    expect(setsOf(d).map(values)).toEqual([[10, 20], [null, null], [null, null]]);
    d = editSet(d, blockId, exId, s2!, { targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 60 });
    expect(setsOf(d).map(values)).toEqual([[10, 20], [8, 60], [8, 60]]);
  });

  it('rest copies when both sets show a rest box', () => {
    const { doc, blockId, exId } = oneExercise();
    const d = editSet(doc, blockId, exId, setsOf(doc)[0]!.id, { restSeconds: 120 });
    expect(setsOf(d).map((s) => s.restSeconds)).toEqual([120, 120, 120]);
  });

  it('"+ Set" after a set the coach changed copies its values as the new set\'s own', () => {
    const { doc, blockId, exId } = oneExercise(2);
    const [s1, s2] = setsOf(doc).map((s) => s.id);
    let d = editSet(doc, blockId, exId, s1!, { targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 50 });
    d = editSet(d, blockId, exId, s2!, { targetWeightKg: 45 });
    d = addSet(d, blockId, exId, makeId);
    expect(setsOf(d)[2]).toMatchObject({ targetWeightKg: 45, autoFilled: false });
    d = editSet(d, blockId, exId, s1!, { targetWeightKg: 60 });
    expect(setsOf(d).map((x) => x.targetWeightKg)).toEqual([60, 45, 45]);
  });

  it('"+ Set" copies the last set and the new set keeps following set 1', () => {
    const { doc, blockId, exId } = oneExercise(1);
    let d = editSet(doc, blockId, exId, setsOf(doc)[0]!.id, { targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 50 });
    d = addSet(d, blockId, exId, makeId);
    expect(setsOf(d)[1]).toMatchObject({ targetRepsMax: 10, targetWeightKg: 50, autoFilled: true });
    d = editSet(d, blockId, exId, setsOf(d)[0]!.id, { targetWeightKg: 55 });
    expect(setsOf(d)[1]!.targetWeightKg).toBe(55);
  });

  it("a superset's new round follows each exercise's set 1, and substitutes never auto-fill", () => {
    let d = addSuperset(emptyWorkout(makeId, 'W'), [pick(1), pick(2)], makeId, 1);
    const b = d.blocks[0]!;
    d = addRound(d, b.id, makeId);
    expect(d.blocks[0]!.exercises.map((e) => e.sets[1]!.autoFilled)).toEqual([true, true]);
    const s = oneExercise();
    const withSub = addSubstitute(s.doc, s.blockId, s.exId, pick(9), makeId);
    expect(withSub.blocks[0]!.exercises[0]!.substitutes[0]!.sets.some((x) => 'autoFilled' in x)).toBe(false);
  });

  it('the marks survive a parse (save) and the hint names the followers', () => {
    const { doc, blockId, exId } = oneExercise(4);
    const d = editSet(doc, blockId, exId, setsOf(doc)[0]!.id, { targetRepsMin: 5, targetRepsMax: 5 });
    const parsed = WorkoutDoc.parse(d);
    expect(setsOf(parsed).map((s) => s.autoFilled === true)).toEqual([false, true, true, true]);
    expect(followerHint(setsOf(parsed))).toBe('Sets 2–4 copy set 1 until you change them');
  });
});

describe('on Save or Assign (WB2)', () => {
  it('fills blank sets under a filled one from the nearest filled set above, and counts them', () => {
    const { doc, blockId, exId } = oneExercise(4);
    const [s1, s2, s3, s4] = setsOf(doc).map((s) => s.id);
    // Set 2 and 4 typed by hand (no longer followers), set 3 blank and not following.
    let d = editSet(doc, blockId, exId, s2!, { targetRepsMin: 8, targetRepsMax: 8, targetWeightKg: 40 });
    d = editSet(d, blockId, exId, s3!, { note: null });
    d = editSet(d, blockId, exId, s4!, { note: null });
    expect(setsOf(d).map(values)).toEqual([[null, null], [8, 40], [null, null], [null, null]]);
    const { doc: filled, filled: n, fromSet1 } = fillEmptySets(d);
    // Set 1 has nothing above it: it stays blank.
    expect(setsOf(filled).map(values)).toEqual([[null, null], [8, 40], [8, 40], [8, 40]]);
    expect(n).toBe(2);
    // Filled from set 2, not set 1: plain values of their own, never overwritten by set 1 later.
    expect(setsOf(filled).slice(2).map((x) => x.autoFilled)).toEqual([false, false]);
    expect(fromSet1).toBe(false);
    expect(setsOf(filled)[0]!.id).toBe(s1);
    expect(filledToast(n, fromSet1)).toBe('Filled 2 empty sets from the sets above');
    expect(filledToast(2)).toBe('Filled 2 empty sets from set 1');
    expect(filledToast(1)).toBe('Filled 1 empty set from set 1');
  });

  it('blank sets filled from set 1 itself follow it afterwards', () => {
    const { doc, blockId, exId } = oneExercise(3);
    const [s1, s2, s3] = setsOf(doc).map((s) => s.id);
    // Sets 2 and 3 cut loose (edited and emptied again), then set 1 typed.
    let d = editSet(doc, blockId, exId, s2!, { note: null });
    d = editSet(d, blockId, exId, s3!, { note: null });
    d = editSet(d, blockId, exId, s1!, { targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 50 });
    const r = fillEmptySets(d);
    expect(r.fromSet1).toBe(true);
    expect(setsOf(r.doc).map((x) => x.autoFilled === true)).toEqual([false, true, true]);
    const after = editSet(r.doc, blockId, exId, s1!, { targetWeightKg: 55 });
    expect(setsOf(after).map((x) => x.targetWeightKg)).toEqual([55, 55, 55]);
  });

  it('leaves warm-ups and drops alone, and the doc as is when nothing is blank', () => {
    const { doc, blockId, exId } = oneExercise(2);
    const [s1, s2] = setsOf(doc).map((s) => s.id);
    let d = editSet(doc, blockId, exId, s1!, { targetRepsMin: 10, targetRepsMax: 10 });
    d = editSet(d, blockId, exId, s2!, { setType: 'drop', targetRepsMin: null, targetRepsMax: null });
    const r = fillEmptySets(d);
    expect(r.filled).toBe(0);
    expect(r.doc).toBe(d);
  });

  it('reps with no weight is not blank (no prompt, nothing filled)', () => {
    const { doc, blockId, exId } = oneExercise(3);
    const d = editSet(doc, blockId, exId, setsOf(doc)[0]!.id, { targetRepsMin: 12, targetRepsMax: 12 });
    expect(exercisesWithoutValues(d)).toEqual([]);
    expect(fillEmptySets(d).filled).toBe(0);
  });

  it('lists every exercise with no values at all, once, and Client picks marks them', () => {
    let d = addStraightBlock(emptyWorkout(makeId, 'W'), pick(1), makeId, 3);
    d = addStraightBlock(d, pick(2, { trackingType: 'time' }), makeId, 2);
    d = addStraightBlock(d, pick(3), makeId, 1);
    const third = d.blocks[2]!;
    d = editSet(d, third.id, third.exercises[0]!.id, third.exercises[0]!.sets[0]!.id, { targetWeightKg: 20 });
    const blank = exercisesWithoutValues(d);
    expect(blank.map((b) => [b.name, b.sets])).toEqual([['Exercise 1', 3], ['Exercise 2', 2]]);
    expect(missingValuesText('weight_reps')).toBe('reps or weight');
    expect(missingValuesText('time')).toBe('time');
    expect(missingValuesText('weight_reps_time')).toBe('reps, weight or time');
    const marked = markClientPicks(d, blank.map((b) => b.id));
    expect(exercisesWithoutValues(marked)).toEqual([]);
    expect(showsClientPicks(marked.blocks[0]!.exercises[0]!)).toBe(true);
    // A parse keeps the mark while the exercise is blank.
    expect(WorkoutDoc.parse(marked).blocks[0]!.exercises[0]!.clientPicks).toBe(true);
    // Values typed later: the mark goes (and is asked again if they are cleared).
    const b0 = marked.blocks[0]!;
    const typed = editSet(marked, b0.id, b0.exercises[0]!.id, b0.exercises[0]!.sets[0]!.id, { targetRepsMin: 5, targetRepsMax: 5 });
    expect(showsClientPicks(typed.blocks[0]!.exercises[0]!)).toBe(false);
    expect('clientPicks' in WorkoutDoc.parse(typed).blocks[0]!.exercises[0]!).toBe(false);
  });
});

describe('weight basis from equipment (WB4)', () => {
  it('dumbbells and kettlebells are "each", case-insensitive, custom text included', () => {
    for (const e of ['dumbbell', 'Dumbbells', 'KETTLEBELL', 'kettlebells', 'Adjustable dumbbell']) expect(weightIsEach(e)).toBe(true);
    for (const e of ['barbell', 'machine', 'cable', 'body only', 'e-z curl bar', null, undefined, '']) expect(weightIsEach(e)).toBe(false);
  });

  it('one-implement moves are never "each", pairs still are (B5)', () => {
    const one = ['Goblet Squat', 'One-Arm Kettlebell Swings', 'Kettlebell Halo', 'Bent-Arm Dumbbell Pullover', 'Kettlebell Turkish Get-Up (Squat style)', 'Kettlebell Windmill', 'Suitcase Carry', 'Single Dumbbell Raise', 'One-Arm Dumbbell Row', 'Heel-Elevated Goblet Squat', 'Vertical Swing'];
    for (const n of one) expect(weightIsEach('kettlebells', n)).toBe(false);
    for (const n of ['Dumbbell Bench Press', 'Dumbbell Bicep Curl', 'Double Kettlebell Windmill', 'Two-Arm Kettlebell Row', 'Bent Over Two-Dumbbell Row', 'Hammer Curls']) expect(weightIsEach('dumbbell', n)).toBe(true);
    expect(weightIsEach('barbell', 'Bent-Arm Barbell Pullover')).toBe(false);
  });

  it('one-legged dumbbell moves still hold both dumbbells, so they are "each" (MJ, 2026-12-19)', () => {
    for (const n of ['Single-Leg Romanian Deadlift', 'Single Leg Dumbbell RDL', 'One-Leg Dumbbell Calf Raise', 'One-Legged Dumbbell Squat', 'Split Squat with Dumbbells', 'Bulgarian Split Squat'])
      expect(weightIsEach('dumbbell', n)).toBe(true);
    // One-arm and single-implement moves are unchanged.
    for (const n of ['Single Arm Dumbbell Row', 'Single Dumbbell Raise']) expect(weightIsEach('dumbbell', n)).toBe(false);
  });

  it('withWeightBasis keeps a goblet squat un-doubled (B5)', () => {
    const { doc } = oneExercise(1, { equipment: 'kettlebells', weightPerSide: true });
    const goblet = { ...doc, blocks: doc.blocks.map((b) => ({ ...b, exercises: b.exercises.map((e) => ({ ...e, exerciseName: 'Goblet Squat' })) })) };
    expect(withWeightBasis(goblet).blocks[0]!.exercises[0]!.weightPerSide).toBe(false);
  });

  it('a picked exercise takes Weight per side from its equipment, overriding the remembered choice', () => {
    const db = oneExercise(1, { equipment: 'dumbbell', weightPerSide: false });
    expect(db.doc.blocks[0]!.exercises[0]).toMatchObject({ weightPerSide: true, equipment: 'dumbbell' });
    const bar = oneExercise(1, { equipment: 'barbell', weightPerSide: true });
    expect(bar.doc.blocks[0]!.exercises[0]!.weightPerSide).toBe(false);
    const swapped = replaceExercise(bar.doc, bar.blockId, bar.exId, pick(4, { equipment: 'Kettlebells' }));
    expect(swapped.blocks[0]!.exercises[0]!.weightPerSide).toBe(true);
  });

  it('withWeightBasis sets it for every exercise whose equipment is known, and leaves unknown ones', () => {
    const { doc } = oneExercise(1, { equipment: 'barbell' });
    const ex = doc.blocks[0]!.exercises[0]!;
    const old = { ...doc, blocks: [{ ...doc.blocks[0]!, exercises: [{ ...ex, weightPerSide: true }] }] };
    expect(withWeightBasis(old).blocks[0]!.exercises[0]!.weightPerSide).toBe(false);
    expect(withWeightBasis(doc)).toBe(doc);
    // A reader that didn't load the equipment (no key): Weight per side stays.
    const noKey = JSON.parse(JSON.stringify(old)) as WorkoutDoc;
    delete noKey.blocks[0]!.exercises[0]!.equipment;
    expect(withWeightBasis(noKey).blocks[0]!.exercises[0]!.weightPerSide).toBe(true);
  });
});

describe('"each" wording for dumbbells (WB4)', () => {
  it('labels and weights read "each" when asked, "/ side" otherwise, plain when not per side', async () => {
    const { weightUnitLabel, formatSideWeight } = await import('../../src/units/units');
    const { formatSetTarget } = await import('../../src/workouts/targets');
    const { exerciseCollapsedLine } = await import('../../src/workouts/collapsed');
    expect(weightUnitLabel('lb', true, true)).toBe('lb each');
    expect(weightUnitLabel('lb', true)).toBe('lb / side');
    expect(weightUnitLabel('lb', false, true)).toBe('lb');
    expect(formatSideWeight(3.62873896, 'lb', true, true)).toBe('8 lb each');
    expect(formatSideWeight(3.62873896, 'lb', true)).toBe('8 lb / side');
    const set = { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: 3.62873896, targetDurationS: null, targetDistanceM: null, toFailure: false };
    expect(formatSetTarget(set, 'weight_reps', 'lb', { weightPerSide: true, weightEach: true })).toBe('12 reps · 8 lb each');
    const db = oneExercise(3, { equipment: 'dumbbell' });
    const s1 = setsOf(db.doc)[0]!.id;
    const d = editSet(db.doc, db.blockId, db.exId, s1, { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: 3.62873896 });
    expect(exerciseCollapsedLine(d.blocks[0]!.exercises[0]!, 'lb')).toMatch(/^3 × 12 @ 8 lb each/);
    const bar = oneExercise(1, { equipment: 'barbell' });
    const b = editSet(bar.doc, bar.blockId, bar.exId, setsOf(bar.doc)[0]!.id, { targetRepsMin: 5, targetRepsMax: 5, targetWeightKg: 61.235 });
    expect(exerciseCollapsedLine(b.blocks[0]!.exercises[0]!, 'lb')).toMatch(/^1 × 5 @ 135 lb(?! each| \/ side)/);
  });
});

describe('the app-wide per-side wording (build 13) still works with the coach site\'s explicit "each"', () => {
  it('defaults to the app setting; an explicit flag wins', async () => {
    const u = await import('../../src/units/units');
    const { formatSetTarget } = await import('../../src/workouts/targets');
    const set = { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: 3.62873896, targetDurationS: null, targetDistanceM: null, toFailure: false };
    try {
      u.setPerSideWording('each');
      expect(u.weightUnitLabel('lb', true)).toBe('lb each');
      expect(u.formatSideWeight(3.62873896, 'lb', true)).toBe('8 lb each');
      expect(formatSetTarget(set, 'weight_reps', 'lb', { weightPerSide: true })).toBe('12 reps · 8 lb each');
      expect(u.weightUnitLabel('lb', true, false)).toBe('lb / side');
    } finally {
      u.setPerSideWording('side');
    }
    expect(u.weightUnitLabel('lb', true)).toBe('lb / side');
  });
});

describe('client wording (WB3)', () => {
  it('an open exercise reads "your pick"; reps with no weight "weight your pick"', async () => {
    const { openPick } = await import('../../src/logs/format');
    const t = (repsMin: number | null, weightKg: number | null) => ({ repsMin, repsMax: repsMin, weightKg, durationS: null, distanceM: null, toFailure: false });
    expect(openPick([t(null, null), t(null, null)], 'weight_reps')).toBe('all');
    expect(openPick([t(12, null), t(12, null)], 'weight_reps')).toBe('weight');
    expect(openPick([t(12, 20)], 'weight_reps')).toBeNull();
    expect(openPick([t(12, null)], 'reps')).toBeNull();
  });
});
