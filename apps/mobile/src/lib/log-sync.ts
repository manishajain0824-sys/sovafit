// Background upload of the active workout log ("offline-lite": no PowerSync).
// The phone's copy in the log store is the source of truth while training. The screen makes every change with
// applyEdit (log-store.ts), which builds it from the stored doc, never from React state, and then calls push().
// This module sends the whole doc to save_workout_log a second later, retries with backoff while there is no
// signal, and survives restarts because everything it needs is in the store.
// The app should call push() (or flushNow()) on start and whenever it comes back to the foreground, show the doc
// passed to onAdopt whenever the server's copy replaces the phone's, and call stop() on sign-out or a user change.
//
// Server contract (global-constraints "SYNC SEMANTICS"): save returns { applied, revision, status }, and
// revision is the phone's own counter that the server never changes.
//   * applied=true: the sent revision is now on the server. If the phone changed the log meanwhile, send again.
//   * applied=true with loggedByOther: the final save after a take over (the server applies the previous logger's
//     next save once, until the coach saves; 20261107003000_coach_logging_polish). What the phone ticked is saved;
//     it then adopts the server's doc and tells the screen (onHeldByOther), as below.
//   * applied=false with loggedByOther: the coach logs this workout now (single active logger). Adopt the server's
//     doc, never push, and tell the screen (onHeldByOther) so it shows "Your coach is logging this session".
//   * applied=false: the server refused (stale or locked). Fetch its doc and let resolveRefusal decide. When the
//     phone takes the server's doc over its own and that loses sets the phone had ticked (lostCompletedSets), the
//     phone's copy is kept (store.keepRejected) and onRejected tells the client.
//   * an error with hint 'not_a_client' (NOT_A_CLIENT): the coach removed this client. That is final: the log
//     leaves the phone (a copy is kept), onGone tells the client, and it is never retried.
//   * an error 42501 "Exercise … is not available in this workspace." (isExerciseUnavailable): the log names an
//     exercise that was deleted or is not this workspace's. Final in the same way, but onUnavailable tells the client.
//   * any other error that is not the connection (a check the server refuses, 23505 while another workout is in
//     progress on another device, a server fault): the log stays on the phone and is retried with the backoff, but it
//     never holds up the others. After STUCK_AFTER such failures in a row onStuck tells the client, once per log.
// Finished logs waiting in the store's pending list (park(), so a new workout could start offline) are sent
// first, oldest first, with the same rules; the active log follows. A pending log the server refuses is skipped
// for the rest of the run (never removed), so the logs behind it and the active log still upload (audit R2,
// 19 Dec 2026: one refused log used to block every later one, forever).
import { autoFinish, keepServerAmraps, shouldAutoFinish, type LogStatus, type WorkoutLogDoc } from '@caltracker/shared';
import { isPausedRefusal } from './access';
import { notesAfterReplace, notesWithout } from './active-log-logic';
import type { LogStore, StoredLog } from './log-store';
import { isNetworkFailure, isNetworkWording } from './network-failure';

export const SYNC_DEBOUNCE_MS = 1000;
/** Wait before each retry: 5 s, 15 s, 60 s, then 300 s steady. */
export const RETRY_BACKOFF_MS = [5000, 15000, 60000, 300000] as const;
/** Saves in one flush before giving up to the backoff, so a server that keeps refusing never causes a tight loop. */
const MAX_ROUNDS = 5;
/** Consecutive network failures after which the status reads "offline" rather than "pending". */
const OFFLINE_AFTER_FAILURES = 2;
/** Refusals in a row (not the connection) after which the client is told a log is stuck: about 80 s of backoff. */
export const STUCK_AFTER = 3;

/**
 * Why a log is stuck: `busy` when the server refuses it because another workout is in progress (23505: one
 * in-progress workout per client, e.g. started on a second phone), else `refused`.
 */
export type StuckReason = 'busy' | 'refused';

/** The Postgres code of a refusal the server raised (log-api keeps it on the error), or null. */
function errorCode(e: unknown): string | null {
  const code = typeof e === 'object' && e !== null ? (e as { code?: unknown }).code : undefined;
  return typeof code === 'string' ? code : null;
}

/** Pure. */
export function stuckReason(e: unknown): StuckReason {
  return errorCode(e) === '23505' ? 'busy' : 'refused';
}

