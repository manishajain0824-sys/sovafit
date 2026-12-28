// The active workout log, kept on the phone so closing the app or the phone dying never loses a ticked set.
// One active log per signed-in user, as JSON in AsyncStorage (injected, so tests use an in-memory map).
// lastSyncedRevision is the highest revision the server has accepted; anything above it still needs sending.
//
// Beside the active log, under the same key plus a suffix:
//   * .pending: finished logs still waiting to upload, moved out of the active slot by park() so a new workout
//     can start with no signal. The sync sends them before the active log. Never edited again.
//   * .rejected: the phone's copy of the logs the server refused for good (a coach correction, a finish
//     on another device, the client removed, an exercise that is gone), kept so support can recover their sets.
//     A list of the latest 5, newest last.
//   * .corrupt: every stored value this version of the app could not read (also one with an AMRAP it can't read),
//     kept instead of deleted: a list, oldest first (an older build's single value stays as the first entry).
//   * .pending.corrupt: the same for a pending list that is not a list at all (every such value, oldest first), and
//     for an entry no build can ever send (an AMRAP with plan reps per round over 100), moved out of the list.
//     One entry of the list that can't be read (written by a newer version, before an update was rolled back) stays
//     in the list, in front, through every write: the version that wrote it finds it there and uploads it.
//   * .setAside: the latest workout set aside with numbers typed (audit R1), so Today keeps offering "Reopen"
//     after a restart until it is reopened, discarded or 24 h old (SetAsideOffer).
//   * .finished: a note per workout finished here (FinishedNote), written in the same step that stores the finished
//     log, so Today shows it as done after the upload has cleared the phone's copy and after a restart, and never
//     offers to start it again. Ended only by the log changing, a server read without it (notesAfterRead), or age.
import { amrapLogRepsOver, hasTypedData, parseWorkoutLogDocLenient, type WorkoutLogDoc } from '@caltracker/shared';
import { finishedFrom, notesOffPhone, notesWith, parseFinishedNotes, sameNotes, tidyNotes, type FinishedNote, type SetAsideOffer } from './active-log-logic';

export type KeyValueStorage = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

export type StoredLog = { log: WorkoutLogDoc; lastSyncedRevision: number };

export type LogStore = {
  load(): Promise<StoredLog | null>;
  save(s: StoredLog): Promise<void>;
  clear(): Promise<void>;
  /** Read, change and write back as one step, so the screen and the background sync never overwrite each other. */
  update(change: (s: StoredLog | null) => StoredLog | null): Promise<StoredLog | null>;
  /** Finished logs waiting to upload, oldest first. */
  loadPending(): Promise<StoredLog[]>;
  /** Takes a log out of the pending list (it has uploaded, or the server refused it for good). */
  removePending(logId: string): Promise<void>;
  /**
   * Frees the active slot for a new workout: a finished log still waiting to upload moves to the pending list,
   * and a discarded one the server has never seen is dropped when nothing was typed (there is nothing to send). Anything else stays.
   * Returns what the active slot holds afterwards.
   */
  park(): Promise<StoredLog | null>;
  /** Keeps the phone's copy of a log the server refused for good (the latest 5 are kept). */
  keepRejected(log: WorkoutLogDoc): Promise<void>;
  /** The set-aside workout Today offers to reopen, or null. */
  loadSetAside(): Promise<SetAsideOffer | null>;
  /** Remembers (or with null, forgets) that offer. */
  saveSetAside(offer: SetAsideOffer | null): Promise<void>;
  /** The Done ✓ notes of workouts finished here, oldest first (kept after a list has their log: notesAfterRead). */
  loadFinished(): Promise<FinishedNote[]>;
  /** Read, change and write back the notes as one step. Returns the notes now kept. */
  updateFinished(change: (notes: FinishedNote[]) => FinishedNote[]): Promise<FinishedNote[]>;
  /** The logs of the notes that are not stored here any more (notesOffPhone), as of this call's turn in the queue. */
  finishedOffPhone(): Promise<string[]>;
  /** The notes put right against the logs stored now (tidyNotes), as one step; for when the app starts. */
  tidyFinished(nowMs: number): Promise<FinishedNote[]>;
};

/** How many refused copies are kept. */
export const REJECTED_KEPT = 5;

