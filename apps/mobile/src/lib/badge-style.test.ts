import { contrastRatio } from '@caltracker/design-tokens';
import { describe, expect, it } from 'vitest';
import {
  BADGE_HEIGHT,
  BADGE_MAX_FONT_SCALE,
  BADGE_TONES,
  badgeColours,
  badgeHitSlop,
  badgeMetrics,
  exerciseTone,
  tagColumnWidth,
  toneForLabel,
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

  it('gives each exercise of a superset its own colour: B1 blue, B2 yellow, B3 green, then round again', () => {
    const [b1, b2, b3] = [0, 1, 2].map(exerciseTone);
    expect(new Set([b1.fill, b2.fill, b3.fill]).size).toBe(3);
    expect(exerciseTone(4)).toEqual(exerciseTone(0));
    expect(toneForLabel('B2')).toEqual(b2);
    expect(toneForLabel('W')).toBeNull();
    expect(toneForLabel(null)).toBeNull();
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

  // Build 13 review: the A1 / A2 tags kept their pastel fill in Dark but took the theme's near-white text.
  it.each(['light', 'dark'] as const)('keeps every badge label at 4.5 : 1 or more on its fill in %s', (scheme) => {
    const tones = [...BADGE_TONES, ...[0, 1, 2, 3].map(exerciseTone)];
    for (const tone of tones) {
      const { fill, ink } = badgeColours(tone, scheme);
      expect(contrastRatio(ink, fill), `${JSON.stringify(tone)} in ${scheme}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('writes the exercise tags in dark text in Dark too, as in Light', () => {
    const tone = exerciseTone(0);
    expect(badgeColours(tone, 'dark')).toEqual(badgeColours(tone, 'light'));
  });
});
