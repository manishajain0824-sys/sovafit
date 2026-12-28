import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCachedPlan, type CachedPlan } from './plan-cache';
import { createWeekChangeWatch, createWeekWarmer, NO_SIGNAL_LINE, WEEK_COPY_MAX_AGE_MS, WEEK_WARM_RETRY_MS, weekCopyIsFresh, weekLoadErrorText, type WeekWarmDeps } from './week-warm';

const TODAY = '2026-12-26'; // a Saturday; its week starts Monday 21 Dec
const WEEK = '2026-12-21';
const HOUR = 60 * 60 * 1000;
const T0 = Date.parse('2026-12-26T10:00:00.000Z');

const week = (over: Partial<CachedPlan> = {}): CachedPlan => ({ weekStart: WEEK, week: [], comingUp: [], logs: [], extras: [], ...over });

/** A phone: one saved week per person, one signed-in person, a clock, and a server that counts its reads. */
function phone(start: { user?: string | null; saved?: Record<string, CachedPlan> } = {}) {
  const state = {
    user: start.user === undefined ? 'ann' : start.user,
    saved: { ...(start.saved ?? {}) } as Record<string, CachedPlan>,
    now: T0,
    reads: 0,
    /** What the server answers; a function so a test can fail it or change who is signed in meanwhile. */
    answer: (() => Promise.resolve(week())) as () => Promise<Omit<CachedPlan, 'savedAt'>>,
  };
  const deps: WeekWarmDeps = {
    userId: () => state.user,
    readSaved: () => Promise.resolve(state.user ? (state.saved[state.user] ?? null) : null),
    fetchWeek: () => {
      state.reads += 1;
      return state.answer();
    },
    save: (userId, plan) => {
      state.saved[userId] = { ...plan, savedAt: state.now };
      return Promise.resolve(true);
    },
    now: () => state.now,
  };
  return { state, warm: createWeekWarmer(deps) };
}

describe('weekCopyIsFresh', () => {
  it('is fresh for this week, saved less than 12 hours ago', () => {
    expect(weekCopyIsFresh({ weekStart: WEEK, savedAt: T0 - 11 * HOUR }, WEEK, T0)).toBe(true);
    expect(weekCopyIsFresh({ weekStart: WEEK, savedAt: T0 - WEEK_COPY_MAX_AGE_MS }, WEEK, T0)).toBe(false);
  });

  it('is not fresh with no copy, another week, no time (an older app saved it) or a time in the future', () => {
    expect(weekCopyIsFresh(null, WEEK, T0)).toBe(false);
    expect(weekCopyIsFresh({ weekStart: '2026-12-14', savedAt: T0 - HOUR }, WEEK, T0)).toBe(false);
    expect(weekCopyIsFresh({ weekStart: WEEK }, WEEK, T0)).toBe(false);
    expect(weekCopyIsFresh({ weekStart: WEEK, savedAt: T0 + HOUR }, WEEK, T0)).toBe(false);
  });
});

