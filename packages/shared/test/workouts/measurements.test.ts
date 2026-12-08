import { describe, expect, it } from 'vitest';
import {
  MEASUREMENTS,
  applyExercisePrefs,
  canPickMeasurements,
  effectiveTrackingType,
  exerciseBadges,
  measurementsLabel,
  measurementSwapHint,
  measurementsOf,
  setColumns,
  toggleMeasurement,
  trackingTypeOf,
} from '../../src/workouts/measurements';
import { TEMPO_PLACEHOLDER, parseTempo, tidyTempo } from '../../src/workouts/tempo';
import { LIBRARY_TRACKING_TYPES, TRACKING_TYPES, isTrackingType } from '../../src/exercises/tracking';
import { targetFieldsFor } from '../../src/workouts/targets';

describe('measurements (Weight / Reps / Time per workout exercise)', () => {
  it('lists the four choices in menu order', () => {
    expect(MEASUREMENTS).toEqual(['weight', 'reps', 'time', 'distance']);
  });

  it('reads each library kind as its measurements; only cardio has none to pick', () => {
    expect(measurementsOf('weight_reps')).toEqual(['weight', 'reps']);
    expect(measurementsOf('reps')).toEqual(['reps']);
    expect(measurementsOf('time')).toEqual(['time']);
    expect(measurementsOf('weight_time')).toEqual(['weight', 'time']);
    expect(measurementsOf('distance')).toEqual(['distance']);
    expect(measurementsOf('weight_distance')).toEqual(['weight', 'distance']);
    expect(measurementsOf('cardio')).toBeNull();
    expect(canPickMeasurements('distance')).toBe(true);
    expect(canPickMeasurements('weight_distance')).toBe(true);
    expect(canPickMeasurements('cardio_incline')).toBe(false);
    expect(canPickMeasurements('reps')).toBe(true);
  });

  it('turns every non-empty choice into a tracking type and back', () => {
    const combos: Array<[ReturnType<typeof measurementsOf>, string]> = [
      [['weight', 'reps'], 'weight_reps'],
      [['reps'], 'reps'],
      [['time'], 'time'],
      [['weight', 'time'], 'weight_time'],
      [['weight'], 'weight'],
      [['reps', 'time'], 'reps_time'],
      [['weight', 'reps', 'time'], 'weight_reps_time'],
      [['distance'], 'distance'],
      [['weight', 'distance'], 'weight_distance'],
    ];
    for (const [ms, tt] of combos) {
      expect(trackingTypeOf(ms!)).toBe(tt);
      expect(measurementsOf(tt as never)).toEqual(ms);
    }
    // Order doesn't matter; none is no type.
    expect(trackingTypeOf(['time', 'weight'])).toBe('weight_time');
    expect(trackingTypeOf([])).toBeNull();
    // Distance goes with Weight only: no type for reps or time with distance.
    expect(trackingTypeOf(['reps', 'distance'])).toBeNull();
    expect(trackingTypeOf(['time', 'distance'])).toBeNull();
  });

  it('gives the new types the target columns they measure', () => {
    expect(targetFieldsFor('weight')).toEqual(['weight']);
    expect(targetFieldsFor('reps_time')).toEqual(['reps', 'duration']);
    expect(targetFieldsFor('weight_reps_time')).toEqual(['reps', 'weight', 'duration']);
  });

  it('reads a library exercise\'s kind as a library type', async () => {
    const { toLibraryTrackingType } = await import('../../src/exercises/tracking');
    expect(toLibraryTrackingType('weight_time')).toBe('weight_time');
    expect(toLibraryTrackingType('reps_time')).toBe('weight_reps');
  });

  it('knows the new types but keeps them out of the library list', () => {
    expect(isTrackingType('weight_reps_time')).toBe(true);
    expect(TRACKING_TYPES).toContain('reps_time');
    expect(LIBRARY_TRACKING_TYPES).toEqual(['weight_reps', 'reps', 'time', 'distance', 'weight_time']);
  });

  it('toggles one measurement, never leaving none, and leaves cardio alone', () => {
    expect(toggleMeasurement('weight_reps', 'time')).toBe('weight_reps_time');
    expect(toggleMeasurement('weight_reps', 'reps')).toBe('weight');
    expect(toggleMeasurement('reps', 'reps')).toBe('reps');
    expect(toggleMeasurement('time', 'time')).toBe('time');
    expect(toggleMeasurement('cardio', 'reps')).toBe('cardio');
  });

  it('toggles Distance: it goes with Weight only, so Reps or Time replace it and it replaces them', () => {
    // Suitcase Carry (head coach, 8 Dec): Time instead of Distance.
    expect(toggleMeasurement('weight_distance', 'time')).toBe('weight_time');
    expect(toggleMeasurement('weight_distance', 'reps')).toBe('weight_reps');
    expect(toggleMeasurement('weight_distance', 'distance')).toBe('weight');
    expect(toggleMeasurement('weight_distance', 'weight')).toBe('distance');
    expect(toggleMeasurement('distance', 'time')).toBe('time');
    expect(toggleMeasurement('distance', 'weight')).toBe('weight_distance');
    expect(toggleMeasurement('distance', 'distance')).toBe('distance');
    expect(toggleMeasurement('weight_time', 'distance')).toBe('weight_distance');
    expect(toggleMeasurement('weight_reps_time', 'distance')).toBe('weight_distance');
    expect(toggleMeasurement('reps', 'distance')).toBe('distance');
  });

  it('says on the chip which measurement turning it on replaces', () => {
    expect(measurementSwapHint('weight_distance', 'time')).toBe('Replaces Distance');
    expect(measurementSwapHint('weight_reps_time', 'distance')).toBe('Replaces Reps and Time');
    expect(measurementSwapHint('weight_reps', 'time')).toBeNull();
    expect(measurementSwapHint('weight_distance', 'weight')).toBeNull();
    expect(measurementSwapHint('cardio', 'time')).toBeNull();
  });

  it('labels the pill with the active measurements joined by " · "', () => {
    expect(measurementsLabel('weight_reps')).toBe('Weight · Reps');
    expect(measurementsLabel('weight_reps_time')).toBe('Weight · Reps · Time');
    expect(measurementsLabel('time')).toBe('Time');
    expect(measurementsLabel('distance')).toBe('Distance');
  });
});

