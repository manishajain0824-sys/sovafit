import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CLOCK_MAX_MINUTES, ClockWheel, indexAt, joinClock, splitClock } from './clock-wheel';

describe('the m:ss wheel', () => {
  it('splits a time into its minutes and seconds columns', () => {
    expect(splitClock(null)).toEqual({ minutes: 0, seconds: 0 });
    expect(splitClock(15)).toEqual({ minutes: 0, seconds: 15 });
    expect(splitClock(90)).toEqual({ minutes: 1, seconds: 30 });
    expect(splitClock(605)).toEqual({ minutes: 10, seconds: 5 });
    // Longer than the minutes column: the wheel stops at its last minute (typing still takes any time).
    expect(splitClock(2 * 3600)).toEqual({ minutes: CLOCK_MAX_MINUTES, seconds: 0 });
  });

  it('joins the two columns back into seconds', () => {
    expect(joinClock(0, 45)).toBe(45);
    expect(joinClock(2, 0)).toBe(120);
    expect(joinClock(10, 5)).toBe(605);
  });

  it('reads the row centred in a column from its scroll position', () => {
    expect(indexAt(0, 36, 60)).toBe(0);
    expect(indexAt(36 * 15, 36, 60)).toBe(15);
    // Part way between rows: the nearer one.
    expect(indexAt(36 * 15 + 20, 36, 60)).toBe(16);
    // Overscroll stays inside the column.
    expect(indexAt(-50, 36, 60)).toBe(0);
    expect(indexAt(36 * 99, 36, 60)).toBe(59);
  });

  it('shows a minutes and a seconds column with the current time picked', () => {
    const html = renderToStaticMarkup(<ClockWheel value={90} label="Duration" onPick={() => {}} />);
    expect(html).toContain('aria-label="Duration minutes"');
    expect(html).toContain('aria-label="Duration seconds"');
    // Minute 1 and second 30 are the picked rows.
    const picked = [...html.matchAll(/data-value="(\d+)" aria-selected="true"/g)].map((m) => m[1]);
    expect(picked).toEqual(['1', '30']);
  });
});
