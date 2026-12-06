import { describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();
let signedIn: string | null = 'u1';
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { setItem: (k: string, v: string) => Promise.resolve(void store.set(k, v)), getItem: (k: string) => Promise.resolve(store.get(k) ?? null) },
}));
vi.mock('./me', () => ({ isSignedInAs: (id: string) => signedIn === id }));

import { cacheTodayData, parseCachedToday, readCachedTodayData, serializeToday, todayMainKey, type CachedTodayData } from './today-cache';

const DAY = '2026-11-29';
const w = { id: 'w1', name: 'Legs', scheduledOn: DAY, exerciseCount: 5, programName: 'Block A', programDay: { week: 1, day: 2 } };
const log = { id: 'l1', workoutId: 'w1', scheduledOn: DAY, status: 'completed', name: 'Legs', startedAt: 'a', finishedAt: 'b', lastActivityAt: 'b' };
const extra = { id: 'x1', name: 'Morning run', status: 'completed' as const, startedAt: 'a', finishedAt: 'b', lastActivityAt: 'b' };
const data: CachedTodayData = { kind: 'today', workouts: [w], next: null, logs: [log as never], extras: [extra] };

describe('Today’s saved list (build 18: drawn at launch, then refreshed)', () => {
  it('round-trips today’s list and the first-time welcome', () => {
    expect(parseCachedToday(serializeToday(DAY, data), DAY)).toEqual(data);
    const first: CachedTodayData = { kind: 'first-time', coachName: 'Luca' };
    expect(parseCachedToday(serializeToday(DAY, first), DAY)).toEqual(first);
  });

  it('reads a copy saved before extra workouts showed as having none, and drops unreadable ones', () => {
    const old = JSON.stringify({ v: 1, date: DAY, data: { kind: 'today', workouts: [w], next: null, logs: [] } });
    expect(parseCachedToday(old, DAY)).toMatchObject({ kind: 'today', extras: [] });
    const junk = serializeToday(DAY, { ...data, extras: [{ id: 2 } as never, extra] });
    expect(parseCachedToday(junk, DAY)).toMatchObject({ extras: [extra] });
  });

  it('is saved per user under the Today prefix (forgotten on Sign out)', () => {
    expect(todayMainKey('u1')).toBe('caltracker.today.main.u1');
  });

  it('only today’s copy is shown: another day’s is none', () => {
    expect(parseCachedToday(serializeToday('2026-11-28', data), DAY)).toBeNull();
  });

  it('nothing saved, unreadable or another shape counts as none, never a crash', () => {
    expect(parseCachedToday(null, DAY)).toBeNull();
    expect(parseCachedToday('not json', DAY)).toBeNull();
    expect(parseCachedToday('null', DAY)).toBeNull();
    expect(parseCachedToday(JSON.stringify({ v: 2, date: DAY, data }), DAY)).toBeNull();
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: { kind: 'later-kind' } }), DAY)).toBeNull();
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: { kind: 'today', workouts: 'x' } }), DAY)).toBeNull();
  });

  it('a workout it can’t read drops the whole copy (never a wrong day); a bad log is dropped alone', () => {
    const badWorkout = { ...data, workouts: [w, { id: 3 }] };
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: badWorkout }), DAY)).toBeNull();
    const badLog = { ...data, logs: [log, { id: 'x', status: 'someday' }] };
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: badLog }), DAY)).toEqual(data);
  });

  it('fills safe defaults for missing optional fields', () => {
    const bare = { kind: 'today', workouts: [{ id: 'w1', name: 'Legs', scheduledOn: DAY }], next: { id: 'n', name: 'Next', scheduledOn: '2026-11-30' } };
    expect(parseCachedToday(JSON.stringify({ v: 1, date: DAY, data: bare }), DAY)).toEqual({
      kind: 'today',
      workouts: [{ id: 'w1', name: 'Legs', scheduledOn: DAY, exerciseCount: 0, programName: null, programDay: null }],
      next: { id: 'n', name: 'Next', scheduledOn: '2026-11-30', exerciseCount: 0, programName: null, programDay: null },
      logs: [],
      extras: [],
    });
  });
});

describe('saving only for the account still signed in (review M3)', () => {
  it('saves for the signed-in user', async () => {
    store.clear();
    signedIn = 'u1';
    await cacheTodayData('u1', DAY, data);
    expect(await readCachedTodayData('u1', DAY)).toEqual(data);
  });

  it('a load answering after Sign out or an account switch saves nothing', async () => {
    store.clear();
    signedIn = null;
    await cacheTodayData('u1', DAY, data);
    signedIn = 'u2';
    await cacheTodayData('u1', DAY, data);
    expect(store.size).toBe(0);
  });
});
