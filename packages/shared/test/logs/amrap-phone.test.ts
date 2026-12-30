import { describe, expect, it } from 'vitest';
import {
  AMRAP_CLOCK_SKEW_MS,
  amrapAlarmAt,
  amrapClock,
  amrapClockSkew,
  checkAmrapClocks,
  pauseAmrap,
  resumeAmrap,
  setRoundReps,
  startAmrap,
  tapRound,
} from '../../src/logs/amrap';
import { finishLog } from '../../src/logs/ops';
import { REMINDER_DELAY_MS, amrapReminderDelayMs, shouldAutoFinish } from '../../src/logs/summary';
import { T0, amrapBlockOf, amrapLog, iso } from './amrap-fixture';

const S = 1000;
const MIN = 60 * S;

/** Cindy (20 min) started at T0. */
function running() {
  const { log, blockId } = amrapLog({ withStraight: true });
  return { log: startAmrap(log, blockId, T0), blockId };
}

describe('amrapClockSkew', () => {
  it('is how far the phone clock moved beyond the time that really passed', () => {
    const base = { wall: T0, mono: 5_000 };
    expect(amrapClockSkew(base, T0 + 10 * S, 15_000)).toBe(0);
    expect(amrapClockSkew(base, T0 + 10 * S + 3600 * S, 15_000)).toBe(3600 * S);
    expect(amrapClockSkew(base, T0 - 50 * S, 15_000)).toBe(-60 * S);
    expect(AMRAP_CLOCK_SKEW_MS).toBe(2000);
  });
});

describe('checkAmrapClocks (the clock-change check, then time up)', () => {
  it('changes nothing while the clocks agree (2 s or less apart)', () => {
    const { log } = running();
    expect(checkAmrapClocks(log, T0 + 5 * MIN, 0)).toBe(log);
    expect(checkAmrapClocks(log, T0 + 5 * MIN, 2000)).toBe(log);
    expect(checkAmrapClocks(log, T0 + 5 * MIN, -2000)).toBe(log);
  });

  it('a clock jumped forward past full time is fixed FIRST, so the AMRAP keeps running (review 28 Dec)', () => {
    const { log, blockId } = running();
    // 5 min really passed; the phone clock jumped 1 h forward.
    const now = T0 + 5 * MIN + 60 * MIN;
    const fixed = checkAmrapClocks(log, now, 60 * MIN);
    const clock = amrapClock(amrapBlockOf(fixed), fixed.status, now);
    expect(clock.phase).toBe('running');
    expect(clock.passedMs).toBe(5 * MIN);
    expect(amrapBlockOf(fixed).amrap!.state!.endedAt).toBeNull();
    // Not activity: the reminder and auto-finish are not moved by a clock fix.
    expect(fixed.lastActivityAt).toBe(log.lastActivityAt);
    expect(fixed.revision).toBe(log.revision + 1);
    expect(blockId).toBe(amrapBlockOf(fixed).id);
  });

  it('a clock moved back is fixed so the time left stays true', () => {
    const { log } = running();
    const now = T0 + 5 * MIN - 10 * MIN;
    const fixed = checkAmrapClocks(log, now, -10 * MIN);
    expect(amrapClock(amrapBlockOf(fixed), fixed.status, now).passedMs).toBe(5 * MIN);
  });

  it('ends an AMRAP whose time really ran out, at its real end', () => {
    const { log } = running();
    const ended = checkAmrapClocks(log, T0 + 21 * MIN, 0);
    const st = amrapBlockOf(ended).amrap!.state!;
    expect(st.endedAt).toBe(T0 + 20 * MIN);
    expect(st.bankedMs).toBe(20 * MIN);
    expect(amrapClock(amrapBlockOf(ended), ended.status, T0 + 21 * MIN).phase).toBe('ended');
  });

  it('an automatic end is not activity: lastActivityAt becomes the later of what it was and the real end (fix round 1)', () => {
    const { log, blockId } = running();
    const one = tapRound(log, blockId, T0 + MIN);
    expect(one.lastActivityAt).toBe(iso(T0 + MIN));
    expect(checkAmrapClocks(one, T0 + 5 * 60 * MIN, 0).lastActivityAt).toBe(iso(T0 + 20 * MIN));
    // A set ticked on the lock screen after the end (withLockTicks goes first) is later: it stays.
    const later = { ...one, lastActivityAt: iso(T0 + 40 * MIN) };
    expect(checkAmrapClocks(later, T0 + 5 * 60 * MIN, 0).lastActivityAt).toBe(iso(T0 + 40 * MIN));
  });

  it('a forgotten AMRAP opened more than 3 h after its end is finished on open (idle counts from the real end)', () => {
    const { log, blockId } = running();
    const one = tapRound(log, blockId, T0 + MIN);
    const open = T0 + 20 * MIN + 3 * 60 * MIN + MIN;
    const checked = checkAmrapClocks(one, open, 0);
    expect(shouldAutoFinish(checked, open)).toBe(true);
    // Opened within 3 h of the end: not yet.
    expect(shouldAutoFinish(checkAmrapClocks(one, T0 + 3 * 60 * MIN, 0), T0 + 3 * 60 * MIN)).toBe(false);
  });

  it('locked past full time = ended: on resume the baseline is new (skew 0), so the gap is never "fixed"', () => {
    const { log, blockId } = running();
    const two = tapRound(tapRound(log, blockId, T0 + MIN), blockId, T0 + 2 * MIN);
    // The phone was locked from minute 3 to minute 40.
    const back = checkAmrapClocks(two, T0 + 40 * MIN, 0);
    const b = amrapBlockOf(back).amrap!;
    expect(b.state!.endedAt).toBe(T0 + 20 * MIN);
    expect(b.rounds).toBe(2);
  });

  it('leaves a paused, unstarted, ended AMRAP and a finished log alone', () => {
    const { log, blockId } = amrapLog();
    expect(checkAmrapClocks(log, T0 + 30 * MIN, 60 * MIN)).toBe(log);
    const paused = pauseAmrap(startAmrap(log, blockId, T0), blockId, T0 + MIN);
    expect(checkAmrapClocks(paused, T0 + 30 * MIN, 60 * MIN)).toBe(paused);
    const ended = checkAmrapClocks(startAmrap(log, blockId, T0), T0 + 30 * MIN, 0);
    expect(checkAmrapClocks(ended, T0 + 31 * MIN, 0)).toBe(ended);
    // finishLog needs a done set: one round.
    const finished = finishLog(tapRound(startAmrap(log, blockId, T0), blockId, T0 + MIN), iso(T0 + 5 * MIN));
    expect(finished.status).toBe('completed');
    expect(checkAmrapClocks(finished, T0 + 30 * MIN, 0)).toBe(finished);
  });
});

