import { describe, expect, it } from 'vitest';
import { TIME_WHEEL_REFOCUS_MS, timeWheelShouldOpen } from './time-wheel-open';

describe('timeWheelShouldOpen', () => {
  it('opens on a first tap', () => {
    expect(timeWheelShouldOpen({ now: 1000, open: false, closedAt: null })).toBe(true);
  });
  it('does not reopen while already open', () => {
    expect(timeWheelShouldOpen({ now: 1000, open: true, closedAt: null })).toBe(false);
  });
  it('ignores the focus iOS hands back to the box as the sheet closes (one tap closes)', () => {
    expect(timeWheelShouldOpen({ now: 5100, open: false, closedAt: 5000 })).toBe(false);
  });
  it('opens again on a real tap after the sheet is gone', () => {
    expect(timeWheelShouldOpen({ now: 5000 + TIME_WHEEL_REFOCUS_MS + 1, open: false, closedAt: 5000 })).toBe(true);
  });
});