describe('the week Today keeps ready for the Workouts tab', () => {
  it('never opened Workouts this week: Today saves the week, so it is there without signal', async () => {
    const p = phone();
    p.state.answer = () => Promise.resolve(week({ comingUp: [], logs: [] }));
    expect(await p.warm(TODAY)).toBe('saved');
    expect(p.state.reads).toBe(1);
    expect(p.state.saved.ann).toMatchObject({ weekStart: WEEK, savedAt: T0 });
  });

  it('a fresh copy causes no reads at all', async () => {
    const p = phone({ saved: { ann: week({ savedAt: T0 - HOUR }) } });
    expect(await p.warm(TODAY)).toBe('fresh');
    expect(await p.warm(TODAY)).toBe('fresh');
    expect(p.state.reads).toBe(0);
    expect(p.state.saved.ann.savedAt).toBe(T0 - HOUR);
  });

  it('reads again once the copy is 12 hours old, and when it is last week\'s', async () => {
    const old = phone({ saved: { ann: week({ savedAt: T0 - 13 * HOUR }) } });
    expect(await old.warm(TODAY)).toBe('saved');
    expect(old.state.reads).toBe(1);
    const lastWeek = phone({ saved: { ann: week({ weekStart: '2026-12-14', savedAt: T0 - HOUR }) } });
    expect(await lastWeek.warm(TODAY)).toBe('saved');
    expect(lastWeek.state.saved.ann.weekStart).toBe(WEEK);
  });

  it('a week that could not be read whole saves nothing and keeps the older copy', async () => {
    const before = week({ savedAt: T0 - 13 * HOUR, logs: [] });
    const p = phone({ saved: { ann: before } });
    p.state.answer = () => Promise.reject(new Error('the logs could not be read'));
    expect(await p.warm(TODAY)).toBe('failed');
    expect(p.state.saved.ann).toEqual(before);
  });

  it('a failed try is not repeated on every Today load: the next one waits five minutes', async () => {
    const p = phone();
    p.state.answer = () => Promise.reject(new Error('no'));
    expect(await p.warm(TODAY)).toBe('failed');
    p.state.now += WEEK_WARM_RETRY_MS - 1;
    expect(await p.warm(TODAY)).toBe('waiting');
    expect(p.state.reads).toBe(1);
    p.state.now += 1;
    p.state.answer = () => Promise.resolve(week());
    expect(await p.warm(TODAY)).toBe('saved');
    expect(p.state.reads).toBe(2);
  });

  it('never overwrites a newer week the Workouts tab saved while this one was being read', async () => {
    const p = phone();
    const fromWorkouts = week({ comingUp: [], savedAt: T0 + 2000 });
    p.state.answer = () => {
      p.state.now = T0 + 2000;
      p.state.saved.ann = fromWorkouts; // the Workouts tab's own, newer save
      p.state.now = T0 + 3000;
      return Promise.resolve(week());
    };
    expect(await p.warm(TODAY)).toBe('newer_saved');
    expect(p.state.saved.ann).toBe(fromWorkouts);
  });

  it('another person signs in on the same phone while the week is on its way: nothing is saved for either', async () => {
    const p = phone({ user: 'ann' });
    p.state.answer = () => {
      p.state.user = 'ben'; // Ann signed out, Ben signed in
      return Promise.resolve(week());
    };
    expect(await p.warm(TODAY)).toBe('user_changed');
    expect(p.state.saved).toEqual({});
  });

  it('signed out while the week is on its way: nothing is saved (Sign out forgot the copy; it stays forgotten)', async () => {
    const p = phone({ user: 'ann' });
    p.state.answer = () => {
      p.state.user = null;
      return Promise.resolve(week());
    };
    expect(await p.warm(TODAY)).toBe('user_changed');
    expect(p.state.saved).toEqual({});
  });

  it('the next person never gets the other person\'s week: each has their own copy and their own read', async () => {
    const p = phone({ user: 'ann' });
    await p.warm(TODAY);
    p.state.user = 'ben';
    expect(await p.warm(TODAY)).toBe('saved'); // Ann's fresh copy is not Ben's: Ben's is read
    expect(p.state.reads).toBe(2);
    expect(Object.keys(p.state.saved).sort()).toEqual(['ann', 'ben']);
  });

  it('nobody signed in: no read', async () => {
    const p = phone({ user: null });
    expect(await p.warm(TODAY)).toBe('signed_out');
    expect(p.state.reads).toBe(0);
  });

  it('two Today loads at once make one read', async () => {
    const p = phone();
    const [a, b] = await Promise.all([p.warm(TODAY), p.warm(TODAY)]);
    expect([a, b].sort()).toEqual(['busy', 'saved']);
    expect(p.state.reads).toBe(1);
  });
});

