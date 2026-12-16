import { describe, expect, it } from 'vitest';
import { TAP_SLOP, pressIsTap } from './tap-or-swipe';

describe('pressIsTap', () => {
  const at = { x: 100, y: 200 };
  it('Android: a still finger (or a small wobble) is a tap', () => {
    expect(pressIsTap('android', at, at)).toBe(true);
    expect(pressIsTap('android', at, { x: 100 + TAP_SLOP, y: 203 })).toBe(true);
  });
  it('Android: a sideways swipe either way is not a tap', () => {
    expect(pressIsTap('android', at, { x: 40, y: 205 })).toBe(false);
    expect(pressIsTap('android', at, { x: 170, y: 195 })).toBe(false);
  });
  it('Android: a mostly vertical drag is left to the press as before', () => {
    expect(pressIsTap('android', at, { x: 112, y: 260 })).toBe(true);
  });
  it('Android: no press-in seen counts as a tap', () => {
    expect(pressIsTap('android', null, { x: 0, y: 0 })).toBe(true);
  });
  it('iOS: always a tap (unchanged)', () => {
    expect(pressIsTap('ios', at, { x: 0, y: 200 })).toBe(true);
  });
});
