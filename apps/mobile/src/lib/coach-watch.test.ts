import { describe, expect, it } from 'vitest';
import type { WorkoutLogDoc } from '@caltracker/shared';
import {
  adoptCoachCopy,
  coachWatchView,
  latestTickedSetId,
  logControls,
  retryDelayMs,
  revealAfterCoachFinish,
  rowChangeAction,
  shouldPullCoachCopy,
  todayLogChange,
  watchLine,
  askBar,
  parseAskAnswer,
} from './coach-watch';
import { sampleLog, upperCoreLog } from './log-fixtures';

const held = {
  status: 'in_progress' as const,
  heldByOther: true,
  canReclaim: false,
  lastActivityAt: '2026-11-05T09:10:00.000Z',
  coachFirstName: null,
  handBackAsked: false,
  handBackWaitSeconds: 0,
};

/** The sample log with its sets' completedAt set (null = open), in doc order. */
function ticked(times: (string | null)[]): WorkoutLogDoc {
  const log = upperCoreLog();
  let i = 0;
  return {
    ...log,
    blocks: log.blocks.map((b) => ({
      ...b,
      exercises: b.exercises.map((e) => ({
        ...e,
        sets: e.sets.map((s) => ({ ...s, completedAt: i < times.length ? times[i++] : null })),
      })),
    })),
  };
}
const setIds = (log: WorkoutLogDoc) => log.blocks.flatMap((b) => b.exercises.flatMap((e) => e.sets.map((s) => s.id)));

describe('coachWatchView', () => {
  const log = sampleLog();
  it('shows the read-only pages while the coach logs the open workout', () => {
    expect(coachWatchView(true, log, log.id)).toBe('watch');
  });
  it('falls back to the full banner when the phone has no open copy of it', () => {
    expect(coachWatchView(true, null, log.id)).toBe('banner');
    expect(coachWatchView(true, sampleLog({ id: '00000000-0000-4000-8000-000000000999' }), log.id)).toBe('banner');
    // Finished by the coach: "Your coach logged this session".
    expect(coachWatchView(true, sampleLog({ status: 'completed' }), log.id)).toBe('banner');
  });
  it('is the client’s own logging otherwise', () => {
    expect(coachWatchView(false, log, log.id)).toBe('own');
    expect(coachWatchView(false, null, log.id)).toBe('own');
  });
});

describe('logControls', () => {
  it('offers every control when the client logs', () => {
    expect(Object.values(logControls(false)).every(Boolean)).toBe(true);
  });
  it('read only: only moving around and reading (photos, info, history) stay', () => {
    expect(logControls(true)).toEqual({
      type: false,
      tick: false,
      markAll: false,
      done: false,
      addSet: false,
      deleteSet: false,
      substituteSwitch: false,
      swap: false,
      more: false,
      message: false,
      addExercise: false,
      finish: false,
      discard: false,
      history: true,
      info: true,
      navigate: true,
    });
  });
});

describe('latestTickedSetId', () => {
  it('is null when nothing is ticked', () => {
    expect(latestTickedSetId(ticked([]))).toBeNull();
  });
  it('has enough sets to test with', () => {
    expect(setIds(upperCoreLog()).length).toBeGreaterThanOrEqual(3);
  });
  it('is the set ticked last, wherever it sits', () => {
    const log = ticked(['2026-11-05T09:05:00.000Z', '2026-11-05T09:09:00.000Z', '2026-11-05T09:07:00.000Z']);
    expect(latestTickedSetId(log)).toBe(setIds(log)[1]);
  });
  it('takes the later set on a tie (Mark all ticks several at once)', () => {
    const at = '2026-11-05T09:05:00.000Z';
    const log = ticked([at, at, at]);
    expect(latestTickedSetId(log)).toBe(setIds(log)[2]);
  });
});

describe('shouldPullCoachCopy', () => {
  const local = { status: 'in_progress' as const, heldByOther: true };
  it('pulls the coach’s newer sets while the coach holds the open workout', () => {
    expect(shouldPullCoachCopy(held, local)).toBe(true);
  });
  it('leaves hand back, reclaim, finish and take over to refreshFromServer', () => {
    expect(shouldPullCoachCopy({ ...held, heldByOther: false }, local)).toBe(false);
    expect(shouldPullCoachCopy({ ...held, status: 'completed' }, local)).toBe(false);
    expect(shouldPullCoachCopy(held, { status: 'in_progress', heldByOther: false })).toBe(false);
    expect(shouldPullCoachCopy(held, { status: 'completed', heldByOther: true })).toBe(false);
  });
  it('does nothing without an answer or a local copy', () => {
    expect(shouldPullCoachCopy(null, local)).toBe(false);
    expect(shouldPullCoachCopy(held, null)).toBe(false);
  });
});