describe('a finished workout (or a reopened or discarded one) reaches the server: the saved week is read again, whatever its age', () => {
  const done = week({ logs: [{ id: 'log-1' }] as unknown as CachedPlan['logs'] });

  it('a copy saved an hour ago is replaced by one with the finished workout; after that Today reads nothing again', async () => {
    const p = phone({ saved: { ann: week({ savedAt: T0 - HOUR }) } });
    p.state.answer = () => Promise.resolve(done);
    expect(await p.warm(TODAY)).toBe('fresh');
    expect(await p.warm.changed(TODAY)).toBe('saved');
    expect(p.state.reads).toBe(1);
    expect(p.state.saved.ann).toMatchObject({ logs: [{ id: 'log-1' }], savedAt: T0 });
    p.state.now = T0 + 1000;
    expect(await p.warm(TODAY)).toBe('fresh');
    expect(p.state.reads).toBe(1);
  });

  it('a refresh that fails is owed: the next Today load after the wait reads again, though the copy is young', async () => {
    const p = phone({ saved: { ann: week({ savedAt: T0 - HOUR }) } });
    p.state.answer = () => Promise.reject(new Error('Network request failed'));
    expect(await p.warm.changed(TODAY)).toBe('failed');
    p.state.now = T0 + 1000;
    expect(await p.warm(TODAY)).toBe('waiting');
    p.state.answer = () => Promise.resolve(done);
    p.state.now = T0 + WEEK_WARM_RETRY_MS;
    expect(await p.warm(TODAY)).toBe('saved');
    expect(p.state.saved.ann).toMatchObject({ logs: [{ id: 'log-1' }] });
    p.state.now += 1000;
    expect(await p.warm(TODAY)).toBe('fresh');
  });

  it('a week that was already on its way when the workout finished does not count: it is read once more', async () => {
    const p = phone();
    let release: (w: Omit<CachedPlan, 'savedAt'>) => void = () => undefined;
    p.state.answer = () => new Promise((r) => (release = r));
    const first = p.warm(TODAY);
    await Promise.resolve();
    await Promise.resolve();
    p.state.now = T0 + 500;
    expect(await p.warm.changed(TODAY)).toBe('busy');
    p.state.now = T0 + 900;
    release(week()); // read before the finish: no finished workout in it
    expect(await first).toBe('saved');
    p.state.answer = () => Promise.resolve(done);
    p.state.now = T0 + 2000;
    expect(await p.warm(TODAY)).toBe('saved');
    expect(p.state.reads).toBe(2);
    expect(p.state.saved.ann).toMatchObject({ logs: [{ id: 'log-1' }] });
  });

  it('a week the Workouts tab saved after the finish settles nothing (its read may have begun before the finish): Today reads once more', async () => {
    const p = phone({ saved: { ann: week({ savedAt: T0 - HOUR }) } });
    p.state.answer = () => Promise.reject(new Error('Network request failed'));
    expect(await p.warm.changed(TODAY)).toBe('failed');
    // The Workouts tab began its own load before the finish and saved it a minute after: no finished workout in it.
    p.state.saved.ann = week({ savedAt: T0 + 60_000 });
    p.state.answer = () => Promise.resolve(done);
    p.state.now = T0 + WEEK_WARM_RETRY_MS;
    expect(await p.warm(TODAY)).toBe('saved');
    expect(p.state.reads).toBe(2);
    expect(p.state.saved.ann).toMatchObject({ logs: [{ id: 'log-1' }] });
    p.state.now += 1000;
    expect(await p.warm(TODAY)).toBe('fresh');
    expect(p.state.reads).toBe(2);
  });

  it('the Workouts tab saves its week while the owed one is being read: the tab\'s copy stays, and Today reads once more', async () => {
    const p = phone({ saved: { ann: week({ savedAt: T0 - HOUR }) } });
    p.state.answer = () => {
      p.state.saved.ann = week({ savedAt: T0 + 100 }); // lands while this read is on its way
      return Promise.resolve(done);
    };
    expect(await p.warm.changed(TODAY)).toBe('newer_saved');
    p.state.answer = () => Promise.resolve(done);
    p.state.now = T0 + 5000;
    expect(await p.warm(TODAY)).toBe('saved');
    expect(p.state.saved.ann).toMatchObject({ logs: [{ id: 'log-1' }] });
    p.state.now += 1000;
    expect(await p.warm(TODAY)).toBe('fresh');
    expect(p.state.reads).toBe(2);
  });

  it('one person\'s finish never makes the next person on this phone read', async () => {
    const p = phone({ saved: { ann: week({ savedAt: T0 - HOUR }), bob: week({ savedAt: T0 - HOUR }) } });
    p.state.answer = () => Promise.reject(new Error('Network request failed'));
    await p.warm.changed(TODAY);
    p.state.user = 'bob';
    expect(await p.warm(TODAY)).toBe('fresh');
    expect(p.state.reads).toBe(1);
  });

  it('nobody signed in: nothing is noted and nothing is read', async () => {
    const p = phone({ user: null });
    expect(await p.warm.changed(TODAY)).toBe('signed_out');
    expect(p.state.reads).toBe(0);
  });

});

