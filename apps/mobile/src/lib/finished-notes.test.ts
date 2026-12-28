// The Done ✓ notes (log-store .finished), tested the way the phone lives them: a real log store on one storage, the
// real sync with a made-up server, and a "restart" that is a brand-new store and sync on the same storage, with
// nothing carried over in memory. Each case is one way Today used to offer "Start workout" for a workout already
// done (reviews/today-done-note.md, 27 Dec 2026); a tap there began a second log of it.
import { describe, expect, it } from 'vitest';
import type { WorkoutLogDoc } from '@caltracker/shared';
import {
  FINISHED_MAX_AGE_MS,
  notesAfterReplace,
  notesNotListed,
  todayReloadAfterSync,
  workoutStatuses,
  type FinishedNote,
  type SyncMoment,
} from './active-log-logic';
import { keysToForget, unsentCount } from './device-cache-keys';
import { memoryStorage, sampleLog } from './log-fixtures';
import { applyEdit, createLogStore, logStoreKey, type KeyValueStorage, type LogStore } from './log-store';
import { NOT_A_CLIENT, createLogSync, type SaveLogResult } from './log-sync';
import { endedSwapLogs, swapsByWorkout, type ServerSwapLog } from './workout-swap-logic';

const ME = 'user-1';
const NOW = Date.parse('2026-11-05T09:50:00.000Z');
const W1 = '00000000-0000-4000-8000-000000000911';
const W2 = '00000000-0000-4000-8000-000000000912';
const L1 = '00000000-0000-4000-8000-000000000a01';
const L2 = '00000000-0000-4000-8000-000000000a02';
const FINISHED_AT = '2026-11-05T09:40:00.000Z';

/** The server: what it has saved, and whether the phone can reach it. */
function server() {
  const saved = new Map<string, WorkoutLogDoc>();
  const state = { online: false, refuse: null as null | 'gone', held: new Map<string, WorkoutLogDoc>() };
  const answer = (doc: WorkoutLogDoc): SaveLogResult => {
    if (!state.online) throw new TypeError('Network request failed');
    if (state.refuse === 'gone') throw Object.assign(new Error('permission denied'), { code: '42501', hint: NOT_A_CLIENT });
    const other = state.held.get(doc.id);
    if (other) return { applied: false, revision: other.revision, status: other.status };
    saved.set(doc.id, doc);
    return { applied: true, revision: doc.revision, status: doc.status };
  };
  const save = (doc: WorkoutLogDoc): Promise<SaveLogResult> => new Promise((resolve) => resolve(answer(doc)));
  const fetchLog = (id: string) => Promise.resolve(state.held.get(id) ?? saved.get(id) ?? null);
  /** Today's list as the server would answer it now (discarded logs are left out, as in fetchLogsForDays). */
  const list = () =>
    [...saved.values()]
      .filter((l) => l.status !== 'discarded' && l.workoutId)
      .map((l) => ({ id: l.id, workoutId: l.workoutId, status: l.status, startedAt: l.startedAt, finishedAt: l.finishedAt, lastActivityAt: l.lastActivityAt }));
  const swapList = (): ServerSwapLog[] =>
    [...saved.values()].filter((l) => l.swap).map((l) => ({ id: l.id, name: l.name, replacesWorkoutId: l.swap!.replacesWorkoutId, swapKind: l.swap!.kind, status: l.status }));
  return { saved, state, save, fetchLog, list, swapList };
}

/** The app opened: a new store and sync on the phone's storage, the notes put right, as the provider's wake() does. */
async function open(storage: KeyValueStorage, srv: ReturnType<typeof server>) {
  const store = createLogStore(storage, ME);
  const sync = createLogSync({ save: srv.save, fetchLog: srv.fetchLog, store, now: () => NOW, schedule: () => () => undefined });
  const notes = await store.tidyFinished(NOW);
  return { store, sync, notes };
}

/** What the provider's reload() reads: the log on the phone, the ones waiting, and the notes. */
async function phone(store: LogStore): Promise<{ moment: SyncMoment; notes: FinishedNote[] }> {
  const [s, pending, notes] = await Promise.all([store.load(), store.loadPending(), store.loadFinished()]);
  return { moment: { status: 'synced', log: s?.log ?? null, pending: pending.map((p) => p.log) }, notes };
}

const start = (store: LogStore, over: Partial<WorkoutLogDoc>) => store.save({ log: sampleLog({ lastActivityAt: '2026-11-05T09:39:00.000Z', ...over }), lastSyncedRevision: 0 });
const finish = (store: LogStore) => applyEdit(store, (l) => ({ ...l, status: 'completed', finishedAt: FINISHED_AT, lastActivityAt: FINISHED_AT }));