describe('adoptCoachCopy', () => {
  const mine = sampleLog({ revision: 5 });
  const stored = { log: mine, lastSyncedRevision: 5 };
  it('takes the coach’s newer copy as synced, so nothing is pushed over it', () => {
    const server = sampleLog({ revision: 6, name: 'Coach copy' });
    expect(adoptCoachCopy(stored, server, mine.id)).toEqual({ log: server, lastSyncedRevision: 6 });
  });
  it('keeps the stored copy when the answer is older or the same (an earlier fetch landing late)', () => {
    expect(adoptCoachCopy(stored, sampleLog({ revision: 5, name: 'Same' }), mine.id)).toBe(stored);
    expect(adoptCoachCopy(stored, sampleLog({ revision: 4 }), mine.id)).toBe(stored);
  });
  it('never adopts once the coach no longer holds it, or for another log', () => {
    const server = sampleLog({ revision: 6 });
    expect(adoptCoachCopy(stored, server, null)).toBe(stored);
    expect(adoptCoachCopy(stored, server, '00000000-0000-4000-8000-000000000999')).toBe(stored);
    expect(adoptCoachCopy(null, server, mine.id)).toBeNull();
    expect(adoptCoachCopy(stored, sampleLog({ id: '00000000-0000-4000-8000-000000000999', revision: 9 }), mine.id)).toBe(stored);
  });
  it('leaves a finished or discarded copy to refreshFromServer, which ends the workout properly', () => {
    expect(adoptCoachCopy(stored, sampleLog({ revision: 6, status: 'completed' }), mine.id)).toBe(stored);
  });
});

describe('revealAfterCoachFinish', () => {
  it('opens the reveal when the coach finishes the workout the client was watching', () => {
    expect(revealAfterCoachFinish(true, { byCoach: true, status: 'completed' })).toBe(true);
  });
  it('not while the coach is still logging, after a hand back, or when the client never watched it', () => {
    expect(revealAfterCoachFinish(true, { byCoach: true, status: 'in_progress' })).toBe(false);
    expect(revealAfterCoachFinish(true, { byCoach: false, status: 'completed' })).toBe(false);
    expect(revealAfterCoachFinish(true, { byCoach: true, status: 'discarded' })).toBe(false);
    // Opened a coach-finished workout from history: the full banner, no reveal (Today handles that one).
    expect(revealAfterCoachFinish(false, { byCoach: true, status: 'completed' })).toBe(false);
  });
});

describe('retryDelayMs', () => {
  it('backs off from 2 s, doubling, up to a minute', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(retryDelayMs)).toEqual([2000, 4000, 8000, 16_000, 32_000, 60_000, 60_000]);
    expect(retryDelayMs(1000)).toBe(60_000);
    expect(retryDelayMs(0)).toBe(2000);
  });
});

describe('rowChangeAction', () => {
  const me = 'client';
  it('a coach save while the coach holds it: pull once, and check without pulling again', () => {
    expect(rowChangeAction({ logged_by: 'coach', status: 'in_progress' }, me, true)).toEqual({ pull: true, check: true });
  });
  it('a take over the phone doesn’t know yet: only check (refreshFromServer adopts)', () => {
    expect(rowChangeAction({ logged_by: 'coach', status: 'in_progress' }, me, false)).toEqual({ pull: false, check: true });
  });
  it('hand back or reclaim while held: check, never pull', () => {
    expect(rowChangeAction({ logged_by: me, status: 'in_progress' }, me, true)).toEqual({ pull: false, check: true });
  });
  it('finished by the coach: check, never pull', () => {
    expect(rowChangeAction({ logged_by: 'coach', status: 'completed' }, me, true)).toEqual({ pull: false, check: true });
  });
  it('the client’s own saves: nothing', () => {
    expect(rowChangeAction({ logged_by: me, status: 'in_progress' }, me, false)).toEqual({ pull: false, check: false });
  });
});

describe('watchLine', () => {
  it('says live or reconnecting', () => {
    expect(watchLine(true)).toBe('Read only while your coach logs · Live');
    expect(watchLine(false)).toBe('Read only while your coach logs · Reconnecting…');
  });
});

