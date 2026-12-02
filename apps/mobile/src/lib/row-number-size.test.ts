import { describe, expect, it } from 'vitest';
import { numberWidthEm, ROW_BOX_PAD, rowBoxes, rowNumberSize, TIGHT_BOX_PAD, tightHeading, tightHeadingSize } from './superset-table';

describe('classic cardio headings', () => {
  it('go on two short lines', () => {
    expect(['TIME', 'DIST (MI)', 'INCLINE %', 'LEVEL', 'DIST (KM)'].map(tightHeading)).toEqual(['TIME', 'DIST\nMI', 'INCL\n%', 'LVL', 'DIST\nKM']);
  });

  it('share one size: the caption size when every line fits, else what the longest line needs', () => {
    expect(tightHeadingSize(['TIME', 'DIST\nMI', 'INCL\n%'], [60, 40, 40], 12, 1)).toBe(12);
    // iPhone SE: ~33 pt narrow boxes. Every heading gets the same size, and it stays readable.
    const se = tightHeadingSize(['TIME', 'DIST\nMI', 'INCL\n%'], [49, 33, 33], 12, 1);
    expect(se).toBeGreaterThanOrEqual(9);
    expect(se).toBeLessThanOrEqual(12);
    // Large text: drawn at the same size on screen, given back unscaled.
    expect(tightHeadingSize(['TIME', 'DIST\nMI', 'INCL\n%'], [49, 33, 33], 12, 1.4) * 1.4).toBeCloseTo(se, 0);
    // Unknown widths: the caption size.
    expect(tightHeadingSize(['TIME'], [0], 12, 1)).toBe(12);
  });
});

describe('classic rows of three or more boxes (rowBoxes)', () => {
  it('keeps two-box rows as they were, and widens the time box of a cardio row', () => {
    expect(rowBoxes(['weight', 'reps'])).toEqual({ flex: [1, 1], tight: false });
    expect(rowBoxes(['duration', 'distance', 'incline'])).toEqual({ flex: [1.5, 1, 1], tight: true });
    expect(rowBoxes(['duration', 'distance'])).toEqual({ flex: [1, 1], tight: false });
  });

  it('fits "30:00" on one line in the iPhone SE classic cardio row (about 115 pt for three boxes)', () => {
    // 115 pt over 3.5 shares: a 1-wide box is ~33 pt, the time box ~49 pt.
    const unit = 115 / 3.5;
    const { flex } = rowBoxes(['duration', 'distance', 'incline']);
    const size = rowNumberSize(['30:00', '3.2', '12.5'], unit, 20, 1, { flex, pad: TIGHT_BOX_PAD });
    expect(size).toBeGreaterThanOrEqual(13);
    expect(numberWidthEm('30:00') * size).toBeLessThanOrEqual(unit * 1.5 - TIGHT_BOX_PAD);
    expect(numberWidthEm('12.5') * size).toBeLessThanOrEqual(unit - TIGHT_BOX_PAD);
  });
});

// Box widths seen on phones (screenshots, 2 Dec): ~84 pt for a weight × reps box on a regular iPhone, ~62 pt for an
// iPhone SE box (20 pt numbers there) and for a four-box cardio row.
describe('numberWidthEm', () => {
  it('measures each character of the logging font: narrow "1", ":" and "."', () => {
    expect(numberWidthEm('30:00')).toBeCloseTo(2.883, 3);
    expect(numberWidthEm('132.5')).toBeCloseTo(2.451, 3);
    expect(numberWidthEm('11')).toBeCloseTo(0.72, 3);
    expect(numberWidthEm('BW')).toBeCloseTo(1.4, 3);
    expect(numberWidthEm('')).toBe(0);
  });
});

describe('rowNumberSize', () => {
  it('keeps the logging size whenever every number fits, so ordinary tables look exactly as before', () => {
    expect(rowNumberSize(['132.5', '12', '135', '10'], 84, 24, 1)).toBe(24);
    // iPhone SE: "132.5" at the narrow 20 pt still fits its 62 pt box.
    expect(rowNumberSize(['132.5', '12'], 62, 20, 1)).toBe(20);
    // The unknown width of the first layout, and empty boxes, never shrink anything.
    expect(rowNumberSize(['30:00'], 0, 24, 1)).toBe(24);
    expect(rowNumberSize(['', ''], 62, 24, 1)).toBe(24);
  });

  it('shrinks every box together, only as far as the widest number needs', () => {
    // "30:00" at 20 pt is ~57.7 pt: more than the 50 pt a 62 pt box leaves. 17 pt fits.
    const size = rowNumberSize(['30:00', '3.2', '6'], 62, 20, 1);
    expect(size).toBe(17);
    expect(numberWidthEm('30:00') * size).toBeLessThanOrEqual(62 - ROW_BOX_PAD);
    expect(rowNumberSize(['6', '3.2', '30:00'], 62, 20, 1)).toBe(size);
  });

  it('works the fit out at the phone text size and gives the size back unscaled', () => {
    // At 1.4× text "132.5" draws ~82 pt at 24 pt: more than the 72 pt an 84 pt box leaves.
    const big = rowNumberSize(['132.5', '12'], 84, 24, 1.4);
    expect(big).toBeLessThan(24);
    expect(numberWidthEm('132.5') * big * 1.4).toBeLessThanOrEqual(84 - ROW_BOX_PAD);
    // Short numbers still fit at 1.4×: unchanged.
    expect(rowNumberSize(['8', '12'], 84, 24, 1.4)).toBe(24);
    // A bad scale reads as 1.
    expect(rowNumberSize(['132.5'], 84, 24, 0)).toBe(24);
  });

  it('never draws below 12 pt on screen', () => {
    expect(rowNumberSize(['1:02:05'], 40, 24, 1)).toBe(12);
    expect(rowNumberSize(['1:02:05'], 40, 24, 1.4) * 1.4).toBeCloseTo(12);
  });
});
