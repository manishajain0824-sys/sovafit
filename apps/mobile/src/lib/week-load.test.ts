// The Workouts tab's load and the copy it saves, with the real functions (week-load.ts, workouts-api.ts, plan-cache.ts,
// week-warm.ts). Only the phone's storage, who is signed in and the server's answers are stand-ins.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IsoDate } from '@caltracker/shared';
import type { LogForDay } from './log-api';
import type { CachedPlan } from './plan-cache';

type Phone = {
  user: string | null;
  store: Map<string, string>;
  refuseWrites: boolean;
  writes: number;
  planned: () => Promise<unknown[]>;
  logs: () => Promise<unknown[]>;
  extras: () => Promise<unknown[]>;
  items: () => Promise<Array<{ doc: { id: string } }>>;
};

const phone = vi.hoisted<Phone>(() => ({
  user: 'ann',
  store: new Map<string, string>(),
  refuseWrites: false,
  writes: 0,
  /** The server's answers; a test swaps one to fail it or to hold it. */
  planned: (): Promise<unknown[]> => Promise.resolve([]),
  logs: (): Promise<unknown[]> => Promise.resolve([]),
  extras: (): Promise<unknown[]> => Promise.resolve([]),
  items: (): Promise<Array<{ doc: { id: string } }>> => Promise.resolve([]),
}));

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: (k: string) => Promise.resolve(phone.store.get(k) ?? null),
    setItem: (k: string, v: string) => {
      if (phone.refuseWrites) return Promise.reject(new Error('disk full'));
      phone.writes += 1;
      phone.store.set(k, v);
      return Promise.resolve();
    },
  },
}));
vi.mock('./me', () => ({
  myUserIdNow: () => phone.user,
  isSignedInAs: (id: string) => phone.user === id,
  requireMyId: () => (phone.user ? Promise.resolve(phone.user) : Promise.reject(new Error('You are signed out. Sign in again.'))),
}));
vi.mock('./supabase', () => ({ supabase: {} }));
vi.mock('./log-api', () => ({
  fetchLogsForDays: () => phone.logs(),
  fetchExtraLogs: () => phone.extras(),
  fetchAnyTimeSessions: () => Promise.resolve([]),
}));
vi.mock('./workouts-api', async (original) => ({
  ...(await original<typeof import('./workouts-api')>()),
  fetchPlannedBetween: () => phone.planned(),
  fetchComingUp: () => Promise.resolve([]),
  fetchAnyTimeItems: () => phone.items(),
}));

import { todayCacheKey } from './device-cache-keys';
import { parseCachedPlan } from './plan-cache';
import { loadWeek } from './week-load';
import { createWeekWarmer, WEEK_WARM_RETRY_MS, weekCopyIsFresh } from './week-warm';
import { cachePlanFor, readCachedPlan, saveLoadedPlan } from './workouts-api';

const TODAY: IsoDate = '2026-12-26'; // a Saturday; its week starts Monday 21 Dec
const WEEK: IsoDate = '2026-12-21';
const LAST_WEEK: IsoDate = '2026-12-14';
const T0 = Date.parse('2026-12-26T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;

const key = (user: string) => todayCacheKey('workoutsPlan', user);
const savedFor = (user: string): CachedPlan | null => parseCachedPlan(phone.store.get(key(user)) ?? null);
const log = (id: string, status: LogForDay['status'] = 'completed'): LogForDay => ({
  id,
  workoutId: `w-${id}`,
  scheduledOn: TODAY,
  status,
  name: 'Legs',
  startedAt: '2026-12-26T08:00:00.000Z',
  finishedAt: status === 'completed' ? '2026-12-26T09:00:00.000Z' : null,
  lastActivityAt: '2026-12-26T09:00:00.000Z',
});
const copy = (over: Partial<CachedPlan> = {}): CachedPlan => ({ weekStart: WEEK, week: [], comingUp: [], logs: [], extras: [], ...over });
const put = (user: string, plan: CachedPlan) => phone.store.set(key(user), JSON.stringify(plan));
/** Lets the save that the load does not wait for finish. */
const settle = () => new Promise((r) => setTimeout(r, 0));
const noSignal = () => Promise.reject(new TypeError('Network request failed'));

/** A server read a test can end when it likes. */
function held<T>(value: T) {
  let release: () => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    release = () => resolve(value);
  });
  return { promise, release };
}

