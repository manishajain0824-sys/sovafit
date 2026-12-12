import { describe, expect, it } from 'vitest';
import { FIELDS, fieldHeaders, fromText, patchOf, toText } from './log-parts';

describe('session logger cardio boxes', () => {
  it('logs time, distance and incline (treadmill) or level (bike)', () => {
    expect(FIELDS.cardio_incline).toEqual(['time', 'distance', 'incline']);
    expect(FIELDS.cardio_level).toEqual(['time', 'distance', 'level']);
    expect(FIELDS.weight_distance).toEqual(['weight', 'distance']);
  });

  it('heads the columns TIME | DIST (KM) | INCLINE % and reads per leg', () => {
    const h = fieldHeaders('cardio_incline', 'kg', 'KG', null);
    expect([h.time, h.distance, h.incline]).toEqual(['TIME', 'DIST (KM)', 'INCLINE %']);
    expect(fieldHeaders('distance', 'lb', 'LB', null).distance).toBe('MI');
    expect(fieldHeaders('weight_reps', 'lb', 'LB', 'leg').reps).toBe('REPS / LEG');
  });

  it('reads and writes incline and level', () => {
    expect(fromText('incline', '2.5', 'kg')).toBe(2.5);
    expect(fromText('incline', '41', 'kg')).toBeUndefined();
    expect(fromText('level', '8', 'kg')).toBe(8);
    expect(fromText('level', '8.5', 'kg')).toBeUndefined();
    expect(toText('incline', 7.5, 'kg')).toBe('7.5');
    expect(toText('level', 12, 'kg')).toBe('12');
    expect(patchOf('incline', 3)).toEqual({ actualInclinePct: 3 });
    expect(patchOf('level', 9)).toEqual({ actualLevel: 9 });
  });
});
