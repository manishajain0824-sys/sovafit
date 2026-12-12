// Library fields from the 2 Dec 2026 audit: machine level, weight and distance, per side / per leg, default rows and
// added weight on bodyweight moves.
import { describe, expect, it } from 'vitest';
import { libraryKind } from '../../src/exercises/tracking';
import { formatLevel, levelInput, parseLevel, startingRows } from '../../src/workouts/cardio';
import { loadStyleOf } from '../../src/awards/load-style';
import { addStraightBlock, emptyWorkout, type ExercisePick } from '../../src/workouts/doc-ops';
import { canPickMeasurements, effectiveTrackingType, measurementsLabel, setColumns } from '../../src/workouts/measurements';
import { WorkoutDoc, type WorkoutSetDoc } from '../../src/workouts/schema';
import { countsWeightTimesReps, fitSetTargets, formatSetTarget, targetFieldsFor } from '../../src/workouts/targets';
import { exerciseSummaryLine } from '../../src/workouts/summary';
import { completeSetWith } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import { formatLastResult, planSummary } from '../../src/logs/format';
import { resolveSetValues } from '../../src/logs/prefill';
import { stepSetValue } from '../../src/logs/steppers';

const T0 = '2026-12-02T10:00:00.000Z';
let counter = 100;
const makeId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

const set = (patch: Partial<WorkoutSetDoc> = {}): WorkoutSetDoc => ({
  id: makeId(),
  setType: 'normal',
  targetRepsMin: null,
  targetRepsMax: null,
  targetWeightKg: null,
  targetDurationS: null,
  targetDistanceM: null,
  toFailure: false,
  restSeconds: 0,
  note: null,
  ...patch,
});

describe('machine level (bikes, rowers, ellipticals, stair machines)', () => {
  it('tracks time, distance and level, with a LEVEL column', () => {
    expect(targetFieldsFor('cardio_level')).toEqual(['duration', 'distance', 'level']);
    expect(setColumns('cardio_level', 'kg').map((c) => c.heading)).toEqual(['TIME', 'DIST (KM)', 'LEVEL']);
    expect(measurementsLabel('cardio_level')).toBe('Time · Distance · Level');
  });

  it('reads typed levels as whole numbers from 0 to 100', () => {
    expect(parseLevel('')).toBeNull();
    expect(parseLevel('8')).toBe(8);
    expect(parseLevel('100')).toBe(100);
    expect(parseLevel('101')).toBeNaN();
    expect(parseLevel('7.5')).toBeNaN();
    expect(formatLevel(8)).toBe('Level 8');
    expect(levelInput(null)).toBe('');
    expect(levelInput(12)).toBe('12');
    expect(stepSetValue('level', null, 1, 'kg')).toBe(1);
    expect(stepSetValue('level', 100, 1, 'kg')).toBe(100);
    expect(stepSetValue('level', 0, -1, 'kg')).toBe(0);
  });

  it('plans, snapshots and logs the level', () => {
    const bike: ExercisePick = { id: '10000000-0000-4000-8000-000000000009', name: 'Bicycling, Stationary', trackingType: 'cardio_level' };
    const doc = addStraightBlock(emptyWorkout(makeId, 'Bike'), bike, makeId);
    const ex = doc.blocks[0]!.exercises[0]!;
    expect(ex.sets).toHaveLength(1);
    const planned = { ...ex, sets: [{ ...ex.sets[0]!, targetDurationS: 1200, targetLevel: 8 }] };
    const parsed = WorkoutDoc.parse({ ...doc, blocks: [{ ...doc.blocks[0]!, exercises: [planned] }] });
    expect(exerciseSummaryLine(planned, 'kg')).toBe('20:00 · Level 8');
    expect(fitSetTargets('cardio_incline', planned.sets[0]!).targetLevel).toBeNull();
    // Level on a type without it is refused.
    expect(
      WorkoutDoc.safeParse({ ...doc, blocks: [{ ...doc.blocks[0]!, exercises: [{ ...planned, trackingType: 'cardio_incline' }] }] }).success,
    ).toBe(false);

    const log = startLogFromWorkout(parsed, makeId, T0);
    const lex = log.blocks[0]!.exercises[0]!;
    expect(lex.sets[0]!.target.level).toBe(8);
    expect(planSummary(lex, 'kg')).toBe('20:00 · Level 8');
    const values = resolveSetValues(lex, lex.sets[0]!.id, []);
    expect(values.level).toBe(8);
    const done = completeSetWith(log, lex.sets[0]!.id, { ...values, distanceM: 8000, level: 9 }, T0);
    const s = done.blocks[0]!.exercises[0]!.sets[0]!;
    expect(s.actualLevel).toBe(9);
    expect(formatLastResult([s], 'cardio_level', 'kg')).toBe('Last time: 20:00 · 8 km · Level 9');
  });
});