/**
 * `loggedByOther`: someone else logs this workout now (the coach took it over from the website). The phone must
 * take the server's copy and never push its own over it, whatever its revision.
 */
export type SaveLogResult = { applied: boolean; revision: number; status: LogStatus; loggedByOther?: boolean };
export type SyncStatus = 'synced' | 'pending' | 'offline';
/** `adopted` is the server's doc when the phone replaced its own copy with it, so the screen can show it. */
export type SyncResult = { status: SyncStatus; adopted: WorkoutLogDoc | null };

export type LogSyncDeps = {
  save: (doc: WorkoutLogDoc) => Promise<SaveLogResult>;
  fetchLog: (id: string) => Promise<WorkoutLogDoc | null>;
  store: LogStore;
  /**
   * Is the person these logs belong to the one signed in on this phone right now? Asked before every save and
   * every read (never remembered): the server saves a log under whoever sends it, so while the answer is no,
   * nothing is sent, read, dropped or counted as a failure, and the logs wait on the phone. Left out: always yes.
   */
  writerSignedIn?: () => boolean;
  now?: () => number;
  /** Runs fn after ms and returns a cancel function. Defaults to setTimeout. */
  schedule?: (fn: () => void, ms: number) => () => void;
  /**
   * Called on every adopt, including ones during a background retry or a debounced push, with the server's doc
   * that now replaces the phone's copy. The screen must show it: edits are built from the store, so they stay
   * correct either way, but the screen would otherwise show an older doc.
   */
  onAdopt?: (doc: WorkoutLogDoc) => void;
  /** Called whenever status() changes (for the "Not synced yet" pill). Never after stop(). */
  onStatus?: (status: SyncStatus) => void;
  /** A save failed for a reason other than the connection (reported to error tracking by the app). */
  onError?: (e: unknown) => void;
  /**
   * The server's copy replaced the phone's (or a pending log was settled by it) and the phone had ticked sets
   * the server's copy lacks. `local` is the phone's copy, already kept with store.keepRejected.
   */
  onRejected?: (local: WorkoutLogDoc, lostSetIds: string[]) => void;
  /** The client is no longer a client of this log's coach: the log has left the phone (a copy is kept). */
  onGone?: (local: WorkoutLogDoc) => void;
  /** The log names an exercise that is no longer available: the log has left the phone (a copy is kept). */
  onUnavailable?: (local: WorkoutLogDoc) => void;
  /**
   * The sync finished a forgotten workout itself (a retry 3 h after the last activity, with the app open), so
   * the screen can do what it does for a finish: cancel the reminder, show the note, remember it for Done ✓.
   * The doc may have uploaded and left the store by the time the screen reads it again.
   */
  onAutoFinish?: (doc: WorkoutLogDoc) => void;
  /**
   * The server said someone else (the coach) logs the active workout: its copy, now adopted, is `doc`. The screen
   * stops editing and cancels the "Still training?" reminder.
   */
  onHeldByOther?: (doc: WorkoutLogDoc) => void;
  /**
   * A log has been refused STUCK_AFTER times in a row for a reason other than the connection. It stays on the
   * phone and is still retried; the screen tells the client once (per log, per sync instance).
   */
  onStuck?: (doc: WorkoutLogDoc, reason: StuckReason) => void;
  /**
   * A log the client was told about (onStuck) has saved after all, was settled by the server's copy or has left the
   * phone: what the screen said about it no longer holds.
   */
  onUnstuck?: (id: string) => void;
  /**
   * A log left the pending list (uploaded or settled). The status may still read "pending" while another log is
   * stuck, so the screen can't wait for "synced" to show the shorter list.
   */
  onPendingChange?: () => void;
  /**
   * Edits the phone's in-progress copy before the auto-finish check (the lock-screen card's queued ✓s, which are
   * activity too): a workout logged only from the lock screen is never finished, nor its sets dropped, by a sync.
   */
  beforeAutoFinish?: (log: WorkoutLogDoc) => WorkoutLogDoc;
};

export type LogSync = {
  push(): void;
  flushNow(): Promise<SyncResult>;
  status(): SyncStatus;
  /**
   * Sends the active log once even if it has synced, to learn whether the client is still with this coach
   * (for when the coach link changes). Refusals and the not-a-client answer are handled as usual.
   */
  recheck(): Promise<SyncResult>;
  /** Cancels the timers and makes every later push or flush a no-op. For sign-out and a change of user. */
  stop(): void;
};

