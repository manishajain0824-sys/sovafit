import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTO_FINISH_IDLE_MS, composeFinishNotes, feelScore, feelScoreFromNotes, FEELINGS, type WorkoutLogDoc } from '@caltracker/shared';
import { memoryStorage, sampleLog } from './log-fixtures';
import { createLogStore, type LogStore } from './log-store';
import {
  NOT_A_CLIENT,
  RETRY_BACKOFF_MS,
  STUCK_AFTER,
  SYNC_DEBOUNCE_MS,
  createLogSync,
  isExerciseUnavailable,
  isNotAClient,
  lostCompletedSets,
  unavailableExerciseId,
  withoutDeadSwap,
  resolveRefusal,
  stuckReason,
  type SaveLogResult,
} from './log-sync';

const networkError = () => new TypeError('Network request failed');
const applied = (doc: WorkoutLogDoc): SaveLogResult => ({ applied: true, revision: doc.revision, status: doc.status });

async function storeWith(log: WorkoutLogDoc, lastSyncedRevision = 0): Promise<LogStore> {
  const store = createLogStore(memoryStorage(), 'user-1');
  await store.save({ log, lastSyncedRevision });
  return store;
}

/** A save that resolves only when the test says so. */
function deferredSave() {
  const calls: { doc: WorkoutLogDoc; resolve: (r: SaveLogResult) => void }[] = [];
  const save = vi.fn(
    (doc: WorkoutLogDoc) => new Promise<SaveLogResult>((resolve) => calls.push({ doc, resolve })),
  );
  return { save, calls };
}

