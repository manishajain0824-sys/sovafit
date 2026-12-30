import { describe, expect, it } from 'vitest';
import { startAmrap, tapRound } from '@caltracker/shared';
import { amrapLog, T0 } from '../../../../../packages/shared/test/logs/amrap-fixture';
import {
  COUNTDOWN_FROM,
  COUNTDOWN_STEP_MS,
  SKIP_DEAD_MS,
  amrapPageOpen,
  amrapSkippedView,
  SHEET_CLOSE_DEAD_MS,
  TIME_UP_DEAD_MS,
  deadAfter,
  dropsCountdown,
  needsScroll,
  newRoundSeen,
  ringFraction,
  savedOk,
  skipLinkShown,
  endAskSub,
  SKIP_NOTE,
  timeUpDead,
  clockText,
  countdownLeft,
  countdownNumber,
  pressCounts,
  repsLine,
  roundTimeRows,
  skipLive,
  splitColumns,
  stepReps,
  stepRowsReadOnly,
  inAmrapBlock,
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
    expect(roundTimeRows(rows, 3)[2]).toEqual({ label: 'Round 2', time: '–', spoken: 'Round 2, no time', green: false });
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


describe('amrapPageOpen with skipped AMRAPs', () => {
  const b = (id: string) => ({ id, kind: 'straight', amrap: { seconds: 1200, name: null, rounds: null, state: null } });
  const two = { status: 'in_progress', blocks: [b('a'), b('b')] } as never;
  it('a skipped AMRAP does not cover its step again (the last step is not stuck after Keep going)', () => {
    expect(amrapPageOpen(two, 0, false, ['a'])).toBe(false);
    expect(amrapPageOpen(two, 1, false, ['a'])).toBe(true);
  });
  it('two AMRAPs in a row: skipping the first leaves the second open, and each has its own id', () => {
    expect(amrapPageOpen(two, 1, false, ['a'])).toBe(true);
    expect(amrapPageOpen(two, 1, false, ['a', 'b'])).toBe(false);
    expect(amrapPageOpen(two, 0, false, [])).toBe(true);
  });
});

describe('guards decided at press time (Opus touch check)', () => {
  it('Time is up dead 2 s: a press before the first stamp, or under 2 s after it, is ignored', () => {
    expect(TIME_UP_DEAD_MS).toBe(2000);
    expect(timeUpDead(null, 10_000)).toBe(true);
    expect(timeUpDead(9_000, 10_000)).toBe(true);
    expect(timeUpDead(8_000, 10_000)).toBe(false);
  });
  it('0.5 s after a sheet closes or Keep going: a second tap on the same spot is ignored', () => {
    expect(SHEET_CLOSE_DEAD_MS).toBe(500);
    expect(deadAfter(null, 10_000, SHEET_CLOSE_DEAD_MS)).toBe(false);
    expect(deadAfter(9_800, 10_000, SHEET_CLOSE_DEAD_MS)).toBe(true);
    expect(deadAfter(9_500, 10_000, SHEET_CLOSE_DEAD_MS)).toBe(false);
  });
  it('onSaved only when the log really has savedAt', () => {
    const l = (savedAt: number | null) => ({ blocks: [{ id: 'b', amrap: { state: { savedAt } } }] }) as never;
    expect(savedOk(l(5), 'b')).toBe(true);
    expect(savedOk(l(null), 'b')).toBe(false);
    expect(savedOk(null, 'b')).toBe(false);
  });
  it('a round is announced once: only when the count goes above the last one announced', () => {
    expect(newRoundSeen(8, 9)).toBe(true);
    expect(newRoundSeen(9, 9)).toBe(false);
    expect(newRoundSeen(9, 8)).toBe(false);
  });
  it('scrolls only when the content is taller than the measured space', () => {
    expect(needsScroll(600, 580)).toBe(true);
    expect(needsScroll(500, 580)).toBe(false);
    expect(needsScroll(600, 0)).toBe(false);
  });
  it('the countdown drops only in the background, not for Control Center (inactive)', () => {
    expect(dropsCountdown('background')).toBe(true);
    expect(dropsCountdown('inactive')).toBe(false);
    expect(dropsCountdown('active')).toBe(false);
  });
  it('Reduce Motion steps the ring once a second', () => {
    expect(ringFraction(1500, false)).toBeCloseTo(0.5);
    expect(ringFraction(1500, true)).toBeCloseTo(2 / 3);
    expect(ringFraction(0, true)).toBe(0);
  });
  it('the newest round row turns green after a tap', () => {
    const rows = roundTimeRows([{ round: 1, seconds: 80 }, { round: 2, seconds: 90 }], 3, 2);
    expect(rows.map((r) => r.green)).toEqual([true, false]);
    expect(roundTimeRows([{ round: 1, seconds: 80 }], 3)[0].green).toBe(false);
  });
});

describe('Skip this AMRAP (drawing-v17)', () => {
  it('the link shows before the start, and at time up with 0 rounds; never while the clock runs or is paused', () => {
    expect(skipLinkShown('before', 0, false)).toBe(true);
    expect(skipLinkShown('ended', 0, false)).toBe(true);
    expect(skipLinkShown('ended', 3, false)).toBe(false);
    expect(skipLinkShown('running', 0, false)).toBe(false);
    expect(skipLinkShown('paused', 0, false)).toBe(false);
  });
  it('at time up with 0 rounds, once Edit reps added reps (a score can be saved) the link goes', () => {
    expect(skipLinkShown('ended', 0, true)).toBe(false);
  });
  it('the end question says "becomes" for one round', () => {
    expect(endAskSub(1)).toBe('Your 1 round so far becomes your score.');
    expect(endAskSub(8)).toBe('Your 8 rounds so far become your score.');
  });
  it('the 0-rounds line is the drawn one', () => {
    expect(SKIP_NOTE).toBe('No rounds yet. Tap Edit reps to add them, or skip.');
  });
  it('Skip it ignores a tap in the first 0.5 s after the question opens (a double tap on the link)', () => {
    expect(deadAfter(10_000, 10_200, SHEET_CLOSE_DEAD_MS)).toBe(true);
    expect(deadAfter(10_000, 10_600, SHEET_CLOSE_DEAD_MS)).toBe(false);
  });
});

describe('stepRowsReadOnly (no dead ticks on an AMRAP\'s set rows)', () => {
  const log = { blocks: [{ kind: 'straight', amrap: { seconds: 1200, name: null, rounds: null, state: null } }, { kind: 'straight' }] } as never;
  it('an AMRAP block\'s rows are read only: skipped or saved, its sets refuse every tick', () => {
    expect(stepRowsReadOnly(log, 0, false)).toBe(true);
  });
  it('other blocks follow the page', () => {
    expect(stepRowsReadOnly(log, 1, false)).toBe(false);
    expect(stepRowsReadOnly(log, 1, true)).toBe(true);
    expect(stepRowsReadOnly(log, 9, false)).toBe(false);
  });
});

describe('inAmrapBlock', () => {
  const log = { blocks: [{ kind: 'straight', amrap: { seconds: 1200 }, exercises: [{ id: 'a' }] }, { kind: 'straight', exercises: [{ id: 'b' }] }] } as never;
  it('tells an AMRAP exercise from any other', () => {
    expect([inAmrapBlock(log, 'a'), inAmrapBlock(log, 'b'), inAmrapBlock(log, 'z')]).toEqual([true, false, false]);
  });
});

describe('amrapSkippedView (drawing 29 Dec, A: a skipped AMRAP, read only)', () => {
  const { log, blockId } = amrapLog({ withStraight: true });

  it('shows once it was skipped, and in a finished workout that never ran it', () => {
    expect(amrapSkippedView(log, 1, [blockId])).toBe(true);
    expect(amrapSkippedView({ ...log, status: 'completed' }, 1, [])).toBe(true);
  });

  it('not before it is skipped, not with a score, not for a normal block', () => {
    expect(amrapSkippedView(log, 1, [])).toBe(false);
    expect(amrapSkippedView(tapRound(startAmrap(log, blockId, T0), blockId, T0 + 60_000), 1, [blockId])).toBe(false);
    expect(amrapSkippedView(log, 0, [blockId])).toBe(false);
  });
});
