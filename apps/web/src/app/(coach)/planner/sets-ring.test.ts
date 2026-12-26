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
  it('a very small working share still shows: its arc is never shorter than the gap', () => {
    const a = ringArcs(1, 1000, 100, 4);
    expect(a.working).toEqual({ start: 2, length: 4 });
    expect(a.other).toEqual({ start: 10, length: 88 });
  });
  it('a very small rest still shows, and the two arcs and gaps always fill the ring', () => {
    const a = ringArcs(999, 1000, 100, 4);
    expect(a.other!.length).toBe(4);
    expect(a.working!.length + a.other!.length + 2 * 4).toBe(100);
    expect(a.other!.start).toBe(a.working!.start + a.working!.length + 4);
  });
});