/** The hint save_workout_log raises (42501) when the caller is no longer a client of the log's workspace. */
export const NOT_A_CLIENT = 'not_a_client';

/** True for save_workout_log's "no longer a client of this coach" refusal (log-api keeps the error's hint). */
export function isNotAClient(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { hint?: unknown }).hint === NOT_A_CLIENT;
}

/**
 * True for save_workout_log's "Exercise <id> is not available in this workspace." refusal (42501 without the
 * not-a-client hint): a deleted exercise, or one from another workspace. Retrying never helps.
 */
export function isExerciseUnavailable(e: unknown): boolean {
  if (typeof e !== 'object' || e === null || isNotAClient(e)) return false;
  const { code, message } = e as { code?: unknown; message?: unknown };
  return code === '42501' && typeof message === 'string' && /\bExercise \S+ is not available in this workspace\b/.test(message);
}

/** The exercise id inside the "Exercise <id> is not available in this workspace." message, or null. */
export function unavailableExerciseId(e: unknown): string | null {
  const message = typeof e === 'object' && e !== null ? (e as { message?: unknown }).message : null;
  return typeof message === 'string' ? (/\bExercise (\S+) is not available in this workspace\b/.exec(message)?.[1] ?? null) : null;
}

/**
 * The log with `deadId` removed from every exercise's "swapped from" link (that link only says what was planned, so
 * losing it loses no set), or null when no exercise has that link: then the dead exercise is one that was really
 * logged, and the log cannot be saved as it is.
 */
export function withoutDeadSwap(doc: WorkoutLogDoc, deadId: string | null): WorkoutLogDoc | null {
  if (!deadId) return null;
  let found = false;
  const blocks = doc.blocks.map((b) => ({
    ...b,
    exercises: b.exercises.map((ex) => {
      if (ex.swappedFromExerciseId !== deadId) return ex;
      found = true;
      return { ...ex, swappedFromExerciseId: null };
    }),
  }));
  return found ? { ...doc, blocks } : null;
}

/**
 * `doc` with the swap link cleared for every id in `deadIds` (same object when nothing matches). Applied to the
 * phone's LATEST copy after the server accepted the cleaned log, so edits made meanwhile are kept.
 */
export function withoutDeadSwaps(doc: WorkoutLogDoc, deadIds: string[]): WorkoutLogDoc {
  let out = doc;
  for (const id of deadIds) out = withoutDeadSwap(out, id) ?? out;
  return out;
}

/** A refusal that no retry can change: the log leaves the phone (a copy is kept) and the screen is told why. */
type Final = 'gone' | 'unavailable';

/**
 * Ids of the sets the phone has ticked that the server's copy does not have ticked (missing, or not done there).
 * Pure. Non-empty means taking the server's doc over the phone's throws those sets away.
 */
export function lostCompletedSets(local: WorkoutLogDoc, server: WorkoutLogDoc): string[] {
  const done = new Set<string>();
  for (const b of server.blocks) for (const e of b.exercises) for (const x of e.sets) if (x.completedAt !== null) done.add(x.id);
  const lost: string[] = [];
  for (const b of local.blocks) for (const e of b.exercises) for (const x of e.sets) {
    if (x.completedAt !== null && !done.has(x.id)) lost.push(x.id);
  }
  return lost;
}

export type RefusalResolution = { kind: 'push' } | { kind: 'adopt'; stored: StoredLog } | { kind: 'retry' };

/**
 * What to do after the server refused a save. Pure.
 *   * push: the server still has the log in progress at an older revision (a duplicate save whose answer was
 *     lost), so the phone's newer copy should be sent again.
 *   * adopt: anything else. The log is locked (a coach correction, a manual finish or discard elsewhere), the
 *     server already has this revision, or someone else logs it now (loggedByOther: never push over it), so the
 *     phone takes the server's doc.
 *   * retry: the server's doc could not be read; keep the phone's copy and try again later.
 */
export function resolveRefusal(local: WorkoutLogDoc, server: WorkoutLogDoc | null, loggedByOther = false): RefusalResolution {
  if (server === null) return { kind: 'retry' };
  if (!loggedByOther && server.status === 'in_progress' && local.revision > server.revision) return { kind: 'push' };
  return { kind: 'adopt', stored: { log: server, lastSyncedRevision: server.revision } };
}

