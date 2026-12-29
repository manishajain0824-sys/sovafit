// A workout waiting on the phone is only ever uploaded while the person who logged it is the one signed in.
// save_workout_log saves under whoever calls it, so sent as someone else it would be saved as their workout, or
// refused as "not a client" and taken off the phone: the workout must wait instead, and send once its writer is back.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { WorkoutLogDoc } from '@caltracker/shared';
import { memoryStorage, sampleLog } from './log-fixtures';
import { createLogStore, type LogStore } from './log-store';
import { NOT_A_CLIENT, STUCK_AFTER, RETRY_BACKOFF_MS, createLogSync, type SaveLogResult } from './log-sync';
import { isSignedInAs, noteSession } from './me';
import { keepDiscarded } from './active-log-logic';
import { discardLog } from '@caltracker/shared';

// me.ts listens to the sign-in here; the tests tell it who is signed in themselves (noteSession).
vi.mock('./supabase', () => ({ supabase: { auth: { onAuthStateChange: () => undefined } } }));

const WRITER = 'user-1';
const applied = (doc: WorkoutLogDoc): SaveLogResult => ({ applied: true, revision: doc.revision, status: doc.status });
/** What the server answers when someone who is not a client of the log's coach sends it: final, the log leaves the phone. */
const notAClient = () =>
  Object.assign(new Error('save_workout_log: Only a current client of this coach can save workouts.'), {
    code: '42501',
    hint: NOT_A_CLIENT,
  });
const finished = () => sampleLog({ revision: 8, status: 'completed', finishedAt: '2026-11-05T09:20:00.000Z' });

/** A phone with one workout waiting: finished and parked (`pending`), or still open (`active`). */
async function phone(where: 'pending' | 'active'): Promise<{ store: LogStore; log: WorkoutLogDoc }> {
  const store = createLogStore(memoryStorage(), WRITER);
  const log = where === 'pending' ? finished() : sampleLog({ revision: 5 });
  await store.save({ log, lastSyncedRevision: 2 });
  if (where === 'pending') await store.park();
  return { store, log };
}
const waiting = async (store: LogStore) => [
  (await store.loadPending()).map((p) => p.log.id),
  (await store.load())?.log.id ?? null,
];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-05T09:30:00.000Z'));
});
afterEach(() => {
  vi.useRealTimers();
});

describe.each(['pending', 'active'] as const)('a %s workout waits for its writer', (where) => {
  it('is not sent, read or taken off the phone while someone else is signed in, and sends once when its writer is back', async () => {
    const { store, log } = await phone(where);
    const before = await waiting(store);
    let writerHere = false;
    // The server as it would answer the other person: a final refusal that takes the workout off the phone.
    const save = vi.fn((doc: WorkoutLogDoc) => (writerHere ? Promise.resolve(applied(doc)) : Promise.reject(notAClient())));
    const fetchLog = vi.fn(() => Promise.resolve(null));
    const hooks = { onGone: vi.fn(), onError: vi.fn(), onStuck: vi.fn(), onRejected: vi.fn(), onAdopt: vi.fn() };
    const sync = createLogSync({ save, fetchLog, store, writerSignedIn: () => writerHere, ...hooks });

    // More tries than it takes to call a workout stuck: waiting is not a failure.
    for (let i = 0; i <= STUCK_AFTER; i++) expect((await sync.flushNow()).status).toBe('pending');
    expect(save).not.toHaveBeenCalled();
    expect(fetchLog).not.toHaveBeenCalled();
    expect(await waiting(store)).toEqual(before);
    for (const hook of Object.values(hooks)) expect(hook).not.toHaveBeenCalled();

    writerHere = true;
    expect((await sync.flushNow()).status).toBe('synced');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0].id).toBe(log.id);
    expect(await store.loadPending()).toEqual([]);
    sync.stop();
  });

  it('tries again by itself, so the workout goes up without anyone opening it', async () => {
    const { store } = await phone(where);
    let writerHere = false;
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, writerSignedIn: () => writerHere });
    await sync.flushNow();
    expect(save).not.toHaveBeenCalled();
    writerHere = true;
    await vi.advanceTimersByTimeAsync(RETRY_BACKOFF_MS[0] + 1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(sync.status()).toBe('synced');
    sync.stop();
  });
});

