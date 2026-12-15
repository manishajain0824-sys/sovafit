import type { WorkoutDoc } from '@caltracker/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { api, log } = vi.hoisted(() => ({
  api: {
    fetchWorkoutsBetween: vi.fn(),
    fetchAnyWorkout: vi.fn(),
    fetchNextWorkout: vi.fn(),
    fetchMyCoachName: vi.fn(),
    fetchWorkoutDetail: vi.fn(),
    fetchWorkoutDetails: vi.fn(),
  },
  log: {
    fetchLogsForDays: vi.fn(),
    fetchExtraLogs: vi.fn((): Promise<unknown[]> => Promise.resolve([])),
    readCachedTodayExtras: vi.fn((): Promise<unknown[]> => Promise.resolve([])),
    cacheTodayLogs: vi.fn(() => Promise.resolve()),
    readCachedTodayLogs: vi.fn((): Promise<unknown[]> => Promise.resolve([])),
    cacheTodayDetail: vi.fn(() => Promise.resolve()),
    readCachedToday: vi.fn((): Promise<unknown[]> => Promise.resolve([])),
    readCachedDetail: vi.fn((): Promise<unknown> => Promise.resolve(null)),
  },
}));
vi.mock('./workouts-api', () => api);
vi.mock('./log-api', () => log);

import { afterLoadFailure, failureView, createLoadTickets, loadToday, workoutToStart } from './today-load';

const DAY = '2026-11-29';
const summary = (id: string) => ({ id, name: `W ${id}`, scheduledOn: DAY, exerciseCount: 3, programName: null });
const logRow = { id: 'l1', workoutId: 'w1', scheduledOn: DAY, status: 'completed', name: 'W w1', startedAt: 'a', finishedAt: 'b', lastActivityAt: 'b' };
const extraRow = { id: 'x1', name: 'Morning run', status: 'completed', startedAt: 'a', finishedAt: 'b', lastActivityAt: 'b' };
const doc = (id: string) => ({ id, name: `W ${id}`, blocks: [] }) as unknown as WorkoutDoc;