describe('setColumns', () => {
  it('lists weight, reps, time then distance, in the units shown', () => {
    expect(setColumns('weight_reps', 'lb')).toEqual([
      { field: 'weight', heading: 'LB' },
      { field: 'reps', heading: 'REPS' },
    ]);
    expect(setColumns('weight_reps_time', 'kg').map((c) => c.heading)).toEqual(['KG', 'REPS', 'TIME']);
    expect(setColumns('distance', 'lb')).toEqual([{ field: 'distance', heading: 'MI' }]);
    expect(setColumns('distance', 'kg')).toEqual([{ field: 'distance', heading: 'KM' }]);
  });

  it('says EACH on weight and reps for an each-side exercise; time is unchanged', () => {
    expect(setColumns('weight_reps_time', 'lb', { eachSide: true }).map((c) => c.heading)).toEqual([
      'LB EACH',
      'REPS EACH',
      'TIME',
    ]);
  });

  it('reads an unknown type (a newer server) as the fallback, reps', () => {
    expect(setColumns('rowing' as never, 'lb')).toEqual([{ field: 'reps', heading: 'REPS' }]);
  });
});

describe('exerciseBadges', () => {
  it('has nothing for a plain exercise', () => {
    expect(exerciseBadges({ trackingType: 'weight_reps' })).toEqual({ badges: [], help: null });
    expect(exerciseBadges({ trackingType: 'weight_reps', eachSide: false, tempo: null })).toEqual({ badges: [], help: null });
  });

  it('shows Each side and Tempo with the explanation line', () => {
    expect(exerciseBadges({ trackingType: 'weight_reps', eachSide: true, tempo: '3-1-1-0' })).toEqual({
      badges: ['Each side', 'Tempo 3-1-1-0'],
      help: 'Each side: the weight is per hand and the reps are per side. Tempo: seconds down, pause, up, pause.',
    });
  });

  it('words each side for what the exercise measures', () => {
    expect(exerciseBadges({ trackingType: 'reps', eachSide: true }).help).toBe('Each side: the reps are per side.');
    expect(exerciseBadges({ trackingType: 'time', eachSide: true }).help).toBe('Each side: the time is per side.');
    expect(exerciseBadges({ trackingType: 'weight', eachSide: true }).help).toBe('Each side: the weight is per hand.');
  });

  it('explains X in a tempo', () => {
    expect(exerciseBadges({ trackingType: 'reps', tempo: '3-0-X-0' }).help).toBe(
      'Tempo: seconds down, pause, up, pause. X means explosive.',
    );
  });

  it('ignores a tempo that is not valid', () => {
    expect(exerciseBadges({ trackingType: 'reps', tempo: 'slow' })).toEqual({ badges: [], help: null });
  });
});

