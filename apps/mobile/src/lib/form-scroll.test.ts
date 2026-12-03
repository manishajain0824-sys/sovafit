import { describe, expect, it } from 'vitest';
import { chipRows, formScrollTarget } from './form-scroll';

// An iPhone SE-like "Log a metric" with the number pad up: the "What" heading, three chip rows (44 pt, 8 pt apart),
// then the value field, the date row and the last value. The scroll area between the header and Save is 265 pt.
const heading = { top: 4, bottom: 24 };
const rows = [
  { top: 34, bottom: 78 },
  { top: 86, bottom: 130 },
  { top: 138, bottom: 182 },
];
const se = { viewport: 265, contentHeight: 430, blocks: [heading, ...rows], mustShowBottom: 288, edge: 4 };

describe('formScrollTarget (Log a metric with the keyboard up)', () => {
  it('keeps the selected chip row in view instead of scrolling to the end (the SE: "Weight" went under the header)', () => {
    // End would be 165: inside the last row's 44 pt with "Weight" (row 1) long gone.
    expect(formScrollTarget({ ...se, keep: 1 })).toEqual({ offset: 30, extraBottom: 0 });
  });

  it('scrolls to the end when the selected row stays in view there', () => {
    expect(formScrollTarget({ ...se, contentHeight: 400, keep: 3 })).toEqual({ offset: 134, extraBottom: 0 });
  });

  it('never leaves a sliver of a chip row at the top: moves just past it, adding room at the end', () => {
    // End = 125: 5 pt of the middle row would show. Selected: the last row, so moving past the middle one is fine.
    expect(formScrollTarget({ ...se, contentHeight: 390, keep: 3 })).toEqual({ offset: 134, extraBottom: 9 });
  });

  it('stops at the selected row when the end would push it under the header', () => {
    // Selected: the middle row, so the scroll stops at its top rather than the end (125).
    expect(formScrollTarget({ ...se, contentHeight: 390, keep: 2 })).toEqual({ offset: 82, extraBottom: 0 });
  });

  it('never cuts the "What" heading either', () => {
    // End = 10 would cut the heading: moves just past it.
    expect(formScrollTarget({ ...se, contentHeight: 275, mustShowBottom: 200, keep: null })).toEqual({ offset: 28, extraBottom: 18 });
  });

  it('lets the value field win when neither clean edge fits (a very small screen)', () => {
    // The field forces at least 100 (inside the selected middle row): past it hides the row, before it hides the field.
    expect(formScrollTarget({ ...se, mustShowBottom: 365, keep: 2 })).toEqual({ offset: 100, extraBottom: 0 });
  });

  it('keeps the value field above the keyboard first, when both do not fit', () => {
    // A tiny scroll area: the field needs at least 188; the selected first row would need 30 at most.
    const tight = { ...se, viewport: 100, mustShowBottom: 288 };
    expect(formScrollTarget({ ...tight, keep: 1 }).offset).toBe(188);
  });

  it('does not scroll when everything fits', () => {
    expect(formScrollTarget({ ...se, viewport: 500, keep: 1 })).toEqual({ offset: 0, extraBottom: 0 });
  });
});

describe('chipRows', () => {
  it('groups wrapped chips into rows in content coordinates', () => {
    const chips = [
      { y: 0, height: 44 },
      { y: 0, height: 44 },
      { y: 52, height: 44 },
      { y: 104, height: 46 },
      { y: 52, height: 44 },
    ];
    expect(chipRows(chips, 34)).toEqual([
      { top: 34, bottom: 78 },
      { top: 86, bottom: 130 },
      { top: 138, bottom: 184 },
    ]);
  });
});