describe('a planned workout finished with no signal, the app closed, then the upload', () => {
  it('stays Done at every moment, as the one same log, and the note goes once the list has it', async () => {
    const storage = memoryStorage();
    const srv = server();
    const first = await open(storage, srv);
    await start(first.store, { id: L1, workoutId: W1 });
    await finish(first.store);
    await first.sync.flushNow(); // no signal: nothing leaves the phone
    first.sync.stop();
    expect(srv.saved.size).toBe(0);

    // The app is closed and opened again: nothing in memory.
    const second = await open(storage, srv);
    const before = await phone(second.store);
    expect(before.notes.map((n) => n.logId)).toEqual([L1]);
    expect(workoutStatuses([], before.moment.log, before.notes, before.moment.pending)[W1]).toMatchObject({ kind: 'done', logId: L1 });

    srv.state.online = true;
    await second.sync.flushNow();
    const after = await phone(second.store);
    // The upload has cleared the phone's copy; Today's list is still the one read before.
    expect(after.moment.log).toBeNull();
    expect(srv.saved.get(L1)?.status).toBe('completed');
    expect(workoutStatuses([], null, after.notes, [])[W1]).toEqual({ kind: 'done', logId: L1, durationS: 40 * 60 });
    // Without the note this is the dip: no status, which Today draws as "Start workout".
    expect(workoutStatuses([], null, [], [])[W1]).toBeUndefined();
    // Today reads again at that moment.
    expect(todayReloadAfterSync(before.moment, after.moment, after.notes)).toBe(true);

    // The list has caught up: the note goes, the same log stays the workout's one Done.
    const kept = await second.store.updateFinished((n) => notesNotListed(n, srv.list()));
    expect(kept).toEqual([]);
    expect(workoutStatuses(srv.list(), null, kept, [])[W1]).toMatchObject({ kind: 'done', logId: L1 });
    expect(storage.map.has(`${logStoreKey(ME)}.finished`)).toBe(false);
  });
});

describe('a swap day: the workout done instead, finished with no signal, the app closed, then the upload', () => {
  it('keeps the planned card as swapped and done until the server lists the swap log', async () => {
    const storage = memoryStorage();
    const srv = server();
    const first = await open(storage, srv);
    await start(first.store, { id: L1, workoutId: null, name: 'Hotel gym', swap: { replacesWorkoutId: W1, kind: 'own' } });
    await finish(first.store);
    first.sync.stop();

    const second = await open(storage, srv);
    const before = await phone(second.store);
    expect(before.notes).toEqual([{ logId: L1, workoutId: null, swap: { replacesWorkoutId: W1, kind: 'own', name: 'Hotel gym' }, durationS: 40 * 60, finishedAt: FINISHED_AT, owner: ME }]);
    const ended = endedSwapLogs([], before.moment.log, before.moment.pending ?? []);
    expect(ended).toEqual({ ended: [L1], left: false });

    srv.state.online = true;
    await second.sync.flushNow();
    const after = await phone(second.store);
    expect(after.moment.log).toBeNull();
    // The swap logs were last read before the upload: none. The note keeps the planned workout swapped and done.
    expect(swapsByWorkout([], null, [], after.notes)[W1]).toEqual({ logId: L1, name: 'Hotel gym', kind: 'own', status: 'completed' });
    expect(swapsByWorkout([], null, [], [])[W1]).toBeUndefined(); // before the fix: the planned workout was offered again
    // The log has left the phone: the swap logs are read again, and Today too.
    expect(endedSwapLogs(ended.ended, after.moment.log, after.moment.pending ?? []).left).toBe(true);
    expect(todayReloadAfterSync(before.moment, after.moment, after.notes)).toBe(true);

    const kept = await second.store.updateFinished((n) => notesNotListed(n, srv.swapList()));
    expect(kept).toEqual([]);
    expect(swapsByWorkout(srv.swapList(), null, [], kept)[W1]).toMatchObject({ logId: L1, status: 'completed' });
  });

  it("Today's own list never ends a swap note: only the swap logs' list has that log", async () => {
    const storage = memoryStorage();
    const { store } = await open(storage, server());
    await start(store, { id: L1, workoutId: null, swap: { replacesWorkoutId: W1, kind: 'past' } });
    await finish(store);
    expect(await store.updateFinished((n) => notesNotListed(n, []))).toHaveLength(1);
    expect(await store.updateFinished((n) => notesNotListed(n, [{ id: L2, status: 'completed' }]))).toHaveLength(1);
  });
});

