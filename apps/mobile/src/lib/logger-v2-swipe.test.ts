import { describe, expect, it } from 'vitest';
import { SWIPE_CLAIM_X, SWIPE_FAIL_Y, SWIPE_STEP, claimsSwipe, swipeStep } from './logger-v2-swipe';

describe('logger v2: who takes the finger', () => {
  it('claims at 8 pt sideways (before the page scroll at ~10 pt), not before', () => {
    expect(claimsSwipe(-(SWIPE_CLAIM_X - 1), 0)).toBe(false);
    expect(claimsSwipe(-SWIPE_CLAIM_X, 0)).toBe(true);
    expect(claimsSwipe(SWIPE_CLAIM_X, 2)).toBe(true);
  });
  it('a slightly diagonal swipe is still claimed; 12 pt up or down is a scroll', () => {
    expect(claimsSwipe(-20, 6)).toBe(true);
    expect(claimsSwipe(-30, SWIPE_FAIL_Y - 1)).toBe(true);
    expect(claimsSwipe(-30, SWIPE_FAIL_Y)).toBe(false);
    expect(claimsSwipe(-30, -SWIPE_FAIL_Y)).toBe(false);
  });
  it('never more vertical than 1.5× sideways (a scroll)', () => {
    expect(claimsSwipe(10, 6)).toBe(true);
    expect(claimsSwipe(9, 6)).toBe(false);
  });
  it('never on a set row (its own swipe: Delete, or page back)', () => {
    expect(claimsSwipe(-40, 0, true)).toBe(false);
    expect(claimsSwipe(40, 0, true)).toBe(false);
  });
});

describe('logger v2: a released swipe moves exactly one step', () => {
  it('left = next, right = previous, at 60 pt and beyond (one step whatever the distance)', () => {
    expect(swipeStep(-(SWIPE_STEP - 1), 0, 0)).toBe(0);
    expect(swipeStep(-SWIPE_STEP, 0, 0)).toBe(1);
    expect(swipeStep(-400, 10, -3)).toBe(1);
    expect(swipeStep(SWIPE_STEP - 1, 0, 0)).toBe(0);
    expect(swipeStep(SWIPE_STEP, 0, 0)).toBe(-1);
  });
  it('a short quick flick (past 24 pt) counts; a slower or shorter one does not', () => {
    expect(swipeStep(-25, 0, -0.8)).toBe(1);
    expect(swipeStep(-24, 0, -0.8)).toBe(0);
    expect(swipeStep(25, 0, 0.8)).toBe(-1);
    expect(swipeStep(-30, 0, -0.4)).toBe(0);
  });
  it('a diagonal swipe (15–25 pt of drift over the swipe) still moves; a mostly vertical one does not', () => {
    expect(swipeStep(-200, 20, -1)).toBe(1);
    expect(swipeStep(180, -25, 0.6)).toBe(-1);
    expect(swipeStep(-80, 100, -1)).toBe(0);
  });
});