beforeEach(() => {
  vi.useFakeTimers();
  // 20 minutes after the sample log's last activity: well inside the auto-finish window.
  vi.setSystemTime(new Date('2026-11-05T09:30:00.000Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('timing constants', () => {
  it('debounces for 1 s and backs off 5 s, 15 s, 60 s, then 300 s', () => {
    expect(SYNC_DEBOUNCE_MS).toBe(1000);
    expect(RETRY_BACKOFF_MS).toEqual([5000, 15000, 60000, 300000]);
  });
});

describe('resolveRefusal', () => {
  it('keeps the local log and pushes again when the server is in progress at an older revision', () => {
    expect(resolveRefusal(sampleLog({ revision: 6 }), sampleLog({ revision: 5 }))).toEqual({ kind: 'push' });
  });

  it('adopts a log the coach corrected or someone finished, at its revision', () => {
    const server = sampleLog({ revision: 4, status: 'completed', finishedAt: '2026-11-05T10:00:00.000Z' });
    expect(resolveRefusal(sampleLog({ revision: 6 }), server)).toEqual({
      kind: 'adopt',
      stored: { log: server, lastSyncedRevision: 4 },
    });
  });

  it('adopts the server log when it is in progress at the same or a newer revision', () => {
    const same = sampleLog({ revision: 6, name: 'Server' });
    expect(resolveRefusal(sampleLog({ revision: 6 }), same)).toEqual({ kind: 'adopt', stored: { log: same, lastSyncedRevision: 6 } });
    const newer = sampleLog({ revision: 7, name: 'Server' });
    expect(resolveRefusal(sampleLog({ revision: 6 }), newer)).toEqual({ kind: 'adopt', stored: { log: newer, lastSyncedRevision: 7 } });
  });

  it('adopts a discarded server log even when the phone has a higher revision', () => {
    const server = sampleLog({ revision: 2, status: 'discarded' });
    expect(resolveRefusal(sampleLog({ revision: 9 }), server)).toMatchObject({ kind: 'adopt' });
  });

  it('adopts, never pushes, when someone else logs the workout, even with a higher phone revision', () => {
    const server = sampleLog({ revision: 5, name: 'Coach copy' });
    expect(resolveRefusal(sampleLog({ revision: 9 }), server, true)).toEqual({ kind: 'adopt', stored: { log: server, lastSyncedRevision: 5 } });
  });

  it('keeps the local log and retries later when the server log cannot be read', () => {
    expect(resolveRefusal(sampleLog({ revision: 6 }), null)).toEqual({ kind: 'retry' });
  });
});

describe('createLogSync', () => {
  it('debounces: two pushes within 1 s save once', async () => {
    const store = await storeWith(sampleLog({ revision: 1 }));
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    sync.push();
    expect(sync.status()).toBe('pending');
    await vi.advanceTimersByTimeAsync(500);
    sync.push();
    await vi.advanceTimersByTimeAsync(999);
    expect(save).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(sync.status()).toBe('synced');
    expect(await store.load()).toMatchObject({ lastSyncedRevision: 1 });
  });

  it('retries a failed save after 5 s and then 15 s, then records it as synced', async () => {
    const store = await storeWith(sampleLog({ revision: 3 }), 1);
    const save = vi
      .fn<(doc: WorkoutLogDoc) => Promise<SaveLogResult>>()
      .mockRejectedValueOnce(networkError())
      .mockRejectedValueOnce(networkError())
      .mockImplementation((doc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });

    const first = await sync.flushNow();
    expect(first.status).toBe('pending');
    expect(sync.status()).toBe('pending');
    expect(save).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(4999);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(sync.status()).toBe('offline');

    await vi.advanceTimersByTimeAsync(14999);
    expect(save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(3);
    expect(sync.status()).toBe('synced');
    expect(await store.load()).toMatchObject({ log: { revision: 3 }, lastSyncedRevision: 3 });

    // Nothing more is scheduled once it has synced.
    await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('backs off 5 s, 15 s, 60 s, then 300 s steady', async () => {
    const store = await storeWith(sampleLog({ revision: 1 }));
    const delays: number[] = [];
    const pending: (() => void)[] = [];
    const schedule = (fn: () => void, ms: number) => {
      delays.push(ms);
      pending.push(fn);
      return () => undefined;
    };
    const save = vi.fn(() => Promise.reject(networkError()));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, schedule });
    await sync.flushNow();
    for (let i = 0; i < 5; i++) {
      pending.shift()!(); // the retry fires; its flush schedules the next one once the save has failed
      await vi.waitFor(() => expect(pending).toHaveLength(1));
    }
    expect(delays).toEqual([5000, 15000, 60000, 300000, 300000, 300000]);
  });

  it('uploads the stored log after an app restart in the middle of retrying', async () => {
    const storage = memoryStorage();
    const before = createLogStore(storage, 'user-1');
    await before.save({ log: sampleLog({ revision: 4 }), lastSyncedRevision: 2 });
    const failing = createLogSync({
      save: vi.fn(() => Promise.reject(networkError())),
      fetchLog: vi.fn(),
      store: before,
      schedule: () => () => undefined, // the app is killed before the retry fires
    });
    expect((await failing.flushNow()).status).toBe('pending');

    // The app starts again: a new store and a new sync over the same phone storage.
    const after = createLogStore(storage, 'user-1');
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store: after });
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save).toHaveBeenCalledWith(sampleLog({ revision: 4 }));
    expect(await after.load()).toMatchObject({ lastSyncedRevision: 4 });
  });

  it('(a) adopts a log the coach corrected and, as it is finished, clears the phone copy', async () => {
    const store = await storeWith(sampleLog({ revision: 6 }), 5);
    const server = sampleLog({
      revision: 5,
      status: 'completed',
      finishedAt: '2026-11-05T09:30:00.000Z',
      name: 'Corrected by coach',
    });
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 5, status: 'completed' }));
    const fetchLog = vi.fn(() => Promise.resolve(server));
    const sync = createLogSync({ save, fetchLog, store });

    const result = await sync.flushNow();
    expect(fetchLog).toHaveBeenCalledWith(server.id);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ status: 'synced', adopted: server });
    expect(await store.load()).toBeNull();
  });

  it('adopts an in-progress server log and keeps it on the phone', async () => {
    const store = await storeWith(sampleLog({ revision: 6 }), 5);
    const server = sampleLog({ revision: 6, name: 'Server copy' });
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 6, status: 'in_progress' }));
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(server)), store });
    expect(await sync.flushNow()).toEqual({ status: 'synced', adopted: server });
    expect(await store.load()).toEqual({ log: server, lastSyncedRevision: 6 });
  });

  it('takes the coach\'s copy once when the coach took the workout over, never pushes, and says so', async () => {
    // The phone has edits the server never saw (revision 9); the coach took over at 5 and logs on.
    const store = await storeWith(sampleLog({ revision: 9 }), 4);
    const coach = sampleLog({ revision: 6, name: 'Coach copy' });
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 6, status: 'in_progress', loggedByOther: true }));
    const held: WorkoutLogDoc[] = [];
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(coach)), store, onHeldByOther: (d) => held.push(d) });
    expect(await sync.flushNow()).toEqual({ status: 'synced', adopted: coach });
    expect(save).toHaveBeenCalledTimes(1);
    expect(held).toEqual([coach]);
    expect(await store.load()).toEqual({ log: coach, lastSyncedRevision: 6 });
  });

  it('uploads the sets ticked just before a take over (the final save), then shows the coach\'s copy', async () => {
    // The phone ticked a set (revision 9) the server never saw; the coach took over at 5 and has not saved yet, so
    // the server applies this one final save and says the coach logs it now.
    const local = sampleLog({ revision: 9 });
    const store = await storeWith(local, 5);
    // The server stores it 1000 above the take over's revision (5), so the coach's page re-applies its edits on it.
    const server = sampleLog({ revision: 1005, name: 'Server copy' });
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: true, revision: 1005, status: 'in_progress', loggedByOther: true }));
    const held: WorkoutLogDoc[] = [];
    const rejected = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(server)), store, onHeldByOther: (d) => held.push(d), onRejected: rejected });
    expect(await sync.recheck()).toEqual({ status: 'synced', adopted: server });
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith(local);
    expect(held).toEqual([server]);
    // Nothing was lost, so no "sets replaced" note.
    expect(rejected).not.toHaveBeenCalled();
    expect(await store.load()).toEqual({ log: server, lastSyncedRevision: 1005 });
  });

  it('after a reclaim (or hand back) adopts the server copy over its own older queued edits', async () => {
    // The phone queued revision 9 before the coach took over; the reclaim put the server at 1009 with the coach's sets.
    const store = await storeWith(sampleLog({ revision: 9 }), 4);
    const server = sampleLog({ revision: 1009, name: 'Coach sets' });
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 1009, status: 'in_progress' }));
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(server)), store });
    expect(await sync.recheck()).toEqual({ status: 'synced', adopted: server });
    expect(save).toHaveBeenCalledTimes(1);
    // The next edit goes above the server's revision, so it applies.
    expect(await store.load()).toEqual({ log: server, lastSyncedRevision: 1009 });
  });

  it('settles a pending finished log the coach holds from the server copy, without pushing again', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.save({ log: sampleLog({ revision: 8, status: 'completed', finishedAt: '2026-11-05T09:20:00.000Z' }), lastSyncedRevision: 2 });
    await store.park();
    const coach = sampleLog({ revision: 3, name: 'Coach copy' });
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 3, status: 'in_progress', loggedByOther: true }));
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(coach)), store });
    await sync.flushNow();
    expect(save).toHaveBeenCalledTimes(1);
    expect(await store.loadPending()).toEqual([]);
  });

  it('(b) keeps the phone log and pushes again when the server is in progress at an older revision', async () => {
    const local = sampleLog({ revision: 6 });
    const store = await storeWith(local, 4);
    const save = vi
      .fn<(doc: WorkoutLogDoc) => Promise<SaveLogResult>>()
      .mockResolvedValueOnce({ applied: false, revision: 5, status: 'in_progress' })
      .mockImplementation((doc) => Promise.resolve(applied(doc)));
    const fetchLog = vi.fn(() => Promise.resolve(sampleLog({ revision: 5, name: 'Older' })));
    const sync = createLogSync({ save, fetchLog, store });

    const result = await sync.flushNow();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(local);
    expect(result).toEqual({ status: 'synced', adopted: null });
    expect(await store.load()).toEqual({ log: local, lastSyncedRevision: 6 });
  });

  // A1: the server reads workout_logs.feel (1-5) from the finish note's first line, so the feel rides in the same
  // queued save as the note, online or offline (nothing else to sync, no new question).
  it.each(FEELINGS)('the %s finish note carries its 1-5 feel to the server, and survives an offline save', async (feel) => {
    const notes = composeFinishNotes(feel, 'Shoulder felt tight');
    const local = sampleLog({ revision: 3, notes });
    const store = await storeWith(local, 1);
    const save = vi
      .fn<(doc: WorkoutLogDoc) => Promise<SaveLogResult>>()
      .mockRejectedValueOnce(networkError())
      .mockImplementation((doc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    expect((await sync.flushNow()).status).toBe('pending'); // offline: the note stays on the phone
    expect((await store.load())?.log.notes).toBe(notes);
    await vi.advanceTimersByTimeAsync(5000);
    const sent = save.mock.calls.at(-1)![0];
    expect(sent.notes).toBe(notes);
    expect(feelScoreFromNotes(sent.notes ?? null)).toBe(feelScore(feel));
  });

  it('does not spin when the server keeps refusing an in-progress log it holds at an older revision', async () => {
    const store = await storeWith(sampleLog({ revision: 6 }));
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 5, status: 'in_progress' }));
    const delays: number[] = [];
    const sync = createLogSync({
      save,
      fetchLog: vi.fn(() => Promise.resolve(sampleLog({ revision: 5 }))),
      store,
      schedule: (_fn, ms) => {
        delays.push(ms);
        return () => undefined;
      },
    });
    expect((await sync.flushNow()).status).toBe('pending');
    expect(save.mock.calls.length).toBeLessThanOrEqual(5);
    expect(delays).toEqual([5000]);
  });

  it('keeps the phone log and retries when the server refuses but its log cannot be read', async () => {
    const local = sampleLog({ revision: 6 });
    const store = await storeWith(local, 4);
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 5, status: 'in_progress' }));
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(null)), store });
    expect(await sync.flushNow()).toEqual({ status: 'pending', adopted: null });
    expect(await store.load()).toEqual({ log: local, lastSyncedRevision: 4 });
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(2);
    // The server answering does not reset the backoff: the next try is 15 s later, not 5 s.
    await vi.advanceTimersByTimeAsync(14999);
    expect(save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('(c) pushes an edit made while a save is in flight once that save finishes, one save at a time', async () => {
    const store = await storeWith(sampleLog({ revision: 1 }));
    const { save, calls } = deferredSave();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });

    const flushing = sync.flushNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);

    // The client ticks another set while the first save is still on its way.
    await store.update((s) => (s ? { ...s, log: { ...s.log, revision: 2, notes: 'Second set' } } : s));
    sync.push();
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS);
    expect(calls).toHaveLength(1); // still waiting for the first save

    calls[0].resolve(applied(calls[0].doc));
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(2);
    expect(calls[1].doc).toMatchObject({ revision: 2, notes: 'Second set' });
    expect(sync.status()).toBe('pending');

    calls[1].resolve(applied(calls[1].doc));
    await flushing;
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS);
    expect(calls).toHaveLength(2);
    expect(sync.status()).toBe('synced');
    expect(await store.load()).toMatchObject({ log: { revision: 2 }, lastSyncedRevision: 2 });
  });

  it('never runs two saves at once when flushed twice', async () => {
    const store = await storeWith(sampleLog({ revision: 1 }));
    const { save, calls } = deferredSave();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    const a = sync.flushNow();
    const b = sync.flushNow();
    await vi.advanceTimersByTimeAsync(0);
    expect(calls).toHaveLength(1);
    calls[0].resolve(applied(calls[0].doc));
    await Promise.all([a, b]);
    expect(calls).toHaveLength(1); // the second flush found nothing new to send
  });

  it('(d) clears the phone copy once a finished log has synced', async () => {
    const done = sampleLog({ revision: 9, status: 'completed', finishedAt: '2026-11-05T09:40:00.000Z' });
    const store = await storeWith(done, 8);
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    expect(await sync.flushNow()).toEqual({ status: 'synced', adopted: null });
    expect(save).toHaveBeenCalledWith(done);
    expect(await store.load()).toBeNull();
  });

  it('clears a discarded log that has already synced without saving again', async () => {
    const store = await storeWith(sampleLog({ revision: 3, status: 'discarded' }), 3);
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save).not.toHaveBeenCalled();
    expect(await store.load()).toBeNull();
  });

  it('is synced with nothing to send when no log is stored', async () => {
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store: createLogStore(memoryStorage(), 'user-1') });
    expect(await sync.flushNow()).toEqual({ status: 'synced', adopted: null });
    expect(save).not.toHaveBeenCalled();
  });

  it('finishes a forgotten workout with the shared auto-finish rule before sending it', async () => {
    const log = sampleLog({ revision: 2 });
    const store = await storeWith(log, 2);
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const now = () => Date.parse(log.lastActivityAt) + AUTO_FINISH_IDLE_MS;
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, now });
    await sync.flushNow();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'completed', autoFinished: true, finishedAt: '2026-11-05T09:10:00.000Z', revision: 3 }),
    );
    expect(await store.load()).toBeNull();
  });
  it('tells the screen when a background retry adopts the server doc', async () => {
    const store = await storeWith(sampleLog({ revision: 5 }), 4);
    const server = sampleLog({ revision: 7, name: 'Server copy' });
    const save = vi
      .fn<(doc: WorkoutLogDoc) => Promise<SaveLogResult>>()
      .mockRejectedValueOnce(networkError())
      .mockResolvedValue({ applied: false, revision: 7, status: 'in_progress' });
    const onAdopt = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(server)), store, onAdopt });
    sync.push(); // debounced, so the screen never sees a flushNow result for any of this
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS);
    expect(onAdopt).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(RETRY_BACKOFF_MS[0]);
    expect(onAdopt).toHaveBeenCalledTimes(1);
    expect(onAdopt).toHaveBeenCalledWith(server);
    expect(await store.load()).toEqual({ log: server, lastSyncedRevision: 7 });
  });

  it('keeps syncing when the screen throws from onAdopt', async () => {
    const store = await storeWith(sampleLog({ revision: 5 }), 4);
    const server = sampleLog({ revision: 7 });
    const sync = createLogSync({
      save: vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 7, status: 'in_progress' })),
      fetchLog: vi.fn(() => Promise.resolve(server)),
      store,
      onAdopt: () => {
        throw new Error('screen bug');
      },
    });
    expect(await sync.flushNow()).toEqual({ status: 'synced', adopted: server });
  });

  it('pushes when the phone moved on while a refused save was fetching the server doc', async () => {
    const store = await storeWith(sampleLog({ revision: 6 }), 5);
    let resolveFetch: (doc: WorkoutLogDoc) => void = () => undefined;
    const fetchLog = vi.fn(() => new Promise<WorkoutLogDoc | null>((r) => (resolveFetch = r)));
    const save = vi
      .fn<(doc: WorkoutLogDoc) => Promise<SaveLogResult>>()
      .mockResolvedValueOnce({ applied: false, revision: 6, status: 'in_progress' })
      .mockImplementation((doc) => Promise.resolve(applied(doc)));
    const onAdopt = vi.fn();
    const sync = createLogSync({ save, fetchLog, store, onAdopt });

    const flushing = sync.flushNow();
    await vi.waitFor(() => expect(fetchLog).toHaveBeenCalled());
    await store.update((s) => (s ? { ...s, log: { ...s.log, revision: 7, notes: 'Ticked meanwhile' } } : s));
    resolveFetch(sampleLog({ revision: 6 }));

    expect(await flushing).toEqual({ status: 'synced', adopted: null });
    expect(onAdopt).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ revision: 7, notes: 'Ticked meanwhile' }));
    expect(await store.load()).toMatchObject({ log: { revision: 7 }, lastSyncedRevision: 7 });
  });

  it('stays pending, not synced, while a push that arrived during a save waits for its debounce', async () => {
    const store = await storeWith(sampleLog({ revision: 1 }));
    const { save, calls } = deferredSave();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    const flushing = sync.flushNow();
    await vi.advanceTimersByTimeAsync(0);
    sync.push();
    calls[0].resolve(applied(calls[0].doc));
    expect((await flushing).status).toBe('pending');
    expect(sync.status()).toBe('pending');
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS);
    expect(sync.status()).toBe('synced');
    expect(calls).toHaveLength(1);
  });

  it('stop() cancels waiting pushes and retries and makes later calls do nothing', async () => {
    const store = await storeWith(sampleLog({ revision: 2 }));
    const save = vi.fn(() => Promise.reject(networkError()));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });

    sync.push();
    sync.stop();
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(save).toHaveBeenCalledTimes(0);

    sync.push();
    expect(await sync.flushNow()).toEqual({ status: 'pending', adopted: null });
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(save).toHaveBeenCalledTimes(0);
    expect(await store.load()).toMatchObject({ log: { revision: 2 }, lastSyncedRevision: 0 });
  });

  it('stop() while a pending log uploads never sends the active log under the next sign-in', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    const finished = sampleLog({ revision: 3, status: 'completed', finishedAt: '2026-11-05T10:00:00.000Z' });
    await store.save({ log: finished, lastSyncedRevision: 0 });
    await store.park();
    const active = sampleLog({ id: '00000000-0000-4000-8000-000000000999', revision: 2 });
    await store.save({ log: active, lastSyncedRevision: 0 });
    const { save, calls } = deferredSave();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    const flushing = sync.flushNow();
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].doc.id).toBe(finished.id);
    sync.stop(); // signed out while the pending upload is on the wire
    calls[0].resolve(applied(calls[0].doc));
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(calls).toHaveLength(1); // the active log was never sent
    await flushing;
  });

  it('stop() during a failing save leaves no retry behind', async () => {
    const store = await storeWith(sampleLog({ revision: 2 }));
    let rejectSave: (e: Error) => void = () => undefined;
    const save = vi.fn(() => new Promise<SaveLogResult>((_r, reject) => (rejectSave = reject)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    const flushing = sync.flushNow();
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    sync.stop();
    rejectSave(networkError());
    await flushing;
    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe('onStatus', () => {
  it('reports each change of status once: pending on push, synced after the upload, offline after two network failures', async () => {
    const store = await storeWith(sampleLog({ revision: 1 }));
    const seen: string[] = [];
    let fail = true;
    const save = vi.fn((doc: WorkoutLogDoc) => (fail ? Promise.reject(networkError()) : Promise.resolve(applied(doc))));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStatus: (s) => seen.push(s) });
    sync.push();
    sync.push();
    expect(seen).toEqual(['pending']);
    await vi.advanceTimersByTimeAsync(SYNC_DEBOUNCE_MS); // first failure: still pending
    await vi.advanceTimersByTimeAsync(RETRY_BACKOFF_MS[0]); // second failure: offline
    expect(seen).toEqual(['pending', 'offline']);
    fail = false;
    await sync.flushNow();
    expect(seen).toEqual(['pending', 'offline', 'synced']);
  });

  it('is silent after stop()', async () => {
    const store = await storeWith(sampleLog({ revision: 1 }));
    const seen: string[] = [];
    const sync = createLogSync({ save: vi.fn(), fetchLog: vi.fn(), store, onStatus: (s) => seen.push(s) });
    sync.stop();
    sync.push();
    await sync.flushNow();
    expect(seen).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Final review fixes: removed clients (I1), refusals that would drop ticked sets (I2), the pending list (I3).

/** What log-api throws for save_workout_log's 42501 with hint 'not_a_client'. */
const notAClient = () =>
  Object.assign(new Error('save_workout_log: Only a current client of this coach can save workouts.'), {
    code: '42501',
    hint: NOT_A_CLIENT,
  });
const sid = (n: number) => `00000000-0000-4000-8000-0000000005${String(n).padStart(2, '0')}`;
/** The sample log with sets 0..n-1 in its one exercise, the given ones ticked. */
function withTicked(over: Partial<WorkoutLogDoc>, sets: number, ticked: number[]): WorkoutLogDoc {
  const log = sampleLog(over);
  const ex = log.blocks[0].exercises[0];
  const proto = ex.sets[0];
  ex.sets = Array.from({ length: sets }, (_, i) => ({
    ...proto,
    id: sid(i),
    completedAt: ticked.includes(i) ? '2026-11-05T09:10:00.000Z' : null,
  }));
  return log;
}
const rejectedCopy = (storage: Map<string, string>) =>
  (JSON.parse(storage.get('caltracker.activeLog.user-1.rejected') ?? '[]') as { log: WorkoutLogDoc }[]).at(-1)?.log ?? null;

describe('lostCompletedSets', () => {
  it('lists the sets ticked on the phone that the server copy lacks or has not ticked', () => {
    const local = withTicked({}, 4, [0, 1, 3]);
    const server = withTicked({}, 3, [0]);
    expect(lostCompletedSets(local, server)).toEqual([sid(1), sid(3)]);
  });

  it('is empty when the server has every ticked set (more, or different actuals, lose nothing)', () => {
    const local = withTicked({}, 2, [0]);
    const server = withTicked({}, 3, [0, 1, 2]);
    expect(lostCompletedSets(local, server)).toEqual([]);
    expect(lostCompletedSets(withTicked({}, 2, []), withTicked({}, 1, []))).toEqual([]);
  });
});

describe('isNotAClient', () => {
  it('is true only for the not_a_client hint, never for other errors', () => {
    expect(isNotAClient(notAClient())).toBe(true);
    expect(isNotAClient(Object.assign(new Error('permission denied for function'), { code: '42501' }))).toBe(false);
    expect(isNotAClient(networkError())).toBe(false);
    expect(isNotAClient(null)).toBe(false);
  });
});

describe('createLogSync: a removed client (I1)', () => {
  it('drops the log from the phone, keeps a copy, tells the screen once and never retries', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    const log = withTicked({ revision: 4 }, 2, [0]);
    await store.save({ log, lastSyncedRevision: 2 });
    const save = vi.fn(() => Promise.reject(notAClient()));
    const fetchLog = vi.fn();
    const onGone = vi.fn();
    const sync = createLogSync({ save, fetchLog, store, onGone });

    expect((await sync.flushNow()).status).toBe('synced');
    expect(await store.load()).toBeNull();
    expect(rejectedCopy(storage.map)).toEqual(log);
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledWith(log);
    expect(fetchLog).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('recheck() sends a synced log in progress once, so a removal is noticed without a new edit', async () => {
    const store = await storeWith(sampleLog({ revision: 3 }), 3);
    const save = vi.fn(() => Promise.reject(notAClient()));
    const onGone = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onGone });
    await sync.flushNow();
    expect(save).not.toHaveBeenCalled(); // synced: a normal flush sends nothing
    await sync.recheck();
    expect(save).toHaveBeenCalledTimes(1);
    expect(onGone).toHaveBeenCalledTimes(1);
    expect(await store.load()).toBeNull();
  });

  it('recheck() of a client still with their coach keeps the log (the same revision is refused and adopted)', async () => {
    const log = sampleLog({ revision: 3 });
    const store = await storeWith(log, 3);
    const save = vi.fn(() => Promise.resolve<SaveLogResult>({ applied: false, revision: 3, status: 'in_progress' }));
    const onRejected = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(log)), store, onRejected });
    expect((await sync.recheck()).status).toBe('synced');
    expect(save).toHaveBeenCalledTimes(1);
    expect(await store.load()).toEqual({ log, lastSyncedRevision: 3 });
    expect(onRejected).not.toHaveBeenCalled();
  });

  it('keeps retrying other errors, including a 42501 without the hint', async () => {
    const store = await storeWith(sampleLog({ revision: 2 }), 1);
    const save = vi.fn(() => Promise.reject(Object.assign(new Error('permission denied'), { code: '42501' })));
    const onGone = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onGone });
    expect((await sync.flushNow()).status).toBe('pending');
    await vi.advanceTimersByTimeAsync(RETRY_BACKOFF_MS[0]);
    expect(save).toHaveBeenCalledTimes(2);
    expect(onGone).not.toHaveBeenCalled();
    expect(await store.load()).not.toBeNull();
  });
});

