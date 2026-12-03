import { describe, expect, it } from 'vitest';
import {
  distanceUnitFor,
  formatDistance,
  formatTotalWeight,
  formatWeight,
  regionDistanceUnit,
  resolveDistanceUnit,
  toKg,
  unitPrefs,
  weightUnitLabel,
  weightUnitOf,
} from '../../src/units/units';
import { stepSetValue } from '../../src/logs/steppers';
import { formatResult } from '../../src/logs/format';
import { setColumns } from '../../src/workouts/measurements';

describe('resolveDistanceUnit', () => {
  it('uses the explicit choice first, whatever the weight unit or region', () => {
    expect(resolveDistanceUnit('km', 'lb', 'US')).toBe('km');
    expect(resolveDistanceUnit('mi', 'kg', 'IN')).toBe('mi');
  });
  it('falls back to the region when nothing was chosen: India lifts in lb and runs in km', () => {
    expect(resolveDistanceUnit(null, 'lb', 'IN')).toBe('km');
    expect(resolveDistanceUnit(undefined, 'lb', 'in')).toBe('km');
    expect(resolveDistanceUnit(null, 'kg', 'US')).toBe('mi');
    expect(resolveDistanceUnit(null, 'kg', 'GB')).toBe('mi');
    expect(resolveDistanceUnit(null, 'lb', 'AU')).toBe('km');
  });
  it('falls back to the weight unit when neither choice nor region is known (the old rule)', () => {
    expect(resolveDistanceUnit(null, 'lb')).toBe('mi');
    expect(resolveDistanceUnit(null, 'kg')).toBe('km');
    expect(resolveDistanceUnit(null, 'lb', null)).toBe('mi');
    expect(resolveDistanceUnit(null, 'lb', '')).toBe('mi');
    expect(resolveDistanceUnit(null, 'lb', '419')).toBe('mi');
  });
  it("ignores a saved value it does not know (a newer server's)", () => {
    expect(resolveDistanceUnit('yd', 'kg')).toBe('km');
  });
});

describe('regionDistanceUnit', () => {
  it('knows the mile regions and treats every other two-letter region as km', () => {
    for (const r of ['US', 'GB', 'LR', 'MM', 'PR']) expect(regionDistanceUnit(r)).toBe('mi');
    for (const r of ['IN', 'DE', 'CA', 'AE', 'SG']) expect(regionDistanceUnit(r)).toBe('km');
  });
  it('is null for an unknown region', () => {
    expect(regionDistanceUnit(null)).toBeNull();
    expect(regionDistanceUnit(undefined)).toBeNull();
    expect(regionDistanceUnit('en-IN')).toBeNull();
  });
});

describe('UnitPrefs (weight and distance chosen separately)', () => {
  const lbKm = unitPrefs('lb', 'km');
  it('builds both units', () => {
    expect(lbKm).toEqual({ weight: 'lb', distance: 'km' });
    expect(unitPrefs('lb', null, 'IN')).toEqual({ weight: 'lb', distance: 'km' });
    expect(unitPrefs('kg', null)).toEqual({ weight: 'kg', distance: 'km' });
  });
  it('keeps the old rule for a bare weight unit', () => {
    expect(distanceUnitFor('lb')).toBe('mi');
    expect(distanceUnitFor('kg')).toBe('km');
    expect(weightUnitOf('lb')).toBe('lb');
  });
  it('shows weights in lb and distances in km', () => {
    expect(distanceUnitFor(lbKm)).toBe('km');
    expect(weightUnitOf(lbKm)).toBe('lb');
    expect(formatDistance(5000, lbKm)).toBe('5 km');
    expect(formatDistance(400, lbKm)).toBe('400 m');
    expect(formatDistance(5000, { weight: 'kg', distance: 'mi' })).toBe('3.11 mi');
    expect(formatWeight(toKg(135, 'lb'), lbKm)).toBe('135 lb');
    expect(formatTotalWeight(toKg(1540, 'lb'), lbKm)).toBe('1,540 lb');
    expect(weightUnitLabel(lbKm, true, true)).toBe('lb each');
  });
  it('labels set table columns with each unit', () => {
    expect(setColumns('weight_reps', lbKm).map((c) => c.heading)).toEqual(['LB', 'REPS']);
    expect(setColumns('distance', lbKm).map((c) => c.heading)).toContain('KM');
  });
  it('steps distance in the distance unit and weight in the weight unit', () => {
    expect(stepSetValue('distance', 1000, 1, lbKm)).toBe(1100);
    expect(stepSetValue('weight', toKg(135, 'lb'), 1, lbKm)).toBe(toKg(140, 'lb'));
  });
  it('words a logged run in km and a lift in lb for the same person', () => {
    const run = { reps: null, weightKg: null, durationS: null, distanceM: 5000 };
    expect(formatResult(run, 'distance', lbKm)).toBe('5 km');
    const lift = { reps: 8, weightKg: toKg(135, 'lb'), durationS: null, distanceM: null };
    expect(formatResult(lift, 'weight_reps', lbKm)).toBe('135 lb × 8');
  });
});
