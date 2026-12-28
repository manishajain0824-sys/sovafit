import { describe, expect, it } from 'vitest';
import {
  COUNTDOWN_FROM,
  COUNTDOWN_STEP_MS,
  SKIP_DEAD_MS,
  amrapPageOpen,
  clockText,
  countdownLeft,
  countdownNumber,
  pressCounts,
  repsLine,
  roundTimeRows,
  skipLive,
  splitColumns,
  stepReps,
  touchAreaLive,
} from './amrap-logic';

describe('clockText', () => {
  it('shows m:ss, time left rounded up', () => {
    expect(clockText(4_000)).toBe('0:04');
    expect(clockText(738_400, 'up')).toBe('12:19');
    expect(clockText(738_400)).toBe('12:18');
  });
});

describe('pressCounts (the touch area)', () => {
  const at = (x: number, y: number) => ({ x, y });
  it('counts a press that stays within 10 px', () => {
    expect(pressCounts(at(100, 300), at(106, 305), false)).toBe(true);
  });
  it('does not count a drag over 10 px', () => {
    expect(pressCounts(at(100, 300), at(100, 312), false)).toBe(false);
    expect(pressCounts(at(100, 300), at(111, 300), false)).toBe(false);
  });
  it('does not count a long press', () => {
    expect(pressCounts(at(1, 1), at(1, 1), true)).toBe(false);
  });
  it('counts when VoiceOver sends no position', () => {
    expect(pressCounts(null, null, false)).toBe(true);
  });
});

describe('touchAreaLive', () => {
  it('is on only while running with no countdown, no sheet and no question', () => {
    const on = { phase: 'running' as const, countdown: false, sheet: false, ask: false };
    expect(touchAreaLive(on)).toBe(true);
    expect(touchAreaLive({ ...on, phase: 'paused' })).toBe(false);
    expect(touchAreaLive({ ...on, phase: 'ended' })).toBe(false);
    expect(touchAreaLive({ ...on, countdown: true })).toBe(false);
    expect(touchAreaLive({ ...on, sheet: true })).toBe(false);
  });
  it('stays live under the X question (the clock keeps running, but the sheet takes the touches)', () => {
    expect(touchAreaLive({ phase: 'running', countdown: false, sheet: false, ask: true })).toBe(false);
  });
});

describe('countdown 3, 2, 1', () => {
  it('shows 3, 2, 1 one second each, then ends', () => {
    expect(COUNTDOWN_FROM).toBe(3);
    expect(countdownNumber(0)).toBe(3);
    expect(countdownNumber(COUNTDOWN_STEP_MS - 1)).toBe(3);
    expect(countdownNumber(COUNTDOWN_STEP_MS)).toBe(2);
    expect(countdownNumber(2 * COUNTDOWN_STEP_MS)).toBe(1);
    expect(countdownNumber(3 * COUNTDOWN_STEP_MS)).toBe(0);
  });
  it('ring empties with the time', () => {
    expect(countdownLeft(0)).toBe(1);
    expect(countdownLeft(1500)).toBeCloseTo(0.5);
    expect(countdownLeft(5000)).toBe(0);
  });
  it('Skip ignores touches for its first 0.5 s (a double tap on Done cannot skip)', () => {
    expect(SKIP_DEAD_MS).toBe(500);
    expect(skipLive(0)).toBe(false);
    expect(skipLive(499)).toBe(false);
    expect(skipLive(500)).toBe(true);
  });
});

describe('splitColumns', () => {
  it('up to 4 exercises: one column', () => {
    expect(splitColumns(['a', 'b', 'c', 'd'])).toEqual([['a', 'b', 'c', 'd']]);
  });
  it('5 or more: two columns, the extra one goes left', () => {
    expect(splitColumns([1, 2, 3, 4, 5])).toEqual([[1, 2, 3], [4, 5]]);
    expect(splitColumns([1, 2, 3, 4, 5, 6, 7, 8])).toEqual([[1, 2, 3, 4], [5, 6, 7, 8]]);
  });
  it('largest text: one column whatever the count', () => {
    expect(splitColumns([1, 2, 3, 4, 5, 6], true)).toEqual([[1, 2, 3, 4, 5, 6]]);
  });
});

describe('stepReps (Edit reps on a running or waiting clock: 1 to 100)', () => {
  it('steps one exercise', () => {
    expect(stepReps([3, 10, 15], 0, 1)).toEqual([4, 10, 15]);
  });
  it('stays within 1 and 100', () => {
    expect(stepReps([1, 10], 0, -1)).toEqual([1, 10]);
    expect(stepReps([100, 10], 0, 1)).toEqual([100, 10]);
  });
});

describe('repsLine', () => {
  it('joins the reps in force', () => {
    expect(repsLine([3, 10, 15], ['Pull-ups', 'Push-ups', 'Air squats'])).toBe('3 Pull-ups · 10 Push-ups · 15 Air squats');
  });
});

describe('roundTimeRows', () => {
  const rows = [
    { round: 1, seconds: 84 },
    { round: 2, seconds: null },
    { round: 3, seconds: 89 },
    { round: 4, seconds: 95 },
  ];
  it('newest first, last 3', () => {
    expect(roundTimeRows(rows, 3).map((r) => r.label)).toEqual(['Round 4', 'Round 3', 'Round 2']);
  });
  it('a round without a time shows a dash', () => {
    expect(roundTimeRows(rows, 3)[2]).toEqual({ label: 'Round 2', time: '–', spoken: 'Round 2, no time' });
  });
  it('one row for a long round', () => {
    expect(roundTimeRows(rows, 1)).toHaveLength(1);
  });
});

describe('amrapPageOpen (when the AMRAP window covers the step)', () => {
  const blk = (state: { savedAt: number | null } | null, amrap = true) => ({ amrap: amrap ? { seconds: 1200, name: null, rounds: null, state } : undefined, kind: 'straight' });
  const log = (status: string, b: unknown) => ({ status, blocks: [b] });
  it('is on for an AMRAP block that is not saved yet, in a workout in progress', () => {
    expect(amrapPageOpen(log('in_progress', blk(null)) as never, 0, false)).toBe(true);
    expect(amrapPageOpen(log('in_progress', blk({ savedAt: null })) as never, 0, false)).toBe(true);
  });
  it('is off once saved, for a normal block, when read only or when the workout is no longer in progress', () => {
    expect(amrapPageOpen(log('in_progress', blk({ savedAt: 5 })) as never, 0, false)).toBe(false);
    expect(amrapPageOpen(log('in_progress', blk(null, false)) as never, 0, false)).toBe(false);
    expect(amrapPageOpen(log('in_progress', blk(null)) as never, 0, true)).toBe(false);
    expect(amrapPageOpen(log('completed', blk(null)) as never, 0, false)).toBe(false);
    expect(amrapPageOpen(log('in_progress', blk(null)) as never, 3, false)).toBe(false);
  });
});