describe('two workouts finished with no signal, the app closed, then the uploads', () => {
  it('both stay Done, each as its own one log, and Today reads again when the waiting one leaves', async () => {
    const storage = memoryStorage();
    const srv = server();
    const first = await open(storage, srv);
    await start(first.store, { id: L1, workoutId: W1 });
    await finish(first.store);
    await first.store.park(); // a second workout is started: the first waits behind it
    await start(first.store, { id: L2, workoutId: W2 });
    await finish(first.store);
    first.sync.stop();

    const second = await open(storage, srv);
    const before = await phone(second.store);
    expect(before.moment.pending?.map((l) => l.id)).toEqual([L1]);
    expect(before.moment.log?.id).toBe(L2);
    expect(before.notes.map((n) => n.logId).sort()).toEqual([L1, L2]);

    srv.state.online = true;
    await second.sync.flushNow();
    const after = await phone(second.store);
    expect(after.moment).toMatchObject({ log: null, pending: [] });
    expect([...srv.saved.keys()].sort()).toEqual([L1, L2]);
    const statuses = workoutStatuses([], null, after.notes, []);
    expect(statuses[W1]).toMatchObject({ kind: 'done', logId: L1 });
    expect(statuses[W2]).toMatchObject({ kind: 'done', logId: L2 });
    // Only one note was held before the fix, so the first workout fell back to "Start workout".
    expect(workoutStatuses([], null, after.notes.slice(-1), [])[W1]).toBeUndefined();

    // The waiting log leaving the phone is a reason to read Today again, also while the newer one is still here.
    const between: SyncMoment = { status: 'synced', log: before.moment.log, pending: [] };
    expect(todayReloadAfterSync(before.moment, between, before.notes)).toBe(true);
    expect(todayReloadAfterSync({ status: 'synced', log: before.moment.log }, between, before.notes)).toBe(false); // before: the waiting list was not looked at

    // A list that has only one of them ends only that one's note.
    const one = srv.list().filter((l) => l.id === L2);
    expect((await second.store.updateFinished((n) => notesNotListed(n, one))).map((n) => n.logId)).toEqual([L1]);
  });
});

describe("the app closed between the upload and Today's list", () => {
  it('still shows Done after the restart, with nothing left on the phone but the note', async () => {
    const storage = memoryStorage();
    const srv = server();
    srv.state.online = true;
    const first = await open(storage, srv);
    await start(first.store, { id: L1, workoutId: W1 });
    await finish(first.store);
    await first.sync.flushNow(); // uploaded: the phone's copy is cleared
    first.sync.stop();
    expect((await first.store.load()) ?? null).toBeNull();
    expect(srv.saved.get(L1)?.status).toBe('completed');
    // The app is closed here: Today's list was never read again and its saved copy is the old one.
    expect(storage.map.has(logStoreKey(ME))).toBe(false);

    const second = await open(storage, srv);
    const now = await phone(second.store);
    expect(now.moment).toMatchObject({ log: null, pending: [] });
    expect(now.notes.map((n) => n.logId)).toEqual([L1]);
    expect(workoutStatuses([], null, now.notes, [])[W1]).toEqual({ kind: 'done', logId: L1, durationS: 40 * 60 });
    // No signal at this start either: the note waits. With signal, the list ends it.
    srv.state.online = false;
    await second.sync.flushNow();
    expect((await phone(second.store)).notes).toHaveLength(1);
    expect(await second.store.updateFinished((n) => notesNotListed(n, srv.list()))).toEqual([]);
  });
});

