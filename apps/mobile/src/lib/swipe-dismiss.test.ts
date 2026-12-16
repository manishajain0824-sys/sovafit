import { describe, expect, it } from 'vitest';
import { DISMISS_DISTANCE, DISMISS_VELOCITY, claimsSwipe, clampDrag, dismissDecision } from './swipe-dismiss';

const d = (dx: number, dy: number, vx = 0, vy = 0) => dismissDecision({ dx, dy, vx, vy });

describe('dismissDecision', () => {
  it('dismisses a long sideways drag either way', () => {
    expect(d(DISMISS_DISTANCE, 0)).toBe('dismiss');
    expect(d(-DISMISS_DISTANCE, 5)).toBe('dismiss');
  });
  it('dismisses a downward drag', () => {
    expect(d(0, 48)).toBe('dismiss');
  });
  it('never dismisses upward', () => {
    expect(d(0, -200, 0, -3)).toBe('stay');
  });
  it('dismisses a short fast flick, not a short slow drag', () => {
    expect(d(40, 0, DISMISS_VELOCITY)).toBe('dismiss');
    expect(d(-40, 0, -DISMISS_VELOCITY)).toBe('dismiss');
    expect(d(40, 0, 0.1)).toBe('stay');
    expect(d(10, 0, 5)).toBe('stay');
  });
  it('stays for a small drag', () => {
    expect(d(20, 10)).toBe('stay');
  });
});

describe('claimsSwipe', () => {
  it('ignores a tap wobble', () => {
    expect(claimsSwipe(3, 2)).toBe(false);
  });
  it('claims a sideways or downward move', () => {
    expect(claimsSwipe(14, 2)).toBe(true);
    expect(claimsSwipe(-14, 2)).toBe(true);
    expect(claimsSwipe(1, 14)).toBe(true);
  });
  it('leaves an upward move to the screen', () => {
    expect(claimsSwipe(1, -20)).toBe(false);
  });
});

describe('clampDrag', () => {
  it('follows sideways, only down (never up)', () => {
    expect(clampDrag(-30, -30)).toEqual({ x: -30, y: 0 });
    expect(clampDrag(5, 30)).toEqual({ x: 5, y: 30 });
  });
});
