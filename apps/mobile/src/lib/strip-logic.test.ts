import { describe, expect, it } from 'vitest';
import { stripLanding, stripOffset, stripStartWidth } from './strip-logic';

describe('strip', () => {
  it('draws at once: the window width capped to the column, never 0 on a real screen', () => {
    expect(stripStartWidth(402, 480)).toBe(402);
    expect(stripStartWidth(820, 560)).toBe(560);
    expect(stripStartWidth(0, 560)).toBe(0);
  });
  it('sits one page in when there is a previous exercise', () => {
    expect(stripOffset(402, true)).toBe(402);
    expect(stripOffset(402, false)).toBe(0);
  });
  it('a swipe lands on the previous, the next, or back on the current exercise', () => {
    expect(stripLanding(0, 402, true, true)).toBe(-1);
    expect(stripLanding(804, 402, true, true)).toBe(1);
    expect(stripLanding(402, 402, true, true)).toBe(0);
    expect(stripLanding(402, 402, false, true)).toBe(1);
    expect(stripLanding(0, 402, false, true)).toBe(0);
    expect(stripLanding(100, 0, true, true)).toBe(0);
  });
});
