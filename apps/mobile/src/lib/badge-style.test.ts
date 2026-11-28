import { EXERCISE_COLOR_TOKENS, colors, contrastRatio } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import {
  BADGE_HEIGHT,
  BADGE_MAX_FONT_SCALE,
  BADGE_TONES,
  badgeColours,
  badgeHitSlop,
  badgeMetrics,
  EXERCISE_DOT_SIZE,
  exerciseColours,
  exerciseMark,
  tagColumnWidth,
} from './badge-style';

describe('the one badge (LG6)', () => {
  it('is 26 pt tall with 13 pt text on a fixed 16 pt line at the default text size', () => {
    expect(badgeMetrics(1)).toEqual({ height: 26, fontSize: 13, lineHeight: 16 });
    expect(BADGE_HEIGHT).toBe(26);
  });

  it('grows with Dynamic Type up to 1.3×, then stops', () => {
    const big = badgeMetrics(1.3);
    expect(big.fontSize).toBeCloseTo(16.9, 1);
    expect(big.height).toBeGreaterThanOrEqual(26);
    expect(badgeMetrics(3)).toEqual(badgeMetrics(BADGE_MAX_FONT_SCALE));
    // Smaller text never shrinks it.
    expect(badgeMetrics(0.8)).toEqual(badgeMetrics(1));
  });

  it('keeps a 44 pt tap area as hitSlop, not paint', () => {
    expect(badgeHitSlop(26, 26)).toEqual({ top: 9, bottom: 9, left: 9, right: 9 });
    // A wide "↓ Drop" needs no slop sideways.
    expect(badgeHitSlop(26, 60)).toEqual({ top: 9, bottom: 9, left: 0, right: 0 });
  });

  it('gives each exercise of a superset its own colour and number: blue, orange, teal, olive (logger-changes board)', () => {
    // The palette tokens in order (their values are pinned in the design-tokens tests).
    for (const scheme of ['light', 'dark'] as const) {
      expect([0, 1, 2, 3].map((i) => exerciseColours(i, scheme).fill)).toEqual(EXERCISE_COLOR_TOKENS.map((t) => colors[scheme][t]));
    }
    expect(exerciseMark(2)).toEqual({ number: 3, token: 'exercise3' });
    // An older superset with more than 4 exercises repeats the colours, never the number; junk indexes are safe.
    expect(exerciseMark(4)).toEqual({ number: 5, token: 'exercise1' });
    expect(exerciseMark(-1)).toEqual({ number: 1, token: 'exercise1' });
    expect(exerciseMark(Number.NaN)).toEqual({ number: 1, token: 'exercise1' });
  });

  it('has no pink anywhere in the exercise colours', () => {
    for (const scheme of ['light', 'dark'] as const) {
      for (const i of [0, 1, 2, 3]) {
        const hex = exerciseColours(i, scheme).fill;
        const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16));
        expect(r > g + 40 && b > g + 40).toBe(false);
      }
    }
  });

  it.each(['light', 'dark'] as const)('keeps the number readable on its dot in %s (bold, 4 : 1 or more)', (scheme) => {
    for (const i of [0, 1, 2, 3]) {
      const { fill, ink } = exerciseColours(i, scheme);
      expect(contrastRatio(ink, fill)).toBeGreaterThanOrEqual(4);
    }
  });

  it('draws the dot 26 pt, the badge height', () => {
    expect(EXERCISE_DOT_SIZE).toBe(26);
  });

  it('widens the tag column with Dynamic Type so "↓ Drop" never overlaps the boxes (58 pt at the default size)', () => {
    expect(tagColumnWidth(1)).toBe(58);
    expect(tagColumnWidth(0.8)).toBe(58);
    const big = tagColumnWidth(1.3);
    // The label grows 1.3×: its width plus the padding must fit.
    expect(big).toBeGreaterThanOrEqual(Math.ceil(40 * 1.3 + 16));
    expect(big).toBeGreaterThan(58);
    // Stops growing with the badge.
    expect(tagColumnWidth(3)).toBe(big);
  });

  it.each(['light', 'dark'] as const)('keeps every badge label at 4.5 : 1 or more on its fill in %s', (scheme) => {
    for (const tone of BADGE_TONES) {
      const { fill, ink } = badgeColours(tone, scheme);
      expect(contrastRatio(ink, fill), `${tone} in ${scheme}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