describe('weight and distance (sleds, carries)', () => {
  it('tracks weight and distance and reads "40 kg × 40 m"', () => {
    expect(targetFieldsFor('weight_distance')).toEqual(['weight', 'distance']);
    // Its measurements can be changed per workout (head coach, 8 Dec 2026: Time instead of Distance).
    expect(canPickMeasurements('weight_distance')).toBe(true);
    expect(effectiveTrackingType('weight_time', 'weight_distance')).toBe('weight_time');
    expect(effectiveTrackingType(null, 'weight_distance')).toBe('weight_distance');
    expect(libraryKind('distance', 'weight_distance')).toBe('weight_distance');
    expect(measurementsLabel('weight_distance')).toBe('Weight · Distance');
    expect(setColumns('weight_distance', 'kg').map((c) => c.heading)).toEqual(['KG', 'KM']);
    expect(formatSetTarget(set({ targetWeightKg: 40, targetDistanceM: 40 }), 'weight_distance', 'kg')).toBe('40 kg × 40 m');
    expect(formatSetTarget(set({ targetDistanceM: 40 }), 'weight_distance', 'kg')).toBe('40 m');
    expect(
      formatLastResult(
        [{ setType: 'normal', actualReps: null, actualWeightKg: 40, actualDurationS: null, actualDistanceM: 25 }],
        'weight_distance',
        'kg',
      ),
    ).toBe('Last time: 40 kg × 25 m');
  });

  it('never counts for lifting volume (weight × reps only)', () => {
    expect(countsWeightTimesReps('weight_distance')).toBe(false);
  });
});

describe('per side and per leg (library per_side)', () => {
  it('reads REPS / LEG and "per leg" for lunges, / SIDE for other one-sided moves', () => {
    expect(setColumns('weight_reps', 'lb', { perSide: 'leg' }).map((c) => c.heading)).toEqual(['LB', 'REPS / LEG']);
    expect(setColumns('reps', 'lb', { perSide: 'side', eachSide: true }).map((c) => c.heading)).toEqual(['REPS / SIDE']);
    expect(setColumns('time', 'lb', { perSide: 'side' }).map((c) => c.heading)).toEqual(['TIME / SIDE']);
    expect(setColumns('reps', 'lb', { eachSide: true }).map((c) => c.heading)).toEqual(['REPS EACH']);
    expect(formatSetTarget(set({ targetRepsMin: 10, targetRepsMax: 10, targetWeightKg: 20 }), 'weight_reps', 'kg', { perSide: 'leg' })).toBe(
      '10 reps per leg · 20 kg',
    );
    expect(formatSetTarget(set({ targetDurationS: 30 }), 'time', 'kg', { perSide: 'side' })).toBe('30 s per side');
  });

  it('carries from the picker into the workout', () => {
    const lunge: ExercisePick = { id: '10000000-0000-4000-8000-000000000010', name: 'Dumbbell Lunges', trackingType: 'weight_reps', perSide: 'leg' };
    expect(addStraightBlock(emptyWorkout(makeId), lunge, makeId).blocks[0]!.exercises[0]!.perSide).toBe('leg');
  });
});

describe('library default rows', () => {
  it('starts with the library number, never more than asked', () => {
    expect(startingRows('time', 3, 1)).toBe(1);
    expect(startingRows('weight_reps', 3, 3)).toBe(3);
    expect(startingRows('weight_reps', 1, 3)).toBe(1);
    expect(startingRows('cardio', 3, null)).toBe(1);
    expect(startingRows('reps', 3, 0)).toBe(3);
    const plank: ExercisePick = { id: '10000000-0000-4000-8000-000000000011', name: 'Plank', trackingType: 'time', defaultRows: 1 };
    expect(addStraightBlock(emptyWorkout(makeId), plank, makeId).blocks[0]!.exercises[0]!.sets).toHaveLength(1);
  });
});

describe('added weight on bodyweight moves', () => {
  it('reads the owner-listed moves as bodyweight plus optional weight', () => {
    for (const name of ['Glute Bridge', 'Single Leg Glute Bridge', 'Sit-Up', 'Russian Twist', 'Decline Crunch', 'Glute Ham Raise']) {
      expect(loadStyleOf(name)).toBe('added');
    }
    expect(loadStyleOf('Barbell Glute Bridge')).toBe('weight');
    expect(loadStyleOf('Machine Assisted Pull Up')).toBe('assisted');
  });
});