/** A promise the test resolves by hand, to see which reads start before others answer. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchWorkoutDetail.mockResolvedValue(null);
  api.fetchWorkoutDetails.mockResolvedValue([]);
  api.fetchMyCoachName.mockResolvedValue('Luca');
  log.readCachedTodayLogs.mockResolvedValue([]);
  log.fetchExtraLogs.mockResolvedValue([]);
  log.readCachedTodayExtras.mockResolvedValue([]);
  log.readCachedToday.mockResolvedValue([]);
  log.readCachedDetail.mockResolvedValue(null);
});

describe('loadToday: one round to the server (build 18)', () => {
  it('asks for the next workout and today’s logs while today’s workouts are still on their way', async () => {
    const between = deferred<unknown[]>();
    api.fetchWorkoutsBetween.mockReturnValue(between.promise);
    api.fetchAnyWorkout.mockResolvedValue([summary('w0')]);
    api.fetchNextWorkout.mockResolvedValue(summary('w9'));
    log.fetchLogsForDays.mockResolvedValue([]);
    const done = loadToday(DAY);
    await Promise.resolve();
    // All four reads are out before the first answer.
    expect(api.fetchNextWorkout).toHaveBeenCalledWith(DAY);
    expect(log.fetchLogsForDays).toHaveBeenCalledWith(DAY, DAY);
    expect(api.fetchAnyWorkout).toHaveBeenCalled();
    between.resolve([]);
    const data = await done;
    expect(data).toMatchObject({ kind: 'today', workouts: [], next: summary('w9'), logs: [], offline: false });
  });

  it('a day with workouts: no next workout, logs kept (and saved for offline)', async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([summary('w1')]);
    api.fetchAnyWorkout.mockResolvedValue([summary('w1')]);
    api.fetchNextWorkout.mockResolvedValue(summary('w9'));
    log.fetchLogsForDays.mockResolvedValue([logRow]);
    const data = await loadToday(DAY);
    expect(data).toMatchObject({ kind: 'today', workouts: [summary('w1')], next: null, logs: [logRow] });
    expect(log.cacheTodayLogs).toHaveBeenCalledWith(DAY, [logRow], []);
  });

  it('a rest day with an extra workout logged: it comes with today’s logs and is saved for offline', async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([]);
    api.fetchAnyWorkout.mockResolvedValue([summary('w0')]);
    api.fetchNextWorkout.mockResolvedValue(null);
    log.fetchLogsForDays.mockResolvedValue([]);
    log.fetchExtraLogs.mockResolvedValue([extraRow]);
    const data = await loadToday(DAY);
    expect(log.fetchExtraLogs).toHaveBeenCalledWith(DAY, DAY);
    expect(data).toMatchObject({ kind: 'today', workouts: [], logs: [], extras: [extraRow] });
    expect(log.cacheTodayLogs).toHaveBeenCalledWith(DAY, [], [extraRow]);
  });

  it('a new client (no workouts yet) who logged an extra workout today sees it, not the welcome', async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([]);
    api.fetchAnyWorkout.mockResolvedValue([]);
    api.fetchNextWorkout.mockResolvedValue(null);
    log.fetchLogsForDays.mockResolvedValue([]);
    log.fetchExtraLogs.mockResolvedValue([extraRow]);
    await expect(loadToday(DAY)).resolves.toMatchObject({ kind: 'today', workouts: [], next: null, extras: [extraRow] });
    log.fetchExtraLogs.mockResolvedValue([]);
    await expect(loadToday(DAY)).resolves.toEqual({ kind: 'first-time', coachName: 'Luca' });
  });

  it('extra workouts that can’t be read fall back to the saved copy, without losing the logs read', async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([summary('w1')]);
    api.fetchAnyWorkout.mockResolvedValue([summary('w1')]);
    api.fetchNextWorkout.mockResolvedValue(null);
    log.fetchLogsForDays.mockResolvedValue([logRow]);
    log.fetchExtraLogs.mockRejectedValue(new Error('offline'));
    log.readCachedTodayExtras.mockResolvedValue([extraRow]);
    await expect(loadToday(DAY)).resolves.toMatchObject({ logs: [logRow], extras: [extraRow] });
    expect(log.cacheTodayLogs).toHaveBeenCalledWith(DAY, [logRow], [extraRow]);
  });

  it('a failed next-workout read fails Today only on a rest day (as before)', async () => {
    api.fetchAnyWorkout.mockResolvedValue([summary('w0')]);
    api.fetchNextWorkout.mockRejectedValue(new Error('boom'));
    log.fetchLogsForDays.mockResolvedValue([]);
    api.fetchWorkoutsBetween.mockResolvedValue([summary('w1')]);
    await expect(loadToday(DAY)).resolves.toMatchObject({ kind: 'today', next: null });
    api.fetchWorkoutsBetween.mockResolvedValue([]);
    await expect(loadToday(DAY)).rejects.toThrow('boom');
  });

  it('logs that can’t be read fall back to the saved copy', async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([summary('w1')]);
    api.fetchAnyWorkout.mockResolvedValue([summary('w1')]);
    api.fetchNextWorkout.mockResolvedValue(null);
    log.fetchLogsForDays.mockRejectedValue(new Error('offline'));
    log.readCachedTodayLogs.mockResolvedValue([logRow]);
    await expect(loadToday(DAY)).resolves.toMatchObject({ logs: [logRow] });
  });

  it('no signal: today’s saved workouts, marked offline; no saved ones: the error', async () => {
    api.fetchWorkoutsBetween.mockRejectedValue(new Error('offline'));
    api.fetchAnyWorkout.mockRejectedValue(new Error('offline'));
    api.fetchNextWorkout.mockRejectedValue(new Error('offline'));
    log.fetchLogsForDays.mockRejectedValue(new Error('offline'));
    await expect(loadToday(DAY)).rejects.toThrow('offline');
    log.readCachedToday.mockResolvedValue([{ doc: doc('w1'), scheduledOn: DAY, videoUrls: {} }] as never);
    const data = await loadToday(DAY);
    expect(data).toMatchObject({ kind: 'today', offline: true, workouts: [{ id: 'w1', scheduledOn: DAY }], plansLater: null });
  });

  it('a first-time client: the welcome with the coach’s name', async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([]);
    api.fetchAnyWorkout.mockResolvedValue([]);
    api.fetchNextWorkout.mockResolvedValue(null);
    log.fetchLogsForDays.mockResolvedValue([]);
    await expect(loadToday(DAY)).resolves.toEqual({ kind: 'first-time', coachName: 'Luca' });
  });

  it("reads all of today's plans in one batched call", async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([summary("w1"), summary("w2")]);
    api.fetchAnyWorkout.mockResolvedValue([summary("w1")]);
    api.fetchNextWorkout.mockResolvedValue(null);
    log.fetchLogsForDays.mockResolvedValue([]);
    api.fetchWorkoutDetails.mockResolvedValue([
      { doc: doc("w1"), scheduledOn: DAY, videoUrls: {} },
      { doc: doc("w2"), scheduledOn: DAY, videoUrls: {} },
    ]);
    const data = await loadToday(DAY);
    if (data.kind !== "today" || !data.plansLater) throw new Error("expected plans later");
    await expect(data.plansLater).resolves.toEqual({ plans: { w1: doc("w1"), w2: doc("w2") }, fresh: true });
    expect(api.fetchWorkoutDetails).toHaveBeenCalledTimes(1);
    expect(api.fetchWorkoutDetails).toHaveBeenCalledWith(["w1", "w2"]);
    expect(api.fetchWorkoutDetail).not.toHaveBeenCalled();
  });

  it('the whole plans arrive later, marked fresh only when read from the server', async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([summary('w1')]);
    api.fetchAnyWorkout.mockResolvedValue([summary('w1')]);
    api.fetchNextWorkout.mockResolvedValue(null);
    log.fetchLogsForDays.mockResolvedValue([]);
    api.fetchWorkoutDetails.mockResolvedValue([{ doc: doc("w1"), scheduledOn: DAY, videoUrls: {} }]);
    const data = await loadToday(DAY);
    if (data.kind !== 'today' || !data.plansLater) throw new Error('expected plans later');
    await expect(data.plansLater).resolves.toEqual({ plans: { w1: doc('w1') }, fresh: true });

    api.fetchWorkoutDetails.mockRejectedValue(new Error("offline"));
    log.readCachedToday.mockResolvedValue([{ doc: doc('w1'), scheduledOn: DAY, videoUrls: {} }] as never);
    const again = await loadToday(DAY);
    if (again.kind !== 'today' || !again.plansLater) throw new Error('expected plans later');
    await expect(again.plansLater).resolves.toEqual({ plans: { w1: doc('w1') }, fresh: false });
  });
});

describe('workoutToStart (owner decision: Start always reads the newest plan)', () => {
  it('asks the server even right after Today loaded the same plan', async () => {
    api.fetchWorkoutsBetween.mockResolvedValue([summary('w1')]);
    api.fetchAnyWorkout.mockResolvedValue([summary('w1')]);
    api.fetchNextWorkout.mockResolvedValue(null);
    log.fetchLogsForDays.mockResolvedValue([]);
    api.fetchWorkoutDetail.mockResolvedValue({ doc: doc('w1'), scheduledOn: DAY, videoUrls: {} });
    const today = await loadToday(DAY);
    if (today.kind === 'today') await today.plansLater;
    api.fetchWorkoutDetail.mockClear();
    api.fetchWorkoutDetail.mockResolvedValueOnce({ doc: doc('edited'), scheduledOn: DAY, videoUrls: {} });
    await expect(workoutToStart('w1')).resolves.toEqual(doc('edited'));
    expect(api.fetchWorkoutDetail).toHaveBeenCalledTimes(1);
    expect(api.fetchWorkoutDetail).toHaveBeenCalledWith('w1');
  });

  it('no signal: the copy saved on the phone (as before), else it fails', async () => {
    api.fetchWorkoutDetail.mockRejectedValueOnce(new Error('offline'));
    log.readCachedDetail.mockResolvedValueOnce({ doc: doc('saved'), scheduledOn: DAY, videoUrls: {} });
    await expect(workoutToStart('w1')).resolves.toEqual(doc('saved'));
    api.fetchWorkoutDetail.mockRejectedValueOnce(new Error('offline'));
    await expect(workoutToStart('w1')).rejects.toThrow();
  });
});

describe('afterLoadFailure: Today’s saved copy and a failed refresh (review M2)', () => {
  const network = Object.assign(new Error('Something went wrong. Pull down to try again.'), {
    cause: { message: 'TypeError: Network request failed', code: '' },
  });
  const refused = Object.assign(new Error('Something went wrong. Pull down to try again.'), {
    cause: { message: 'permission denied', code: '42501' },
  });

  it('saved copy on screen + no signal: keep it, with the Offline pill', () => {
    expect(afterLoadFailure(true, network)).toBe('offline');
    expect(afterLoadFailure(true, { message: 'TypeError: Network request failed', code: '' })).toBe('offline');
  });

  it('saved copy on screen + any other failure: the error card, not labelled offline', () => {
    expect(afterLoadFailure(true, refused)).toBe('error');
    expect(afterLoadFailure(true, new Error('bug'))).toBe('error');
  });

  it('a busy server (504, PGRST003, timeout) is busy, not offline, with or without a saved copy', () => {
    const busy = Object.assign(new Error('Something went wrong. Pull down to try again.'), { cause: { message: 'timeout', code: 'PGRST003' } });
    expect(afterLoadFailure(true, busy)).toBe('busy');
    expect(afterLoadFailure(false, busy)).toBe('busy');
    expect(afterLoadFailure(true, { status: 504, message: 'Gateway Timeout' })).toBe('busy');
    expect(afterLoadFailure(true, new Error('Request timed out'))).toBe('busy');
  });

  it('failureView: a saved copy stays on a busy server; only nothing-saved gets the busy card', () => {
    const busy = { status: 504, message: 'Gateway Timeout' };
    const abort = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    expect(failureView(true, busy)).toBe('saved-busy');
    expect(failureView(true, abort)).toBe('saved-busy');
    expect(failureView(false, busy)).toBe('busy-card');
    expect(failureView(true, network)).toBe('offline');
    expect(failureView(false, refused)).toBe('error');
  });

  it('nothing saved on screen: the error card, as before', () => {
    expect(afterLoadFailure(false, network)).toBe('error');
    expect(afterLoadFailure(false, refused)).toBe('error');
  });
});

describe('load tickets: a late, older load never overwrites a newer one (review M1)', () => {
  it('only the latest ticket is current, so an older load’s late plans are dropped', async () => {
    const tickets = createLoadTickets();
    const applied: string[] = [];
    const first = tickets.next();
    const late = deferred<string>();
    void late.promise.then((p) => {
      if (tickets.isCurrent(first)) applied.push(p);
    });
    const second = tickets.next(); // pull to refresh while the first is still reading its plans
    late.resolve('plans from the first load');
    await late.promise;
    await Promise.resolve();
    expect(applied).toEqual([]);
    expect(tickets.isCurrent(second)).toBe(true);
    expect(tickets.isCurrent(first)).toBe(false);
  });
});
