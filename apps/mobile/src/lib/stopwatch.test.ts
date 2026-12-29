import { describe, expect, it } from 'vitest';
import { STOPWATCH_IDLE, heldStopwatchPress, lapButtonsStacked, spokenSeconds, STOPWATCH_HELD_IDLE, stopwatchLabel, stopwatchOf, stopwatchSideButton, stopwatchLap, stopwatchLapRows, stopwatchLaps, stopwatchMs, stopwatchPress, stopwatchReset, stopwatchToggle, SWAP_GUARD_MS, type Stopwatch } from './stopwatch';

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

// Laps (MJ, 28 Dec 2026: "We need the option of laps here"; feedback/2026-12-28-stopwatch-laps/APPROVED.md).
describe('stopwatch laps', () => {
  /** Starts at 0 and taps Lap at each of these clock times (ms). */
  const lapped = (...at: number[]): Stopwatch => at.reduce((w, t) => stopwatchLap(w, t), stopwatchToggle(STOPWATCH_IDLE, 0));
  const table = (w: Stopwatch, now: number) => stopwatchLapRows(w, now).map((r) => `${r.n} ${r.time} ${r.total}${r.current ? ' *' : ''}`);

  it('no lap tapped: no rows, so the big time stays centred', () => {
    expect(stopwatchLapRows(stopwatchToggle(STOPWATCH_IDLE, 0), 22_000)).toEqual([]);
    expect(stopwatchLapRows(STOPWATCH_IDLE, 5_000)).toEqual([]);
  });
  it('the drawing: three taps, newest first, the lap being timed on top and counting', () => {
    const w = lapped(47_000, 93_000, 137_000);
    expect(table(w, 151_000)).toEqual(['4 0:14 2:31 *', '3 0:44 2:17', '2 0:46 1:33', '1 0:47 0:47']);
    expect(table(w, 152_000)[0]).toBe('4 0:15 2:32 *');
  });
  it('paused: the same rows, none marked as counting; Resume counts on in the top row', () => {
    const paused = stopwatchToggle(lapped(47_000, 93_000, 137_000), 151_000);
    expect(table(paused, 999_000)).toEqual(['4 0:14 2:31', '3 0:44 2:17', '2 0:46 1:33', '1 0:47 0:47']);
    const again = stopwatchToggle(paused, 1_000_000);
    expect(table(again, 1_002_000)[0]).toBe('4 0:16 2:33 *');
    expect(stopwatchLaps(again)).toEqual([47_000, 93_000, 137_000]);
  });
  it('Time is the difference of the shown whole seconds, so the Time column always adds up to Total', () => {
    const w = lapped(1_999, 3_000, 61_400, 3_661_900);
    const rows = stopwatchLapRows(stopwatchToggle(w, 3_700_500), 0);
    expect(rows.map((r) => r.time)).toEqual(['0:39', '1:00:00', '0:58', '0:02', '0:01']);
    expect(rows[0].total).toBe('1:01:40');
    expect(rows[1].total).toBe('1:01:01');
  });
  it('a second Lap tap under 1 second after the last one is ignored (a double tap, no 0:00 rows)', () => {
    const one = lapped(47_000);
    expect(stopwatchLap(one, 47_300)).toBe(one);
    expect(stopwatchLap(one, 47_999)).toBe(one);
    expect(stopwatchLaps(stopwatchLap(one, 48_000))).toEqual([47_000, 48_000]);
    expect(stopwatchLap(stopwatchToggle(STOPWATCH_IDLE, 0), 900)).toEqual(stopwatchToggle(STOPWATCH_IDLE, 0));
    for (const r of stopwatchLapRows(stopwatchToggle(lapped(1_000, 2_000, 3_000), 9_000), 0)) expect(r.time).not.toBe('0:00');
  });
  it('Lap does nothing while paused or not started', () => {
    expect(stopwatchLap(STOPWATCH_IDLE, 5_000)).toBe(STOPWATCH_IDLE);
    const paused = stopwatchToggle(lapped(47_000), 60_000);
    expect(stopwatchLap(paused, 90_000)).toBe(paused);
  });
  it('Lap in the same second as Pause: the lap is kept and no 0:00 row is shown under the paused time', () => {
    const paused = stopwatchPress(stopwatchPress(lapped(47_000), 'lap', 93_000), 'toggle', 93_400);
    expect(table(paused, 0)).toEqual(['2 0:46 1:33', '1 0:47 0:47']);
    expect(stopwatchLabel(stopwatchMs(paused, 0))).toBe('1:33');
    // Resume: lap 3 is timed from the mark, not from the pause.
    expect(table(stopwatchPress(paused, 'toggle', 200_000), 202_000)[0]).toBe('3 0:02 1:35 *');
  });
  it('the app in the background, or the view closed: laps and time come from the clock, nothing is lost', () => {
    const w = lapped(47_000);
    expect(table(w, 47_000 + 600_000)).toEqual(['2 10:00 10:47 *', '1 0:47 0:47']);
  });
  it('the clock set back while it runs: nothing negative, and no lap until the time has passed the last mark', () => {
    const w = lapped(47_000);
    expect(table(w, 10_000)).toEqual(['2 0:00 0:47 *', '1 0:47 0:47']);
    expect(stopwatchLap(w, 10_000)).toBe(w);
  });
  it('Reset clears time and laps', () => {
    const paused = stopwatchPress(lapped(47_000, 93_000), 'toggle', 100_000);
    const cleared = stopwatchPress(paused, 'reset', 105_000);
    expect(stopwatchMs(cleared, 200_000)).toBe(0);
    expect(stopwatchLaps(cleared)).toEqual([]);
    expect(stopwatchLapRows(cleared, 200_000)).toEqual([]);
    expect(cleared.since).toBeNull();
  });
  it('a state saved by a version without laps, or with something else there, has no laps and does not crash', () => {
    const old = { since: 1_000, carried: 500 } as Stopwatch;
    expect(stopwatchLaps(old)).toEqual([]);
    expect(stopwatchLapRows(old, 9_000)).toEqual([]);
    expect(stopwatchLaps(stopwatchLap(old, 9_000))).toEqual([8_500]);
    expect(stopwatchMs(stopwatchToggle(old, 9_000), 0)).toBe(8_500);
    for (const junk of [null, 'x', 7, {}, [NaN, -5, '3', null, 2_000]]) {
      const w = { since: null, carried: 9_000, laps: junk } as unknown as Stopwatch;
      expect(stopwatchLaps(w)).toEqual(Array.isArray(junk) ? [2_000] : []);
      expect(() => stopwatchLapRows(w, 0)).not.toThrow();
    }
  });
});

