import { describe, expect, it } from 'vitest';
import { TIME_PRESETS, WHEEL_MAX_MINUTES, joinWheel, presetIndex, presetLabel, splitWheel, wheelIndexAt } from './time-wheel';

describe('time wheel', () => {
  it('splits and joins seconds', () => {
    expect(splitWheel(null)).toEqual({ minutes: 0, seconds: 0 });
    expect(splitWheel(75)).toEqual({ minutes: 1, seconds: 15 });
    expect(splitWheel(-4)).toEqual({ minutes: 0, seconds: 0 });
    expect(splitWheel(60 * 120)).toEqual({ minutes: WHEEL_MAX_MINUTES, seconds: 0 });
    expect(joinWheel(1, 15)).toBe(75);
  });
  it('labels presets', () => {
    expect(TIME_PRESETS.map(presetLabel)).toEqual(['15 s', '30 s', '45 s', '1 min', '1:30', '2 min', '3 min', '5 min', '10 min']);
  });
  it('finds the row a wheel rests on, clamped', () => {
    expect(wheelIndexAt(0, 44, 60)).toBe(0);
    expect(wheelIndexAt(100, 44, 60)).toBe(2);
    expect(wheelIndexAt(-50, 44, 60)).toBe(0);
    expect(wheelIndexAt(99999, 44, 60)).toBe(59);
  });
  it('finds a preset row, or -1', () => {
    expect(presetIndex(60)).toBe(3);
    expect(presetIndex(61)).toBe(-1);
  });
});
