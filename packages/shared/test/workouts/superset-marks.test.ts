import { describe, expect, it } from 'vitest';
import { MAX_SUPERSET_EXERCISES, supersetExerciseMark } from '../../src/workouts/superset-marks';

describe('supersetExerciseMark', () => {
  it('numbers exercises from 1 and gives each its own colour token', () => {
    expect([0, 1, 2, 3].map(supersetExerciseMark)).toEqual([
      { number: 1, tone: 'exercise1' },
      { number: 2, tone: 'exercise2' },
      { number: 3, tone: 'exercise3' },
      { number: 4, tone: 'exercise4' },
    ]);
  });

  it('repeats colours past 4 (older workouts) but never the number', () => {
    expect(supersetExerciseMark(4)).toEqual({ number: 5, tone: 'exercise1' });
  });
});

describe('MAX_SUPERSET_EXERCISES', () => {
  it('is 4', () => {
    expect(MAX_SUPERSET_EXERCISES).toBe(4);
  });
});