describe('stopwatch buttons: a button that has just changed under the finger ignores a tap for a moment', () => {
  const running = stopwatchLap(stopwatchToggle(STOPWATCH_IDLE, 0), 47_000);
  it('Pause turns Lap into Reset: a Lap tap landing just after the pause does not clear the laps', () => {
    const paused = stopwatchPress(running, 'toggle', 60_000);
    expect(stopwatchPress(paused, 'reset', 60_000 + SWAP_GUARD_MS - 1)).toBe(paused);
    expect(stopwatchLaps(stopwatchPress(paused, 'reset', 60_000 + SWAP_GUARD_MS))).toEqual([]);
  });
  it('Reset turns into a full-width Start: a double tap on Reset does not start it again', () => {
    const cleared = stopwatchPress(stopwatchPress(running, 'toggle', 60_000), 'reset', 70_000);
    expect(stopwatchPress(cleared, 'reset', 70_100)).toBe(cleared);
    expect(stopwatchPress(cleared, 'toggle', 70_100)).toBe(cleared);
    expect(stopwatchPress(cleared, 'toggle', 70_000 + SWAP_GUARD_MS).since).toBe(70_000 + SWAP_GUARD_MS);
  });
  it('Pause and Resume themselves are never held back, and Reset does nothing while it runs', () => {
    const paused = stopwatchPress(running, 'toggle', 60_000);
    expect(stopwatchPress(paused, 'toggle', 60_050).since).toBe(60_050);
    expect(stopwatchPress(running, 'reset', 60_000)).toBe(running);
    expect(stopwatchPress(STOPWATCH_IDLE, 'toggle', 5).since).toBe(5);
  });
  it('a clock set back does not hold the buttons for ever', () => {
    const paused = stopwatchPress(running, 'toggle', 60_000);
    expect(stopwatchLaps(stopwatchPress(paused, 'reset', 1_000))).toEqual([]);
  });
});

