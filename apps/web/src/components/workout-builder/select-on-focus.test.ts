import { describe, expect, it } from 'vitest';
import { isTap } from './select-on-focus';

describe('tap or swipe', () => {
  it('a press that stays put is a tap', () => {
    expect(isTap({ x: 10, y: 10 }, { x: 12, y: 11 })).toBe(true);
  });
  it('a press that moved across the box is a swipe', () => {
    expect(isTap({ x: 10, y: 10 }, { x: 60, y: 12 })).toBe(false);
    expect(isTap({ x: 10, y: 10 }, { x: 10, y: 40 })).toBe(false);
  });
});