describe('createLogSync: a refusal that would drop ticked sets (I2)', () => {
  it('keeps the phone copy and tells the client when the adopted server doc lacks sets ticked on the phone', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    // The phone ticked sets 1 and 2 offline; the coach corrected the log meanwhile, which locks it.
    const local = withTicked({ revision: 6, status: 'completed', finishedAt: '2026-11-05T09:20:00.000Z' }, 3, [0, 1, 2]);
    const server = withTicked({ revision: 4, status: 'completed', finishedAt: '2026-11-05T09:12:00.000Z' }, 3, [0]);
    await store.save({ log: local, lastSyncedRevision: 4 });
    const save = vi.fn(() => Promise.resolve<SaveLogResult>({ applied: false, revision: 4, status: 'completed' }));
    const onRejected = vi.fn();
    const onAdopt = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(server)), store, onRejected, onAdopt });

    const result = await sync.flushNow();
    expect(result.adopted).toEqual(server);
    expect(onAdopt).toHaveBeenCalledWith(server);
    expect(onRejected).toHaveBeenCalledTimes(1);
    expect(onRejected).toHaveBeenCalledWith(local, [sid(1), sid(2)]);
    expect(rejectedCopy(storage.map)).toEqual(local);
  });

  it('says nothing and keeps no copy when the server doc has every ticked set', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    const local = withTicked({ revision: 6 }, 2, [0]);
    const server = withTicked({ revision: 7, status: 'completed', finishedAt: '2026-11-05T09:12:00.000Z' }, 2, [0, 1]);
    await store.save({ log: local, lastSyncedRevision: 5 });
    const save = vi.fn(() => Promise.resolve<SaveLogResult>({ applied: false, revision: 7, status: 'completed' }));
    const onRejected = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(server)), store, onRejected });
    await sync.flushNow();
    expect(onRejected).not.toHaveBeenCalled();
    expect(storage.map.has('caltracker.activeLog.user-1.rejected')).toBe(false);
  });
});

