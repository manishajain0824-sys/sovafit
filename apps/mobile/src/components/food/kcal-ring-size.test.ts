import { describe, expect, it } from 'vitest';
import { RING, ringSize } from './kcal-ring-size';

describe('ringSize', () => {
  it('is the base size at normal text and never smaller', () => {
    expect(ringSize(1)).toBe(RING);
    expect(ringSize(0.8)).toBe(RING);
  });
  it('grows with text size, capped', () => {
    expect(ringSize(1.3)).toBe(166);
    expect(ringSize(3)).toBe(192);
  });
  it('ignores a bad scale', () => {
    expect(ringSize(NaN)).toBe(RING);
  });
});
