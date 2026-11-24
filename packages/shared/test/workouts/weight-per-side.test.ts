// Weight per side (approved mockup LG3): the weight is the plates on each side, shown as "60 lb / side" everywhere,
// never converted to a total, and carried from the plan into the log like Each side.
import { afterEach, describe, expect, it } from 'vitest';
import { coachLine, formatLastResult, formatResult, planSummary } from '../../src/logs/format';
import { liveSetLine } from '../../src/logs/live';
import { swapLogExercise } from '../../src/logs/ops';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { startLogFromWorkout } from '../../src/logs/start';
import { chooseSubstitute } from '../../src/logs/substitutes';
import { formatSideWeight, setPerSideWording, weightUnitLabel } from '../../src/units/units';
import { exerciseCollapsedLine } from '../../src/workouts/collapsed';
import {
  addStraightBlock,
  addSubstitute,
  emptyWorkout,
  replaceExercise,
  updateExerciseOptions,
  updateSet,
} from '../../src/workouts/doc-ops';
import type { ExercisePick } from '../../src/workouts/doc-ops';
import { applyExercisePrefs, exerciseBadges, setColumns, showsWeightPerSide } from '../../src/workouts/measurements';
import { WorkoutDoc, parseWorkoutDocLenient } from '../../src/workouts/schema';
import { formatSetsSummary } from '../../src/workouts/targets';
import { uuid } from '../logs/fixture';

const LB = 0.45359237;
const T0 = '2026-11-21T10:00:00.000Z';
const PRESS: ExercisePick = { id: uuid(), name: 'Leg Press', trackingType: 'weight_reps' };
const HACK: ExercisePick = { id: uuid(), name: 'Hack Squat', trackingType: 'weight_reps' };
const PLANK: ExercisePick = { id: uuid(), name: 'Plank', trackingType: 'time' };

/** Leg Press, 3 × 12 @ 60 lb / side, with Hack Squat as a substitute. */
function legPress(perSide = true): WorkoutDoc {
  let d = emptyWorkout(uuid, 'Lower');
  d = addStraightBlock(d, PRESS, uuid, 3);
  const b = d.blocks[0]!;
  const ex = b.exercises[0]!;
  for (const s of ex.sets) d = updateSet(d, b.id, ex.id, s.id, { targetRepsMin: 12, targetRepsMax: 12, targetWeightKg: 60 * LB });
  d = updateExerciseOptions(d, b.id, ex.id, { weightPerSide: perSide });
  d = addSubstitute(d, b.id, ex.id, HACK, uuid);
  return WorkoutDoc.parse(d);
}

describe('the "/ side" wording', () => {
  it('labels the unit and formats a weight, per side or not', () => {
    expect(weightUnitLabel('lb', true)).toBe('lb / side');
    expect(weightUnitLabel('kg', true)).toBe('kg / side');
    expect(weightUnitLabel('lb', false)).toBe('lb');
    expect(weightUnitLabel('lb')).toBe('lb');
    expect(formatSideWeight(60 * LB, 'lb', true)).toBe('60 lb / side');
    expect(formatSideWeight(20, 'kg', true)).toBe('20 kg / side');
    expect(formatSideWeight(20, 'kg', false)).toBe('20 kg');
  });

  it('names the set table column "LB / SIDE", whatever Each side says', () => {
    expect(setColumns('weight_reps', 'lb', { weightPerSide: true }).map((c) => c.heading)).toEqual(['LB / SIDE', 'REPS']);
    expect(setColumns('weight_reps', 'kg', { weightPerSide: true, eachSide: true }).map((c) => c.heading)).toEqual([
      'KG / SIDE',
      'REPS EACH',
    ]);
    expect(setColumns('weight_reps', 'lb').map((c) => c.heading)).toEqual(['LB', 'REPS']);
  });

  it('has no Weight per side badge (build 13: the weights say "each" themselves)', () => {
    expect(exerciseBadges({ trackingType: 'weight_reps', weightPerSide: true })).toEqual({ badges: [], help: null });
    // With Each side too, Each side doesn't say the weight is per hand (it reads "lb each").
    expect(exerciseBadges({ trackingType: 'weight_reps', eachSide: true, weightPerSide: true }).help).toBe('Each side: the reps are per side.');
    expect(exerciseBadges({ trackingType: 'time', weightPerSide: true })).toEqual({ badges: [], help: null });
    expect(showsWeightPerSide({ trackingType: 'reps', weightPerSide: true })).toBe(false);
    expect(showsWeightPerSide({ trackingType: 'weight_time', weightPerSide: true })).toBe(true);
  });
});

describe('per-dumbbell wording (build 13, client app)', () => {
  afterEach(() => setPerSideWording('side'));

  it('says "lb each" / "LB EACH" once an app picks it; the default stays "/ side" for the coach site', () => {
    expect(formatSideWeight(35 * LB, 'lb', true)).toBe('35 lb / side');
    setPerSideWording('each');
    expect(formatSideWeight(35 * LB, 'lb', true)).toBe('35 lb each');
    expect(weightUnitLabel('lb', true)).toBe('lb each');
    expect(setColumns('weight_reps', 'lb', { weightPerSide: true }).map((c) => c.heading)).toEqual(['LB EACH', 'REPS']);
    expect(formatSideWeight(35 * LB, 'lb', false)).toBe('35 lb');
  });
});

