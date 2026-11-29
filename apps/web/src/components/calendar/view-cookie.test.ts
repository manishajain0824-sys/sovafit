import { describe, expect, it } from 'vitest';
import { openFromCookie, viewFromCookie } from './view-cookie';

describe('viewFromCookie', () => {
  it("reads this coach's view", () => {
    expect(viewFromCookie('c1:4w', 'c1')).toBe('4w');
    expect(viewFromCookie('c1:month', 'c1')).toBe('month');
  });
  it("ignores another coach's view, an unknown view and a missing cookie", () => {
    expect(viewFromCookie('c2:4w', 'c1')).toBeNull();
    expect(viewFromCookie('c1:3w', 'c1')).toBeNull();
    expect(viewFromCookie('4w', 'c1')).toBeNull();
    expect(viewFromCookie(undefined, 'c1')).toBeNull();
  });
});

describe('openFromCookie', () => {
  it("reads this coach's open or closed phone calendar", () => {
    expect(openFromCookie('c1:open', 'c1')).toBe(true);
    expect(openFromCookie('c1:closed', 'c1')).toBe(false);
  });
  it("ignores another coach's choice, garbage and a missing cookie", () => {
    expect(openFromCookie('c2:open', 'c1')).toBeNull();
    expect(openFromCookie('c1:maybe', 'c1')).toBeNull();
    expect(openFromCookie('open', 'c1')).toBeNull();
    expect(openFromCookie(undefined, 'c1')).toBeNull();
  });
});