describe('lap rows for VoiceOver', () => {
  it('reads a finished lap as "Lap 3, 44 seconds, total 2 minutes 17 seconds"', () => {
    const w = [47_000, 93_000, 137_000].reduce((x, t) => stopwatchLap(x, t), stopwatchToggle(STOPWATCH_IDLE, 0));
    const rows = stopwatchLapRows(w, 151_000);
    expect(rows[1].spoken).toBe('Lap 3, 44 seconds, total 2 minutes 17 seconds');
    expect(rows[3].spoken).toBe('Lap 1, 47 seconds, total 47 seconds');
  });
  it('the lap being timed carries no time while it counts (it would be read out every second), and its time once paused', () => {
    const w = stopwatchLap(stopwatchToggle(STOPWATCH_IDLE, 0), 47_000);
    expect(stopwatchLapRows(w, 61_000)[0].spoken).toBe('Lap 2, being timed');
    expect(stopwatchLapRows(w, 62_000)[0].spoken).toBe('Lap 2, being timed');
    expect(stopwatchLapRows(stopwatchToggle(w, 61_000), 0)[0].spoken).toBe('Lap 2, 14 seconds, total 1 minute 1 second');
  });
  it('spoken times', () => {
    expect(spokenSeconds(0)).toBe('0 seconds');
    expect(spokenSeconds(1)).toBe('1 second');
    expect(spokenSeconds(60)).toBe('1 minute');
    expect(spokenSeconds(137)).toBe('2 minutes 17 seconds');
    expect(spokenSeconds(3_661)).toBe('1 hour 1 minute 1 second');
    expect(spokenSeconds(7_200)).toBe('2 hours');
  });
});

describe('the stopwatch belongs to one workout', () => {
  const used = [1_000, 48_000].reduce((h, t, i) => heldStopwatchPress(h, 'workout-a', i === 0 ? 'toggle' : 'lap', t), STOPWATCH_HELD_IDLE);
  it('keeps time and laps for its own workout (Close, other steps, the background)', () => {
    expect(stopwatchLaps(stopwatchOf(used, 'workout-a'))).toEqual([47_000]);
    expect(stopwatchMs(stopwatchOf(used, 'workout-a'), 61_000)).toBe(60_000);
  });
  it('the same screen showing another workout: not started, no laps', () => {
    expect(stopwatchOf(used, 'workout-b')).toBe(STOPWATCH_IDLE);
    expect(stopwatchLapRows(stopwatchOf(used, 'workout-b'), 99_000)).toEqual([]);
  });
  it('a tap under the other workout starts a fresh one and drops the old laps for good', () => {
    const b = heldStopwatchPress(used, 'workout-b', 'toggle', 70_000);
    expect(b).toEqual({ owner: 'workout-b', watch: { since: 70_000, carried: 0 } });
    expect(stopwatchOf(b, 'workout-a')).toBe(STOPWATCH_IDLE);
  });
  it('an ignored tap changes nothing (no redraw)', () => {
    expect(heldStopwatchPress(used, 'workout-a', 'lap', 48_200)).toBe(used);
    expect(heldStopwatchPress(used, 'workout-a', 'reset', 50_000)).toBe(used);
  });
});

describe('the buttons beside the time', () => {
  it('Lap while it runs, Reset while paused with time on it, none before Start', () => {
    expect(stopwatchSideButton(true, 5_000)).toEqual({ id: 'lap', label: 'Lap' });
    expect(stopwatchSideButton(false, 5_000)).toEqual({ id: 'reset', label: 'Reset' });
    expect(stopwatchSideButton(false, 0)).toBeNull();
  });
  it('side by side, stacked from the accessibility text sizes (and sooner only on a screen narrower than an iPhone)', () => {
    expect(lapButtonsStacked(1, 375)).toBe(false);
    expect(lapButtonsStacked(1.5, 430)).toBe(true);
    expect(lapButtonsStacked(1.3, 320)).toBe(true);
    expect(lapButtonsStacked(1.3, 375)).toBe(false);
  });
});
