import { describe, expect, it } from 'vitest';
import { ringArcs } from './sets-ring';

describe('ringArcs', () => {
  it('splits working and the rest with a gap at each join', () => {
    const a = ringArcs(75, 100, 100, 4);
    expect(a.working).toEqual({ start: 2, length: 71 });
    expect(a.other).toEqual({ start: 77, length: 21 });
  });
  it('draws no arcs for no sets', () => {
    expect(ringArcs(0, 0, 100, 4)).toEqual({ working: null, other: null });
  });
  it('draws one full ring, no gap, when everything is working', () => {
    expect(ringArcs(12, 12, 100, 4)).toEqual({ working: { start: 0, length: 100 }, other: null });
  });
  it('draws one full ring when nothing is working', () => {
    expect(ringArcs(0, 6, 100, 4)).toEqual({ working: null, other: { start: 0, length: 100 } });
  });
  it('never gives an arc a negative length', () => {
    const a = ringArcs(1, 1000, 100, 4);
    expect(a.working!.length).toBe(0);
    expect(a.other!.length).toBeGreaterThan(90);
  });
});
