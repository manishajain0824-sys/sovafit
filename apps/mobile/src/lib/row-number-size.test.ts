import { describe, expect, it } from 'vitest';
import { rowNumberSize, tableNumberSize } from './superset-table';

// Box widths seen on phones: ~84 pt for a weight × reps row on a regular iPhone, ~62 pt for a four-box cardio row on a
// regular iPhone, ~50 pt on an iPhone SE.
describe('rowNumberSize', () => {
  it('keeps the logging size whenever every number fits, so ordinary rows look exactly as before', () => {
    expect(rowNumberSize(['132.5', '12'], 84, 24, 1)).toBe(24);
    expect(rowNumberSize(['60', '8'], 62, 24, 1)).toBe(24);
    // The unknown width of the first layout, and empty boxes, never shrink anything.
    expect(rowNumberSize(['30:00'], 0, 24, 1)).toBe(24);
    expect(rowNumberSize(['', ''], 62, 24, 1)).toBe(24);
  });

  it('shrinks the whole row, one size for every box, only when a number would not fit', () => {
    const size = rowNumberSize(['30:00', '3.2', '6'], 62, 24, 1);
    expect(size).toBeLessThan(24);
    expect(size).toBe(tableNumberSize('30:00', 62, 24));
    // The same size whichever box holds the long number.
    expect(rowNumberSize(['6', '3.2', '30:00'], 62, 24, 1)).toBe(size);
    // It fits once shrunk: five characters at the new size fit the box with its padding.
    expect(5 * 0.56 * size + 8).toBeLessThanOrEqual(62);
  });

  it('works the fit out at the phone text size and gives the size back unscaled', () => {
    // At 1.4× text, "132.5" no longer fits an 84 pt box at 24 pt (it draws at 33.6 pt).
    const big = rowNumberSize(['132.5', '12'], 84, 24, 1.4);
    expect(big).toBeLessThan(24);
    expect(5 * 0.56 * big * 1.4 + 8).toBeLessThanOrEqual(84 + 0.01);
    // A short number still fits at 1.4×: unchanged.
    expect(rowNumberSize(['8', '12'], 84, 24, 1.4)).toBe(24);
    // A bad scale reads as 1.
    expect(rowNumberSize(['132.5'], 84, 24, 0)).toBe(24);
  });

  it('never draws below 12 pt on screen', () => {
    expect(rowNumberSize(['1:02:05'], 40, 24, 1)).toBe(12);
    expect(rowNumberSize(['1:02:05'], 40, 24, 1.4) * 1.4).toBeCloseTo(12);
  });
});