describe('the writer is replaced while workouts are going up', () => {
  it('the workouts behind the one being sent stay on the phone', async () => {
    const store = createLogStore(memoryStorage(), WRITER);
    const first = { ...finished(), id: '00000000-0000-4000-8000-0000000007a1' };
    const second = { ...finished(), id: '00000000-0000-4000-8000-0000000007a2' };
    for (const log of [first, second]) {
      await store.save({ log, lastSyncedRevision: 2 });
      await store.park();
    }
    let writerHere = true;
    const save = vi.fn((doc: WorkoutLogDoc) => {
      writerHere = false; // the sign-in changed while the first answer was coming back
      return Promise.resolve(applied(doc));
    });
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, writerSignedIn: () => writerHere });
    await sync.flushNow();
    expect(save).toHaveBeenCalledTimes(1);
    expect((await store.loadPending()).map((p) => p.log.id)).toEqual([second.id]);
    sync.stop();
  });

  it("the server's copy is not read as someone else either: a refused workout keeps the phone's copy", async () => {
    const { store, log } = await phone('active');
    let writerHere = true;
    const save = vi.fn((): Promise<SaveLogResult> => {
      writerHere = false;
      return Promise.resolve({ applied: false, revision: 9, status: 'in_progress' });
    });
    // Read as someone else the log is not visible (null), which would look like "the server has no copy".
    const fetchLog = vi.fn(() => Promise.resolve(null));
    const sync = createLogSync({ save, fetchLog, store, writerSignedIn: () => writerHere });
    expect((await sync.flushNow()).status).toBe('pending');
    expect(fetchLog).not.toHaveBeenCalled();
    expect((await store.load())?.log).toEqual(log);
    sync.stop();
  });
});

describe('on the phone', () => {
  const session = (id: string) => ({ user: { id } }) as unknown as Session;

  it('the workout screen asks who is signed in right now, for the person the workout belongs to', () => {
    const source = readFileSync(join(__dirname, 'use-active-log.tsx'), 'utf8');
    expect(source).toContain('writerSignedIn: () => isSignedInAs(userId),');
  });

  it('that answer is no for a lost sign-in and for someone else, and yes for the writer', async () => {
    const { store } = await phone('pending');
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, writerSignedIn: () => isSignedInAs(WRITER) });
    noteSession(null); // the sign-in could not be refreshed
    await sync.flushNow();
    noteSession(session('someone-else')); // a password reset link opened on this phone
    await sync.flushNow();
    expect(save).not.toHaveBeenCalled();
    expect(await store.loadPending()).toHaveLength(1);
    noteSession(session(WRITER));
    await sync.flushNow();
    expect(save).toHaveBeenCalledTimes(1);
    expect(await store.loadPending()).toEqual([]);
    sync.stop();
  });
});

describe('a discard made while the writer is signed out (follow-up to #880)', () => {
  it('uploads once when the writer is back, and the phone still offers no Resume from an old list row', async () => {
    const store = createLogStore(memoryStorage(), WRITER);
    const open = sampleLog({ revision: 5 });
    const gone = discardLog(open, '2026-11-05T09:29:00.000Z');
    await store.save({ log: gone, lastSyncedRevision: 2 });
    await store.park(); // a discard waits for its upload in the pending list
    let writerHere = false;
    const save = vi.fn((doc: WorkoutLogDoc) => Promise.resolve(applied(doc)));
    const sync = createLogSync({ save, fetchLog: vi.fn(), store, writerSignedIn: () => writerHere });
    await sync.flushNow();
    expect(save).not.toHaveBeenCalled();
    // Waking (app start or return to active) reads the phone's copy: the discard is remembered, not dropped.
    expect(keepDiscarded(null, (await store.loadPending())[0]?.log ?? null)?.id).toBe(gone.id);
    writerHere = true;
    await sync.flushNow();
    expect(save).toHaveBeenCalledTimes(1);
    // The upload cleared the phone's copy; a later wake must still remember the discard.
    expect(keepDiscarded(gone, (await store.load())?.log ?? null)?.id).toBe(gone.id);
    sync.stop();
  });

  it('wake() pairs replaced() with setLog(), like the other places that swap the log', () => {
    const source = readFileSync(join(__dirname, 'use-active-log.tsx'), 'utf8');
    const wake = source.slice(source.indexOf('const wake = async'), source.indexOf('void wake();'));
    expect(wake).toMatch(/setLog\(s\?\.log \?\? null\);\s*replaced\(s\?\.log \?\? null\);/);
  });
});