describe('createLogSync: the pending list (I3)', () => {
  const firstId = '00000000-0000-4000-8000-000000000901';
  async function parked(storage = memoryStorage()) {
    const store = createLogStore(storage, 'user-1');
    // Finished with no signal, then parked when the next workout started.
    const first = withTicked({ id: firstId, revision: 5, status: 'completed', finishedAt: '2026-11-05T09:12:00.000Z' }, 2, [0, 1]);
    await store.save({ log: first, lastSyncedRevision: 2 });
    await store.park();
    const second = sampleLog({ revision: 1 });
    await store.save({ log: second, lastSyncedRevision: 0 });
    return { store, storage, first, second };
  }

  it('uploads the parked log first, then the new one, and empties the pending list', async () => {
    const { store, first, second } = await parked();
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save.mock.calls.map(([d]) => d.id)).toEqual([first.id, second.id]);
    expect(await store.loadPending()).toEqual([]);
    expect(await store.load()).toMatchObject({ log: { id: second.id }, lastSyncedRevision: 1 });
  });

  it('keeps the parked log, with its sets, while there is no signal, and sends it when there is', async () => {
    const { store, first } = await parked();
    const save = vi
      .fn<(doc: WorkoutLogDoc) => Promise<SaveLogResult>>()
      .mockRejectedValueOnce(networkError())
      .mockImplementation((doc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    expect((await sync.flushNow()).status).toBe('pending');
    expect(await store.loadPending()).toEqual([{ log: first, lastSyncedRevision: 2 }]);
    await vi.advanceTimersByTimeAsync(RETRY_BACKOFF_MS[0]);
    expect(sync.status()).toBe('synced');
    expect(save.mock.calls[1]?.[0]).toEqual(first);
    expect(await store.loadPending()).toEqual([]);
  });

  it('settles a refused parked log by the server copy, keeping the phone copy when that loses ticked sets', async () => {
    const { store, storage, first } = await parked();
    const server = withTicked({ id: firstId, revision: 2, status: 'completed', finishedAt: '2026-11-05T09:12:00.000Z' }, 2, [0]);
    const save = vi.fn((doc: WorkoutLogDoc) =>
      Promise.resolve<SaveLogResult>(doc.id === firstId ? { applied: false, revision: 2, status: 'completed' } : applied(doc)),
    );
    const onRejected = vi.fn();
    const onAdopt = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(server)), store, onRejected, onAdopt });
    expect((await sync.flushNow()).status).toBe('synced');
    expect(await store.loadPending()).toEqual([]);
    expect(onRejected).toHaveBeenCalledWith(first, [sid(1)]);
    expect(onAdopt).not.toHaveBeenCalled(); // the screen shows the new workout, not this one
    expect(rejectedCopy(storage.map)).toEqual(first);
  });

  // Audit R2 review (item 4): this used to hold up every later log too.
  it('keeps a refused parked log with no readable server copy, and still sends the new one', async () => {
    const { store, first, second } = await parked();
    const save = vi.fn((doc: WorkoutLogDoc) =>
      doc.id === first.id
        ? Promise.resolve<SaveLogResult>({ applied: false, revision: 9, status: 'completed' })
        : Promise.resolve(applied(doc)),
    );
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(null)), store });
    expect((await sync.flushNow()).status).toBe('pending');
    expect(save.mock.calls.map(([d]) => d.id)).toEqual([first.id, second.id]);
    expect(await store.loadPending()).toEqual([{ log: first, lastSyncedRevision: 2 }]);
    expect((await store.load())?.lastSyncedRevision).toBe(second.revision);
  });

  it('a parked log whose server copy fails to load (not the connection) does not block the new one', async () => {
    const { store, first, second } = await parked();
    const save = vi.fn((doc: WorkoutLogDoc) =>
      doc.id === first.id
        ? Promise.resolve<SaveLogResult>({ applied: false, revision: 9, status: 'completed' })
        : Promise.resolve(applied(doc)),
    );
    const fetchLog = vi.fn(() => Promise.reject(Object.assign(new Error('fetch log: boom'), { code: '42P01' })));
    const sync = createLogSync({ save, fetchLog, store });
    await sync.flushNow();
    expect(save.mock.calls.map(([d]) => d.id)).toEqual([first.id, second.id]);
    expect(await store.loadPending()).toHaveLength(1);
  });

  it('drops a parked log of a removed client and tells the screen', async () => {
    const { store, first } = await parked();
    const save = vi.fn(() => Promise.reject(notAClient()));
    const onGone = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onGone });
    await sync.flushNow();
    expect(await store.loadPending()).toEqual([]);
    expect(onGone).toHaveBeenNthCalledWith(1, first);
    expect(onGone).toHaveBeenCalledTimes(2); // the new workout is refused the same way
    expect(await store.load()).toBeNull();
  });
});