/** The stored rejected copies: a list, or (older app versions) the single `{ log, keptAt }` object. Unreadable = none. */
export function parseRejected(raw: string | null): { log: unknown; keptAt: string }[] {
  if (raw === null) return [];
  try {
    const v: unknown = JSON.parse(raw);
    const list = Array.isArray(v) ? v : [v];
    return list.filter((e): e is { log: unknown; keptAt: string } => typeof e === 'object' && e !== null && 'log' in e && typeof (e as { keptAt?: unknown }).keptAt === 'string');
  } catch {
    return [];
  }
}

function parseSetAside(raw: string | null): SetAsideOffer | null {
  if (raw === null) return null;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof SetAsideOffer, unknown>>;
    const ok =
      typeof v.logId === 'string' &&
      typeof v.name === 'string' &&
      typeof v.setAsideAt === 'string' &&
      !Number.isNaN(Date.parse(v.setAsideAt)) &&
      (v.workoutId === null || typeof v.workoutId === 'string') &&
      (v.closed === undefined || typeof v.closed === 'boolean');
    return ok ? (v as SetAsideOffer) : null;
  } catch {
    return null;
  }
}

/** What park() does with the active log. Pure. */
export function parkAction(s: StoredLog | null): 'keep' | 'drop' | 'park' {
  if (s === null || s.log.status === 'in_progress' || s.log.revision <= s.lastSyncedRevision) return 'keep';
  // A discard the server never saw is dropped only when nothing was typed (audit R1): typed numbers always upload.
  return s.log.status === 'discarded' && s.lastSyncedRevision === 0 && !hasTypedData(s.log) ? 'drop' : 'park';
}

function parseStored(value: unknown): StoredLog | null {
  if (typeof value !== 'object' || value === null) return null;
  const { log, lastSyncedRevision } = value as { log?: unknown; lastSyncedRevision?: unknown };
  if (typeof lastSyncedRevision !== 'number' || !Number.isInteger(lastSyncedRevision) || lastSyncedRevision < 0) return null;
  const parsed = parseWorkoutLogDocLenient(log);
  // An AMRAP this build can't read (written by a newer one) is unreadable as a whole here (review 28 Dec): read
  // without it, the log would upload with its totals but not its rounds and clock. So it is set aside at the first
  // read (the active slot, .corrupt) or kept as it is in the pending list, and never uploaded by this build.
  if (parsed.amrapDropped.length > 0) return null;
  return parsed.success ? { log: parsed.data, lastSyncedRevision } : null;
}

export const logStoreKey = (userId: string) => `caltracker.activeLog.${userId}`;

/**
 * The pending list as stored. `logs`: the entries this version can read, oldest first. `unread`: the entries it can't,
 * as they are (never dropped: writePending puts them back). `broken`: the whole value is not a list.
 */
type PendingRead = { logs: StoredLog[]; unread: unknown[]; neverSent: unknown[]; broken: boolean };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A stored entry with an AMRAP whose plan reps per round are over 100: the database refuses that from every build
 * (amrapLogRepsOver, PR 3 fix round 1), so no version will ever send it. Moved out of the queue (kept), not left in it.
 */
function neverSendable(entry: unknown): boolean {
  const log = isObj(entry) && isObj(entry.log) ? entry.log : null;
  const blocks: unknown[] = log && Array.isArray(log.blocks) ? log.blocks : [];
  return blocks.some(
    (b) => isObj(b) && b.amrap !== undefined && b.amrap !== null && Array.isArray(b.exercises) && b.exercises.some((e) => isObj(e) && amrapLogRepsOver(e.sets)),
  );
}

function parsePending(raw: string | null): PendingRead {
  if (raw === null) return { logs: [], unread: [], neverSent: [], broken: false };
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    value = undefined;
  }
  if (!Array.isArray(value)) return { logs: [], unread: [], neverSent: [], broken: true };
  const logs: StoredLog[] = [];
  const unread: unknown[] = [];
  const neverSent: unknown[] = [];
  for (const entry of value as unknown[]) {
    const stored = parseStored(entry);
    if (stored) logs.push(stored);
    else if (neverSendable(entry)) neverSent.push(entry);
    else unread.push(entry);
  }
  return { logs, unread, neverSent, broken: false };
}

/** A value written as a list of raw strings (.corrupt since fix round 1, .pending.corrupt), not one raw value. */
function isRawList(raw: string): boolean {
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) && v.every((x) => typeof x === 'string');
  } catch {
    return false;
  }
}

