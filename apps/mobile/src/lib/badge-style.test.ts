import { describe, expect, it } from 'vitest';
import { BADGE_HEIGHT, BADGE_MAX_FONT_SCALE, badgeHitSlop, badgeMetrics, exerciseTone, toneForLabel } from './badge-style';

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

  it('gives each exercise of a superset its own colour: B1 blue, B2 yellow, B3 green, then round again', () => {
    const [b1, b2, b3] = [0, 1, 2].map(exerciseTone);
    expect(new Set([b1.fill, b2.fill, b3.fill]).size).toBe(3);
    expect(exerciseTone(4)).toEqual(exerciseTone(0));
    expect(toneForLabel('B2')).toEqual(b2);
    expect(toneForLabel('W')).toBeNull();
    expect(toneForLabel(null)).toBeNull();
  });
});
