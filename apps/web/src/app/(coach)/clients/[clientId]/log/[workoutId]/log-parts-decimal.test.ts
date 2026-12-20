import { describe, expect, it } from 'vitest';
import { fromText } from './log-parts';

describe('fromText accepts a decimal comma (B2)', () => {
  it('reads "62,5" like "62.5"', () => {
    expect(fromText('reps', '8', 'kg')).toBe(8);
    expect(fromText('weight', '62,5', 'kg')).toBe(62.5);
    expect(fromText('weight', '62.5', 'kg')).toBe(62.5);
    expect(fromText('distance', '2,5', 'kg')).toBe(2500);
  });

  it('still refuses what was refused, and an ambiguous 1,250', () => {
    expect(fromText('weight', '1,250', 'kg')).toBeUndefined();
    expect(fromText('weight', 'abc', 'kg')).toBeUndefined();
    expect(fromText('reps', '8,5', 'kg')).toBeUndefined();
    expect(fromText('weight', '', 'kg')).toBeNull();
  });
});