/** The raw values kept under .pending.corrupt: a list of strings; anything else there counts as none. */
function parseKeptRaw(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const v: unknown = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function createLogStore(storage: KeyValueStorage, userId: string): LogStore {
  const key = logStoreKey(userId);
  // Every operation runs after the previous one finishes, so a read-change-write is never interleaved.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(op: () => Promise<T>): Promise<T> => {
    const next = queue.then(op, op);
    queue = next.catch(() => undefined);
    return next;
  };

  async function read(): Promise<StoredLog | null> {
    const raw = await storage.getItem(key);
    if (raw === null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    const stored = parseStored(parsed);
    if (stored) return stored;
    // Kept, not deleted: a future app version may read it, and support can recover its sets.
    console.warn('[log-store] the stored workout could not be read; keeping it aside');
    // Never silent. The reporter keeps only `step` (no names, values or paths).
    // Loaded on demand: the reporter pulls in native modules, and the store is also used where they are absent (tests).
    await import('./error-reporting')
      .then((m) => m.reportError('sync', new Error('stored log unreadable'), { step: 'store_corrupt' }))
      .catch(() => undefined);
    // A list, oldest first, so a second unreadable workout never erases the first (fix round 1, 28 Dec). An older
    // build kept one raw value here: it stays, as the first entry.
    const before = await storage.getItem(`${key}.corrupt`);
    const kept = before === null ? [] : isRawList(before) ? parseKeptRaw(before) : [before];
    await storage.setItem(`${key}.corrupt`, JSON.stringify([...kept, raw]));
    await storage.removeItem(key);
    return null;
  }

  const pendingKey = `${key}.pending`;
  // Entries of the pending list this version can't read, as last seen: every write puts them back.
  let unread: unknown[] = [];
  let saidUnread = false;
  /** Never silent, once per app start. The reporter keeps only `step` (no names, values or paths). */
  async function sayUnread() {
    if (saidUnread) return;
    saidUnread = true;
    console.warn('[log-store] a waiting workout could not be read; keeping it');
    await import('./error-reporting')
      .then((m) => m.reportError('sync', new Error('pending log unreadable'), { step: 'pending_unreadable' }))
      .catch(() => undefined);
  }
  async function readPending(): Promise<StoredLog[]> {
    const raw = await storage.getItem(pendingKey);
    const read = parsePending(raw);
    unread = read.unread;
    if (read.broken && raw !== null) {
      // Not a list at all: moved aside (added to the ones kept before), so the next write can't erase it.
      await sayUnread();
      const kept = parseKeptRaw(await storage.getItem(`${pendingKey}.corrupt`));
      await storage.setItem(`${pendingKey}.corrupt`, JSON.stringify([...kept, raw]));
      await storage.removeItem(pendingKey);
    } else if (read.neverSent.length > 0) {
      // Never sendable: kept under .pending.corrupt first, then out of the list, so it never waits there forever.
      await sayUnread();
      const kept = parseKeptRaw(await storage.getItem(`${pendingKey}.corrupt`));
      // Not added again when an earlier try kept it but failed to take it out of the list (a second write failing).
      const fresh = read.neverSent.map((e) => JSON.stringify(e)).filter((raw) => !kept.includes(raw));
      await storage.setItem(`${pendingKey}.corrupt`, JSON.stringify([...kept, ...fresh]));
      await writePending(read.logs);
    } else if (unread.length > 0) await sayUnread();
    return read.logs;
  }
  /** Call only after readPending() in the same serial step, so `unread` is what the list holds now. */
  async function writePending(list: StoredLog[]): Promise<void> {
    if (list.length === 0 && unread.length === 0) await storage.removeItem(pendingKey);
    else await storage.setItem(pendingKey, JSON.stringify([...unread, ...list]));
  }

  const finishedKey = `${key}.finished`;
  const readFinished = async (): Promise<FinishedNote[]> => parseFinishedNotes(await storage.getItem(finishedKey), userId);
  /** Call only inside a serial step. Writes only a change. */
  async function changeFinished(change: (notes: FinishedNote[]) => FinishedNote[]): Promise<FinishedNote[]> {
    const raw = await storage.getItem(finishedKey);
    const had = parseFinishedNotes(raw, userId);
    const next = change(had);
    if (sameNotes(had, next) && (raw === null) === (next.length === 0)) return had;
    if (next.length === 0) await storage.removeItem(finishedKey);
    else await storage.setItem(finishedKey, JSON.stringify(next));
    return next;
  }
  /**
   * A finished log is about to be stored: its note first, in the same step, so there is no moment with the log
   * finished here and no note. However the finish came about (the Finish button, the automatic finish, a finished
   * copy taken from the server), the note is there before any upload can clear the log.
   */
  async function noteFinished(log: WorkoutLogDoc): Promise<void> {
    const note = finishedFrom(log, userId);
    if (note) await changeFinished((notes) => notesWith(notes, note));
  }

  async function write(s: StoredLog | null): Promise<void> {
    if (s === null) await storage.removeItem(key);
    else {
      await noteFinished(s.log);
      await storage.setItem(key, JSON.stringify(s));
    }
  }

  return {
    load: () => serial(read),
    save: (s) => serial(() => write(s)),
    clear: () => serial(() => write(null)),
    update: (change) =>
      serial(async () => {
        const next = change(await read());
        await write(next);
        return next;
      }),
    loadPending: () => serial(readPending),
    removePending: (logId) =>
      serial(async () => {
        const list = await readPending();
        const next = list.filter((p) => p.log.id !== logId);
        if (next.length !== list.length) await writePending(next);
      }),
    park: () =>
      serial(async () => {
        const s = await read();
        const action = parkAction(s);
        if (action === 'keep' || s === null) return s;
        if (action === 'park') {
          // The pending list is written first: if the app dies in between, the log is in both places, and the
          // second upload of the same revision is simply refused as already there. It is never in neither.
          const list = (await readPending()).filter((p) => p.log.id !== s.log.id);
          await noteFinished(s.log);
          await writePending([...list, s]);
        }
        await write(null);
        return null;
      }),
    keepRejected: (log) =>
      serial(async () => {
        // A list, newest last: a second refusal must not overwrite the first one's only copy of its ticked sets.
        const kept = parseRejected(await storage.getItem(`${key}.rejected`));
        const next = [...kept, { log, keptAt: new Date().toISOString() }].slice(-REJECTED_KEPT);
        await storage.setItem(`${key}.rejected`, JSON.stringify(next));
      }),
    loadSetAside: () => serial(async () => parseSetAside(await storage.getItem(`${key}.setAside`))),
    saveSetAside: (offer) =>
      serial(() =>
        offer === null ? storage.removeItem(`${key}.setAside`) : storage.setItem(`${key}.setAside`, JSON.stringify(offer)),
      ),
    loadFinished: () => serial(readFinished),
    updateFinished: (change) => serial(() => changeFinished(change)),
    finishedOffPhone: () =>
      serial(async () => {
        const notes = await readFinished();
        if (notes.length === 0) return [];
        const active = await read();
        return notesOffPhone(notes, [...(await readPending()), ...(active ? [active] : [])].map((p) => p.log));
      }),
    tidyFinished: (nowMs) =>
      serial(async () => {
        const active = await read();
        const onPhone = [...(await readPending()), ...(active ? [active] : [])].map((p) => p.log);
        return changeFinished((notes) => tidyNotes(notes, onPhone, userId, nowMs));
      }),
  };
}

/**
 * Makes one edit to the stored log. The edit is always built from the stored doc (never from screen state)
 * with an op from packages/shared, so a server doc adopted meanwhile is edited rather than overwritten, and the
 * revision always rises above the stored one so the sync sends it. Returns the new stored log, or null when
 * no log is stored (the edit is then dropped). Call push() on the sync afterwards.
 */
export function applyEdit(store: LogStore, op: (log: WorkoutLogDoc) => WorkoutLogDoc): Promise<StoredLog | null> {
  return store.update((s) => {
    if (s === null) return null;
    const next = op(s.log);
    if (next === s.log) return s;
    return { ...s, log: next.revision > s.log.revision ? next : { ...next, revision: s.log.revision + 1 } };
  });
}

/**
 * applyEdit for the logging screen's own edits (tick, add a set, ...): refused unless the stored log is still in
 * progress, so an edit that lands just after an automatic finish or an adopted server copy never changes a
 * finished log. Finishing, discarding and reopening use applyEdit with their own shared ops.
 */
export function applyLiveEdit(store: LogStore, op: (log: WorkoutLogDoc) => WorkoutLogDoc): Promise<StoredLog | null> {
  return applyEdit(store, (log) => (log.status === 'in_progress' ? op(log) : log));
}