describe('the builder', () => {
  it('summarises a Weight per side exercise as "3 × 12 @ 60 lb / side"', () => {
    const ex = legPress().blocks[0]!.exercises[0]!;
    expect(exerciseCollapsedLine(ex, 'lb')).toBe('3 × 12 @ 60 lb / side · rest 1:30 · 1 substitute');
    expect(exerciseCollapsedLine({ ...ex, weightPerSide: false }, 'lb')).toBe('3 × 12 @ 60 lb · rest 1:30 · 1 substitute');
    expect(exerciseCollapsedLine({ ...ex, sets: ex.sets.map((s, i) => ({ ...s, targetWeightKg: (45 + i * 15) * LB })) }, 'lb', { rest: false })).toBe(
      '3 × 12 @ 45–75 lb / side · 1 substitute',
    );
  });

  it('a parsed workout always says true or false; docs from before it read as off', () => {
    const d = legPress();
    expect(d.blocks[0]!.exercises[0]!.weightPerSide).toBe(true);
    const raw = JSON.parse(JSON.stringify(d)) as { blocks: Array<{ exercises: Array<Record<string, unknown>> }> };
    delete raw.blocks[0]!.exercises[0]!.weightPerSide;
    expect(WorkoutDoc.parse(raw).blocks[0]!.exercises[0]!.weightPerSide).toBe(false);
    // A value this build can't read (a newer server's) reads as off rather than failing the doc.
    raw.blocks[0]!.exercises[0]!.weightPerSide = 'yes';
    expect(parseWorkoutDocLenient(raw).data!.blocks[0]!.exercises[0]!.weightPerSide).toBe(false);
  });

  it('a replaced exercise takes its own last choice; prefs remember it', () => {
    const d = legPress();
    const b = d.blocks[0]!;
    const swapped = replaceExercise(d, b.id, b.exercises[0]!.id, HACK);
    expect(swapped.blocks[0]!.exercises[0]!.weightPerSide).toBe(false);
    expect(applyExercisePrefs(PRESS, { trackingType: null, eachSide: false, weightPerSide: true }).weightPerSide).toBe(true);
  });
});

describe('the log', () => {
  const log = () => startLogFromWorkout(legPress(), uuid, T0);
  const press = (l: WorkoutLogDoc) => l.blocks[0]!.exercises[0]!;

  it('snapshots Weight per side from the plan, on the exercise and its planned option only', () => {
    const l = log();
    expect(WorkoutLogDoc.safeParse(l).success).toBe(true);
    expect(press(l).weightPerSide).toBe(true);
    expect(press(l).substituteOptions.map((o) => o.weightPerSide)).toEqual([true, false]);
    expect(press(startLogFromWorkout(legPress(false), uuid, T0)).weightPerSide).toBe(false);
  });

  it('follows the option chosen, and a free swap clears it', () => {
    const l = log();
    const hack = chooseSubstitute(l, press(l).id, press(l).substituteOptions[1]!.substituteId, uuid, T0);
    expect(press(hack).weightPerSide).toBe(false);
    const back = chooseSubstitute(hack, press(hack).id, null, uuid, T0);
    expect(press(back).weightPerSide).toBe(true);
    expect(press(swapLogExercise(l, press(l).id, PLANK, T0)).weightPerSide).toBe(false);
  });

  it('words plans and results per side, with no conversion and no total', () => {
    const ex = press(log());
    expect(planSummary(ex, 'lb')).toBe('3 × 12 reps · 60 lb / side');
    expect(coachLine(ex, 0, 'lb')).toBe('Coach: 3 × 12 reps · 60 lb / side');
    const v = { reps: 12, weightKg: 60 * LB, durationS: null, distanceM: null };
    expect(formatResult(v, 'weight_reps', 'lb', { weightPerSide: true })).toBe('60 lb / side × 12');
    expect(formatResult(v, 'weight_reps', 'lb')).toBe('60 lb × 12');
    const last = [{ setType: 'normal' as const, actualReps: 12, actualWeightKg: 60 * LB, actualDurationS: null, actualDistanceM: null }];
    expect(formatLastResult(last, 'weight_reps', 'lb', { weightPerSide: true })).toBe('Last time: 60 lb / side × 12');
    expect(formatSetsSummary(legPress().blocks[0]!.exercises[0]!.sets, 'weight_reps', 'lb', { weightPerSide: true }).text).toBe(
      '60 lb / side × 12, 60 lb / side × 12, 60 lb / side × 12',
    );
  });

  it('the live view says "/ side" for done and planned sets', () => {
    const ex = press(log());
    const done = { ...ex, sets: ex.sets.map((s, i) => (i === 0 ? { ...s, actualReps: 12, actualWeightKg: 45 * LB, completedAt: T0 } : s)) };
    expect(liveSetLine(done, 'lb')).toEqual({ done: ['45 lb / side × 12'], planned: ['60 lb / side × 12', '60 lb / side × 12'] });
  });
});
