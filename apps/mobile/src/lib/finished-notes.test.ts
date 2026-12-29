// The Done ✓ notes (log-store .finished), tested the way the phone lives them: a real log store on one storage, the
// real sync with a made-up server, and a "restart" that is a brand-new store and sync on the same storage, with
// nothing carried over in memory. Each case is one way Today used to offer "Start workout" for a workout already
// done (reviews/today-done-note.md, 27 Dec 2026); a tap there began a second log of it.
// A note is ended by a list only one way (notesAfterRead): a read from the server that began after the log left the
// phone, covers its workout, and does not have the log as completed.
import { describe, expect, it } from 'vitest';
import type { WorkoutLogDoc } from '@caltracker/shared';
import {
  FINISHED_MAX_AGE_MS,
  notesAfterRead,
  notesAfterReplace,
  todayReloadAfterSync,
  workoutStatuses,
  type FinishedNote,
  type SyncMoment,
} from './active-log-logic';
import { keysToForget, unsentCount } from './device-cache-keys';
import type { LogForDay } from './log-api';
import { createNotesDesk, notesReads, todayNotesAnswer, weekNotesAnswer, type FinishedRead, type NotesAnswer } from './finished-read';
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
      .map((l): LogForDay => ({ id: l.id, workoutId: l.workoutId!, scheduledOn: '2026-11-05', status: l.status, name: l.name, startedAt: l.startedAt, finishedAt: l.finishedAt, lastActivityAt: l.lastActivityAt, loggedBy: null }));
  const swapList = (): ServerSwapLog[] =>
    [...saved.values()].filter((l) => l.swap && l.status !== 'discarded').map((l) => ({ id: l.id, name: l.name, replacesWorkoutId: l.swap!.replacesWorkoutId, swapKind: l.swap!.kind, status: l.status }));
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

/** One read through the provider's desk (createNotesDesk), its store already made: the usual case once the app is up. */
function readJudgingNotes<T>(o: {
  store: Pick<LogStore, 'finishedOffPhone' | 'updateFinished'>;
  kind: 'planned' | 'swap';
  read: () => Promise<T>;
  answer: (value: T) => NotesAnswer | null;
  onError: (e: unknown) => void;
}) {
  const desk = createNotesDesk(o.onError);
  desk.open(ME, o.store);
  return desk.read(ME, o.kind, o.read, o.answer);
}

/**
 * A screen's read of a server list, through the desk every screen's read goes through (readJudgingNotes above). `between` is
 * whatever happens while the answer is on its way: the list is the server's as it was when the read went out.
 */
async function serverRead(store: LogStore, srv: ReturnType<typeof server>, kind: 'planned' | 'swap', covered: readonly string[], between?: () => Promise<unknown>) {
  const { judged } = await readJudgingNotes({
    store,
    kind,
    read: async () => {
      const listed = kind === 'planned' ? srv.list() : srv.swapList();
      await between?.();
      return listed;
    },
    answer: (listed) => ({ covered, listed }),
    onError: (e) => {
      throw e;
    },
  });
  await judged;
  return store.loadFinished();
}

const start = (store: LogStore, over: Partial<WorkoutLogDoc>) => store.save({ log: sampleLog({ lastActivityAt: '2026-11-05T09:39:00.000Z', ...over }), lastSyncedRevision: 0 });
const finish = (store: LogStore) => applyEdit(store, (l) => ({ ...l, status: 'completed', finishedAt: FINISHED_AT, lastActivityAt: FINISHED_AT }));