describe('a note ends when its log is no longer a finished workout', () => {
  it('refused by the server for good: no Done, also after a restart', async () => {
    const storage = memoryStorage();
    const srv = server();
    const first = await open(storage, srv);
    await start(first.store, { id: L1, workoutId: W1 });
    await finish(first.store);
    expect(await first.store.loadFinished()).toHaveLength(1);
    srv.state.online = true;
    srv.state.refuse = 'gone';
    let gone = 0;
    const sync = createLogSync({ save: srv.save, fetchLog: srv.fetchLog, store: first.store, now: () => NOW, schedule: () => () => undefined, onGone: () => (gone += 1) });
    await sync.flushNow();
    sync.stop();
    expect(gone).toBe(1);
    expect(await first.store.loadFinished()).toEqual([]);
    expect((await open(storage, srv)).notes).toEqual([]);
  });

  it('refused for good while waiting behind a newer workout: only its own note goes', async () => {
    const storage = memoryStorage();
    const srv = server();
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    await store.park();
    await start(store, { id: L2, workoutId: W2 });
    await finish(store);
    srv.state.online = true;
    srv.state.refuse = 'gone';
    await sync.flushNow();
    expect(await store.loadFinished()).toEqual([]);
    expect(await store.loadPending()).toEqual([]);
  });

  it('discarded on another phone while it waited here: the server copy settles it and the note goes', async () => {
    const storage = memoryStorage();
    const srv = server();
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    await store.park();
    srv.state.online = true;
    srv.state.held.set(L1, sampleLog({ id: L1, workoutId: W1, status: 'discarded', revision: 9 }));
    await sync.flushNow();
    expect(await store.loadPending()).toEqual([]);
    expect(await store.loadFinished()).toEqual([]);
  });

  it('reopened ("Add missed sets"): the note goes with the change, and a restart does not bring it back', async () => {
    const storage = memoryStorage();
    const srv = server();
    const { store } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    const reopened = await applyEdit(store, (l) => ({ ...l, status: 'in_progress', finishedAt: null }));
    // What the provider does with the reopened copy.
    expect(await store.updateFinished((n) => notesAfterReplace(n, reopened!.log))).toEqual([]);
    expect((await open(storage, srv)).notes).toEqual([]);
    // Closed before that step ran: the start puts it right from the log itself.
    await finish(store);
    await applyEdit(store, (l) => ({ ...l, status: 'in_progress', finishedAt: null }));
    expect(await store.loadFinished()).toHaveLength(1);
    expect((await open(storage, srv)).notes).toEqual([]);
  });
});

describe('the notes on the phone', () => {
  const key = `${logStoreKey(ME)}.finished`;

  it('a workout finished by an app version from before the notes gets its note at the next start', async () => {
    const storage = memoryStorage();
    const done = sampleLog({ id: L1, workoutId: W1, status: 'completed', finishedAt: FINISHED_AT });
    await storage.setItem(logStoreKey(ME), JSON.stringify({ log: done, lastSyncedRevision: 0 }));
    await storage.setItem(`${logStoreKey(ME)}.pending`, JSON.stringify([{ log: { ...done, id: L2, workoutId: W2 }, lastSyncedRevision: 0 }]));
    expect((await open(storage, server())).notes.map((n) => n.logId)).toEqual([L2, L1]);
  });

  it('writes nothing for a workout in progress, a discarded one, or one that is not on the plan', async () => {
    const storage = memoryStorage();
    const { store } = await open(storage, server());
    await start(store, { id: L1, workoutId: W1 });
    await applyEdit(store, (l) => ({ ...l, revision: l.revision + 1 }));
    await applyEdit(store, (l) => ({ ...l, status: 'discarded' }));
    await start(store, { id: L2, workoutId: null });
    await finish(store);
    expect(storage.map.has(key)).toBe(false);
  });

  it('belongs to one person: another account on the phone never reads it, and signing out removes it', async () => {
    const storage = memoryStorage();
    const { store } = await open(storage, server());
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    expect(await createLogStore(storage, 'user-2').loadFinished()).toEqual([]);
    // Even a note written under the wrong person's key is not read.
    await storage.setItem(`${logStoreKey('user-2')}.finished`, storage.map.get(key)!);
    expect(await createLogStore(storage, 'user-2').tidyFinished(NOW)).toEqual([]);
    expect(keysToForget([...storage.map.keys()])).toContain(key);
    // A note is not something waiting to be sent: it never holds up a sign-out.
    expect(unsentCount([[key, storage.map.get(key)!]])).toBe(0);
  });

  it('forgets a note nobody lists after a week, but never while its log is still on the phone', async () => {
    const storage = memoryStorage();
    const srv = server();
    srv.state.online = true;
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    const late = Date.parse(FINISHED_AT) + FINISHED_MAX_AGE_MS;
    expect(await store.tidyFinished(late)).toHaveLength(1); // still waiting to upload
    await sync.flushNow();
    expect(await store.tidyFinished(late - 1)).toHaveLength(1);
    expect(await store.tidyFinished(late)).toEqual([]);
  });

  it('reads a broken or foreign value as no notes and keeps only whole ones', async () => {
    const storage = memoryStorage();
    const store = createLogStore(storage, ME);
    for (const raw of ['not json', '{"a":1}', '[1,null,{"logId":"x"}]']) {
      await storage.setItem(key, raw);
      expect(await store.loadFinished()).toEqual([]);
    }
    const good: FinishedNote = { logId: L1, workoutId: W1, swap: null, durationS: 60, finishedAt: FINISHED_AT, owner: ME };
    await storage.setItem(key, JSON.stringify([good, { ...good, logId: L2, workoutId: null }, { ...good, owner: 'user-2' }]));
    expect(await store.loadFinished()).toEqual([good]);
  });
});