describe('createLogSync: housekeeping after its own auto-finish (M4)', () => {
  it('tells the screen when a retry finishes a forgotten workout, even though it then uploads and leaves the store', async () => {
    const log = sampleLog({ revision: 2 });
    const store = await storeWith(log, 2);
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const onAutoFinish = vi.fn();
    const now = () => Date.parse(log.lastActivityAt) + AUTO_FINISH_IDLE_MS;
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, now, onAutoFinish });
    await sync.flushNow();
    expect(onAutoFinish).toHaveBeenCalledTimes(1);
    expect(onAutoFinish).toHaveBeenCalledWith(expect.objectContaining({ id: log.id, status: 'completed', autoFinished: true }));
    expect(await store.load()).toBeNull();
  });
});

describe('createLogSync: lock-screen ticks before its own auto-finish (review of #248)', () => {
  it('a first lock-screen tick 3 h after the last activity, app started in the background: the sync keeps the set and the workout', async () => {
    // In progress, one open set, last activity 09:10; the client ticks it on the lock screen at 12:20 (app not running).
    const base = sampleLog({ revision: 2 });
    const set = base.blocks[0].exercises[0].sets[0];
    const log: WorkoutLogDoc = {
      ...base,
      blocks: [{ ...base.blocks[0], exercises: [{ ...base.blocks[0].exercises[0], sets: [{ ...set, completedAt: null, actualReps: null, actualWeightKg: null }] }] }],
    };
    const store = await storeWith(log, 2);
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const onAutoFinish = vi.fn();
    const tickAt = Date.parse(log.lastActivityAt) + AUTO_FINISH_IDLE_MS + 10 * 60_000;
    const now = () => tickAt + 5_000;
    const { applyLockTicks } = await import('./lock-card-model');
    const queued = [{ id: 't1', logId: log.id, setId: set.id, values: { reps: 8, weightKg: 60, durationS: null, distanceM: null }, at: new Date(tickAt).toISOString() }];
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, now, onAutoFinish, beforeAutoFinish: (l) => applyLockTicks(l, queued).log });
    await sync.flushNow();
    expect(onAutoFinish).not.toHaveBeenCalled();
    const sent = save.mock.calls.at(-1)![0];
    expect(sent.status).toBe('in_progress');
    expect(sent.blocks[0].exercises[0].sets[0]).toMatchObject({ completedAt: new Date(tickAt).toISOString(), actualReps: 8, actualWeightKg: 60 });
  });

  it('with the hook but no ticks, a forgotten workout still auto-finishes', async () => {
    const log = sampleLog({ revision: 2 });
    const store = await storeWith(log, 2);
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const onAutoFinish = vi.fn();
    const now = () => Date.parse(log.lastActivityAt) + AUTO_FINISH_IDLE_MS + 60_000;
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, now, onAutoFinish, beforeAutoFinish: (l) => l });
    await sync.flushNow();
    expect(onAutoFinish).toHaveBeenCalledWith(expect.objectContaining({ id: log.id, autoFinished: true }));
  });

  it('a hook that throws never stops the upload', async () => {
    const log = sampleLog({ revision: 2 });
    const store = await storeWith(log, 1);
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, now: () => Date.parse(log.lastActivityAt) + 60_000, beforeAutoFinish: () => { throw new Error('boom'); } });
    await sync.flushNow();
    expect(save).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('beforeAutoFinish failed: boom'));
    warn.mockRestore();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Exercise-search final fixes: a log naming an exercise that was deleted (or is no longer the workspace's) is
// refused by save_workout_log with 42501 "Exercise <id> is not available in this workspace." That never changes on
// a retry, so it is final like the removed-client refusal.

/** What log-api throws for that refusal: the message keeps the server's words, with no hint. */
const unavailable = () =>
  Object.assign(
    new Error('save_workout_log: Exercise 00000000-0000-4000-8000-0000000000e1 is not available in this workspace.'),
    { code: '42501', hint: null },
  );

describe('isExerciseUnavailable', () => {
  it('is true only for the unavailable-exercise refusal', () => {
    expect(isExerciseUnavailable(unavailable())).toBe(true);
    expect(isExerciseUnavailable(notAClient())).toBe(false);
    // Same words but another code (say, a proxy rewording): not ours.
    expect(isExerciseUnavailable(Object.assign(new Error(unavailable().message), { code: '23514' }))).toBe(false);
    expect(isExerciseUnavailable(Object.assign(new Error('permission denied'), { code: '42501' }))).toBe(false);
    expect(isExerciseUnavailable(networkError())).toBe(false);
    expect(isExerciseUnavailable(null)).toBe(false);
  });
});

describe('createLogSync: a log with an exercise that is no longer available', () => {
  it('drops the log from the phone, keeps a copy, tells the screen once and never retries', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    const log = withTicked({ revision: 4 }, 2, [0]);
    await store.save({ log, lastSyncedRevision: 2 });
    const save = vi.fn(() => Promise.reject(unavailable()));
    const onUnavailable = vi.fn();
    const onGone = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onUnavailable, onGone });

    expect((await sync.flushNow()).status).toBe('synced');
    expect(await store.load()).toBeNull();
    expect(rejectedCopy(storage.map)).toEqual(log);
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(onUnavailable).toHaveBeenCalledWith(log);
    expect(onGone).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('drops a parked log the same way and still sends the next one', async () => {
    const store = createLogStore(memoryStorage(), 'user-1');
    const first = withTicked({ id: '00000000-0000-4000-8000-000000000911', revision: 5, status: 'completed', finishedAt: '2026-11-05T09:12:00.000Z' }, 2, [0, 1]);
    await store.save({ log: first, lastSyncedRevision: 2 });
    await store.park();
    const second = sampleLog({ revision: 1 });
    await store.save({ log: second, lastSyncedRevision: 0 });
    const save = vi.fn((doc: WorkoutLogDoc) => (doc.id === first.id ? Promise.reject(unavailable()) : Promise.resolve(applied(doc))));
    const onUnavailable = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onUnavailable });
    expect((await sync.flushNow()).status).toBe('synced');
    expect(await store.loadPending()).toEqual([]);
    expect(onUnavailable).toHaveBeenCalledTimes(1);
    expect(onUnavailable).toHaveBeenCalledWith(first);
    expect(await store.load()).toMatchObject({ log: { id: second.id }, lastSyncedRevision: 1 });
  });
});

