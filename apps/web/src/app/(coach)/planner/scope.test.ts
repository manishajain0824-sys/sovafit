import { describe, expect, it } from 'vitest';
import { parseScope, slotOccurrences } from './scope';

const slot = (week: number, workoutId: string) => ({ week, workoutId });

describe('slotOccurrences', () => {
  const slots = [slot(1, 'a'), slot(1, 'b'), slot(2, 'a'), slot(2, 'a'), slot(3, 'c')];
  it('week: only that week, a workout on two days counts twice', () => {
    expect([...slotOccurrences(slots, 'week', 2)]).toEqual([['a', 2]]);
  });
  it('full: every week of the program', () => {
    expect(Object.fromEntries(slotOccurrences(slots, 'full', 2))).toEqual({ a: 3, b: 1, c: 1 });
  });
});

describe('parseScope', () => {
  it('is full only for "full"', () => {
    expect(parseScope('full')).toBe('full');
    expect(parseScope('x')).toBe('week');
    expect(parseScope(undefined)).toBe('week');
  });
});