const isFinished = (log: WorkoutLogDoc) => log.status !== 'in_progress';
const isSynced = (s: StoredLog) => s.log.revision <= s.lastSyncedRevision;

function isNetworkError(e: unknown): boolean {
  // One list for the whole app (network-failure.ts). Its own shorter list here missed what this React Native's fetch
  // says on iOS ("fetch failed: Could not connect to the server."), so being offline counted as the server refusing.
  // The code is looked at first (isNetworkFailure): a database timeout (57014, "canceling statement due to statement
  // timeout") reads like a dropped connection but is an answer about that one log, so the logs behind it go on.
  if (typeof e === 'object' && e !== null) return isNetworkFailure(e);
  return isNetworkWording(String(e));
}

const defaultSchedule = (fn: () => void, ms: number) => {
  const t = setTimeout(fn, ms);
  return () => clearTimeout(t);
};

/** The logs' writer is not the one signed in (LogSyncDeps.writerSignedIn): nothing was sent, and the logs wait. */
class WriterAway extends Error {
  constructor() {
    super('log sync: waiting for the writer to be signed in');
    this.name = 'WriterAway';
  }
}

export function createLogSync(deps: LogSyncDeps): LogSync {
  const { store } = deps;
  // The only two ways to the server. Checked at the call, so a sign-in that changes during a run stops the rest of it.
  const asWriter = <A, R>(call: (arg: A) => Promise<R>) => (arg: A): Promise<R> =>
    deps.writerSignedIn?.() === false ? Promise.reject(new WriterAway()) : call(arg);
  const save = asWriter(deps.save);
  const fetchLog = asWriter(deps.fetchLog);
  const now = deps.now ?? Date.now;
  const schedule = deps.schedule ?? defaultSchedule;

  let current: SyncStatus = 'synced';
  let stopped = false;
  /** Refusals in a row per log id (not the connection); cleared when that log saves. */
  const refusals = new Map<string, number>();
  const toldStuck = new Set<string>();
  /**
   * Discarded on this phone by now? `doc` is the copy that was sent; the client may have discarded the workout while
   * that send was on its way, and the note is about the workout as it is now.
   */
  async function givenUp(doc: WorkoutLogDoc): Promise<boolean> {
    if (doc.status === 'discarded') return true;
    const s = await store.load().catch(() => null);
    return s !== null && s.log.id === doc.id && s.log.status === 'discarded';
  }
  /** Counts a refusal of doc; true for the first of a streak (the only one reported to error tracking). */
  async function refused(doc: WorkoutLogDoc, e: unknown): Promise<boolean> {
    const n = (refusals.get(doc.id) ?? 0) + 1;
    refusals.set(doc.id, n);
    // A paused account refuses every log alike, and the paused screen already says why. A discarded workout is kept
    // and retried like any other, but the client gave it up: "hasn't saved yet" about it would only worry them.
    if (n >= STUCK_AFTER && !toldStuck.has(doc.id) && !isPausedRefusal(e) && !(await givenUp(doc))) {
      toldStuck.add(doc.id);
      notify('onStuck', deps.onStuck, doc, stuckReason(e));
    }
    return n === 1;
  }
  function saved(id: string) {
    refusals.delete(id);
    if (toldStuck.delete(id)) notify('onUnstuck', deps.onUnstuck, id);
  }
  /**
   * After an answer about the active log: the note goes only when nothing of that workout is left to send from this
   * phone (the server has its latest revision, or it has left the phone). The copy that was sent can be older than
   * the phone's, and an answer is not always a save. Reads the store only for a workout the client was told about.
   */
  async function savedIfNothingLeft(id: string) {
    if (!toldStuck.has(id)) return;
    const s = await store.load();
    const left = s?.log.id === id ? !isSynced(s) : (await store.loadPending()).some((p) => p.log.id === id);
    if (!left) saved(id);
  }
  function setStatus(next: SyncStatus) {
    if (next === current) return;
    current = next;
    if (stopped) return;
    try {
      deps.onStatus?.(next);
    } catch (e) {
      console.warn(`[log-sync] onStatus failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  let failures = 0;
  let networkFailures = 0;
  let recheckNext = false;
  let cancelDebounce: (() => void) | null = null;
  let cancelRetry: (() => void) | null = null;
  // Flushes run one after another, so only one save is ever in flight.
  let queue: Promise<unknown> = Promise.resolve();

  function scheduleRetry() {
    cancelRetry?.();
    cancelRetry = null;
    if (stopped) return;
    const delay = RETRY_BACKOFF_MS[Math.min(failures, RETRY_BACKOFF_MS.length - 1)];
    failures += 1;
    cancelRetry = schedule(() => {
      cancelRetry = null;
      void flushNow();
    }, delay);
  }

  /** Loads the phone's copy, finishing a forgotten workout and dropping a finished one that is already saved. */
  async function prepare(): Promise<StoredLog | null> {
    let finished: WorkoutLogDoc | null = null;
    const stored = await store.update((stored) => {
      if (stored === null) return null;
      const ticked = stored.log.status === 'in_progress' ? withTicks(stored.log) : stored.log;
      const s = ticked === stored.log ? stored : { ...stored, log: ticked };
      if (shouldAutoFinish(s.log, now())) {
        finished = autoFinish(s.log);
        return { ...s, log: finished };
      }
      if (isFinished(s.log) && isSynced(s)) return null;
      return s;
    });
    const f = finished as WorkoutLogDoc | null; // assigned inside the callback, which TS cannot see
    if (f) notify('onAutoFinish', deps.onAutoFinish, f);
    return stored;
  }

  /** Dead exercise ids whose swap link the last send() cleared (read by the caller to clean the stored copy). */
  let clearedLinks: string[] = [];

  /** save(), with the final refusals (not a client, an unavailable exercise) as values instead of errors. */
  async function send(doc: WorkoutLogDoc): Promise<SaveLogResult | Final> {
    clearedLinks = [];
    let current = doc;
    // A planned-from exercise that was deleted must not cost the client the whole workout: drop that link and send
    // again. Each refusal names one exercise and clears at least one link, so this ends after at most one round per
    // exercise; a log with many dead swaps is still saved. Only a really logged exercise that is gone is final.
    for (;;) {
      // Checked before EVERY attempt: a sign-out during a retry must not upload under the next signed-in user.
      if (stopped) throw new Error('log sync stopped');
      try {
        return await save(current);
      } catch (e) {
        if (isNotAClient(e)) return 'gone';
        if (!isExerciseUnavailable(e)) throw e;
        const dead = unavailableExerciseId(e);
        const cleaned = withoutDeadSwap(current, dead);
        if (!cleaned || !dead) return 'unavailable';
        clearedLinks.push(dead);
        current = cleaned;
      }
    }
  }

  /** A log the server refused for good was never saved there: its Done ✓ note (FinishedNote) goes with it. */
  const refusedForGood = (logId: string) => store.updateFinished((notes) => notesWithout(notes, logId));

  function notifyFinal(kind: Final, local: WorkoutLogDoc) {
    if (kind === 'gone') notify('onGone', deps.onGone, local);
    else notify('onUnavailable', deps.onUnavailable, local);
  }

  /** Lock-screen ticks first (beforeAutoFinish). A failing hook must never stop the upload: keep the log as it is. */
  function withTicks(log: WorkoutLogDoc): WorkoutLogDoc {
    if (!deps.beforeAutoFinish) return log;
    try {
      return deps.beforeAutoFinish(log);
    } catch (e) {
      console.warn(`[log-sync] beforeAutoFinish failed: ${e instanceof Error ? e.message : String(e)}`);
      return log;
    }
  }

  function notify<A extends unknown[]>(what: string, fn: ((...args: A) => void) | undefined, ...args: A) {
    if (stopped || !fn) return;
    try {
      fn(...args);
    } catch (e) {
      // A screen error must never stop the upload.
      console.warn(`[log-sync] ${what} failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function reject(local: WorkoutLogDoc, lost: string[]) {
    await store.keepRejected(local);
    notify('onRejected', deps.onRejected, local, lost);
  }

  /**
   * Sends the finished logs waiting in the pending list, oldest first. 'retry' when one could not be settled
   * now (its server copy can't be read), so the active log waits too and the whole flush backs off. A log the
   * server refuses with an error (not the connection) is reported, kept, added to `skip` and passed over, so it
   * never blocks the logs behind it: 'stuck' then means "carry on, but retry later". A connection error still
   * throws: nothing else would get through either.
   */
  async function flushPending(skip: Set<string>): Promise<'done' | 'stuck'> {
    let stuck = false;
    for (const p of await store.loadPending()) {
      if (stopped) return 'done';
      if (skip.has(p.log.id)) {
        stuck = true;
        continue;
      }
      try {
        if (await settlePending(p.log)) continue;
        // Refused and its server copy can't settle it (none, or not one to adopt): kept, tried again later.
        await refused(p.log, null);
      } catch (e) {
        if (stopped || isNetworkError(e) || e instanceof WriterAway) throw e;
        networkFailures = 0; // the server answered
        if (await refused(p.log, e)) report(e); // once per streak, not on every retry
      }
      skip.add(p.log.id);
      stuck = true;
    }
    return stuck ? 'stuck' : 'done';
  }

  /** Sends one pending log. True when it is settled (and has left the pending list); false when it must wait. */
  async function settlePending(log: WorkoutLogDoc): Promise<boolean> {
    const result = await send(log);
    networkFailures = 0;
    if (result === 'gone' || result === 'unavailable') {
      saved(log.id);
      await store.keepRejected(log);
      await refusedForGood(log.id);
      await store.removePending(log.id);
      notify('onPendingChange', deps.onPendingChange);
      notifyFinal(result, log);
      return true;
    }
    if (result.applied) {
      saved(log.id);
      await store.removePending(log.id);
      notify('onPendingChange', deps.onPendingChange);
      return true;
    }
    const server = await fetchLog(log.id);
    const d = resolveRefusal(log, server, result.loggedByOther === true);
    if (d.kind !== 'adopt') return false;
    // The server's copy settles it. Nothing to show: this log is not open on the phone any more.
    saved(log.id);
    const lost = lostCompletedSets(log, d.stored.log);
    if (lost.length > 0) await reject(log, lost);
    // The server's copy is what counts now: one that is not finished (discarded elsewhere) is not "done" on Today.
    if (d.stored.log.status !== 'completed') await store.updateFinished((notes) => notesAfterReplace(notes, d.stored.log));
    await store.removePending(log.id);
    notify('onPendingChange', deps.onPendingChange);
    return true;
  }

  function report(e: unknown) {
    try {
      deps.onError?.(e);
    } catch {
      // reporting never affects the upload
    }
  }

  async function run(): Promise<SyncResult> {
    if (stopped) return { status: current, adopted: null };
    cancelRetry?.();
    cancelRetry = null;
    let adopted: WorkoutLogDoc | null = null;
    const finish = (status: SyncStatus): SyncResult => {
      // A push that arrived during this run is still waiting for its debounce: not synced yet.
      setStatus(status === 'synced' && cancelDebounce !== null ? 'pending' : status);
      return { status: current, adopted };
    };

    // Pending logs refused in this run: tried once per run, then passed over until the next retry.
    const skip = new Set<string>();
    let lastSent: WorkoutLogDoc | null = null;
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        if (stopped) return { status: current, adopted };
        lastSent = null;
        const pending = await flushPending(skip);
        // Signed out while the pending list was uploading: the shared client may already belong to the next user.
        if (stopped) return { status: current, adopted };
        const stored = await prepare();
        const recheck = recheckNext && stored !== null && stored.log.status === 'in_progress';
        recheckNext = false;
        if (stored === null || (isSynced(stored) && !recheck)) {
          networkFailures = 0;
          if (pending === 'stuck') {
            // Everything else is up; a refused pending log is still on the phone and is tried again later.
            scheduleRetry();
            return finish('pending');
          }
          failures = 0;
          return finish('synced');
        }

        const sent = stored.log;
        lastSent = sent;
        const result = await send(sent);
        const cleared = clearedLinks;
        networkFailures = 0; // the server answered, so the phone is online
        // Answered: an error after this point (reading its copy, the store) is not this log being refused.
        lastSent = null;
        refusals.delete(sent.id);

        if (result === 'gone' || result === 'unavailable') {
          saved(sent.id);
          // Removed by the coach, or an exercise is gone: final. The phone's latest copy is kept, then the log
          // leaves the phone.
          let local: WorkoutLogDoc = sent;
          await store.update((s) => {
            if (s === null || s.log.id !== sent.id) return s;
            local = s.log;
            return null;
          });
          await store.keepRejected(local);
          await refusedForGood(local.id);
          notifyFinal(result, local);
          continue;
        }

        if (result.applied) {
          failures = 0;
          await store.update((s) =>
            s && s.log.id === sent.id
              ? { ...s, lastSyncedRevision: Math.max(s.lastSyncedRevision, sent.revision), log: withoutDeadSwaps(s.log, cleared) }
              : s,
          );
          // Not the final save after a take over: sends again if the log changed during the save; clears it if
          // finished.
          if (result.loggedByOther !== true) {
            await savedIfNothingLeft(sent.id);
            continue;
          }
          // The final save after a take over: the sets ticked here are on the server now, and the coach logs it from
          // here on. Fall through to take the server's copy and show "Your coach is logging this session".
        }

        const server = await fetchLog(sent.id);
        // Decide against the phone's latest copy inside one store update, so an edit written meanwhile is
        // only replaced when the server's doc really wins.
        let decision: RefusalResolution | null = null;
        let replaced: { local: WorkoutLogDoc; lost: string[] } | null = null;
        let heldBack: WorkoutLogDoc | null = null;
        await store.update((s) => {
          if (s === null || s.log.id !== sent.id) return s; // the log is gone from the phone
          decision = resolveRefusal(s.log, server, result.loggedByOther === true);
          if (decision.kind === 'push' && server) {
            // Pushed again over the server's copy: an AMRAP ended, saved or corrected there stays (review 28 Dec),
            // unless the server holds what this phone sent (a lost answer sent again, a recheck): fix round 1.
            const kept = keepServerAmraps(s.log, server, sent);
            if (kept.held.length === 0) return s;
            heldBack = s.log;
            return { ...s, log: kept.log };
          }
          if (decision.kind !== 'adopt') return s;
          const lost = lostCompletedSets(s.log, decision.stored.log);
          if (lost.length > 0) replaced = { local: s.log, lost };
          return decision.stored;
        });
        // Both are assigned inside the callback, which TS cannot see.
        const d = decision as RefusalResolution | null;
        const r = replaced as { local: WorkoutLogDoc; lost: string[] } | null;
        if (d?.kind === 'retry') {
          scheduleRetry();
          return finish('pending');
        }
        // The phone's own AMRAP was held back: its copy is kept, and the client hears "not all saved", as for any
        // refused change.
        const h = heldBack as WorkoutLogDoc | null;
        if (d?.kind === 'push' && h) await reject(h, []);
        if (d?.kind === 'adopt') {
          adopted = d.stored.log;
          failures = 0;
          // A copy that is not finished (discarded or reopened elsewhere) ends this log's Done ✓ note.
          const copy = adopted;
          if (copy.status !== 'completed') await store.updateFinished((notes) => notesAfterReplace(notes, copy));
          if (r) await reject(r.local, r.lost);
          notify('onAdopt', deps.onAdopt, adopted);
          if (result.loggedByOther === true) notify('onHeldByOther', deps.onHeldByOther, adopted);
        }
        // 'push', after adopting, or gone: go round again.
        await savedIfNothingLeft(sent.id);
      }
      scheduleRetry();
      return finish('pending');
    } catch (e) {
      if (e instanceof WriterAway) {
        // Not a failure and not the connection: nothing left the phone. Looked at again later, and at the next sign-in.
        scheduleRetry();
        return finish('pending');
      }
      console.warn(`[log-sync] save failed: ${e instanceof Error ? e.message : String(e)}`);
      if (isNetworkError(e)) networkFailures += 1;
      else {
        if (!lastSent || stopped) report(e);
        else if (await refused(lastSent, e)) report(e); // once per streak, not on every retry
      }
      scheduleRetry();
      return finish(networkFailures >= OFFLINE_AFTER_FAILURES ? 'offline' : 'pending');
    }
  }

  function flushNow(): Promise<SyncResult> {
    if (stopped) return Promise.resolve({ status: current, adopted: null });
    cancelDebounce?.();
    cancelDebounce = null;
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  }

  return {
    push() {
      if (stopped) return;
      if (current === 'synced') setStatus('pending');
      cancelDebounce?.();
      cancelDebounce = schedule(() => {
        cancelDebounce = null;
        void flushNow();
      }, SYNC_DEBOUNCE_MS);
    },
    flushNow,
    recheck() {
      recheckNext = true;
      return flushNow();
    },
    status: () => current,
    stop() {
      stopped = true;
      cancelDebounce?.();
      cancelDebounce = null;
      cancelRetry?.();
      cancelRetry = null;
    },
  };
}