const DEAD = '00000000-0000-4000-8000-0000000000e1';
const deadFor = (id: string) =>
  Object.assign(new Error(`save_workout_log: Exercise ${id} is not available in this workspace.`), { code: '42501', hint: null });
/** A ticked log whose first exercise was planned from `swappedFrom` (an exercise that may since have been deleted). */
const swappedLog = (swappedFrom: string | null, over: Partial<WorkoutLogDoc> = {}): WorkoutLogDoc => {
  const log = withTicked({ revision: 4, ...over }, 2, [0, 1]);
  return { ...log, blocks: log.blocks.map((b, i) => (i === 0 ? { ...b, exercises: b.exercises.map((e, j) => (j === 0 ? { ...e, swappedFromExerciseId: swappedFrom } : e)) } : b)) };
};

describe('unavailableExerciseId and withoutDeadSwap', () => {
  it('reads the id out of the refusal', () => {
    expect(unavailableExerciseId(unavailable())).toBe(DEAD);
    expect(unavailableExerciseId(new Error('nope'))).toBeNull();
    expect(unavailableExerciseId(null)).toBeNull();
  });

  it('clears only the dead planned-from link, keeping every set', () => {
    const log = swappedLog(DEAD);
    const cleaned = withoutDeadSwap(log, DEAD)!;
    expect(cleaned.blocks[0].exercises[0].swappedFromExerciseId).toBeNull();
    expect({ ...cleaned, blocks: [] }).toEqual({ ...log, blocks: [] });
    expect(cleaned.blocks[0].exercises[0].sets).toEqual(log.blocks[0].exercises[0].sets);
  });

  it('is null when nothing was planned from that exercise (it was really logged) or the id is unknown', () => {
    expect(withoutDeadSwap(swappedLog(null), DEAD)).toBeNull();
    expect(withoutDeadSwap(swappedLog('00000000-0000-4000-8000-0000000000e2'), DEAD)).toBeNull();
    expect(withoutDeadSwap(swappedLog(DEAD), null)).toBeNull();
  });
});

describe('createLogSync: a deleted exercise the workout was only planned from', () => {
  it('drops that link and saves again: nothing is lost, nothing is rejected', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    const log = swappedLog(DEAD);
    await store.save({ log, lastSyncedRevision: 2 });
    const save = vi.fn((doc: WorkoutLogDoc) =>
      doc.blocks.some((b) => b.exercises.some((e) => e.swappedFromExerciseId === DEAD)) ? Promise.reject(deadFor(DEAD)) : Promise.resolve(applied(doc)),
    );
    const onUnavailable = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onUnavailable });
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save).toHaveBeenCalledTimes(2);
    expect(onUnavailable).not.toHaveBeenCalled();
    expect(rejectedCopy(storage.map)).toBeNull();
    expect(await store.load()).toMatchObject({ log: { id: log.id }, lastSyncedRevision: 4 });
  });

  it('handles several dead planned-from exercises, one refusal each', async () => {
    const store = await storeWith(swappedLog(DEAD), 2);
    const other = '00000000-0000-4000-8000-0000000000e3';
    const base = (await store.load())!.log;
    const two: WorkoutLogDoc = { ...base, blocks: base.blocks.map((b) => ({ ...b, exercises: [...b.exercises, { ...b.exercises[0], id: '00000000-0000-4000-8000-0000000000f1', swappedFromExerciseId: other, sets: b.exercises[0].sets.map((st) => ({ ...st, id: '00000000-0000-4000-8000-0000000000f2' })) }] })) };
    await store.save({ log: two, lastSyncedRevision: 2 });
    const save = vi.fn((doc: WorkoutLogDoc) => {
      const dead = doc.blocks.flatMap((b) => b.exercises).map((e) => e.swappedFromExerciseId).find((id) => id === DEAD || id === other);
      return dead ? Promise.reject(deadFor(dead)) : Promise.resolve(applied(doc));
    });
    expect(await store.load()).not.toBeNull();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('a log with eight dead planned-from exercises is still saved (no fixed retry cap)', async () => {
    const base = swappedLog(null);
    const ex0 = base.blocks[0].exercises[0];
    const deads = Array.from({ length: 8 }, (_, i) => `00000000-0000-4000-8000-00000000d0${i}0`);
    const many: WorkoutLogDoc = { ...base, blocks: base.blocks.map((b, bi) => (bi === 0 ? { ...b, exercises: deads.map((d, i) => ({ ...ex0, id: `00000000-0000-4000-8000-00000000e0${i}0`, swappedFromExerciseId: d, sets: ex0.sets.map((st, k) => ({ ...st, id: `00000000-0000-4000-8000-00000000f0${i}${k}` })) })) } : b)) };
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.save({ log: many, lastSyncedRevision: 2 });
    const save = vi.fn((doc: WorkoutLogDoc) => {
      const dead = doc.blocks.flatMap((b) => b.exercises).map((e) => e.swappedFromExerciseId).find((id) => id !== null && deads.includes(id));
      return dead ? Promise.reject(deadFor(dead)) : Promise.resolve(applied(doc));
    });
    const onUnavailable = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onUnavailable });
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save).toHaveBeenCalledTimes(9);
    expect(onUnavailable).not.toHaveBeenCalled();
  });

  it('a sign-out during the retry stops it: nothing is uploaded after stop()', async () => {
    const store = await storeWith(swappedLog(DEAD), 2);
    const ref: { sync?: ReturnType<typeof createLogSync> } = {};
    const save = vi.fn(() => {
      ref.sync?.stop(); // signed out while the first refusal was coming back
      return Promise.reject(deadFor(DEAD));
    });
    ref.sync = createLogSync({ save, fetchLog: vi.fn(), store });
    await ref.sync.flushNow();
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('after the server accepts the cleaned log, the phone copy loses the dead link too, and an edit made meanwhile is kept', async () => {
    const store = await storeWith(swappedLog(DEAD), 2);
    let edited = false;
    const save = vi.fn(async (doc: WorkoutLogDoc) => {
      if (doc.blocks.some((b) => b.exercises.some((e) => e.swappedFromExerciseId === DEAD))) throw deadFor(DEAD);
      if (!edited) {
        edited = true;
        await store.update((s) => (s ? { ...s, log: { ...s.log, revision: s.log.revision + 1 } } : s));
      }
      return applied(doc);
    });
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    await sync.flushNow();
    const stored = (await store.load())!;
    expect(stored.log.blocks[0].exercises[0].swappedFromExerciseId).toBeNull();
    expect(stored.log.revision).toBe(5);
  });

  it('a really logged exercise that is gone is still final, and the copy is kept with its sets', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    const log = swappedLog(null);
    await store.save({ log, lastSyncedRevision: 2 });
    const logged = log.blocks[0].exercises[0].exerciseId;
    const save = vi.fn(() => Promise.reject(deadFor(logged)));
    const onUnavailable = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onUnavailable });
    await sync.flushNow();
    expect(save).toHaveBeenCalledTimes(1);
    expect(onUnavailable).toHaveBeenCalledWith(log);
    expect(rejectedCopy(storage.map)).toEqual(log);
  });

  it('two refused logs are both kept (the second never overwrites the first)', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, 'user-1');
    const a = swappedLog(null, { id: '00000000-0000-4000-8000-000000000a01' });
    const b = swappedLog(null, { id: '00000000-0000-4000-8000-000000000a02' });
    await store.keepRejected(a);
    await store.keepRejected(b);
    const kept = JSON.parse(storage.map.get('caltracker.activeLog.user-1.rejected') ?? '[]') as { log: WorkoutLogDoc }[];
    expect(kept.map((k) => k.log.id)).toEqual([a.id, b.id]);
  });
});

