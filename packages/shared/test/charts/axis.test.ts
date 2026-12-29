import { describe, expect, it } from 'vitest';
import { evenAxis, pointNumbersFit, repsAxis, weightAxis } from '../../src/charts/axis';

describe('weightAxis (Weight & Reps Progression)', () => {
  it('draws three side numbers with a step of room around the data', () => {
    expect(weightAxis([80, 80, 75], 'lb')).toEqual([60, 80, 100]);
  });
  it('steps by 5 in kg and never goes below zero', () => {
    expect(weightAxis([40], 'kg')).toEqual([35, 45, 55]);
    expect(weightAxis([2.5], 'kg')).toEqual([0, 10, 20]);
  });
});

describe('repsAxis', () => {
  it('starts at 0 and leaves room above the most reps', () => {
    expect(repsAxis([5, 5, 6])).toEqual([0, 4, 8]);
    expect(repsAxis([8])).toEqual([0, 5, 10]);
    expect(repsAxis([30])).toEqual([0, 20, 40]);
    expect(repsAxis([1])).toEqual([0, 1, 2]);
  });
});

describe('evenAxis (Strength)', () => {
  it('has no numbers for no values', () => {
    expect(evenAxis([])).toEqual([]);
  });

  it('uses even steps that hold every value, so dots line up with a side number', () => {
    expect(evenAxis([60, 70, 80, 84, 91, 98])).toEqual([60, 70, 80, 90, 100]);
  });
  it('gives a single value a line above and below', () => {
    expect(evenAxis([80])).toEqual([79, 80, 81]);
  });
  it('widens the step for a wide range', () => {
    expect(evenAxis([45, 315])).toEqual([0, 100, 200, 300, 400]);
  });
});

describe('pointNumbersFit', () => {
  it('is true when every point has room for its own number', () => {
    expect(pointNumbersFit([50, 100, 150], 34)).toBe(true);
    expect(pointNumbersFit([50], 34)).toBe(true);
  });
  it('is false when two points are too close', () => {
    expect(pointNumbersFit([50, 100, 120], 34)).toBe(false);
  });
});
