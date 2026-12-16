import { describe, expect, it } from 'vitest';
import { dragIndex, dragShift } from './drag-reorder';

// Four rows, 64 pt each except the third (80 pt: a two-line name).
const rows = [
  { y: 0, height: 64 },
  { y: 64, height: 64 },
  { y: 128, height: 80 },
  { y: 208, height: 64 },
];

describe('dragIndex (where a dragged row lands: its centre over another row)', () => {
  it('stays put until its centre passes the next row’s middle', () => {
    expect(dragIndex(rows, 0, 0)).toBe(0);
    expect(dragIndex(rows, 0, 60)).toBe(0);
    expect(dragIndex(rows, 0, 70)).toBe(1);
    expect(dragIndex(rows, 0, 150)).toBe(2);
    expect(dragIndex(rows, 3, -60)).toBe(3);
    expect(dragIndex(rows, 3, -80)).toBe(2);
    expect(dragIndex(rows, 3, -200)).toBe(1);
    expect(dragIndex(rows, 3, -210)).toBe(0);
  });
  it('clamps past either end', () => {
    expect(dragIndex(rows, 1, 5000)).toBe(3);
    expect(dragIndex(rows, 1, -5000)).toBe(0);
  });
  it('no rows measured: stays put', () => {
    expect(dragIndex([], 0, 100)).toBe(0);
  });
});

describe('dragShift (the other rows make room)', () => {
  it('rows between the old and new place move by the dragged row’s height; others stay', () => {
    // Row 0 dragged to 2: rows 1 and 2 move up by 64.
    expect([0, 1, 2, 3].map((i) => dragShift(rows, i, 0, 2))).toEqual([0, -64, -64, 0]);
    // Row 3 dragged to 1: rows 1 and 2 move down by 64.
    expect([0, 1, 2, 3].map((i) => dragShift(rows, i, 3, 1))).toEqual([0, 64, 64, 0]);
    // Not moved: nothing shifts.
    expect([0, 1, 2, 3].map((i) => dragShift(rows, i, 2, 2))).toEqual([0, 0, 0, 0]);
  });
});