describe('todayLogChange', () => {
  const me = 'client-1';
  const coach = 'coach-1';
  const mine = { id: 'log-1', status: 'in_progress' as const, loggedBy: me };
  const coachs = { id: 'log-1', status: 'in_progress' as const, loggedBy: coach };

  it('reloads Today when the coach takes back a log Today shows as the client\'s (hand back, then take over again)', () => {
    expect(todayLogChange({ id: 'log-1', logged_by: coach, status: 'in_progress' }, [mine], me, null)).toBe('reload');
  });

  it('reloads when the coach starts a workout Today has not seen (his iPad)', () => {
    expect(todayLogChange({ id: 'log-2', logged_by: coach, status: 'in_progress' }, [], me, null)).toBe('reload');
  });

  it('passes every change of the coach card\'s own log to the card (it reads it and ends itself)', () => {
    expect(todayLogChange({ id: 'log-1', logged_by: coach, status: 'in_progress' }, [coachs], me, 'log-1')).toBe('card');
    expect(todayLogChange({ id: 'log-1', logged_by: me, status: 'in_progress' }, [coachs], me, 'log-1')).toBe('card');
  });

  it('ignores the client\'s own saves (a set ticked here), so Today never reloads on each tick', () => {
    expect(todayLogChange({ id: 'log-1', logged_by: me, status: 'in_progress' }, [mine], me, null)).toBe('none');
    expect(todayLogChange({ id: 'log-3', logged_by: me, status: 'in_progress' }, [], me, null)).toBe('none');
  });

  it('ignores a coach save of a log Today already shows as his', () => {
    expect(todayLogChange({ id: 'log-1', logged_by: coach, status: 'in_progress' }, [coachs], me, null)).toBe('none');
  });

  it('reloads when a shown log finishes or is discarded elsewhere', () => {
    expect(todayLogChange({ id: 'log-1', logged_by: coach, status: 'completed' }, [coachs], me, null)).toBe('reload');
    expect(todayLogChange({ id: 'log-1', logged_by: me, status: 'discarded' }, [mine], me, null)).toBe('reload');
  });

  it('reloads for a log the coach finished that Today has not seen, but not for a discarded one', () => {
    expect(todayLogChange({ id: 'log-4', logged_by: coach, status: 'completed' }, [], me, null)).toBe('reload');
    expect(todayLogChange({ id: 'log-4', logged_by: coach, status: 'discarded' }, [], me, null)).toBe('none');
  });

  it('treats a missing or null logged_by (an old cache, an unset column) as not the coach\'s', () => {
    const old = { id: 'log-1', status: 'in_progress' as const };
    expect(todayLogChange({ id: 'log-1', logged_by: me, status: 'in_progress' }, [old], me, null)).toBe('none');
    expect(todayLogChange({ id: 'log-1', logged_by: me, status: 'in_progress' }, [{ ...old, loggedBy: null }], me, null)).toBe('none');
    expect(todayLogChange({ id: 'log-1', logged_by: coach, status: 'in_progress' }, [old], me, null)).toBe('reload');
    expect(todayLogChange({ id: 'log-1', logged_by: null, status: 'in_progress' }, [coachs], me, null)).toBe('reload');
    expect(todayLogChange({ id: 'log-1', status: 'in_progress' }, [mine], me, null)).toBe('none');
    expect(todayLogChange({ id: 'log-5', logged_by: null, status: 'in_progress' }, [], me, null)).toBe('none');
  });

  it('does nothing without a signed-in client or a row id', () => {
    expect(todayLogChange({ id: 'log-1', logged_by: coach, status: 'in_progress' }, [mine], null, null)).toBe('none');
    expect(todayLogChange({ logged_by: coach, status: 'in_progress' }, [mine], me, null)).toBe('none');
  });
});

describe('askBar', () => {
  const base = { canReclaim: false, asked: false, coolingMs: 0, coachFirst: 'Luca', live: true, failed: false };
  it('offers the ask under the read-only line', () => {
    expect(askBar(base)).toEqual({ mode: 'ask', line: 'Read only while your coach logs · Live', button: 'Ask to log on my phone', buttonDisabled: false });
    expect(askBar({ ...base, live: false })).toMatchObject({ line: 'Read only while your coach logs · Reconnecting…' });
  });
  it('after asking: "Asked Luca · waiting…", the button off for the 2 minutes, then "Ask again"', () => {
    expect(askBar({ ...base, asked: true, coolingMs: 90_000 })).toEqual({ mode: 'asked', line: 'Asked Luca · waiting…', button: 'Ask again', buttonDisabled: true });
    expect(askBar({ ...base, asked: true, coolingMs: 0 })).toMatchObject({ mode: 'asked', button: 'Ask again', buttonDisabled: false });
    expect(askBar({ ...base, asked: true, coachFirst: null, coolingMs: 5 })).toMatchObject({ line: 'Asked your coach · waiting…' });
  });
  it('once the coach has stopped, "take it back" replaces the ask', () => {
    expect(askBar({ ...base, canReclaim: true, asked: true })).toEqual({ mode: 'reclaim' });
  });
  it('says so when the ask did not go through, and still lets the client try again', () => {
    expect(askBar({ ...base, failed: true })).toMatchObject({ mode: 'ask', line: 'Couldn’t ask just now. Try again.', buttonDisabled: false });
  });
});

describe('parseAskAnswer', () => {
  it('counts an ask inside the window as asked, with the wait the server gave', () => {
    expect(parseAskAnswer({ requested: true, tooSoon: false, waitSeconds: 120, coachFirstName: 'Luca' })).toEqual({ asked: true, waitMs: 120_000, coachFirstName: 'Luca' });
    expect(parseAskAnswer({ requested: false, tooSoon: true, waitSeconds: 47, coachFirstName: null })).toEqual({ asked: true, waitMs: 47_000, coachFirstName: null });
  });
  it('is null for anything else', () => {
    expect(parseAskAnswer(null)).toBeNull();
    expect(parseAskAnswer({})).toBeNull();
  });
});