describe('parseTempo', () => {
  it('has the 0-0-0-0 placeholder', () => {
    expect(TEMPO_PLACEHOLDER).toBe('0-0-0-0');
  });

  it('reads blank as no tempo', () => {
    expect(parseTempo('')).toEqual({ ok: true, tempo: null });
    expect(parseTempo('   ')).toEqual({ ok: true, tempo: null });
    expect(parseTempo(null)).toEqual({ ok: true, tempo: null });
    expect(parseTempo(undefined)).toEqual({ ok: true, tempo: null });
  });

  it('normalises spaces, a lowercase x and typographic dashes', () => {
    expect(parseTempo('3-1-1-0')).toEqual({ ok: true, tempo: '3-1-1-0' });
    expect(parseTempo(' 3 - 1 - x - 0 ')).toEqual({ ok: true, tempo: '3-1-X-0' });
    expect(parseTempo('4–0–1—0')).toEqual({ ok: true, tempo: '4-0-1-0' });
  });

  it('reads the compact coach form (four characters of 0-9 or X) and stores it dashed', () => {
    expect(parseTempo('3010')).toEqual({ ok: true, tempo: '3-0-1-0' });
    expect(parseTempo('31X0')).toEqual({ ok: true, tempo: '3-1-X-0' });
    expect(parseTempo('20x1')).toEqual({ ok: true, tempo: '2-0-X-1' });
    expect(parseTempo(' 4 0 x 0 ')).toEqual({ ok: true, tempo: '4-0-X-0' });
    expect(parseTempo('XXXX')).toEqual({ ok: true, tempo: 'X-X-X-X' });
  });

  it('reads the dashed form with an X', () => {
    expect(parseTempo('3-1-X-0')).toEqual({ ok: true, tempo: '3-1-X-0' });
    expect(parseTempo('3-1-x-0')).toEqual({ ok: true, tempo: '3-1-X-0' });
  });

  it('gives the same stored value for the compact and dashed forms', () => {
    expect(parseTempo('31x0')).toEqual(parseTempo('3-1-X-0'));
  });

  it('refuses anything but four parts of 0-9 or X', () => {
    for (const bad of [
      '3-1-1', '3-1-1-0-0', '31-1-1-0', '3-1-a-0', '3--1-0', '-3-1-1',
      '301', '30100', '30a0', '3O10', '31-10', '3-110', 'slow', 'X', '3.0.1.0', '3/0/1/0',
    ]) {
      const r = parseTempo(bad);
      expect(r.ok, bad).toBe(false);
      if (!r.ok) expect(r.message).toBe('Tempo is four parts like 3-1-1-0, each 0–9 or X (explosive).');
    }
  });
});

describe('tidyTempo (the builder’s tempo box when it is left)', () => {
  it('rewrites a valid tempo in the stored dashed form', () => {
    expect(tidyTempo('3010')).toBe('3-0-1-0');
    expect(tidyTempo('31x0')).toBe('3-1-X-0');
    expect(tidyTempo(' 3 - 1 - x - 0 ')).toBe('3-1-X-0');
  });

  it('leaves blank as no tempo and a bad one as typed (so the coach can fix it)', () => {
    expect(tidyTempo('')).toBeNull();
    expect(tidyTempo('  ')).toBeNull();
    expect(tidyTempo(null)).toBeNull();
    expect(tidyTempo('301')).toBe('301');
    expect(tidyTempo('slow')).toBe('slow');
  });
});