describe('amrapAlarmAt (the end notification)', () => {
  it('is the running AMRAP’s end, and moves with a pause and the start after Edit', () => {
    const { log, blockId } = running();
    expect(amrapAlarmAt(log, T0 + MIN)).toBe(T0 + 20 * MIN);
    // Edit = pause, reps, then start after the countdown: cancelled while the sheet is open.
    const editing = pauseAmrap(log, blockId, T0 + 5 * MIN);
    expect(amrapAlarmAt(editing, T0 + 5 * MIN)).toBeNull();
    const reps = setRoundReps(editing, blockId, [3, 10, 15], T0 + 5 * MIN + 10 * S);
    expect(amrapAlarmAt(reps, T0 + 6 * MIN)).toBeNull();
    // Set again when the clock really starts (not when the countdown starts), 1 min later than first.
    const again = resumeAmrap(reps, blockId, T0 + 6 * MIN);
    expect(amrapAlarmAt(again, T0 + 6 * MIN)).toBe(T0 + 21 * MIN);
  });

  it('is null before the start, once ended, once time is up and for a finished log', () => {
    const { log, blockId } = amrapLog();
    expect(amrapAlarmAt(log, T0)).toBeNull();
    const started = startAmrap(log, blockId, T0);
    expect(amrapAlarmAt(started, T0 + 20 * MIN)).toBeNull();
    expect(amrapAlarmAt(checkAmrapClocks(started, T0 + 21 * MIN, 0), T0 + 21 * MIN)).toBeNull();
    const finished = finishLog(tapRound(started, blockId, T0 + MIN), iso(T0 + 2 * MIN));
    expect(finished.status).toBe('completed');
    expect(amrapAlarmAt(finished, T0 + 2 * MIN)).toBeNull();
  });
});

describe('amrapReminderDelayMs ("Still training?")', () => {
  it('waits until the AMRAP ends, then the usual delay', () => {
    const { log } = running();
    expect(amrapReminderDelayMs(log, T0 + 5 * MIN)).toBe(15 * MIN + REMINDER_DELAY_MS);
  });

  it('counts from the pause while paused, and is the usual delay with no clock running', () => {
    const { log, blockId } = running();
    expect(amrapReminderDelayMs(pauseAmrap(log, blockId, T0 + 5 * MIN), T0 + 5 * MIN)).toBe(REMINDER_DELAY_MS);
    expect(amrapReminderDelayMs(amrapLog().log, T0)).toBe(REMINDER_DELAY_MS);
  });
});
