import { describe, expect, it } from 'vitest';
import { CARDIO_TRACKING_TYPES, isCardio, libraryKind, toTrackingType } from '../../src/exercises/tracking';
import { MAX_INCLINE_PCT, cardioSpeed, formatIncline, inclineInput, parseIncline, rowWords, startingRows } from '../../src/workouts/cardio';
import { addStraightBlock, emptyWorkout, type ExercisePick } from '../../src/workouts/doc-ops';
import { effectiveTrackingType, measurementsLabel, setColumns, canPickMeasurements } from '../../src/workouts/measurements';
import { WorkoutDoc, type WorkoutSetDoc } from '../../src/workouts/schema';
import { fitSetTargets, formatSetTarget, targetFieldsFor } from '../../src/workouts/targets';
import { exerciseSummaryLine } from '../../src/workouts/summary';
import { workoutRowToDoc, type WorkoutTreeRow } from '../../src/workouts/tree';
import { setHasAnyValue } from '../../src/workouts/set-values';
import { missingValuesText } from '../../src/workouts/autofill';
import { addLogExercise, addLogSet, completeSetWith, stepActual, swapLogExercise } from '../../src/logs/ops';
import { startLogFromWorkout } from '../../src/logs/start';
import { WorkoutLogDoc } from '../../src/logs/schema';
import { formatLastResult, formatLogSetTarget, planSummary, stepName } from '../../src/logs/format';
import { resolveSetValues, valuesToPatch } from '../../src/logs/prefill';
import { stepSetValue } from '../../src/logs/steppers';
import { logRowToDoc, type LogTreeRow } from '../../src/logs/tree';

