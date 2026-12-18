import { describe, expect, it } from 'vitest';
import { FILTER_BOUNDS, FILTER_MACROS, NO_RECIPE_FILTERS, rangeSummary, setFilterRange } from '@caltracker/shared';
import { dragValue, moveThumb, nudgeThumb, snapValue, thumbText, valueToFraction } from './range-slider';

const kcal = FILTER_BOUNDS.kcal; // 0..1000 step 50
const protein = FILTER_BOUNDS.protein; // 0..80 step 5

describe('snapValue', () => {
  it('snaps to the nearest step and clamps to the scale', () => {
    expect(snapValue(524, kcal)).toBe(500);
    expect(snapValue(526, kcal)).toBe(550);
    expect(snapValue(-40, kcal)).toBe(0);
    expect(snapValue(5000, kcal)).toBe(1000);
    expect(snapValue(37, protein)).toBe(35);
  });
  it('never passes the max when the scale does not divide by the step', () => {
    expect(snapValue(79, { min: 0, max: 78, step: 5 })).toBe(78);
  });
});

describe('valueToFraction', () => {
  it('maps the ends to 0 and 1', () => {
    expect(valueToFraction(0, kcal)).toBe(0);
    expect(valueToFraction(500, kcal)).toBe(0.5);
    expect(valueToFraction(1000, kcal)).toBe(1);
    expect(valueToFraction(2000, kcal)).toBe(1);
  });
});

describe('dragValue', () => {
  it('turns a drag distance into a snapped value', () => {
    expect(dragValue(0, 100, 200, kcal)).toBe(500);
    expect(dragValue(500, -50, 200, kcal)).toBe(250);
    expect(dragValue(500, 4, 200, kcal)).toBe(500);
    expect(dragValue(900, 500, 200, kcal)).toBe(1000);
    expect(dragValue(100, -500, 200, kcal)).toBe(0);
  });
  it('holds the value when the track has no width yet', () => {
    expect(dragValue(520, 80, 0, kcal)).toBe(500);
  });
});

describe('moveThumb and nudgeThumb', () => {
  it('keeps the thumbs in order', () => {
    expect(moveThumb('min', 800, 0, 600, kcal)).toEqual([600, 600]);
    expect(moveThumb('max', 100, 300, 1000, kcal)).toEqual([300, 300]);
    expect(moveThumb('min', 250, 0, 600, kcal)).toEqual([250, 600]);
  });
  it('steps by one step and stops at the ends and at the other thumb', () => {
    expect(nudgeThumb('min', 1, 0, 1000, kcal)).toEqual([50, 1000]);
    expect(nudgeThumb('min', -1, 0, 1000, kcal)).toEqual([0, 1000]);
    expect(nudgeThumb('max', -1, 0, 1000, kcal)).toEqual([0, 950]);
    expect(nudgeThumb('max', 1, 0, 1000, kcal)).toEqual([0, 1000]);
    expect(nudgeThumb('min', 1, 300, 300, kcal)).toEqual([300, 300]);
    expect(nudgeThumb('max', -1, 300, 300, kcal)).toEqual([300, 300]);
  });
});

describe('thumbText', () => {
  it('reads No min / No max at the ends, the value otherwise', () => {
    expect(thumbText('min', 0, kcal)).toBe('No min');
    expect(thumbText('max', 1000, kcal)).toBe('No max');
    expect(thumbText('max', 650, kcal)).toBe('650 kcal');
    expect(thumbText('min', 30, protein)).toBe('30 g');
  });
});

describe('with the shared range logic', () => {
  it('shows Any while untouched and a limit once a thumb moves', () => {
    for (const k of FILTER_MACROS) {
      const b = FILTER_BOUNDS[k];
      expect(rangeSummary(k, NO_RECIPE_FILTERS.ranges[k])).toBe('Any');
      const [lo, hi] = moveThumb('max', b.max / 2, b.min, b.max, b);
      expect(setFilterRange(NO_RECIPE_FILTERS, k, lo, hi).ranges[k]).toEqual({ min: null, max: b.max / 2 });
      expect(setFilterRange(NO_RECIPE_FILTERS, k, b.min, b.max).ranges[k]).toEqual({ min: null, max: null });
    }
  });
});