describe('which saves change what the saved week shows', () => {
  const going = { applied: true, revision: 4, status: 'in_progress' } as const;

  it('a save the server holds as finished counts; an ordinary save of a workout in progress does not', () => {
    const watch = createWeekChangeWatch();
    expect(watch.changedBy('log-1', going)).toBe(false);
    expect(watch.changedBy('log-1', { applied: true, revision: 5, status: 'completed' })).toBe(true);
    // The phone's copy was older, but the server's is finished: the week still shows it as done.
    expect(watch.changedBy('log-2', { applied: false, revision: 9, status: 'completed' })).toBe(true);
  });

  it('"Add missed sets": the first save of the reopened workout that reaches the server counts, once', () => {
    const watch = createWeekChangeWatch();
    watch.reopened('log-1', 4);
    // Another workout's save says nothing about the reopened one.
    expect(watch.changedBy('log-2', going)).toBe(false);
    expect(watch.changedBy('log-1', going)).toBe(true);
    expect(watch.changedBy('log-1', { ...going, revision: 5 })).toBe(false);
  });

  it('a discard that reaches the server counts, also after a reopen has already been read', () => {
    const watch = createWeekChangeWatch();
    watch.reopened('log-1', 4);
    expect(watch.changedBy('log-1', going)).toBe(true);
    expect(watch.changedBy('log-1', { applied: true, revision: 6, status: 'discarded' })).toBe(true);
    expect(createWeekChangeWatch().changedBy('log-3', { applied: true, revision: 2, status: 'discarded' })).toBe(true);
  });

  it('reopened and finished again before anything uploaded: the finish counts and nothing stays noted', () => {
    const watch = createWeekChangeWatch();
    watch.reopened('log-1', 6);
    expect(watch.changedBy('log-1', { applied: true, revision: 7, status: 'completed' })).toBe(true);
    expect(watch.changedBy('log-1', { ...going, revision: 8 })).toBe(false);
  });

  it('"Add missed sets" tapped while the finish is still uploading: the finish answers first and the reopen still counts', () => {
    const watch = createWeekChangeWatch();
    // The finish (revision 5) is on its way; the reopened workout is revision 6.
    watch.reopened('log-1', 6);
    expect(watch.changedBy('log-1', { applied: true, revision: 5, status: 'completed' })).toBe(true);
    // The reopened workout's own save, the one that takes "done" off the week: it must count.
    expect(watch.changedBy('log-1', { applied: true, revision: 6, status: 'in_progress' })).toBe(true);
    expect(watch.changedBy('log-1', { applied: true, revision: 7, status: 'in_progress' })).toBe(false);
  });

  it('a server that kept its own older copy does not use the note up', () => {
    const watch = createWeekChangeWatch();
    watch.reopened('log-1', 6);
    expect(watch.changedBy('log-1', { applied: false, revision: 5, status: 'in_progress' })).toBe(false);
    expect(watch.changedBy('log-1', { applied: true, revision: 9, status: 'in_progress' })).toBe(true);
  });
});