describe('a planned workout finished with no signal, the app closed, then the upload', () => {
  it('stays Done at every moment, as the one same log, and the note outlives the list that has it', async () => {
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

    // The list has caught up: list and note name the same one log.
    const kept = await serverRead(second.store, srv, 'planned', [W1]);
    expect(kept.map((n) => n.logId)).toEqual([L1]);
    expect(workoutStatuses(srv.list(), null, kept, [])[W1]).toMatchObject({ kind: 'done', logId: L1 });
    expect(storage.map.has(`${logStoreKey(ME)}.finished`)).toBe(true);
  });

  it('an answer that began before the upload never ends the note', async () => {
    const storage = memoryStorage();
    const srv = server();
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    srv.state.online = true;
    // Today's read goes out; the upload lands and clears the phone's copy while that answer (without the log) is on its way.
    const kept = await serverRead(store, srv, 'planned', [W1], () => sync.flushNow());
    expect((await store.load()) ?? null).toBeNull();
    expect(kept.map((n) => n.logId)).toEqual([L1]);
    // The same answer judged as if it had begun after the upload would have ended it: that is the difference.
    expect(notesAfterRead(kept, { kind: 'planned', asked: [L1], covered: [W1], listed: [] })).toEqual([]);
    // The next read, begun after the upload, has the log: still one Done.
    expect((await serverRead(store, srv, 'planned', [W1])).map((n) => n.logId)).toEqual([L1]);
  });

  it('discarded on another phone after it uploaded: the next read from the server ends the note', async () => {
    const storage = memoryStorage();
    const srv = server();
    srv.state.online = true;
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    await sync.flushNow();
    expect(await serverRead(store, srv, 'planned', [W1])).toHaveLength(1);
    srv.saved.set(L1, { ...srv.saved.get(L1)!, status: 'discarded' });
    // A read of other workouts says nothing about this one.
    expect(await serverRead(store, srv, 'planned', [W2])).toHaveLength(1);
    // Nor does the swap logs' list: this is a planned log.
    expect(await serverRead(store, srv, 'swap', [W1])).toHaveLength(1);
    expect(await serverRead(store, srv, 'planned', [W1])).toEqual([]);
    expect(workoutStatuses(srv.list(), null, [], [])[W1]).toBeUndefined(); // the workout can be done again
  });

  it('reopened on another phone ("Add missed sets"): the read that lists it in progress ends the note', async () => {
    const storage = memoryStorage();
    const srv = server();
    srv.state.online = true;
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    await sync.flushNow();
    srv.saved.set(L1, { ...srv.saved.get(L1)!, status: 'in_progress', finishedAt: null });
    expect(await serverRead(store, srv, 'planned', [W1])).toEqual([]);
  });

  it('while the finished log is still on the phone, no list ends its note', async () => {
    const storage = memoryStorage();
    const srv = server();
    const { store } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    expect(await store.finishedOffPhone()).toEqual([]);
    expect(await serverRead(store, srv, 'planned', [W1])).toHaveLength(1);
    await store.park();
    expect(await store.finishedOffPhone()).toEqual([]);
    expect(await serverRead(store, srv, 'planned', [W1])).toHaveLength(1);
  });
});

