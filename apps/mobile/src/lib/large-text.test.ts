import { describe, expect, it } from 'vitest';
import { isLargeText, LARGE_TEXT_SCALE } from './large-text';

describe('isLargeText', () => {
  it('is false at normal and moderately large sizes', () => {
    for (const s of [0.85, 1, 1.15, 1.3, 1.49]) expect(isLargeText(s)).toBe(false);
  });
  it('is true from the threshold up (accessibility sizes)', () => {
    expect(LARGE_TEXT_SCALE).toBe(1.5);
    for (const s of [1.5, 2, 2.35, 3.1]) expect(isLargeText(s)).toBe(true);
  });
  it('is false for bad values', () => {
    expect(isLargeText(NaN)).toBe(false);
    expect(isLargeText(Infinity)).toBe(false);
  });
});