describe('the saved week keeps its time', () => {
  it('parseCachedPlan keeps savedAt, and drops one that is not a number', () => {
    expect(parseCachedPlan(JSON.stringify(week({ savedAt: T0 })))?.savedAt).toBe(T0);
    expect(parseCachedPlan(JSON.stringify({ ...week(), savedAt: 'yesterday' }))?.savedAt).toBeUndefined();
    expect(parseCachedPlan(JSON.stringify(week()))?.savedAt).toBeUndefined();
  });
});

describe('the Workouts tab with no week to show', () => {
  const USUAL = 'Something went wrong. Pull down to try again.';
  it('no signal says so, in the words the app already uses', () => {
    const cause = Object.assign(new TypeError('Network request failed'), {});
    expect(weekLoadErrorText(Object.assign(new Error(USUAL), { cause }), USUAL)).toBe(NO_SIGNAL_LINE);
    expect(NO_SIGNAL_LINE).toBe('No signal. Check your connection and try again.');
  });

  it('an answer from the server, a timeout or a held read keeps the usual text', () => {
    expect(weekLoadErrorText(Object.assign(new Error(USUAL), { cause: { message: 'permission denied', code: '42501' } }), USUAL)).toBe(USUAL);
    expect(weekLoadErrorText(Object.assign(new Error(USUAL), { cause: Object.assign(new Error('The request timed out'), { name: 'TimeoutError' }) }), USUAL)).toBe(USUAL);
    expect(weekLoadErrorText(new Error('anything else'), USUAL)).toBe(USUAL);
  });
});

describe('wiring', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  it('Today starts it only after a load with signal, and never waits for it', () => {
    const today = read('../app/(app)/(tabs)/today.tsx');
    expect(today).toContain("if (uid && (next.kind === 'first-time' || !next.offline)) void warmSavedWeek(day);");
    expect(today).not.toContain('await warmSavedWeek');
  });

  it('every workout save that reaches the server and changes the week refreshes the saved week, never waited for', () => {
    const run = read('./week-warm-run.ts');
    expect(run).toContain('if (weekChanges.changedBy(logId, result)) void warmSavedWeek.changed(localToday());');
    const hook = read('./use-active-log.tsx');
    // The award ask after an upload (awards.ts) is chained onto the same answer, after the week refresh.
    expect(hook).toContain('save: (doc) => saveLog(doc).then((result) => askAwardAfterSave(userId, doc.id, refreshSavedWeekAfterSave(doc.id, result))),');
    expect(hook).not.toContain('save: saveLog,');
  });

  it('"Add missed sets" notes the reopened workout only once it is back in progress on this phone', () => {
    const hook = read('./use-active-log.tsx');
    const refused = hook.indexOf('throw new Error(REOPEN_REFUSED);');
    // With the revision the reopen gave it: a finish still uploading answers with an older one.
    const noted = hook.indexOf('savedWeekReopened(logId, s.log.revision);');
    expect(refused).toBeGreaterThan(-1);
    expect(noted).toBeGreaterThan(refused);
    expect(read('./week-warm-run.ts')).toContain('weekChanges.reopened(logId, revision);');
  });

  it('the real reads are the Workouts tab\'s, every part required, saved under the person it was read for', () => {
    const run = read('./week-warm-run.ts');
    for (const part of ['fetchPlannedBetween(weekStart, to)', 'fetchLogsForDays(', 'fetchExtraLogs(', 'fetchComingUp(today)', 'fetchAnyTimeItems()', 'fetchAnyTimeSessions(']) {
      expect(run).toContain(part);
    }
    expect(run).not.toContain('.catch(');
    expect(run).toContain('cachePlanFor(userId, plan)');
    const api = read('./workouts-api.ts');
    expect(api).toContain('if (!isSignedInAs(userId)) return;');
    expect(api).toContain('savedAt: Date.now()');
  });

  it('the Workouts tab shows the no-signal line only for no signal', () => {
    expect(read('../app/(app)/(tabs)/workouts.tsx')).toContain('text: weekLoadErrorText(e, LOAD_FAILED)');
  });
});
