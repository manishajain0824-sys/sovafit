import { describe, expect, it } from 'vitest';
import { coachUnits } from './coach-units';

describe('coachUnits', () => {
  it('keeps an explicit distance choice apart from the weight unit', () => {
    expect(coachUnits({ units: 'lb', distance_unit: 'km' })).toEqual({ units: 'lb', distanceUnit: 'km', unitPrefs: { weight: 'lb', distance: 'km' } });
    expect(coachUnits({ units: 'kg', distance_unit: 'mi' }).unitPrefs).toEqual({ weight: 'kg', distance: 'mi' });
  });
  it('derives distance from kg/lb when never chosen (as before the setting existed)', () => {
    expect(coachUnits({ units: 'lb', distance_unit: null })).toEqual({ units: 'lb', distanceUnit: null, unitPrefs: { weight: 'lb', distance: 'mi' } });
    expect(coachUnits({ units: 'kg' }).unitPrefs).toEqual({ weight: 'kg', distance: 'km' });
  });
  it('falls back to lb for a missing or unknown profile', () => {
    expect(coachUnits(null).unitPrefs).toEqual({ weight: 'lb', distance: 'mi' });
    expect(coachUnits({ units: 'stone', distance_unit: 'yd' })).toEqual({ units: 'lb', distanceUnit: null, unitPrefs: { weight: 'lb', distance: 'mi' } });
  });
});