describe('a swap day: the workout done instead, finished with no signal, the app closed, then the upload', () => {
  it('keeps the planned card as swapped and done: before the list has it, after, and after a restart with no signal', async () => {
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

    // The swap logs' list has it now. The note stays: that list is never saved on the phone.
    const kept = await serverRead(second.store, srv, 'swap', [W1]);
    expect(kept.map((n) => n.logId)).toEqual([L1]);
    expect(swapsByWorkout(srv.swapList(), null, [], kept)[W1]).toMatchObject({ logId: L1, status: 'completed' });
    second.sync.stop();

    // Listed, then the app is closed and opened with no signal: no swap logs can be read. Still swapped and done.
    srv.state.online = false;
    const third = await open(storage, srv);
    const offline = await phone(third.store);
    expect(offline.moment).toMatchObject({ log: null, pending: [] });
    expect(swapsByWorkout([], null, [], offline.notes)[W1]).toEqual({ logId: L1, name: 'Hotel gym', kind: 'own', status: 'completed' });
    expect(swapsByWorkout([], null, [], [])[W1]).toBeUndefined(); // round 1 of this fix: the planned workout was offered again here
  });

  it('a swap log discarded on another phone: the next swap read from the server gives the planned workout back', async () => {
    const storage = memoryStorage();
    const srv = server();
    srv.state.online = true;
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: null, swap: { replacesWorkoutId: W1, kind: 'past' } });
    await finish(store);
    await sync.flushNow();
    srv.saved.set(L1, { ...srv.saved.get(L1)!, status: 'discarded' });
    expect(await serverRead(store, srv, 'swap', [W2])).toHaveLength(1); // a read for other workouts
    expect(await serverRead(store, srv, 'swap', [W1])).toEqual([]);
  });

  it("Today's own list never ends a swap note: only the swap logs' list has that log", async () => {
    const storage = memoryStorage();
    const { store } = await open(storage, server());
    await start(store, { id: L1, workoutId: null, swap: { replacesWorkoutId: W1, kind: 'past' } });
    await finish(store);
    const srv = server();
    srv.state.online = true;
    const sync = createLogSync({ save: srv.save, fetchLog: srv.fetchLog, store, now: () => NOW, schedule: () => () => undefined });
    await sync.flushNow();
    // Today's list never has a swap log (it has no planned workout of its own): its absence there means nothing.
    expect(srv.list()).toEqual([]);
    expect(await serverRead(store, srv, 'planned', [W1, W2])).toHaveLength(1);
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

    // A read that covers only one of the two workouts judges only that one's note.
    srv.saved.delete(L1);
    expect((await serverRead(second.store, srv, 'planned', [W2])).map((n) => n.logId).sort()).toEqual([L1, L2]);
    expect((await serverRead(second.store, srv, 'planned', [W1, W2])).map((n) => n.logId)).toEqual([L2]);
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
    // With signal the list has it: one Done, from the list and the note alike.
    const kept = await serverRead(second.store, srv, 'planned', [W1]);
    expect(workoutStatuses(srv.list(), null, kept, [])[W1]).toMatchObject({ kind: 'done', logId: L1 });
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

describe('every screen that reads a list from the server can end a note, and only by that read', () => {
  type Week = Parameters<typeof weekNotesAnswer>[0];
  type Today = Extract<Parameters<typeof todayNotesAnswer>[0], { kind: 'today' }>;
  const planned = (id: string, scheduledOn: string) => ({ doc: { id }, scheduledOn });
  // The parts of a loaded week (WeekData) and a loaded Today (TodayData) the notes look at.
  const week = (over: Partial<Week>): Week => ({ week: [], logs: [], offline: false, ...over });
  const todayOf = (workoutIds: string[], logs: LogForDay[], over: Partial<Today> = {}): Today => ({ kind: 'today', workouts: workoutIds.map((id) => ({ id })), logs, offline: false, ...over });
  /** One screen's load through the helper, with that screen's own answer function. */
  async function screen<T>(store: LogStore, value: T, answer: (v: T) => ReturnType<typeof weekNotesAnswer>) {
    const { judged } = await readJudgingNotes({ store, kind: 'planned', read: () => Promise.resolve(value), answer, onError: (e) => { throw e; } });
    await judged;
    return store.loadFinished();
  }
  /** A missed workout (scheduled on an earlier day than today) finished here and uploaded. */
  async function missedDone() {
    const storage = memoryStorage();
    const srv = server();
    srv.state.online = true;
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    await sync.flushNow();
    sync.stop();
    return { storage, srv, store };
  }

  it("A. a missed workout discarded on another phone: Today's list never covers it; Workouts offers it again after its read", async () => {
    const { srv, store } = await missedDone();
    srv.saved.set(L1, { ...srv.saved.get(L1)!, status: 'discarded' });
    // Today reads only the workouts scheduled today (W2): nothing is said about the missed one.
    const afterToday = await screen(store, todayOf([W2], srv.list()), todayNotesAnswer);
    expect(afterToday.map((n) => n.logId)).toEqual([L1]);
    expect(workoutStatuses(srv.list(), null, afterToday, [])[W1]).toMatchObject({ kind: 'done' }); // until a read covers it
    // The Workouts tab reads the week the missed workout is in.
    const afterWeek = await screen(store, week({ week: [planned(W1, '2026-11-03'), planned(W2, '2026-11-05')], logs: srv.list(), logsFresh: true }), weekNotesAnswer);
    expect(afterWeek).toEqual([]);
    expect(workoutStatuses(srv.list(), null, afterWeek, [])[W1]).toBeUndefined(); // offered again
  });

  it("A. the same on Preview: its read of that workout's day ends the note", async () => {
    const { srv, store } = await missedDone();
    srv.saved.set(L1, { ...srv.saved.get(L1)!, status: 'discarded' });
    const { judged } = await readJudgingNotes({ store, kind: 'planned', read: () => Promise.resolve(srv.list()), answer: (rows) => ({ covered: [W1], listed: rows }), onError: (e) => { throw e; } });
    expect(await judged).toEqual([]);
    expect(workoutStatuses(srv.list(), null, await store.loadFinished(), [])[W1]).toBeUndefined();
  });

  it('B. Workouts with no signal after a restart still says Done: its own saved week is older than the finish', async () => {
    const { storage, srv, store } = await missedDone();
    // Today has read its list from the server since (the log is there, completed): the note stays.
    expect(await screen(store, todayOf([W1], srv.list()), todayNotesAnswer)).toHaveLength(1);
    // Closed and opened with no signal. The Workouts tab shows the week it saved before the finish: no log of W1.
    srv.state.online = false;
    const again = await open(storage, srv);
    const savedLogs: LogForDay[] = [];
    const savedWeek = week({ week: [planned(W1, '2026-11-05')], logs: savedLogs, offline: true });
    const notes = await screen(again.store, savedWeek, weekNotesAnswer);
    expect(workoutStatuses(savedLogs, null, notes, [])[W1]).toEqual({ kind: 'done', logId: L1, durationS: 40 * 60 });
    expect(workoutStatuses(savedLogs, null, [], [])[W1]).toBeUndefined(); // without the note: "Start workout" again
  });

  it('a saved copy or saved logs standing in never answer for the server', () => {
    const logs: LogForDay[] = [];
    expect(weekNotesAnswer(week({ week: [planned(W1, '2026-11-05')], logs, logsFresh: true }))).toEqual({ covered: [W1], listed: logs });
    expect(weekNotesAnswer(week({ week: [planned(W1, '2026-11-05')], offline: true, logsFresh: true }))).toBeNull(); // no signal
    expect(weekNotesAnswer(week({ week: [planned(W1, '2026-11-05')], saved: true, logsFresh: true }))).toBeNull(); // drawn first from the saved week
    expect(weekNotesAnswer(week({ week: [planned(W1, '2026-11-05')], logsFresh: false }))).toBeNull(); // the logs' read failed
    expect(weekNotesAnswer(week({ week: [planned(W1, '2026-11-05')] }))).toBeNull();
    expect(todayNotesAnswer(todayOf([W1], logs))).toEqual({ covered: [W1], listed: logs });
    expect(todayNotesAnswer(todayOf([W1], logs, { offline: true }))).toBeNull();
    expect(todayNotesAnswer(todayOf([W1], logs, { logsStale: true }))).toBeNull();
    expect(todayNotesAnswer({ kind: 'first-time' })).toBeNull();
  });

  it('the helper: what is off the phone is taken before the read goes out, and a failed read judges nothing', async () => {
    const storage = memoryStorage();
    const srv = server();
    srv.state.online = true;
    const { store, sync } = await open(storage, srv);
    await start(store, { id: L1, workoutId: W1 });
    await finish(store);
    const order: string[] = [];
    const spied = { finishedOffPhone: () => (order.push('asked'), store.finishedOffPhone()), updateFinished: (change: Parameters<LogStore['updateFinished']>[0]) => store.updateFinished(change) };
    // The upload lands inside the read: the answer (no logs) is older than it.
    const during = await readJudgingNotes({
      store: spied,
      kind: 'planned',
      read: async () => (order.push('read'), await sync.flushNow(), [] as LogForDay[]),
      answer: (rows) => ({ covered: [W1], listed: rows }),
      onError: (e) => { throw e; },
    });
    expect(order).toEqual(['asked', 'read']);
    expect(await during.judged).toBeNull();
    expect(await store.loadFinished()).toHaveLength(1);
    // A failed read is thrown on as it is.
    await expect(readJudgingNotes({ store, kind: 'planned', read: () => Promise.reject(new Error('no signal')), answer: () => ({ covered: [W1], listed: [] }), onError: () => undefined })).rejects.toThrow('no signal');
    expect(await store.loadFinished()).toHaveLength(1);
    // Storage failing while judging never fails the screen's read.
    const errors: unknown[] = [];
    const broken = { finishedOffPhone: () => Promise.reject(new Error('disk')), updateFinished: (change: Parameters<LogStore['updateFinished']>[0]) => store.updateFinished(change) };
    const ok = await readJudgingNotes({ store: broken, kind: 'planned', read: () => Promise.resolve('value'), answer: () => ({ covered: [W1], listed: [] }), onError: (e) => errors.push(e) });
    expect(ok.value).toBe('value');
    expect(await ok.judged).toBeNull();
    expect(errors).toHaveLength(1);
    expect(await store.loadFinished()).toHaveLength(1);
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

// Round 4: the screens as they really call. Each screen has only the four reads of notesReads (the provider hands
// out nothing else), over the provider's desk; these tests drive those reads in the order the app does.
describe('the four reads the screens are given, in the order the app runs them', () => {
  const THU = '2026-11-05';
  const FRI = '2026-11-06';
  const SOMEONE_ELSE = 'user-2';
  /**
   * The provider's side, as use-active-log.tsx wires it: who is signed in is known from the first render; the store
   * is made later, in the provider's effect (`mount`), which React runs AFTER the effects of the screens inside it.
   */
  function app(storage: KeyValueStorage, srv: ReturnType<typeof server>, signedIn: string | null = ME) {
    const errors: unknown[] = [];
    const desk = createNotesDesk((e) => errors.push(e));
    const who = { current: signedIn };
    const judging: Promise<unknown>[] = [];
    const judge: FinishedRead = (kind, read, answer) => {
      const call = desk.read(who.current, kind, read, answer);
      judging.push(call.then((r) => r.judged, () => null));
      return call.then((r) => r.value);
    };
    return {
      reads: notesReads(judge),
      who,
      errors,
      /** The provider's effect: the store, handed to the desk before the sync starts. */
      async mount(userId: string = ME) {
        const store = createLogStore(storage, userId);
        const sync = createLogSync({ save: srv.save, fetchLog: srv.fetchLog, store, now: () => NOW, schedule: () => () => undefined });
        desk.open(userId, store);
        await store.tidyFinished(NOW);
        return { store, sync };
      },
      /** Every read made so far has judged (or decided not to). */
      settled: () => Promise.all(judging),
    };
  }
  /** A workout finished and uploaded in an earlier run of the app; the app is closed. */
  async function doneEarlier(over: Partial<WorkoutLogDoc> = { id: L1, workoutId: W1 }, online = true) {
    const storage = memoryStorage();
    const srv = server();
    srv.state.online = online;
    const { store, sync } = await open(storage, srv);
    await start(store, over);
    await finish(store);
    await sync.flushNow();
    sync.stop();
    return { storage, srv };
  }
  const discardElsewhere = (srv: ReturnType<typeof server>, id = L1) => srv.saved.set(id, { ...srv.saved.get(id)!, status: 'discarded' });
  const todayOf = (srv: ReturnType<typeof server>, ids: string[], over: { offline?: boolean; logsStale?: boolean } = {}) =>
    Promise.resolve({ kind: 'today' as const, workouts: ids.map((id) => ({ id })), logs: srv.list(), offline: false, ...over });
  const weekOf = (srv: ReturnType<typeof server>, ids: string[], over: { offline?: boolean; saved?: boolean; logsFresh?: boolean } = {}) =>
    Promise.resolve({ week: ids.map((id) => ({ doc: { id } })), logs: srv.list(), offline: false, logsFresh: true, ...over });
  const notesOf = (storage: KeyValueStorage, userId = ME) => createLogStore(storage, userId).loadFinished();
  const ids = (notes: readonly FinishedNote[]) => notes.map((n) => n.logId);
  const swapped: Partial<WorkoutLogDoc> = { id: L1, workoutId: null, name: 'Hotel gym', swap: { replacesWorkoutId: W1, kind: 'own' } };
  /** The server refusing a request that carries no signed-in person: an error (workout_logs grants anon nothing), never []. */
  const refused = () => Promise.reject(Object.assign(new Error('permission denied for table workout_logs'), { code: '42501' }));

  describe('a cold start: Today reads before the provider has made the store', () => {
    it('a workout discarded on another phone is offered again after the relaunch', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      // Today's effect first: its read goes out, and its value comes back, while no store exists yet.
      const loaded = await run.reads.today(() => todayOf(srv, [W1]));
      expect(loaded.logs).toEqual([]);
      expect(ids(await notesOf(storage))).toEqual([L1]); // nothing judged yet
      // Then the provider's effect.
      await run.mount();
      await run.settled();
      const notes = await notesOf(storage);
      expect(notes).toEqual([]);
      expect(workoutStatuses(loaded.logs, null, notes, [])[W1]).toBeUndefined();
      expect(run.errors).toEqual([]);
    });

    it('the same for the Workouts tab, Preview and a swap day, whichever screen the app opened on', async () => {
      for (const read of ['week', 'preview', 'swap'] as const) {
        const { storage, srv } = await doneEarlier(read === 'swap' ? swapped : undefined);
        expect(ids(await notesOf(storage)), read).toEqual([L1]);
        discardElsewhere(srv);
        const run = app(storage, srv);
        if (read === 'week') await run.reads.week(() => weekOf(srv, [W1]));
        if (read === 'preview') await run.reads.previewLogs({ workoutId: W1, day: THU, fetchLogs: () => Promise.resolve(srv.list()), server: Promise.resolve({ doc: { id: W1 }, scheduledOn: THU }) });
        if (read === 'swap') await run.reads.swapLogs([W1], () => Promise.resolve(srv.swapList()));
        await run.mount();
        await run.settled();
        expect(await notesOf(storage), read).toEqual([]);
      }
    });

    it('a workout finished with no signal and still on the phone stays Done, also when it uploads right after', async () => {
      const { storage, srv } = await doneEarlier(undefined, false);
      expect(srv.saved.size).toBe(0);
      srv.state.online = true;
      const run = app(storage, srv);
      await run.reads.today(() => todayOf(srv, [W1])); // the list as it was before the upload: empty
      const { sync } = await run.mount();
      await sync.flushNow();
      sync.stop();
      await run.settled();
      expect(srv.saved.get(L1)?.status).toBe('completed');
      expect(ids(await notesOf(storage))).toEqual([L1]);
    });

    it('a read made for one person never judges another person\'s notes', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.reads.today(() => todayOf(srv, [W1])); // made while ME was signed in
      run.who.current = SOMEONE_ELSE; // signed out, another person in, before ME's store was ever made
      await run.mount(SOMEONE_ELSE);
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
      expect(await notesOf(storage, SOMEONE_ELSE)).toEqual([]);
    });

    it('with nobody signed in a read is only run', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv, null);
      expect((await run.reads.today(() => todayOf(srv, [W1]))).logs).toEqual([]);
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
    });
  });

  describe('Today', () => {
    it('ends the note of a workout discarded elsewhere only with a list read from the server just now', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      await run.reads.today(() => todayOf(srv, [W1], { offline: true })); // the saved copy, no signal
      await run.reads.today(() => todayOf(srv, [W1], { logsStale: true })); // saved logs standing in
      await run.reads.today(() => Promise.resolve({ kind: 'first-time' as const }));
      await run.reads.today(() => todayOf(srv, [W2])); // a day this workout is not on
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
      await run.reads.today(() => todayOf(srv, [W1]));
      await run.settled();
      expect(await notesOf(storage)).toEqual([]);
    });

    it('a failed load is thrown on to the screen and judges nothing', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      await expect(run.reads.today(refused)).rejects.toThrow('permission denied');
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
    });
  });

  describe('Workouts', () => {
    it('ends the note only with a week whose logs were read from the server just now', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      await run.reads.week(() => weekOf(srv, [W1], { saved: true })); // the saved week, drawn first
      await run.reads.week(() => weekOf(srv, [W1], { offline: true }));
      await run.reads.week(() => weekOf(srv, [W1], { logsFresh: false })); // saved logs standing in
      await run.reads.week(() => weekOf(srv, [W2])); // another week
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
      await run.reads.week(() => weekOf(srv, [W1]));
      await run.settled();
      expect(await notesOf(storage)).toEqual([]);
    });

    it('a workout still finished on the server stays Done', async () => {
      const { storage, srv } = await doneEarlier();
      const run = app(storage, srv);
      await run.mount();
      await run.reads.week(() => weekOf(srv, [W1]));
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
    });
  });

  describe('Preview', () => {
    /** The logs of one day as the server lists them: a log is listed under its workout's day. */
    const logsOn = (srv: ReturnType<typeof server>, workoutDay: string) => (day: string) => Promise.resolve(day === workoutDay ? srv.list() : []);

    it('the coach moved the workout from Thursday to Friday during an offline finish: the saved copy\'s Thursday ends nothing', async () => {
      const { storage, srv } = await doneEarlier(); // finished, then uploaded once there was signal
      const run = app(storage, srv);
      await run.mount();
      const server = Promise.resolve({ doc: { id: W1 }, scheduledOn: FRI });
      // The copy saved on the phone still says Thursday: its logs are read (and shown), and Thursday has none.
      expect(await run.reads.previewLogs({ workoutId: W1, day: THU, fetchLogs: logsOn(srv, FRI), server })).toEqual([]);
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]); // Done ✓ stays; Start is not offered again
      // The server's copy differs, so Preview reads again for Friday: the log is there.
      const friday = await run.reads.previewLogs({ workoutId: W1, day: FRI, fetchLogs: logsOn(srv, FRI), server });
      await run.settled();
      const notes = await notesOf(storage);
      expect(ids(notes)).toEqual([L1]);
      expect(workoutStatuses(friday, null, notes, [])[W1]).toMatchObject({ kind: 'done', logId: L1 });
    });

    it('once the server confirms the day, a workout discarded elsewhere is offered again', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      await run.reads.previewLogs({ workoutId: W1, day: THU, fetchLogs: logsOn(srv, THU), server: Promise.resolve({ doc: { id: W1 }, scheduledOn: THU }) });
      await run.settled();
      expect(await notesOf(storage)).toEqual([]);
    });

    it('nothing is judged when the workout did not come from the server (the saved copy stood in, or it is gone)', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      await run.reads.previewLogs({ workoutId: W1, day: THU, fetchLogs: logsOn(srv, THU), server: Promise.resolve(null) });
      await run.reads.previewLogs({ workoutId: W1, day: THU, fetchLogs: logsOn(srv, THU), server: Promise.resolve({ doc: { id: W2 }, scheduledOn: THU }) });
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
    });

    it('the logs are handed to the screen at once; only the judging waits for the workout', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      let confirm: (w: { doc: { id: string }; scheduledOn: string } | null) => void = () => undefined;
      const server = new Promise<{ doc: { id: string }; scheduledOn: string } | null>((resolve) => (confirm = resolve));
      expect(await run.reads.previewLogs({ workoutId: W1, day: THU, fetchLogs: logsOn(srv, THU), server })).toEqual([]);
      expect(ids(await notesOf(storage))).toEqual([L1]);
      confirm({ doc: { id: W1 }, scheduledOn: THU });
      await run.settled();
      expect(await notesOf(storage)).toEqual([]);
    });

    it('a failed read of the logs is thrown on (the screen falls back to its saved logs) and judges nothing', async () => {
      const { storage, srv } = await doneEarlier();
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      await expect(run.reads.previewLogs({ workoutId: W1, day: THU, fetchLogs: refused, server: Promise.resolve({ doc: { id: W1 }, scheduledOn: THU }) })).rejects.toThrow('permission denied');
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
    });
  });

  describe('a swap day', () => {
    it('the read for the planned workout it replaced ends the note of a swap discarded elsewhere; other reads do not', async () => {
      const { storage, srv } = await doneEarlier(swapped);
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      await run.reads.swapLogs([W2], () => Promise.resolve(srv.swapList()));
      await run.reads.today(() => todayOf(srv, [W1])); // a planned list says nothing about a swap
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
      expect(await run.reads.swapLogs([W1], () => Promise.resolve(srv.swapList()))).toEqual([]);
      await run.settled();
      expect(await notesOf(storage)).toEqual([]);
    });

    it('a swap still finished on the server stays Done', async () => {
      const { storage, srv } = await doneEarlier(swapped);
      const run = app(storage, srv);
      await run.mount();
      const rows = await run.reads.swapLogs([W1], () => Promise.resolve(srv.swapList()));
      await run.settled();
      const notes = await notesOf(storage);
      expect(ids(notes)).toEqual([L1]);
      expect(swapsByWorkout(rows, null, [], notes)[W1]).toMatchObject({ logId: L1 });
    });

    it('a request refused for want of a signed-in person is an error, never an empty list: the note stays', async () => {
      const { storage, srv } = await doneEarlier(swapped);
      discardElsewhere(srv);
      const run = app(storage, srv);
      await run.mount();
      await expect(run.reads.swapLogs([W1], refused)).rejects.toThrow('permission denied');
      await run.settled();
      expect(ids(await notesOf(storage))).toEqual([L1]);
    });
  });
});
