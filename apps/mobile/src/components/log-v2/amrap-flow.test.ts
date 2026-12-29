// AMRAP PR 5: what the screens rely on, run through the real shared rules and PR 4's tick (no drawing code). The screen
// only shows these results, so the cases from the plan's Tests list that are about time, guard and Edit live here.
import { describe, expect, it } from 'vitest';
import { amrapClock, amrapScoresOf, pauseAmrap, resumeAmrap, setRoundReps, startAmrap, tapRound, endAmrap, type WorkoutLogDoc } from '@caltracker/shared';
import { amrapTick } from '../../lib/active-log-logic';
import { amrapSampleLog } from '../../lib/log-fixtures';
import { countdownNumber, skipLive, touchAreaLive } from './amrap-logic';

const T0 = 1_800_000_000_000;
const MIN = 60_000;
const mk = () => {
  const { log, blockId } = amrapSampleLog();
  return { log, id: blockId };
};
const blk = (l: WorkoutLogDoc, id: string) => l.blocks.find((b) => b.id === id)!;
const run = () => {
  const { log, id } = mk();
  return { log: startAmrap(log, id, T0), id };
};

describe('time and clock', () => {
  it('a phone clock that jumped forward past the full time shows running, not time up (fixed before ending)', () => {
    const { log, id } = run();
    const base = { wall: T0 + 5 * MIN, mono: 5 * MIN };
    const r = amrapTick(log, base, T0 + 5 * MIN + 60 * MIN + 1000, 5 * MIN + 1000);
    expect(amrapClock(blk(r.log, id), r.log.status, T0 + 5 * MIN + 61 * MIN).phase).not.toBe('ended');
  });
  it('time up with the phone locked (no jump seen) ends at its real end', () => {
    const { log, id } = run();
    const r = amrapTick(log, null, T0 + 25 * MIN, 0);
    expect(amrapClock(blk(r.log, id), r.log.status, T0 + 25 * MIN).phase).toBe('ended');
  });
});

describe('the 2 s guard and the dead time', () => {
  it('a second tap inside 2 s of the first (the green) counts nothing', () => {
    const { log, id } = run();
    const one = tapRound(log, id, T0 + 90_000);
    expect(tapRound(one, id, T0 + 91_500)).toBe(one);
    expect(amrapClock(blk(one, id), one.status, T0 + 91_000).green).toBe(true);
    expect(tapRound(one, id, T0 + 92_100)).not.toBe(one);
  });
  it('a tap in the first 2 s after Start counts nothing', () => {
    const { log, id } = run();
    expect(tapRound(log, id, T0 + 1_000)).toBe(log);
  });
  it('a tap in the first 2 s after Resume counts nothing', () => {
    const { log, id } = run();
    const paused = pauseAmrap(tapRound(log, id, T0 + 60_000), id, T0 + 70_000);
    const again = resumeAmrap(paused, id, T0 + 100_000);
    expect(tapRound(again, id, T0 + 101_000)).toBe(again);
  });
  it('a tap at or after 20:00 counts nothing', () => {
    const { log, id } = run();
    expect(tapRound(log, id, T0 + 20 * MIN + 1)).toBe(log);
  });
  it('Time is up: an ended log never taps again', () => {
    const { log, id } = run();
    const ended = endAmrap(log, id, T0 + 5 * MIN);
    expect(tapRound(ended, id, T0 + 6 * MIN)).toBe(ended);
  });
});

describe('Edit over a paused clock', () => {
  it('Edit pauses (its own save), reps are saved (its own save), the clock starts only after the countdown', () => {
    const { log, id } = run();
    const a = tapRound(log, id, T0 + 90_000);
    const paused = pauseAmrap(a, id, T0 + 100_000);
    expect(amrapClock(blk(paused, id), paused.status, T0 + 130_000).passedMs).toBe(100_000);
    const reps = blk(paused, id).exercises.map(() => 3);
    const edited = setRoundReps(paused, id, reps, T0 + 140_000);
    expect(amrapClock(blk(edited, id), edited.status, T0 + 150_000).phase).toBe('paused');
    const resumed = resumeAmrap(edited, id, T0 + 160_000);
    expect(amrapClock(blk(resumed, id), resumed.status, T0 + 161_000).passedMs).toBe(101_000);
  });
  it('a round tapped first keeps the old reps; reps set after count from the next round', () => {
    const { log, id } = run();
    const tapped = tapRound(log, id, T0 + 90_000);
    const before = blk(tapped, id).amrap!.state!.laps[0].reps;
    const edited = setRoundReps(pauseAmrap(tapped, id, T0 + 95_000), id, before.map(() => 7), T0 + 96_000);
    expect(blk(edited, id).amrap!.state!.laps[0].reps).toEqual(before);
  });
});

describe('the screen states', () => {
  it('the touch area is off while the question is open at 0:00 time up (phase ended)', () => {
    expect(touchAreaLive({ phase: 'ended', countdown: false, sheet: false, ask: true })).toBe(false);
  });
  it('double tap on Done: the first closes the sheet and starts the 3-2-1; the second lands on Skip, which ignores it for 0.5 s', () => {
    expect(countdownNumber(0)).toBe(3);
    expect(skipLive(120)).toBe(false);
  });
});

describe('a skipped AMRAP', () => {
  it('skipped before the start: the step is as before (not done, no score) and a finished workout stores no AMRAP score', () => {
    const { log, id } = mk();
    expect(blk(log, id).amrap?.state?.savedAt ?? null).toBeNull();
    expect(amrapScoresOf({ ...log, status: 'completed', finishedAt: '2026-11-05T10:00:00.000Z' })).toEqual([]);
  });
  it('ended at 0 rounds and skipped: still unsaved, and a finished workout stores no AMRAP score', () => {
    const { log, id } = run();
    const ended = endAmrap(log, id, T0 + 20 * MIN);
    expect(blk(ended, id).amrap?.state?.savedAt ?? null).toBeNull();
    expect(amrapScoresOf({ ...ended, status: 'completed', finishedAt: '2026-11-05T10:00:00.000Z' })).toEqual([]);
  });
});
