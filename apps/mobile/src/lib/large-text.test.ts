import { describe, expect, it } from 'vitest';
import { composerDirection, isLargeText, LARGE_TEXT_SCALE, TITLE_MAX_SCALE, wrapWhenLarge } from './large-text';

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

describe('large-text layout helpers', () => {
  it('wrapWhenLarge wraps only at large text', () => {
    expect(wrapWhenLarge(false)).toEqual({});
    expect(wrapWhenLarge(true).flexWrap).toBe('wrap');
  });
  it('composerDirection stacks only at large text', () => {
    expect(composerDirection(false)).toBe('row');
    expect(composerDirection(true)).toBe('column');
  });
  it('caps titles above normal text scale', () => {
    expect(TITLE_MAX_SCALE).toBeGreaterThan(1);
    expect(TITLE_MAX_SCALE).toBeLessThan(LARGE_TEXT_SCALE);
  });
});