describe('applyExercisePrefs (the coach’s last choice for an exercise)', () => {
  const pick = { id: 'a', name: 'Lunge', trackingType: 'weight_reps' as const };

  it('leaves a pick with no remembered choice as it is', () => {
    expect(applyExercisePrefs(pick, undefined)).toEqual(pick);
  });

  it('uses the remembered measurements and each side', () => {
    expect(applyExercisePrefs(pick, { trackingType: 'weight_reps_time', eachSide: true })).toEqual({
      ...pick,
      trackingType: 'weight_reps_time',
      eachSide: true,
      weightPerSide: false,
    });
  });

  it('uses the remembered Weight per side', () => {
    expect(applyExercisePrefs(pick, { trackingType: null, eachSide: false, weightPerSide: true })).toEqual({
      ...pick,
      eachSide: false,
      weightPerSide: true,
    });
  });

  it('keeps the library kind when nothing was overridden', () => {
    expect(applyExercisePrefs(pick, { trackingType: null, eachSide: true })).toEqual({ ...pick, eachSide: true, weightPerSide: false });
  });

  it('uses a remembered choice for a distance exercise, and distance as a choice', () => {
    const carry = { id: 'b', name: 'Suitcase Carry', trackingType: 'weight_distance' as const };
    expect(applyExercisePrefs(carry, { trackingType: 'weight_time', eachSide: false })).toEqual({
      ...carry,
      trackingType: 'weight_time',
      eachSide: false,
      weightPerSide: false,
    });
    expect(applyExercisePrefs(pick, { trackingType: 'distance', eachSide: false }).trackingType).toBe('distance');
  });

  it('never overrides a cardio exercise or uses cardio / an unknown type as a choice', () => {
    const tread = { id: 'c', name: 'Treadmill', trackingType: 'cardio_incline' as const };
    expect(applyExercisePrefs(tread, { trackingType: 'time', eachSide: false }).trackingType).toBe('cardio_incline');
    expect(applyExercisePrefs(pick, { trackingType: 'cardio', eachSide: false }).trackingType).toBe('weight_reps');
    expect(applyExercisePrefs(pick, { trackingType: 'rowing' as never, eachSide: false }).trackingType).toBe('weight_reps');
  });
});

describe('weight × reps counting for the new measurements', () => {
  it('counts weight, reps and time for volume and PRs; weight only or reps and time do not', async () => {
    const { mkLog } = await import('../awards/helpers');
    const { logVolumeKg } = await import('../../src/logs/summary');
    const { liftsByExercise } = await import('../../src/awards/prs');
    const { countsWeightTimesReps } = await import('../../src/workouts/targets');
    expect(countsWeightTimesReps('weight_reps')).toBe(true);
    expect(countsWeightTimesReps('weight_reps_time')).toBe(true);
    expect(countsWeightTimesReps('weight')).toBe(false);
    expect(countsWeightTimesReps('reps_time')).toBe(false);
    const all3 = mkLog([{ trackingType: 'weight_reps_time', sets: [{ w: 50, r: 10 }] }]);
    expect(logVolumeKg(all3)).toBe(500);
    expect(liftsByExercise(all3).size).toBe(1);
    const weightOnly = mkLog([{ trackingType: 'weight', sets: [{ w: 50, r: 10 }] }]);
    expect(logVolumeKg(weightOnly)).toBe(0);
    expect(liftsByExercise(weightOnly).size).toBe(0);
  });
});

describe('effectiveTrackingType', () => {
  it('uses the pick (distance exercises too), keeps cardio, and reads an unknown pick as the library kind', () => {
    expect(effectiveTrackingType('weight', 'reps')).toBe('weight');
    expect(effectiveTrackingType(null, 'time')).toBe('time');
    expect(effectiveTrackingType(undefined, undefined)).toBe('weight_reps');
    expect(effectiveTrackingType('weight', 'distance')).toBe('weight');
    expect(effectiveTrackingType('weight_time', 'weight_distance')).toBe('weight_time');
    expect(effectiveTrackingType('distance', 'weight_reps')).toBe('distance');
    expect(effectiveTrackingType(null, 'weight_distance')).toBe('weight_distance');
    expect(effectiveTrackingType('time', 'cardio_incline')).toBe('cardio_incline');
    // A cardio type is never a pick, whatever a row says.
    expect(effectiveTrackingType('cardio', 'weight_reps')).toBe('weight_reps');
    expect(effectiveTrackingType('sled_meters_per_minute', 'time')).toBe('time');
  });
});
