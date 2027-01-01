import { describe, expect, it } from 'vitest';
import { NEW_YEAR_LEAVE_MS, NEW_YEAR_MS, digitFrames, glowFrames, newYearPieces, owlFrames, wordFrames, type Frames } from './new-year-show';

const all = (): Frames[] => [...newYearPieces().map((p) => p.frames), owlFrames(), glowFrames(), ...[0, 1, 2, 3].map(digitFrames), wordFrames(0), wordFrames(1)];

describe('Happy New Year greeting: the choreography', () => {
  it('gives the phone tracks it can play: whole clock, times going up, a value at every time', () => {
    for (const f of all()) {
      expect(f.t[0]).toBe(0);
      expect(f.t[f.t.length - 1]).toBe(NEW_YEAR_MS);
      expect(f.t.every((t, i) => i === 0 || t > f.t[i - 1])).toBe(true);
      for (const k of ['x', 'y', 's', 'sx', 'r', 'o'] as const) {
        expect(f[k]).toHaveLength(f.t.length);
        expect(f[k].every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('stays light enough for a phone', () => {
    expect(newYearPieces().length).toBeLessThanOrEqual(260);
  });

  it('is the same show every time', () => {
    expect(newYearPieces()).toEqual(newYearPieces());
  });

  it('takes about four seconds', () => {
    expect(NEW_YEAR_LEAVE_MS).toBe(4000);
    expect(NEW_YEAR_MS).toBe(4400);
  });
});