describe('createLogSync: a paused client (coach billing step 4)', () => {
  /** save_workout_log refused because the coach paused this account (PT429, hint client_paused). */
  const paused = () => Object.assign(new Error('client_paused'), { code: 'PT429', hint: 'client_paused' });

  it('is never final: the log stays on the phone and is sent again once the account is active', async () => {
    const store = await storeWith(withTicked({ revision: 4 }, 2, [0]), 2);
    const save = vi
      .fn<(doc: WorkoutLogDoc) => Promise<SaveLogResult>>()
      .mockRejectedValueOnce(paused())
      .mockImplementation((doc) => Promise.resolve(applied(doc)));
    const onGone = vi.fn();
    const onUnavailable = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onGone, onUnavailable });

    expect((await sync.flushNow()).status).toBe('pending');
    expect(await store.load()).toMatchObject({ log: { revision: 4 }, lastSyncedRevision: 2 });
    expect(onGone).not.toHaveBeenCalled();
    expect(onUnavailable).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(RETRY_BACKOFF_MS[0]);
    expect(save).toHaveBeenCalledTimes(2);
    expect(await store.load()).toMatchObject({ lastSyncedRevision: 4 });
  });
});

// Audit R2 (19 Dec 2026): one log the server refuses must never hold up the others, and must never leave the phone.
describe('a log the server refuses (not the connection)', () => {
  const BAD = '00000000-0000-4000-8000-0000000000b1';
  const GOOD = '00000000-0000-4000-8000-0000000000b2';
  const NOW = '00000000-0000-4000-8000-0000000000b3';
  const refusal = (code: string) => Object.assign(new Error('refused'), { code });
  const done = (id: string, revision = 4) =>
    sampleLog({ id, revision, status: 'completed', finishedAt: '2026-11-05T09:20:00.000Z' });

  /** Two finished logs parked (pending, oldest first) and a third in progress, unsynced. */
  async function threeLogs() {
    const store = createLogStore(memoryStorage(), 'user-1');
    await store.save({ log: done(BAD), lastSyncedRevision: 1 });
    await store.park();
    await store.save({ log: done(GOOD), lastSyncedRevision: 1 });
    await store.park();
    await store.save({ log: sampleLog({ id: NOW, revision: 3 }), lastSyncedRevision: 1 });
    return store;
  }

  it('passes over a refused pending log, so the logs behind it and the active log still upload', async () => {
    const store = await threeLogs();
    const save = vi.fn((doc: WorkoutLogDoc) => (doc.id === BAD ? Promise.reject(refusal('23514')) : Promise.resolve(applied(doc))));
    const errors: unknown[] = [];
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onError: (e) => errors.push(e) });
    const result = await sync.flushNow();
    expect(save.mock.calls.map(([d]) => d.id)).toEqual([BAD, GOOD, NOW]);
    expect((await store.loadPending()).map((p) => p.log.id)).toEqual([BAD]); // kept, never dropped
    expect((await store.load())?.lastSyncedRevision).toBe(3);
    expect(result.status).toBe('pending'); // still something to send
    expect(errors).toHaveLength(1);
  });

  it('tries the refused log once per run, retries it later, and clears it once the server takes it', async () => {
    const store = await threeLogs();
    let refuse = true;
    const save = vi.fn((doc: WorkoutLogDoc) =>
      doc.id === BAD && refuse ? Promise.reject(refusal('23514')) : Promise.resolve(applied(doc)),
    );
    const retries: (() => void)[] = [];
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, schedule: (fn) => (retries.push(fn), () => undefined) });
    await sync.flushNow();
    expect(save.mock.calls.filter(([d]) => d.id === BAD)).toHaveLength(1);
    expect(retries.length).toBeGreaterThan(0);
    refuse = false;
    expect((await sync.flushNow()).status).toBe('synced');
    expect(await store.loadPending()).toEqual([]);
  });

  it('tells the client once, after STUCK_AFTER refusals in a row, and keeps trying', async () => {
    const store = await threeLogs();
    const save = vi.fn((doc: WorkoutLogDoc) => (doc.id === BAD ? Promise.reject(refusal('23514')) : Promise.resolve(applied(doc))));
    const stuck: [string, string][] = [];
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck: (d, why) => stuck.push([d.id, why]) });
    for (let i = 1; i < STUCK_AFTER; i++) await sync.flushNow();
    expect(stuck).toEqual([]);
    await sync.flushNow();
    await sync.flushNow();
    expect(stuck).toEqual([[BAD, 'refused']]);
    expect((await store.loadPending()).map((p) => p.log.id)).toEqual([BAD]);
  });

  it('never tells the client about a workout they discarded: it is still kept and retried', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3, status: 'discarded', finishedAt: '2026-11-05T10:00:00.000Z' }), 1);
    let refuse = true;
    const save = vi.fn((doc: WorkoutLogDoc) => (refuse ? Promise.reject(refusal('23514')) : Promise.resolve(applied(doc))));
    const onStuck = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck });
    for (let i = 0; i <= STUCK_AFTER + 1; i++) expect((await sync.flushNow()).status).toBe('pending');
    expect(onStuck).not.toHaveBeenCalled();
    expect((await store.load())?.log.id).toBe(NOW); // kept
    refuse = false;
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save.mock.calls.length).toBe(STUCK_AFTER + 3); // retried every time
  });

  it('says so when a workout the client was told about has saved after all (the note goes away)', async () => {
    const store = await threeLogs();
    let refuse = true;
    const save = vi.fn((doc: WorkoutLogDoc) => (refuse && doc.id === BAD ? Promise.reject(refusal('23514')) : Promise.resolve(applied(doc))));
    const told: string[] = [];
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck: (d) => told.push(`stuck ${d.id}`), onUnstuck: (id) => told.push(`saved ${id}`) });
    for (let i = 0; i <= STUCK_AFTER; i++) await sync.flushNow();
    // The two that saved at once were never called stuck, so nothing is said about them.
    expect(told).toEqual([`stuck ${BAD}`]);
    refuse = false;
    expect((await sync.flushNow()).status).toBe('synced');
    expect(told).toEqual([`stuck ${BAD}`, `saved ${BAD}`]);
    await sync.flushNow();
    expect(told).toHaveLength(2);
  });

  // A database timeout says "timeout" like a dropped connection does, but it carries a code: the server answered.
  it('a database timeout (57014) on one old workout does not hold up the ones behind it', async () => {
    const store = await threeLogs();
    const timeout = Object.assign(new Error('save_workout_log: canceling statement due to statement timeout'), { code: '57014' });
    const save = vi.fn((doc: WorkoutLogDoc) => (doc.id === BAD ? Promise.reject(timeout) : Promise.resolve(applied(doc))));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    const result = await sync.flushNow();
    expect(save.mock.calls.map(([d]) => d.id)).toEqual([BAD, GOOD, NOW]);
    expect((await store.loadPending()).map((p) => p.log.id)).toEqual([BAD]);
    expect((await store.load())?.lastSyncedRevision).toBe(3);
    expect(result.status).toBe('pending');
  });

  it('a timeout with no code is still the connection: nothing is passed over or counted', async () => {
    const store = await threeLogs();
    const save = vi.fn((doc: WorkoutLogDoc): Promise<SaveLogResult> => Promise.reject(Object.assign(new Error('save_workout_log: AbortError: Aborted (timed out)'), { code: '', id: doc.id })));
    const onStuck = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck });
    for (let i = 0; i < STUCK_AFTER + 1; i++) await sync.flushNow();
    expect(save.mock.calls.map(([d]) => d.id)).toEqual(Array(STUCK_AFTER + 1).fill(BAD));
    expect(onStuck).not.toHaveBeenCalled();
    expect(sync.status()).toBe('offline');
  });

  it('discarded while its third refusal was on the way: no note (the phone\'s copy now, not the copy that was sent)', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    let calls = 0;
    const save = vi.fn(async () => {
      calls += 1;
      if (calls === STUCK_AFTER) {
        await store.save({ log: sampleLog({ id: NOW, revision: 4, status: 'discarded', finishedAt: '2026-11-05T10:00:00.000Z' }), lastSyncedRevision: 1 });
      }
      throw refusal('23514');
    });
    const onStuck = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck });
    for (let i = 0; i < STUCK_AFTER + 2; i++) await sync.flushNow();
    expect(onStuck).not.toHaveBeenCalled();
  });

  it('the note stays when the server answers but the workout is still not saved (its copy cannot be read)', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    let refuse = true;
    const save = vi.fn(
      (doc: WorkoutLogDoc): Promise<SaveLogResult> =>
        refuse ? Promise.reject(refusal('23514')) : Promise.resolve({ applied: false, revision: doc.revision + 2, status: 'in_progress' }),
    );
    const told: string[] = [];
    const sync = createLogSync({ save, fetchLog: vi.fn(() => Promise.resolve(null)), store, onStuck: () => told.push('stuck'), onUnstuck: () => told.push('saved') });
    for (let i = 0; i < STUCK_AFTER; i++) await sync.flushNow();
    expect(told).toEqual(['stuck']);
    refuse = false;
    expect((await sync.flushNow()).status).toBe('pending');
    expect(told).toEqual(['stuck']);
  });

  it('the note goes only when the phone\'s latest copy has saved, not an older copy that was on the way', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    let refuse = true;
    const told: string[] = [];
    const save = vi.fn(async (doc: WorkoutLogDoc): Promise<SaveLogResult> => {
      if (refuse) throw refusal('23514');
      told.push(`save r${doc.revision}`);
      // A set ticked while revision 3 was being saved.
      if (doc.revision === 3) await store.save({ log: sampleLog({ id: NOW, revision: 4 }), lastSyncedRevision: 1 });
      return applied(doc);
    });
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck: () => told.push('stuck'), onUnstuck: () => told.push('saved') });
    for (let i = 0; i < STUCK_AFTER; i++) await sync.flushNow();
    refuse = false;
    expect((await sync.flushNow()).status).toBe('synced');
    expect(told).toEqual(['stuck', 'save r3', 'save r4', 'saved']);
  });

  it('a workout stuck while open and then discarded: the screen is not told a second time', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    const save = vi.fn(() => Promise.reject(refusal('23514')));
    const onStuck = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck });
    for (let i = 0; i < STUCK_AFTER; i++) await sync.flushNow();
    expect(onStuck).toHaveBeenCalledTimes(1);
    await store.save({ log: sampleLog({ id: NOW, revision: 4, status: 'discarded', finishedAt: '2026-11-05T10:00:00.000Z' }), lastSyncedRevision: 1 });
    for (let i = 0; i <= STUCK_AFTER; i++) await sync.flushNow();
    expect(onStuck).toHaveBeenCalledTimes(1);
  });

  // What this React Native's fetch says on iOS with no connection, as log-api.ts hands it on. Seen on the simulator
  // (26 Dec): after 80 s offline these counted as three refusals and "hasn't saved yet" came up.
  it.each([
    'save_workout_log: Error: fetch failed: Could not connect to the server.',
    'save_workout_log: TypeError: fetch failed: The network connection was lost.',
    'save_workout_log: The Internet connection appears to be offline.',
  ])('being offline is never a refusal: %s', async (message) => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    const save = vi.fn(() => Promise.reject(Object.assign(new Error(message), { code: '' })));
    const onStuck = vi.fn();
    const onError = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck, onError });
    for (let i = 0; i < STUCK_AFTER + 2; i++) expect((await sync.flushNow()).status).not.toBe('synced');
    expect(onStuck).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
    expect(sync.status()).toBe('offline');
  });

  it('offline with older logs waiting: none of them is set aside as refused', async () => {
    const store = await threeLogs();
    const save = vi.fn(() => Promise.reject(Object.assign(new Error('save_workout_log: Error: fetch failed: Could not connect to the server.'), { code: '' })));
    const onStuck = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck });
    for (let i = 0; i < STUCK_AFTER + 2; i++) await sync.flushNow();
    expect(onStuck).not.toHaveBeenCalled();
    expect(sync.status()).toBe('offline');
  });

  it('second phone: the active log refused with 23505 stays on the phone, and the client is told why', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    const save = vi.fn(() => Promise.reject(refusal('23505')));
    const stuck: [string, string][] = [];
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onStuck: (d, why) => stuck.push([d.id, why]) });
    for (let i = 0; i < STUCK_AFTER; i++) expect((await sync.flushNow()).status).toBe('pending');
    expect(stuck).toEqual([[NOW, 'busy']]);
    expect((await store.load())?.log.id).toBe(NOW);
  });

  it('an error after the server took the active log (reading its copy) is not counted as a refusal', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    const save = vi.fn((): Promise<SaveLogResult> => Promise.resolve({ applied: false, revision: 9, status: 'in_progress' }));
    const fetchLog = vi.fn(() => Promise.reject(Object.assign(new Error('fetch log: boom'), { code: '42P01' })));
    const onStuck = vi.fn();
    const sync = createLogSync({ save, fetchLog, store, onStuck });
    for (let i = 0; i <= STUCK_AFTER; i++) await sync.flushNow();
    expect(onStuck).not.toHaveBeenCalled();
  });

  it('reports a refused log to error tracking once per streak, not on every retry', async () => {
    const store = await threeLogs();
    const save = vi.fn((doc: WorkoutLogDoc) => (doc.id === BAD ? Promise.reject(refusal('23514')) : Promise.resolve(applied(doc))));
    const onError = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onError });
    for (let i = 0; i < 4; i++) await sync.flushNow();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('reports again on a new refusal streak, after the server took the log in between', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    let refuse = true;
    const save = vi.fn((doc: WorkoutLogDoc) => (refuse ? Promise.reject(refusal('23514')) : Promise.resolve(applied(doc))));
    const onError = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onError });
    await sync.flushNow();
    await sync.flushNow();
    expect(onError).toHaveBeenCalledTimes(1);
    refuse = false;
    await sync.flushNow(); // taken: the streak ends
    const now = (await store.load())!;
    await store.save({ ...now, log: { ...now.log, revision: now.log.revision + 1 } });
    refuse = true;
    await sync.flushNow();
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('tells the screen each time a pending log leaves the list, even while another is stuck', async () => {
    const store = await threeLogs();
    const save = vi.fn((doc: WorkoutLogDoc) => (doc.id === BAD ? Promise.reject(refusal('23514')) : Promise.resolve(applied(doc))));
    const onPendingChange = vi.fn();
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, onPendingChange });
    expect((await sync.flushNow()).status).toBe('pending');
    expect(onPendingChange).toHaveBeenCalledTimes(1); // GOOD left; BAD stays
  });

  it('never calls a paused account stuck (the paused screen says why)', async () => {
    const store = await storeWith(sampleLog({ id: NOW, revision: 3 }), 1);
    const paused = Object.assign(new Error('save_workout_log: client_paused'), { code: 'PT429' });
    const onStuck = vi.fn();
    const sync = createLogSync({ save: vi.fn(() => Promise.reject(paused)), fetchLog: vi.fn(), store, onStuck });
    for (let i = 0; i <= STUCK_AFTER; i++) await sync.flushNow();
    expect(onStuck).not.toHaveBeenCalled();
  });

  it('a connection error on a pending log still waits for the connection (nothing would get through)', async () => {
    const store = await threeLogs();
    const save = vi.fn(() => Promise.reject(networkError()));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store });
    await sync.flushNow();
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe('stuckReason', () => {
  it('is busy for 23505 (another workout in progress) and refused for anything else', () => {
    expect(stuckReason(Object.assign(new Error('x'), { code: '23505' }))).toBe('busy');
    expect(stuckReason(Object.assign(new Error('x'), { code: '23514' }))).toBe('refused');
    expect(stuckReason('boom')).toBe('refused');
  });
});
