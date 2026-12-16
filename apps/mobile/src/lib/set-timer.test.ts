import { describe, expect, it } from 'vitest';
import { SET_TIMER_IDLE, setTimerDone, setTimerLeft, setTimerStart } from './set-timer';

describe('set timer', () => {
  it('counts down from the clock and is done at zero', () => {
    const t = setTimerStart(60, 1_000);
    expect(t).toEqual({ endsAt: 61_000, total: 60 });
    expect(setTimerLeft(t, 1_000)).toBe(60);
    expect(setTimerLeft(t, 60_500)).toBe(1);
    expect(setTimerDone(t, 60_999)).toBe(false);
    expect(setTimerDone(t, 61_000)).toBe(true);
    expect(setTimerLeft(t, 99_000)).toBe(0);
  });
  it('a zero time starts nothing; idle is never done', () => {
    expect(setTimerStart(0, 5)).toBe(SET_TIMER_IDLE);
    expect(setTimerDone(SET_TIMER_IDLE, 1e12)).toBe(false);
    expect(setTimerLeft(SET_TIMER_IDLE, 5)).toBe(0);
  });
});
