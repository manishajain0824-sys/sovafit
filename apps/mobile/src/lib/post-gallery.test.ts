import { describe, expect, it } from 'vitest';
import { heightCurve, seeAllExercises, withPageHeight } from './post-gallery';

/** What Animated's interpolate does with the curve, clamped at both ends. */
const at = (c: NonNullable<ReturnType<typeof heightCurve>>, x: number) => {
  const { inputRange: i, outputRange: o } = c;
  if (x <= i[0]) return o[0];
  for (let k = 1; k < i.length; k++) if (x <= i[k]) return o[k - 1] + ((o[k] - o[k - 1]) * (x - i[k - 1])) / (i[k] - i[k - 1]);
  return o[o.length - 1];
};

describe('the gallery height while swiping', () => {
  const c = heightCurve([222, 427, 261], 376)!;
  it('is each page’s own height when it rests there', () => {
    expect([0, 376, 752].map((x) => at(c, x))).toEqual([222, 427, 261]);
  });
  it('follows the finger with no jump, both ways', () => {
    expect(at(c, 188)).toBeCloseTo((222 + 427) / 2);
    let worst = 0;
    for (let x = 0; x < 752; x++) worst = Math.max(worst, Math.abs(at(c, x + 1) - at(c, x)));
    expect(worst).toBeLessThan(0.6); // points of height per point of finger
  });
  it('waits until every page is measured; one page still works', () => {
    expect(heightCurve([222, 0], 376)).toBeNull();
    expect(heightCurve([], 376)).toBeNull();
    expect(heightCurve([222], 0)).toBeNull();
    expect(heightCurve([222], 376)).toEqual({ inputRange: [0, 376], outputRange: [222, 222] });
  });
});

describe('measuring the pages', () => {
  it('fills in one page at a time and ignores a change under half a point', () => {
    const a = withPageHeight([], 1, 2, 427);
    expect(a).toEqual([0, 427]);
    const b = withPageHeight(a, 0, 2, 222);
    expect(b).toEqual([222, 427]);
    expect(withPageHeight(b, 0, 2, 222.3)).toBe(b);
    expect(withPageHeight(b, 5, 2, 100)).toBe(b);
  });
  it('drops or adds pages when a post changes', () => {
    expect(withPageHeight([222, 427, 261], 0, 2, 222)).toEqual([222, 427]);
  });
});

it('names the row by the number of exercises', () => {
  expect(seeAllExercises(8)).toBe('See all 8 exercises');
  expect(seeAllExercises(1)).toBe('See 1 exercise');
});
