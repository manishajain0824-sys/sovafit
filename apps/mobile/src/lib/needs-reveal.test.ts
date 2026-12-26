import { describe, expect, it } from 'vitest';
import { needsReveal } from './needs-reveal';

// The scroll area starts at 20 (under the status bar) and is 600 tall.
const area = { y: 20, height: 600 };

describe('needsReveal', () => {
  it('leaves something that is fully in view alone', () => {
    expect(needsReveal({ y: 300, height: 60 }, area)).toBe(false);
    expect(needsReveal({ y: 20, height: 600 }, area)).toBe(false);
  });
  it('scrolls to something above or below the area, or cut by its edge', () => {
    expect(needsReveal({ y: -400, height: 300 }, area)).toBe(true);
    expect(needsReveal({ y: 10, height: 60 }, area)).toBe(true);
    expect(needsReveal({ y: 600, height: 60 }, area)).toBe(true);
    expect(needsReveal({ y: 900, height: 60 }, area)).toBe(true);
  });
  it('ignores less than a point of rounding', () => {
    expect(needsReveal({ y: 19.6, height: 600.3 }, area)).toBe(false);
  });
});
