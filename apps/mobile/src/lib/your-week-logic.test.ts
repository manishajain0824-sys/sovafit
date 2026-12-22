import { describe, expect, it } from 'vitest';
import { planWeekDates as weekDates } from '@caltracker/shared';
import { gridState, weekRangeLabel } from './your-week-logic';

describe('your week dates', () => {
  it('is Monday to Sunday around the day', () => {
    const d = weekDates('2026-12-17');
    expect(d[0]).toBe('2026-12-14');
    expect(d[6]).toBe('2026-12-20');
  });
  it('writes the range, with both months when it crosses a month end', () => {
    expect(weekRangeLabel(weekDates('2026-12-17'))).toBe('14 to 20 Dec');
    expect(weekRangeLabel(weekDates('2026-12-30'))).toBe('28 Dec to 3 Jan');
  });
  it('a meal still to come is upcoming, not "Not logged"', () => {
    expect(gridState('not_logged', '2026-12-19', '2026-12-18')).toBe('upcoming');
    expect(gridState('not_logged', '2026-12-18', '2026-12-18')).toBe('not_logged');
    expect(gridState('swapped', '2026-12-19', '2026-12-18')).toBe('swapped');
  });
});