/** The real background warmer (week-warm.ts) over the real save and read, with a server that counts its reads. */
function warmer() {
  const state = { reads: 0 };
  const warm = createWeekWarmer({
    userId: () => phone.user,
    readSaved: readCachedPlan,
    fetchWeek: (weekStart) => {
      state.reads += 1;
      return Promise.resolve(copy({ weekStart, logs: [log('from-today')] }));
    },
    save: cachePlanFor,
    now: () => Date.now(),
  });
  return { state, warm };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(T0);
  phone.user = 'ann';
  phone.store.clear();
  phone.refuseWrites = false;
  phone.writes = 0;
  phone.planned = () => Promise.resolve([]);
  phone.logs = () => Promise.resolve([]);
  phone.extras = () => Promise.resolve([]);
  phone.items = () => Promise.resolve([]);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the Workouts tab saves the week for the person it was read for', () => {
  it('a whole load saves this week under that person, with the time', async () => {
    phone.logs = () => Promise.resolve([log('a')]);
    const shown = await loadWeek(WEEK, TODAY);
    await settle();
    expect(shown.offline).toBe(false);
    expect(savedFor('ann')).toMatchObject({ weekStart: WEEK, savedAt: T0 });
    expect(savedFor('ann')?.logs.map((l) => l.id)).toEqual(['a']);
    expect(weekCopyIsFresh(savedFor('ann'), WEEK, T0 + HOUR)).toBe(true);
  });

  it('Ann opens Workouts, signs out and Ben signs in before the last read returns: nothing is saved for Ben, or for Ann', async () => {
    const last = held([log('anns-workout')]);
    phone.logs = () => last.promise;
    const loading = loadWeek(WEEK, TODAY);
    await settle();
    phone.user = null;
    await settle();
    phone.user = 'ben';
    last.release();
    await loading;
    await settle();
    expect(phone.store.has(key('ben'))).toBe(false);
    expect(phone.store.has(key('ann'))).toBe(false);
    expect(phone.writes).toBe(0);
    // So Ben's own first load is still read from the server, and is his.
    expect(await readCachedPlan()).toBeNull();
  });

  it('Ann signs out before the last read returns: nothing is saved', async () => {
    const last = held<unknown[]>([]);
    phone.planned = () => last.promise;
    const loading = loadWeek(WEEK, TODAY);
    await settle();
    phone.user = null;
    last.release();
    await loading;
    await settle();
    expect(phone.writes).toBe(0);
  });

  it('nobody signed in when the load begins: nothing is saved', async () => {
    phone.user = null;
    await loadWeek(WEEK, TODAY);
    phone.user = 'ben';
    await settle();
    expect(phone.writes).toBe(0);
  });

  it('another week on screen is never saved', async () => {
    await loadWeek(LAST_WEEK, TODAY);
    await settle();
    expect(phone.writes).toBe(0);
  });

  it('Ben signing in over a saved week of Ann never reads hers', async () => {
    put('ann', copy({ savedAt: T0, logs: [log('anns')] }));
    phone.user = 'ben';
    phone.planned = noSignal;
    await expect(loadWeek(WEEK, TODAY)).rejects.toThrow();
    expect(await readCachedPlan()).toBeNull();
  });
});