const T0 = '2026-12-02T10:00:00.000Z';
let counter = 0;
const makeId = () => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`;

const treadmill: ExercisePick = { id: '10000000-0000-4000-8000-000000000001', name: 'Walking, Treadmill', trackingType: 'cardio_incline' };
const rower: ExercisePick = { id: '10000000-0000-4000-8000-000000000002', name: 'Rowing, Stationary', trackingType: 'cardio' };
const squat: ExercisePick = { id: '10000000-0000-4000-8000-000000000003', name: 'Squat', trackingType: 'weight_reps' };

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

describe('cardio tracking types', () => {
  it('track time and distance, plus incline on the machines that have one', () => {
    expect(CARDIO_TRACKING_TYPES).toEqual(['cardio', 'cardio_incline', 'cardio_level']);
    expect(targetFieldsFor('cardio')).toEqual(['duration', 'distance']);
    expect(targetFieldsFor('cardio_incline')).toEqual(['duration', 'distance', 'incline']);
    expect(isCardio('cardio')).toBe(true);
    expect(isCardio('distance')).toBe(false);
    expect(toTrackingType('cardio_incline')).toBe('cardio_incline');
  });

  it('reads a library row as its cardio type when it has one, else its tracking type', () => {
    expect(libraryKind('distance', 'cardio_incline')).toBe('cardio_incline');
    expect(libraryKind('time', 'cardio')).toBe('cardio');
    expect(libraryKind('distance', null)).toBe('distance');
    expect(libraryKind('distance', undefined)).toBe('distance');
    // A cardio value from a newer server this build doesn't know: the plain tracking type, as before.
    expect(libraryKind('distance', 'cardio_watts')).toBe('distance');
  });

  it("can't be changed by a coach's measurements, and ignores a stored pick", () => {
    expect(canPickMeasurements('cardio')).toBe(false);
    expect(effectiveTrackingType('weight_time', 'cardio')).toBe('cardio');
    expect(effectiveTrackingType(null, 'cardio_incline')).toBe('cardio_incline');
    expect(measurementsLabel('cardio')).toBe('Time · Distance');
    expect(measurementsLabel('cardio_incline')).toBe('Time · Distance · Incline');
  });

  it('shows TIME | DIST (unit) | INCLINE % columns in the user distance unit', () => {
    expect(setColumns('cardio_incline', 'kg').map((c) => c.heading)).toEqual(['TIME', 'DIST (KM)', 'INCLINE %']);
    expect(setColumns('cardio_incline', 'lb').map((c) => c.heading)).toEqual(['TIME', 'DIST (MI)', 'INCLINE %']);
    expect(setColumns('cardio', 'lb').map((c) => c.field)).toEqual(['duration', 'distance']);
    // Plain distance exercises keep their one-word heading.
    expect(setColumns('distance', 'lb').map((c) => c.heading)).toEqual(['MI']);
  });

  it('words the rows as a session and intervals', () => {
    expect(rowWords('cardio')).toEqual({ heading: 'Session', add: '+ Add interval', one: 'interval', many: 'intervals' });
    expect(rowWords('weight_reps').heading).toBe('Sets');
  });
});

describe('incline', () => {
  it('reads typed text as 0 to 40 with one decimal', () => {
    expect(parseIncline('')).toBeNull();
    expect(parseIncline('  ')).toBeNull();
    expect(parseIncline('5')).toBe(5);
    expect(parseIncline('2.5')).toBe(2.5);
    expect(parseIncline('2,5')).toBe(2.5);
    expect(parseIncline('12.34')).toBe(12.3);
    expect(parseIncline('0')).toBe(0);
    expect(parseIncline('.5')).toBe(0.5);
    expect(parseIncline('6%')).toBe(6);
    expect(parseIncline(String(MAX_INCLINE_PCT))).toBe(40);
    expect(parseIncline('40.1')).toBeNaN();
    expect(parseIncline('-1')).toBeNaN();
    expect(parseIncline('abc')).toBeNaN();
  });

  it('formats and fills an input', () => {
    expect(formatIncline(5)).toBe('5%');
    expect(formatIncline(2.25)).toBe('2.3%');
    expect(inclineInput(null)).toBe('');
    expect(inclineInput(undefined)).toBe('');
    expect(inclineInput(7.5)).toBe('7.5');
  });

  it('steps by half a percent, never below 0 or above 40', () => {
    expect(stepSetValue('incline', null, 1, 'kg')).toBe(0.5);
    expect(stepSetValue('incline', null, -1, 'kg')).toBeNull();
    expect(stepSetValue('incline', 0.3, -1, 'kg')).toBe(0);
    expect(stepSetValue('incline', 40, 1, 'kg')).toBe(40);
  });

  it('is a target only cardio with incline keeps', () => {
    const s = set({ targetDurationS: 1800, targetDistanceM: 3000, targetInclinePct: 5 });
    expect(fitSetTargets('cardio_incline', s).targetInclinePct).toBe(5);
    expect(fitSetTargets('cardio', s).targetInclinePct).toBeNull();
    expect(fitSetTargets('distance', s)).toMatchObject({ targetDurationS: null, targetDistanceM: 3000, targetInclinePct: null });
    // A set with no incline key (a doc from before cardio) keeps having none.
    expect('targetInclinePct' in fitSetTargets('cardio', set({ targetDistanceM: 10 }))).toBe(false);
    expect(setHasAnyValue(set({ targetInclinePct: 3 }), 'cardio_incline')).toBe(true);
    expect(setHasAnyValue(set({ targetInclinePct: 3 }), 'cardio')).toBe(false);
    expect(missingValuesText('cardio_incline')).toBe('time or distance');
  });
});

describe('speed and pace', () => {
  it('needs both time and distance', () => {
    expect(cardioSpeed(null, 3000, 'kg')).toBeNull();
    expect(cardioSpeed(1800, null, 'kg')).toBeNull();
    expect(cardioSpeed(0, 3000, 'kg')).toBeNull();
    expect(cardioSpeed(1800, 0, 'kg')).toBeNull();
  });

  it('works out km/h and min/km for kilogram users', () => {
    // 3 km in 30:00: 6 km/h, 10:00 per km.
    expect(cardioSpeed(1800, 3000, 'kg')).toEqual({
      speed: '6 km/h',
      pace: '10:00 /km',
      text: '6 km/h · 10:00 /km',
      spoken: '6 kilometres per hour, 10 minutes per kilometre',
    });
    expect(cardioSpeed(1500, 4000, 'kg')!.text).toBe('9.6 km/h · 6:15 /km');
  });

  it('works out mph and min/mi for pound users', () => {
    // 1 mile in 15:00: 4 mph.
    expect(cardioSpeed(900, 1609.344, 'lb')!.text).toBe('4 mph · 15:00 /mi');
    expect(cardioSpeed(1800, 5000, 'lb')!.text).toBe('6.2 mph · 9:39 /mi');
  });

  it('follows the distance preference, not the weight unit (#157)', () => {
    expect(cardioSpeed(1800, 3000, { weight: 'lb', distance: 'km' })!.text).toBe('6 km/h · 10:00 /km');
    expect(cardioSpeed(900, 1609.344, { weight: 'kg', distance: 'mi' })!.text).toBe('4 mph · 15:00 /mi');
    expect(setColumns('cardio_incline', { weight: 'lb', distance: 'km' }).map((c) => c.heading)).toEqual(['TIME', 'DIST (KM)', 'INCLINE %']);
  });

  it('shows hours in a very slow pace', () => {
    expect(cardioSpeed(7200, 1000, 'kg')!.pace).toBe('2:00:00 /km');
  });
});

describe('starting rows', () => {
  it('gives cardio one row and everything else what was asked', () => {
    expect(startingRows('cardio', 3)).toBe(1);
    expect(startingRows('cardio_incline', 1)).toBe(1);
    expect(startingRows('weight_reps', 3)).toBe(3);
  });

  it('adds a cardio exercise to a workout with one row', () => {
    const doc = addStraightBlock(addStraightBlock(emptyWorkout(makeId, 'Mixed'), treadmill, makeId), squat, makeId);
    expect(doc.blocks[0]!.exercises[0]!.sets).toHaveLength(1);
    expect(doc.blocks[1]!.exercises[0]!.sets).toHaveLength(3);
  });

  it('adds a cardio exercise to a log with one row, and "+ Add interval" copies its target', () => {
    const empty = WorkoutLogDoc.parse({
      id: makeId(),
      workoutId: null,
      name: 'Today',
      status: 'in_progress',
      startedAt: T0,
      finishedAt: null,
      lastActivityAt: T0,
      autoFinished: false,
      revision: 0,
      notes: null,
      blocks: [],
    });
    const log = addLogExercise(empty, rower, makeId, T0);
    const ex = log.blocks[0]!.exercises[0]!;
    expect(ex.sets).toHaveLength(1);
    const two = addLogSet(log, ex.id, makeId, T0);
    expect(two.blocks[0]!.exercises[0]!.sets).toHaveLength(2);
    expect(addLogExercise(empty, squat, makeId, T0).blocks[0]!.exercises[0]!.sets).toHaveLength(3);
  });
});

describe('a cardio workout, planned and logged', () => {
  const plan = (): WorkoutDoc => {
    const doc = addStraightBlock(emptyWorkout(makeId, 'Cardio'), treadmill, makeId);
    const ex = doc.blocks[0]!.exercises[0]!;
    return WorkoutDoc.parse({
      ...doc,
      blocks: [{ ...doc.blocks[0]!, exercises: [{ ...ex, sets: [{ ...ex.sets[0]!, targetDurationS: 1800, targetDistanceM: 3000, targetInclinePct: 5 }] }] }],
    });
  };

  it('validates incline: only on cardio with incline, and 40 at most', () => {
    expect(plan().blocks[0]!.exercises[0]!.sets[0]!.targetInclinePct).toBe(5);
    const doc = plan();
    const bad = (trackingType: string, incline: number) =>
      WorkoutDoc.safeParse({
        ...doc,
        blocks: [
          {
            ...doc.blocks[0]!,
            exercises: [{ ...doc.blocks[0]!.exercises[0]!, trackingType, sets: [{ ...doc.blocks[0]!.exercises[0]!.sets[0]!, targetInclinePct: incline }] }],
          },
        ],
      }).success;
    expect(bad('cardio_incline', 40)).toBe(true);
    expect(bad('cardio_incline', 41)).toBe(false);
    expect(bad('cardio', 5)).toBe(false);
  });

  it('words the plan as a session, never sets', () => {
    const doc = plan();
    const ex = doc.blocks[0]!.exercises[0]!;
    expect(formatSetTarget(ex.sets[0]!, 'cardio_incline', 'kg')).toBe('30:00 · 3 km · 5% incline');
    expect(exerciseSummaryLine(ex, 'kg')).toBe('30:00 · 3 km · 5% incline');
    expect(exerciseSummaryLine({ ...ex, sets: [ex.sets[0]!, { ...ex.sets[0]!, id: makeId() }] }, 'lb')).toBe(
      '2 intervals · 30:00 · 1.86 mi · 5% incline',
    );
    expect(exerciseSummaryLine({ ...ex, sets: [set()] }, 'kg')).toBe('Your pick');
  });

  it('snapshots the incline into the log and logs time, distance and incline', () => {
    const log = startLogFromWorkout(plan(), makeId, T0);
    const ex = log.blocks[0]!.exercises[0]!;
    expect(ex.sets[0]!.target).toMatchObject({ durationS: 1800, distanceM: 3000, inclinePct: 5 });
    expect(planSummary(ex, 'kg')).toBe('30:00 · 3 km · 5% incline');
    expect(formatLogSetTarget(ex.sets[0]!.target, 'cardio_incline', 'kg')).toBe('30:00 · 3 km · 5% incline');
    expect(stepName(ex, 0)).toBe('Session');

    const values = resolveSetValues(ex, ex.sets[0]!.id, []);
    expect(values).toEqual({ reps: null, weightKg: null, durationS: 1800, distanceM: 3000, inclinePct: 5 });
    expect(valuesToPatch(values)).toMatchObject({ actualInclinePct: 5 });

    const done = completeSetWith(log, ex.sets[0]!.id, { ...values, distanceM: 3200, inclinePct: 6 }, T0);
    const s = done.blocks[0]!.exercises[0]!.sets[0]!;
    expect(s).toMatchObject({ actualDurationS: 1800, actualDistanceM: 3200, actualInclinePct: 6 });
    expect(WorkoutLogDoc.safeParse(done).success).toBe(true);
    expect(formatLastResult([{ ...s }], 'cardio_incline', 'kg')).toBe('Last time: 30:00 · 3.2 km · 6% incline');
    expect(formatLastResult([{ ...s }], 'cardio', 'kg')).toBe('Last time: 30:00 · 3.2 km');

    const stepped = stepActual(done, ex.sets[0]!.id, 'incline', 1, 'kg', null);
    expect(stepped.blocks[0]!.exercises[0]!.sets[0]!.actualInclinePct).toBe(6.5);
  });

  it('names intervals once there is more than one row', () => {
    const log = startLogFromWorkout(plan(), makeId, T0);
    const ex = log.blocks[0]!.exercises[0]!;
    const two = addLogSet(log, ex.id, makeId, T0).blocks[0]!.exercises[0]!;
    expect(stepName(two, 1)).toBe('Interval 2 of 2');
    expect(planSummary(two, 'kg')).toBe('2 intervals · 30:00 · 3 km · 5% incline');
  });

  it('clears incline when swapped to an exercise without it', () => {
    const log = startLogFromWorkout(plan(), makeId, T0);
    const ex = log.blocks[0]!.exercises[0]!;
    const done = completeSetWith(log, ex.sets[0]!.id, { reps: null, weightKg: null, durationS: 600, distanceM: 1000, inclinePct: 4 }, T0);
    const swapped = swapLogExercise(done, ex.id, rower, T0).blocks[0]!.exercises[0]!;
    expect(swapped.sets[0]).toMatchObject({ actualDurationS: 600, actualDistanceM: 1000, actualInclinePct: null });
    expect(swapped.sets[0]!.target.inclinePct).toBeNull();
  });
});

describe('reading cardio from the database', () => {
  it('maps a workout row with the cardio type and incline target', () => {
    const row: WorkoutTreeRow = {
      id: makeId(),
      name: 'Cardio',
      notes: null,
      client_id: null,
      scheduled_on: null,
      workout_blocks: [
        {
          id: makeId(),
          position: 0,
          kind: 'straight',
          section_id: null,
          section_name: null,
          workout_exercises: [
            {
              id: makeId(),
              position: 0,
              exercise_id: treadmill.id,
              note: null,
              tracking_type: null,
              exercises: { name: 'Walking, Treadmill', tracking_type: 'distance', tracking_type_v2: 'cardio_incline' },
              workout_sets: [
                {
                  id: makeId(),
                  position: 0,
                  set_type: 'normal',
                  target_reps_min: null,
                  target_reps_max: null,
                  target_weight_kg: null,
                  target_duration_s: 1200,
                  target_distance_m: '2000.00',
                  target_incline_pct: '7.5',
                  to_failure: false,
                  rest_seconds: 0,
                  note: null,
                },
              ],
            },
          ],
        },
      ],
    };
    const ex = workoutRowToDoc(row).blocks[0]!.exercises[0]!;
    expect(ex.trackingType).toBe('cardio_incline');
    expect(ex.sets[0]).toMatchObject({ targetDurationS: 1200, targetDistanceM: 2000, targetInclinePct: 7.5 });
  });

  it('maps a log row with incline target and actual', () => {
    const row: LogTreeRow = {
      id: makeId(),
      workout_id: null,
      name: 'Cardio',
      status: 'completed',
      started_at: T0,
      finished_at: T0,
      last_activity_at: T0,
      auto_finished: false,
      revision: 1,
      notes: null,
      log_blocks: [
        {
          id: makeId(),
          position: 0,
          kind: 'straight',
          section_id: null,
          section_name: null,
          picked_exercise_id: null,
          log_exercises: [
            {
              id: makeId(),
              position: 0,
              exercise_id: treadmill.id,
              planned_workout_exercise_id: null,
              swapped_from_exercise_id: null,
              note: null,
              exercises: { name: 'Walking, Treadmill', tracking_type: 'distance', tracking_type_v2: 'cardio_incline' },
              log_sets: [
                {
                  id: makeId(),
                  position: 0,
                  set_type: 'normal',
                  target_reps_min: null,
                  target_reps_max: null,
                  target_weight_kg: null,
                  target_duration_s: null,
                  target_distance_m: null,
                  target_incline_pct: '5.0',
                  to_failure: false,
                  rest_seconds: null,
                  actual_reps: null,
                  actual_weight_kg: null,
                  actual_duration_s: 1800,
                  actual_distance_m: '3000.00',
                  actual_incline_pct: '5.5',
                  completed_at: T0,
                },
              ],
            },
          ],
        },
      ],
    };
    const doc = logRowToDoc(row);
    const ex = doc.blocks[0]!.exercises[0]!;
    expect(ex.trackingType).toBe('cardio_incline');
    expect(ex.sets[0]).toMatchObject({ actualDurationS: 1800, actualDistanceM: 3000, actualInclinePct: 5.5 });
    expect(ex.sets[0]!.target.inclinePct).toBe(5);
    expect(WorkoutLogDoc.safeParse(doc).success).toBe(true);
  });
});
