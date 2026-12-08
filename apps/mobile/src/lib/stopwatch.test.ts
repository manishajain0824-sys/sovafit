import { describe, expect, it } from 'vitest';
import { STOPWATCH_IDLE, stopwatchLabel, stopwatchMs, stopwatchReset, stopwatchToggle } from './stopwatch';

describe('stopwatch (logger: time an exercise, coach feedback 8 Dec)', () => {
  it('starts, keeps counting from the clock, pauses and carries on from where it stopped', () => {
    const running = stopwatchToggle(STOPWATCH_IDLE, 1_000);
    expect(running.since).toBe(1_000);
    expect(stopwatchMs(running, 13_500)).toBe(12_500);
    const paused = stopwatchToggle(running, 13_500);
    expect(paused).toEqual({ since: null, carried: 12_500 });
    expect(stopwatchMs(paused, 99_000)).toBe(12_500);
    const again = stopwatchToggle(paused, 20_000);
    expect(stopwatchMs(again, 22_000)).toBe(14_500);
  });
  it('reset goes back to 0:00 and stops', () => {
    expect(stopwatchReset()).toEqual(STOPWATCH_IDLE);
    expect(stopwatchMs(STOPWATCH_IDLE, 5_000)).toBe(0);
  });
  it('never counts backwards (a clock change)', () => {
    expect(stopwatchMs({ since: 10_000, carried: 0 }, 9_000)).toBe(0);
  });
  it('labels: m:ss under an hour, h:mm:ss after', () => {
    expect(stopwatchLabel(0)).toBe('0:00');
    expect(stopwatchLabel(9_999)).toBe('0:09');
    expect(stopwatchLabel(75_000)).toBe('1:15');
    expect(stopwatchLabel(3_600_000 + 61_000)).toBe('1:01:01');
  });
});