describe('a week with a part that could not be read', () => {
  const parts: Array<[string, () => void]> = [
    ['the logs', () => (phone.logs = noSignal)],
    ['the extra workouts', () => (phone.extras = noSignal)],
    ['the Any time list', () => (phone.items = noSignal)],
  ];

  it.each(parts)('%s not read: the week is saved without a time, so Today repairs it at its next load', async (_name, fail) => {
    fail();
    await loadWeek(WEEK, TODAY);
    await settle();
    const saved = savedFor('ann');
    expect(saved?.weekStart).toBe(WEEK);
    expect(saved?.savedAt).toBeUndefined();
    expect(weekCopyIsFresh(saved, WEEK, Date.now())).toBe(false);

    const { state, warm } = warmer();
    await expect(warm(TODAY)).resolves.toBe('saved');
    expect(state.reads).toBe(1);
    expect(savedFor('ann')).toMatchObject({ savedAt: T0 });
    expect(savedFor('ann')?.logs.map((l) => l.id)).toEqual(['from-today']);
  });

  it.each(parts)('%s not read: a whole saved copy of the same week is left as it is', async (_name, fail) => {
    const whole = copy({ savedAt: T0 - HOUR, logs: [log('done-this-morning')] });
    put('ann', whole);
    const before = phone.store.get(key('ann'));
    fail();
    const shown = await loadWeek(WEEK, TODAY);
    await settle();
    expect(phone.store.get(key('ann'))).toBe(before);
    expect(phone.writes).toBe(0);
    expect(shown.offline).toBe(false);
  });

  it('the finished workout of the whole copy still shows when the logs cannot be read (never Start again)', async () => {
    put('ann', copy({ savedAt: T0 - HOUR, logs: [log('done-this-morning')] }));
    phone.logs = noSignal;
    const shown = await loadWeek(WEEK, TODAY);
    expect(shown.logs.map((l) => [l.id, l.status])).toEqual([['done-this-morning', 'completed']]);
  });

  it('it does replace a copy with no time (an older app, or an earlier partial load), and a copy of another week', async () => {
    put('ann', copy({ logs: [log('old')] }));
    phone.extras = noSignal;
    phone.logs = () => Promise.resolve([log('new')]);
    await loadWeek(WEEK, TODAY);
    await settle();
    expect(savedFor('ann')?.logs.map((l) => l.id)).toEqual(['new']);
    expect(savedFor('ann')?.savedAt).toBeUndefined();

    put('ann', copy({ weekStart: LAST_WEEK, savedAt: T0 - HOUR }));
    await loadWeek(WEEK, TODAY);
    await settle();
    expect(savedFor('ann')).toMatchObject({ weekStart: WEEK });
    expect(savedFor('ann')?.savedAt).toBeUndefined();
  });

  it('a later whole load replaces it and gives it the time', async () => {
    phone.logs = noSignal;
    await loadWeek(WEEK, TODAY);
    await settle();
    expect(savedFor('ann')?.savedAt).toBeUndefined();
    phone.logs = () => Promise.resolve([log('a')]);
    vi.setSystemTime(T0 + HOUR);
    await loadWeek(WEEK, TODAY);
    await settle();
    expect(savedFor('ann')).toMatchObject({ savedAt: T0 + HOUR });
  });

  it('Ann signs out while the saved copy is being looked at: nothing is written', async () => {
    phone.logs = noSignal;
    const saving = saveLoadedPlan('ann', copy(), false);
    phone.user = null;
    await saving;
    expect(phone.writes).toBe(0);
  });
});

describe('a save the phone refuses', () => {
  it('cachePlanFor lets the failure out', async () => {
    phone.refuseWrites = true;
    await expect(cachePlanFor('ann', copy())).rejects.toThrow('disk full');
  });

  it('the background read then waits 5 minutes instead of reading again at every Today load', async () => {
    phone.refuseWrites = true;
    const { state, warm } = warmer();
    await expect(warm(TODAY)).resolves.toBe('failed');
    expect(state.reads).toBe(1);
    vi.setSystemTime(T0 + 60 * 1000);
    await expect(warm(TODAY)).resolves.toBe('waiting');
    vi.setSystemTime(T0 + WEEK_WARM_RETRY_MS - 1);
    await expect(warm(TODAY)).resolves.toBe('waiting');
    expect(state.reads).toBe(1);

    phone.refuseWrites = false;
    vi.setSystemTime(T0 + WEEK_WARM_RETRY_MS);
    await expect(warm(TODAY)).resolves.toBe('saved');
    expect(state.reads).toBe(2);
    expect(savedFor('ann')).toMatchObject({ savedAt: T0 + WEEK_WARM_RETRY_MS });
  });

  it('the Workouts tab still shows its week (its own save never throws)', async () => {
    phone.refuseWrites = true;
    await expect(loadWeek(WEEK, TODAY)).resolves.toMatchObject({ weekStart: WEEK, offline: false });
    await expect(saveLoadedPlan('ann', copy(), true)).resolves.toBeUndefined();
    await expect(saveLoadedPlan('ann', copy(), false)).resolves.toBeUndefined();
    await settle();
    expect(phone.store.size).toBe(0);
  });
});

describe('the background save for someone who is no longer signed in', () => {
  it('cachePlanFor writes nothing and says so', async () => {
    phone.user = 'ben';
    await expect(cachePlanFor('ann', copy())).resolves.toBe(false);
    expect(phone.writes).toBe(0);
    await expect(cachePlanFor('ben', copy())).resolves.toBe(true);
    expect(savedFor('ben')).toMatchObject({ savedAt: T0 });
  });

  it('the warmer reports it as a change of person, not as saved', async () => {
    const warm = createWeekWarmer({
      userId: () => 'ann',
      readSaved: () => Promise.resolve(null),
      fetchWeek: (weekStart) => Promise.resolve(copy({ weekStart })),
      save: (userId, plan) => {
        phone.user = 'ben';
        return cachePlanFor(userId, plan);
      },
      now: () => Date.now(),
    });
    await expect(warm(TODAY)).resolves.toBe('user_changed');
    expect(phone.writes).toBe(0);
  });
});
