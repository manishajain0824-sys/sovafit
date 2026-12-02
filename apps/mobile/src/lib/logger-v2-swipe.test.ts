import { describe, expect, it } from 'vitest';
import { claimsSwipe, swipeStep } from './logger-v2-swipe';

describe('logger v2: a swipe on the body moves one step', () => {
  it('claims a clear sideways move, never a scroll or a tap', () => {
    expect(claimsSwipe(-40, 5)).toBe(true);
    expect(claimsSwipe(40, -10)).toBe(true);
    expect(claimsSwipe(10, 0)).toBe(false);
    expect(claimsSwipe(-40, 40)).toBe(false);
  });
  it('left = next step, right = previous step; one step whatever the distance', () => {
    expect(swipeStep(-80, 0, 0)).toBe(1);
    expect(swipeStep(-400, 10, -3)).toBe(1);
    expect(swipeStep(90, 5, 0)).toBe(-1);
  });
  it('a short quick flick counts; a short slow drag or a mostly vertical one does not', () => {
    expect(swipeStep(-30, 0, -0.8)).toBe(1);
    expect(swipeStep(30, 0, 0.8)).toBe(-1);
    expect(swipeStep(-30, 0, -0.1)).toBe(0);
    expect(swipeStep(-80, 100, -1)).toBe(0);
  });
});
