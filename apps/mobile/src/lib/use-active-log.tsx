// The client's one active workout, for every screen: Today's Start/Resume/Done ✓, the logging screen, and the note about a workout finished automatically.
//
// The log store (log-store.ts) is the truth; React state here is only a mirror of it:
//   * every change goes through applyEdit(store, op), built from the stored doc, then sync.push()
//   * a new log is written with store.save({ log, lastSyncedRevision: 0 }), then pushed
//   * when the sync adopts the server's doc, or finishes uploading, the store is read again, and a log that
//     stopped being in progress meanwhile gets the same housekeeping as a finish here (logChange)
//   * on open and on return to the app: finish a forgotten workout (shared rules), then flushNow()
//   * whenever the coach link changes, sync.recheck(): a client the coach removed gets a final refusal, and
//     the log leaves the phone with a one-time note, instead of being retried (and resumed) forever
//   * Start never waits on the network for a finished workout: one still uploading moves to the store's
//     pending list (store.park()) and the sync sends it first
//   * a new signed-in user gets a new store and sync; the old sync is stopped and its notifications cancelled
//   * single active logger: when the server says the coach logs the active workout (a save answered
//     loggedByOther), the sync has adopted the coach's copy; heldByOther is then true, every edit here is refused
//     and the reminder is cancelled until refreshFromServer finds the phone holds it again (hand back, reclaim) or
//     the coach finished it
//   * while the coach holds it, pullCoachCopy() takes each newer coach save (fetched, never sent back) so the phone
//     can show the coach's sets live, read only
import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import {
  completeSetWith,
  completedSetCount,
  discardLog,
  finishLog,
  reopenLog,
  toggleSet,
  type ExerciseUsable,
  type SetValues,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import {
  createAmrapAlarm,
  reminderDelaySeconds,
  foregroundCheck,
  goneNote,
  stuckNote,
  bannerAfterReopen,
  bannerAfterSettled,
  type StuckNoteShown,
  setAsideClosedNote,
  setAsideTooLateNote,
  type SetAsideOffer,
  unavailableNote,
  keepEnded,
  keepDiscarded,
  notesAfterReplace,
  sameNotes,
  logChange,
  rejectedNote,
  reopenFrom,
  reminderAfterUndo,
  staleCheck,
  startOrResume,
  within,
  type FinishedNote,
  type LogSource,
} from './active-log-logic';
import { addedStart, withAddedLink, type AddedStartFrom } from './added-workouts-logic';
import { readStartedAdded, rememberAddedStart } from './added-workouts-api';
import { anyTimeStart } from './any-time-logic';
import { blankStart, coachPlanStart, pastStart } from './workout-swap-logic';
import { fetchInProgressLog, fetchInProgressLogHeld, fetchLog, saveLog } from './log-api';
import { refreshSavedWeekAfterSave, savedWeekReopened } from './week-warm-run';
import { cancelAmrapEnd, cancelReminder, hasPermission, initNotifications, onReminderTapped, scheduleAmrapEnd, scheduleReminder } from './log-notifications';
import { amrapScores } from './amrap-scores-run';
import { registerDevice } from './push';
import { reportError } from './error-reporting';
import { adoptAfterReclaim, adoptCoachCopy } from './coach-watch';
import { applyEdit, applyLiveEdit, createLogStore, type LogStore, type StoredLog } from './log-store';
import { createNotesDesk, notesReads, type FinishedRead, type NotesReads } from './finished-read';
import { carryOn, closeOnReopen, discardOffer, endOfferOnStart, openOffer, rememberSetAside } from './set-aside';
import { createLogSync, type LogSync, type SyncStatus } from './log-sync';
import { askAwardAfterSave } from './awards';
import { isSignedInAs } from './me';
import { applyLockTicks, parseLockTicks } from './lock-card-model';
import { lockCardNative } from './lock-card-native';
import { useSession } from './session';
import { getFindTodayGate, getTaskTracker } from './analytics/client';
import { WorkoutTaskWatch, endedBehindScreen, gateWorkoutState } from './analytics/workout-task';
import { countDoneSets } from './analytics/route-tasks';

/** "Add missed sets" needs the server's copy once the finished log has uploaded. */
export const REOPEN_OFFLINE = 'Couldn’t open this workout again. Check your connection and try again.';
/** The server, or the 24 h limit on "Add missed sets", said no. */
export const REOPEN_REFUSED = 'This workout can’t be changed any more.';
/** Another finished workout still waiting to upload holds the phone's one slot. */
export const REOPEN_WAITING = 'Your last workout hasn’t uploaded yet. Connect to the internet, then try again.';
export const finishOtherFirst = (name: string) => `Finish or discard ${name} first.`;

/**
 * takeOver found nothing in progress to resume. `finishedId`: the forgotten workout it just finished for the client
 * (the shared auto-finish rules), when that is why; null when it was finished or discarded elsewhere.
 */
/** `log_workout`, tied to the workout log it started (every end of that workout closes it). */
const workoutTask = new WorkoutTaskWatch(getTaskTracker());

/** A start's analytics: the task joins the log the start produced, or is given up when the start fails. */
function trackStart(p: Promise<WorkoutLogDoc>): Promise<WorkoutLogDoc> {
  return p.then(
    (l) => {
      workoutTask.attached(l.id);
      return l;
    },
    (e: unknown) => {
      workoutTask.failed();
      throw e;
    },
  );
}

export class NothingToResume extends Error {
  constructor(readonly finishedId: string | null) {
    super('Nothing in progress to resume');
    this.name = 'NothingToResume';
  }
}

/** Wait for the server this long at most before starting without its answer. */
const REMOTE_CHECK_MS = 4000;
// The AMRAP end notification: one per app (a fixed id), following the stored log (createAmrapAlarm).
const amrapAlarm = createAmrapAlarm(scheduleAmrapEnd, cancelAmrapEnd);
const UPLOAD_BEFORE_START_MS = 8000;

export type ActiveLog = {
  /** The stored log: in progress, or finished and still uploading. Null when there is none. */
  log: WorkoutLogDoc | null;
  /** Earlier finished workouts still waiting to upload (moved aside when a new one started), oldest first. */
  pending: WorkoutLogDoc[];
  /** False until the phone's copy has been read. */
  ready: boolean;
  syncStatus: SyncStatus;
  /**
   * One-time note: a forgotten workout was finished automatically, the coach removed the client so a workout
   * wasn't saved, or the server's copy replaced sets ticked on the phone.
   */
  banner: string | null;
  dismissBanner: () => void;
  /**
   * Audit R1: a forgotten workout set aside with numbers typed, which Today offers to reopen (Reopen / Discard it)
   * until it is reopened, discarded, the same workout is started again, or 24 h have passed. Kept across restarts.
   */
  setAside: SetAsideOffer | null;
  discardSetAside: () => Promise<void>;
  /** The workouts finished on this phone (the stored Done ✓ notes), planned ones and those done instead of one. */
  finished: readonly FinishedNote[];
  /**
   * Every read of a server list of logs goes through one of these (finished-read.ts notesReads: today, week,
   * previewLogs, swapLogs): it runs the read, gives its value back unchanged (or throws its failure), and lets an
   * answer from the server end the notes of logs that are no longer finished there.
   */
  finishedRead: NotesReads;
  /**
   * The last log finished (or finished automatically) on this phone, kept in memory for its summary, so the
   * summary shows right after Finish with no signal. Replaced by a newer completed copy from the server, and
   * forgotten if the server's copy is no longer completed.
   */
  finishedLog: WorkoutLogDoc | null;
  /**
   * `pending` for the lists of workouts: with the one just discarded on this phone, also once its upload cleared it, so
   * a list read before the discard never offers Resume for it.
   */
  listPending: WorkoutLogDoc[];
  /**
   * Resumes the workout in progress (whichever it is), or starts this one. Never creates a second. The plan may still
   * be on its way (a promise): the checks for a workout in progress run meanwhile, and a plan that can't be read
   * rejects the start before anything is saved for it.
   */
  start: (workout: WorkoutDoc | Promise<WorkoutDoc>) => Promise<WorkoutLogDoc>;
  /**
   * Same, for an unplanned workout with this name. With `replacesWorkoutId`, it is built instead of that planned
   * workout of today (Swap today's workout: "Build my own"); without (or null), it replaces nothing.
   */
  startEmpty: (name: string, replacesWorkoutId?: string | null) => Promise<WorkoutLogDoc>;
  /**
   * Same, for a past workout done again: instead of today's planned workout `replacesWorkoutId` (Swap today's
   * workout), or with null as an ordinary unplanned log (Log a workout: nothing replaced or marked Swapped).
   */
  startPast: (source: WorkoutLogDoc, replacesWorkoutId: string | null, usable: ExerciseUsable) => Promise<WorkoutLogDoc>;
  /**
   * Same, for a coach's planned workout as written (From your coach), done today: its own day keeps it as it was. The
   * plan may still be on its way (a promise), as for `start`.
   */
  startCoachPlan: (plan: WorkoutDoc | Promise<WorkoutDoc>, replacesWorkoutId: string | null) => Promise<WorkoutLogDoc>;
  /**
   * Same, for a shared "Any time" workout `itemId`, done from the list. `plan` is today's planned copy's exercises when
   * `copyId` names one still to do (the day is ticked), else the shared workout's own. The log keeps the link to the item;
   * the item is never stored as its planned workout.
   */
  startAnyTime: (plan: WorkoutDoc | Promise<WorkoutDoc>, itemId: string, copyId: string | null) => Promise<WorkoutLogDoc>;
  /**
   * Same, for the workout `addedId` the client added to a rest day (client_added_workouts): an ordinary log of theirs that
   * names it, so the save links the two. What it starts from may still be on its way (a promise), as for `start`.
   */
  startAdded: (addedId: string, from: AddedStartFrom | Promise<AddedStartFrom>) => Promise<WorkoutLogDoc>;
  /** The workout in progress, read from the phone, or null. */
  resume: () => Promise<WorkoutLogDoc | null>;
  /**
   * Resume for a log in progress that isn't this phone's own (started on another phone, before a reinstall or a
   * sign-out): the same take-over as Start on a planned workout (the server's in-progress log is adopted, or the coach's
   * opened read only). Never starts a new one: rejects when nothing is in progress any more (finished elsewhere, or no
   * signal; NothingToResume when the server answered and nothing is going). Answers with whichever log is in progress,
   * which the caller opens.
   */
  takeOver: () => Promise<WorkoutLogDoc>;
  /** One edit with an op from @caltracker/shared. Refused once the stored log is no longer in progress. */
  op: (fn: (log: WorkoutLogDoc) => WorkoutLogDoc) => Promise<void>;
  /**
   * One AMRAP change (start, round, pause, resume, reps, end; @caltracker/shared's AMRAP ops), saved like `op`. An
   * `activity` change (anything the client did) moves the "Still training?" reminder to after the AMRAP's end; the
   * once-a-second clock check is not activity. The end notification follows the log by itself.
   */
  amrap: (fn: (log: WorkoutLogDoc) => WorkoutLogDoc, activity?: boolean) => Promise<WorkoutLogDoc | null>;
  /**
   * Ticks or unticks a set, decided from the stored doc. Returns the new state (true = ticked) or null when the
   * set is gone. A tick also re-schedules the "Still training?" reminder.
   */
  tick: (setId: string) => Promise<boolean | null>;
  /**
   * Done: completes the set with these numbers (only actuals still empty are filled), decided from the stored doc.
   * Returns the stored log when this call completed the set, else null. Re-schedules the reminder like tick.
   */
  done: (setId: string, values: SetValues) => Promise<WorkoutLogDoc | null>;
  /**
   * An edit that ticks sets (Mark all, or a tick that picks a pick-one option first). True when it ticked at
   * least one more set; re-schedules the reminder like tick.
   */
  markDone: (fn: (log: WorkoutLogDoc) => WorkoutLogDoc) => Promise<boolean>;
  /**
   * Undo of Mark all (an edit that unticks sets): the "Still training?" reminder Mark all moved goes back to 20 min after
   * the newest tick left, or is cancelled when none is left.
   */
  undoTicks: (fn: (log: WorkoutLogDoc) => WorkoutLogDoc) => Promise<void>;
  /** True when finished (the shared rules refuse a log with no ticked set). */
  finish: () => Promise<boolean>;
  discard: () => Promise<void>;
  /**
   * "Add missed sets": puts this finished log back in progress (shared reopenLog: auto-finished, within 24 h) and
   * returns it. Throws an Error whose message is for the client (REOPEN_OFFLINE, REOPEN_REFUSED, ...).
   */
  reopen: (logId: string) => Promise<WorkoutLogDoc>;
  /** The server says the coach logs the active workout: it is read only here (see coach-logging.ts). */
  heldByOther: boolean;
  /**
   * Sends the active log once and takes the server's copy where it wins: after the coach took it over, handed it
   * back or finished it, or after the client reclaimed it.
   */
  refreshFromServer: () => Promise<void>;
  /**
   * While the coach holds the active workout: fetches the server's copy and takes it when newer (marked synced, so
   * it is never sent back). Sends nothing. Calls that arrive while one runs are folded into one more fetch.
   * False when the server couldn't be reached (offline): the caller retries.
   */
  pullCoachCopy: () => Promise<boolean>;
  /**
   * After "Continue on my phone" on a workout this phone had no copy of (watched from the server's copy): takes the
   * server's log as the phone's open workout, so the client carries on logging here. True when it is open here now.
   */
  adoptReclaimed: (logId: string) => Promise<boolean>;
};

type Instance = { store: LogStore; sync: LogSync; reload: () => Promise<void> };

const ActiveLogContext = createContext<ActiveLog | null>(null);

const nowIso = () => new Date().toISOString();
/** One empty list for "no notes", so the screens that read it are not drawn again for nothing. */
const NO_NOTES: readonly FinishedNote[] = [];
const unsynced = (s: StoredLog | null): boolean =>
  s !== null && s.log.status !== 'in_progress' && s.log.revision > s.lastSyncedRevision;

export function ActiveLogProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const userId = session.session?.user.id ?? null;
  const workspaceId = session.workspace?.workspaceId ?? null;
  // The coach's business name for the "no longer with" note, remembered past the moment the link is gone.
  const coachName = useRef<string | null>(null);
  coachName.current = session.removedFromWorkspace ?? session.workspace?.workspaceName ?? coachName.current;
  const current = useRef<Instance | null>(null);
  // Who is signed in, known as soon as this renders: a screen's effect runs before the effect below makes the store.
  const who = useRef(userId);
  who.current = userId;
  const [desk] = useState(() => createNotesDesk((e) => reportError('sync', e)));
  const userRef = useRef(userId);
  userRef.current = userId;
  const starting = useRef<Promise<WorkoutLogDoc> | null>(null);
  // What the screens were last shown, so a change made by the sync can be told apart (logChange).
  const shown = useRef<WorkoutLogDoc | null>(null);
  // The id of the active log the coach holds, per the server's last answer (single active logger).
  const heldRef = useRef<string | null>(null);
  const [heldId, setHeldId] = useState<string | null>(null);
  /** The log with the lock screen's queued ✓s in (lock-card-bridge.tsx clears them once applied); held logs untouched. */
  const withLockTicks = useCallback((l: WorkoutLogDoc, applied?: string[]): WorkoutLogDoc => {
    if (l.id === heldRef.current || l.status !== 'in_progress') return l;
    const ticks = parseLockTicks(lockCardNative.pendingTicks());
    if (ticks.length === 0) return l;
    const r = applyLockTicks(l, ticks);
    applied?.push(...r.handled);
    return r.log;
  }, []);
  const [log, setLogState] = useState<WorkoutLogDoc | null>(null);
  const [pending, setPending] = useState<WorkoutLogDoc[]>([]);
  const [ready, setReady] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('synced');
  const [banner, setBanner] = useState<string | null>(null);
  // The "hasn't saved yet" note on screen and its workout: it goes as soon as that workout saved or was discarded.
  const stuckShown = useRef<StuckNoteShown | null>(null);
  const unstick = useCallback((logId: string) => {
    const shown = stuckShown.current;
    if (shown?.logId !== logId) return;
    stuckShown.current = null;
    setBanner((b) => bannerAfterSettled(b, shown, logId));
  }, []);
  // Audit R1: the workout set aside with numbers typed that Today offers to reopen (kept in the store too).
  const [setAside, setSetAside] = useState<SetAsideOffer | null>(null);
  // The workouts finished here: a mirror of the store's Done ✓ notes (.finished, written with the finished log
  // itself), so it is the same after a restart. A note outlives the lists that have its log (finished-read.ts).
  const [finished, setFinishedState] = useState<readonly FinishedNote[]>(NO_NOTES);
  const finishedRef = useRef<readonly FinishedNote[]>(NO_NOTES);
  const setFinished = useCallback((next: readonly FinishedNote[]) => {
    const kept = sameNotes(finishedRef.current, next) ? finishedRef.current : next.length === 0 ? NO_NOTES : next;
    finishedRef.current = kept;
    setFinishedState(kept);
  }, []);
  const [finishedLog, setFinishedLog] = useState<WorkoutLogDoc | null>(null);
  const [discardedLog, setDiscardedLog] = useState<WorkoutLogDoc | null>(null);
  // The last log that stopped being in progress here (ended), so takeOver can say it just finished the one asked for.
  const endedRef = useRef<string | null>(null);
  const setLog = useCallback((next: WorkoutLogDoc | null) => {
    shown.current = next;
    setLogState(next);
  }, []);

  const clearNotifications = useCallback(() => {
    cancelReminder();
    amrapAlarm.cancel();
  }, []);

  /**
   * Audit R1: a workout set aside with numbers typed. Remembered in the store, so Today offers Reopen after a restart
   * and whatever note shows; found only after its 24 h, it gets an honest one-time note instead.
   */
  const remember = useCallback(async (store: LogStore, l: WorkoutLogDoc) => {
    const r = await carryOn(() => rememberSetAside(store, l, Date.now()), null, (e) => reportError('sync', e));
    if (!r || current.current?.store !== store) return;
    if ('offer' in r) setSetAside(r.offer);
    else setBanner(setAsideTooLateNote(r.tooLate));
  }, []);

  /** A log just stopped being in progress: forget its timers and remember a finished planned one for Today. */
  const ended = useCallback(
    (l: WorkoutLogDoc) => {
      // Saved before the sync uploads the log away (checkStale awaits it first; the next open catches the rest).
      if (current.current) void remember(current.current.store, l);
      // Any end the client didn't choose (forgotten and auto-finished, finished elsewhere) gives up `log_workout`; a
      // finish the client is making right now is exempt (WorkoutTaskWatch.finishing).
      workoutTask.ended(l.id, 'other');
      clearNotifications();
      endedRef.current = l.id;
      // Its note was written with the finished log itself (log-store); shown from now on.
      const me = current.current;
      if (me && l.status === 'completed') {
        void carryOn(() => me.store.loadFinished(), null, (e) => reportError('sync', e)).then((notes) => notes && current.current === me && setFinished(notes));
      }
      if (l.status === 'completed') setFinishedLog(l);
      setDiscardedLog((d) => keepDiscarded(d, l));
    },
    [clearNotifications, remember, setFinished],
  );

  useEffect(() => {
    initNotifications();
    return onReminderTapped((id) => router.push({ pathname: '/log/[id]', params: { id } }));
  }, []);

  /**
   * Finishes a forgotten workout in the store (shared rules), showing the note. Returns the stored log. Sets ticked on
   * the lock screen since (lock-card-bridge.tsx) go in first: they are activity too, so a workout logged only from the
   * lock screen is never finished (or its sets lost) on open.
   */
  const checkStale = useCallback(
    async (store: LogStore): Promise<StoredLog | null> => {
      const note: { banner: string | null; changed: boolean } = { banner: null, changed: false };
      const applied: string[] = [];
      const s = await applyEdit(store, (stored) => {
        applied.length = 0;
        // An AMRAP whose time ran out while the app was closed or locked ends at its real end (no clock fix from the gap).
        const checked = staleCheck(withLockTicks(stored, applied), Date.now());
        if (!checked.finished) return checked.log;
        note.banner = checked.banner;
        note.changed = true;
        return checked.log;
      });
      // Saved with the log now: off the queue at once, so a set un-ticked in the app later is never ticked again.
      if (s) lockCardNative.clearTicks(applied);
      if (note.banner) setBanner(note.banner);
      if (note.changed && s) {
        await remember(store, s.log); // before anything can upload it and clear it from the store
        ended(s.log);
      }
      return s;
    },
    [ended, remember],
  );

  useEffect(() => {
    setLog(null);
    setPending([]);
    setReady(false);
    setSyncStatus('synced');
    setBanner(null);
    stuckShown.current = null;
    setSetAside(null);
    setFinished(NO_NOTES);
    setFinishedLog(null);
    setDiscardedLog(null);
    heldRef.current = null;
    setHeldId(null);
    if (!userId) return;

    const store = createLogStore(AsyncStorage, userId);
    const mine = () => current.current === me;
    // A newer copy of a log (adopted from the server, or reopened) may undo a finish remembered for Done ✓ and
    // the summary: e.g. the finish upload was refused because another phone had discarded it.
    const replaced = (doc: WorkoutLogDoc | null) => {
      // Only when it is this log's note that ends: the stored notes are not read on every change of the log.
      if (doc && doc.status !== 'completed' && finishedRef.current.some((n) => n.logId === doc.id)) {
        void carryOn(() => store.updateFinished((notes) => notesAfterReplace(notes, doc)), null, (e) => reportError('sync', e)).then(
          (notes) => notes && mine() && setFinished(notes),
        );
      }
      setFinishedLog((e) => keepEnded(e, doc));
      setDiscardedLog((d) => keepDiscarded(d, doc));
    };
    /** Housekeeping when the log changed behind the screen's back (see logChange). */
    const changedTo = (next: WorkoutLogDoc | null) => {
      // Dropped or replaced by the sync (gone, refused, unavailable): that workout's task is given up.
      const gone = endedBehindScreen(shown.current, next);
      if (gone) workoutTask.ended(gone, 'other');
      const change = logChange(shown.current, next);
      if (change.banner) setBanner(change.banner);
      if (change.ended) ended(change.ended);
      else if (change.clearTimers) clearNotifications();
    };
    const reload = async () => {
      // The notes in the same read: when an upload has just cleared a finished log, its note is what keeps Today's
      // Done ✓, and both changes reach the screen together.
      const [s, waiting, notes] = await Promise.all([store.load(), store.loadPending(), store.loadFinished()]);
      if (!mine()) return;
      setFinished(notes);
      const next = s?.log ?? null;
      // The sync may have adopted a finished server copy, or dropped the log (removed client).
      changedTo(next);
      setLog(next);
      setPending(waiting.map((p) => p.log));
      replaced(next);
    };
    const sync = createLogSync({
      // A finish, reopen or discard that reaches the server also refreshes the Workouts tab's saved week (week-warm.ts).
      // A finished workout that reaches the server also sends its award ask, if one is still waiting (awards.ts).
      save: (doc) => saveLog(doc).then((result) => askAwardAfterSave(userId, doc.id, refreshSavedWeekAfterSave(doc.id, result))),
      fetchLog,
      store,
      // A lost sign-in, or someone else signing in on this phone, is seen here before this effect is torn down.
      writerSignedIn: () => isSignedInAs(userId),
      // Read the store again rather than using the doc passed in: an edit may already be queued behind it.
      onAdopt: (doc) => {
        if (mine()) replaced(doc);
        void reload();
      },
      onStatus: (s) => {
        if (!mine()) return;
        setSyncStatus(s);
        if (s === 'synced') void reload();
      },
      onRejected: (local) => {
        if (mine()) setBanner(rejectedNote(local.name));
      },
      onGone: () => {
        if (!mine()) return;
        setBanner(goneNote(coachName.current));
        void reload();
      },
      onUnavailable: (local) => {
        if (!mine()) return;
        setBanner(unavailableNote(local.name));
        void reload();
      },
      // Audit R2: a log the server keeps refusing stays on the phone and is still retried; say so once.
      onPendingChange: () => {
        if (mine()) void reload();
      },
      onStuck: (doc, reason) => {
        if (!mine()) return;
        const text = stuckNote(doc.name, reason);
        stuckShown.current = { logId: doc.id, text };
        setBanner(text);
      },
      onUnstuck: (id) => {
        if (mine()) unstick(id);
      },
      onAutoFinish: (doc) => {
        if (!mine()) return;
        changedTo(doc);
        setLog(doc);
      },
      // Lock-screen ✓s go in before any auto-finish the sync itself does (a background launch flushes at once).
      // (cleared from the queue by the card's bridge, which applies them again harmlessly first).
      beforeAutoFinish: (l) => withLockTicks(l),
      onError: (e) => reportError('sync', e),
      onHeldByOther: (doc) => {
        if (!mine()) return;
        heldRef.current = doc.id;
        setHeldId(doc.id);
        // The coach took it over: the client is no longer logging it.
        workoutTask.ended(doc.id, 'other');
        // The coach logs it now: no "Still training?" reminder or rest alarm for the client.
        clearNotifications();
      },
    });
    const me: Instance = { store, sync, reload };
    current.current = me;
    // Before the sync starts below: the reads the screens made while there was no store get their snapshot now.
    desk.open(userId, store);

    const wake = async () => {
      // Launched in the background (iOS runs the lock-screen ✓ in the app's process, starting it if needed): no
      // auto-finish yet, or a workout logged only from the lock screen could be finished before the ✓ being handled
      // right now is saved. The check runs when the client opens the app ('active' below), ticks included.
      const s = AppState.currentState === 'background' ? await store.load() : await checkStale(store);
      if (!mine()) return;
      // The offer survives restarts; one past its 24 h is forgotten.
      const offer = await carryOn(() => openOffer(store, s?.log ?? null, Date.now()), null, (e) => reportError('sync', e));
      if (!mine()) return;
      setSetAside(offer);
      setLog(s?.log ?? null);
      replaced(s?.log ?? null);
      // The Done ✓ notes as stored, put right against the logs on the phone (tidyNotes), before the upload below
      // can clear a finished one.
      const notes = await carryOn(() => store.tidyFinished(Date.now()), null, (e) => reportError('sync', e));
      if (!mine()) return;
      if (notes) setFinished(notes);
      setPending((await store.loadPending()).map((p) => p.log));
      setReady(true);
      await sync.flushNow();
      await reload(); // a finished log that has uploaded is gone from the store now
    };
    void wake();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // Back in the foreground: the AMRAP end is set again from the stored clock (wake reads it).
      amrapAlarm.forget();
      void wake();
    });

    return () => {
      sub.remove();
      sync.stop();
      desk.close(store);
      // Signed out or another user: this user's reminder and AMRAP end must not fire.
      cancelReminder();
      amrapAlarm.cancel();
      if (current.current === me) current.current = null;
      starting.current = null;
    };
  }, [userId, checkStale, setLog, setFinished, ended, clearNotifications, desk]);

  // The coach link changed (removed, or another coach): send the log once to learn whether it can still be saved.
  const sessionLoading = session.loading;
  useEffect(() => {
    if (sessionLoading || !userId) return;
    void current.current?.sync.recheck();
  }, [sessionLoading, userId, workspaceId]);

  const begin = useCallback(
    (source: LogSource | Promise<LogSource>): Promise<WorkoutLogDoc> => {
      const me = current.current;
      // A plan still on its way is never left to fail unheard when the start stops early.
      const from = Promise.resolve(source);
      from.catch(() => undefined);
      if (!me) return Promise.reject(new Error('You are signed out. Sign in again.'));
      // Start tapped twice: the second tap gets the first tap's answer.
      if (starting.current) return starting.current;

      const run = async (): Promise<WorkoutLogDoc> => {
        let stored = await checkStale(me.store);
        // Build 18: with nothing in progress on this phone, the server is asked about one elsewhere straight away,
        // alongside the plan's read and the upload below, instead of after them. The answer is used as before (a log
        // moved aside meanwhile is still recognised by its id).
        const remoteEarly =
          stored?.log.status === 'in_progress' ? null : within(fetchInProgressLogHeld(), REMOTE_CHECK_MS);
        // Lock-screen ticks checkStale just put in go up like any edit (nothing is sent when nothing changed).
        me.sync.push();
        // The coach held this workout last time we asked: ask again first, so a workout the coach has finished
        // (or handed back) is not resumed from the phone's old copy.
        if (stored?.log.status === 'in_progress' && stored.log.id === heldRef.current) {
          heldRef.current = null;
          await within(me.sync.recheck(), REMOTE_CHECK_MS);
          if (current.current === me) setHeldId(heldRef.current);
          stored = await me.store.load();
        }
        // A finished workout still waiting to upload: try once, then move it aside (the sync keeps sending it)
        // so the new one can start with no signal. A discard the server never saw is simply dropped.
        const freeSlot = async () => {
          if (!unsynced(stored)) return;
          await within(me.sync.flushNow(), UPLOAD_BEFORE_START_MS);
          stored = await me.store.park();
          if (current.current === me) setPending((await me.store.loadPending()).map((p) => p.log));
        };
        await freeSlot();
        if (stored === null || (stored.log.status !== 'in_progress' && !unsynced(stored))) {
          // Nothing on this phone. Another phone (or a reinstall) may have a workout in progress on the server:
          // resume it, or finish it first when it was forgotten, so there is never a second one. A log moved
          // aside above may still be in progress there until its finish uploads: that one is not resumed.
          const waiting = new Set((await me.store.loadPending()).map((p) => p.log.id));
          // The plan is awaited here too: one that can't be read stops the start before a remote log is adopted.
          const [found] = await Promise.all([remoteEarly ?? within(fetchInProgressLogHeld(), REMOTE_CHECK_MS), from]);
          // The coach logs it for the client (started on the coach's iPad): never adopted here, or the phone would
          // hold a copy it can't save (build 10, LG5). The logging screen shows it read only from the server's copy.
          if (found && !waiting.has(found.log.id) && found.loggedBy !== null && found.loggedBy !== userRef.current) {
            return found.log;
          }
          const remote = found && !waiting.has(found.log.id) ? found.log : null;
          if (remote) {
            const checked = foregroundCheck(remote, Date.now());
            stored = { log: checked ? checked.log : remote, lastSyncedRevision: remote.revision };
            await me.store.save(stored);
            if (checked) {
              if (checked.banner) setBanner(checked.banner);
              ended(checked.log);
              me.sync.push();
            }
          }
        }
        await freeSlot(); // the server's forgotten workout, just finished here, must upload too
        const existing = stored?.log.status === 'in_progress' ? stored.log : null;
        const next = startOrResume(existing, await from, randomUUID, nowIso());
        if (next !== existing) {
          await me.store.save({ log: next, lastSyncedRevision: 0 });
          me.sync.push();
          // Never asked here (the worst moment): only Today's Turn on asks. Already allowed: push is on for this iPhone.
          void hasPermission().then((ok) => {
            if (ok) void registerDevice();
          });
        }
        // Started or resumed (from this phone or another): the same workout ends the set-aside offer, so the old copy
        // can never be reopened beside it and counted twice. A storage failure still hides it on Today (#644 review).
        const offerEnd = await endOfferOnStart(me.store, next, (e) => reportError('sync', e));
        if (current.current === me) {
          setSetAside(offerEnd.shown);
          if (offerEnd.closed) setBanner(setAsideClosedNote(offerEnd.closed.name));
          setLog(next);
        }
        return next;
      };

      const p = run();
      starting.current = p;
      const clear = () => {
        if (starting.current === p) starting.current = null;
      };
      p.then(clear, clear);
      return p;
    },
    [checkStale, ended, setLog],
  );

  const resume = useCallback(async () => {
    const me = current.current;
    if (!me) return null;
    const s = await me.store.load();
    return s?.log.status === 'in_progress' ? s.log : null;
  }, []);

  const op = useCallback(
    async (fn: (l: WorkoutLogDoc) => WorkoutLogDoc) => {
      const me = current.current;
      if (!me) return;
      // Refused while the coach logs this workout (single active logger).
      const s = await applyLiveEdit(me.store, (l) => (l.id === heldRef.current ? l : fn(l)));
      if (current.current !== me || !s) return;
      setLog(s.log);
      me.sync.push();
    },
    [setLog],
  );

  const amrap = useCallback(
    async (fn: (log: WorkoutLogDoc) => WorkoutLogDoc, activity = true): Promise<WorkoutLogDoc | null> => {
      const changed = { yes: false };
      await op((l) => {
        const next = fn(l);
        changed.yes = next !== l;
        return next;
      });
      const l = current.current ? (await current.current.store.load())?.log ?? null : null;
      if (changed.yes && activity && l?.status === 'in_progress' && l.id !== heldRef.current) scheduleReminder(l.name, l.id, reminderDelaySeconds(l, Date.now()));
      return l;
    },
    [op],
  );

  const tick = useCallback(
    async (setId: string): Promise<boolean | null> => {
      const result: { completed: boolean | null } = { completed: null };
      await op((l) => {
        const r = toggleSet(l, setId, nowIso());
        result.completed = r.completed;
        return r.log;
      });
      const l = current.current ? (await current.current.store.load())?.log : null;
      if (result.completed && l?.status === 'in_progress') scheduleReminder(l.name, l.id, reminderDelaySeconds(l, Date.now()));
      return result.completed;
    },
    [op],
  );

  const markDone = useCallback(
    async (fn: (l: WorkoutLogDoc) => WorkoutLogDoc): Promise<boolean> => {
      const result = { more: false };
      await op((l) => {
        const next = fn(l);
        result.more = completedSetCount(next) > completedSetCount(l);
        return next;
      });
      const l = current.current ? (await current.current.store.load())?.log : null;
      if (result.more && l?.status === 'in_progress') scheduleReminder(l.name, l.id, reminderDelaySeconds(l, Date.now()));
      return result.more;
    },
    [op],
  );

  const undoTicks = useCallback(
    async (fn: (l: WorkoutLogDoc) => WorkoutLogDoc): Promise<void> => {
      await op(fn);
      const l = current.current ? (await current.current.store.load())?.log : null;
      if (!l || l.status !== 'in_progress' || l.id === heldRef.current) return;
      // Mark all moved the reminder to 20 min from then: back to 20 min after the newest tick left, or none.
      const r = reminderAfterUndo(l, Date.now());
      if (r.kind === 'cancel') cancelReminder();
      else scheduleReminder(l.name, l.id, r.seconds);
    },
    [op],
  );

  const done = useCallback(
    async (setId: string, values: SetValues): Promise<WorkoutLogDoc | null> => {
      const result = { completed: false };
      await op((l) => {
        const next = completeSetWith(l, setId, values, nowIso());
        result.completed = next !== l;
        return next;
      });
      const l = current.current ? (await current.current.store.load())?.log : null;
      if (!result.completed || !l) return null;
      if (l.status === 'in_progress') scheduleReminder(l.name, l.id, reminderDelaySeconds(l, Date.now()));
      return l;
    },
    [op],
  );

  const end = useCallback(
    async (fn: (l: WorkoutLogDoc) => WorkoutLogDoc, status: 'completed' | 'discarded') => {
      const me = current.current;
      if (!me) return false;
      const s = await applyEdit(me.store, (l) => (l.id === heldRef.current ? l : fn(l)));
      if (current.current !== me || !s || s.log.status !== status) return false;
      if (status === 'discarded') unstick(s.log.id);
      setLog(s.log);
      ended(s.log);
      void me.sync.flushNow().then(me.reload);
      return true;
    },
    [ended, setLog, unstick],
  );

  const reopen = useCallback(async (logId: string): Promise<WorkoutLogDoc> => {
    const me = current.current;
    if (!me) throw new Error('You are signed out. Sign in again.');
    const blocked = (s: { log: WorkoutLogDoc } | null) =>
      new Error(s?.log.status === 'in_progress' ? finishOtherFirst(s.log.name) : REOPEN_WAITING);

    const stored = await me.store.load();
    const from = reopenFrom(stored, logId, await me.store.loadPending());
    if (from.kind === 'blocked') throw blocked(stored);
    if (from.kind === 'fetch') {
      // The finished log has uploaded and left the phone: start again from the server's copy, which holds the
      // revision the reopened doc must go above.
      const server = await within(fetchLog(logId), REMOTE_CHECK_MS);
      if (!server) throw new Error(REOPEN_OFFLINE);
      const other = await within(fetchInProgressLog(), REMOTE_CHECK_MS);
      if (other && other.id !== logId) throw new Error(finishOtherFirst(other.name));
      const waiting = await me.store.loadPending();
      // The server's copy doesn't say which added workout it came from; the phone's own (kind 'local') still does.
      const again = withAddedLink(server, await readStartedAdded());
      const placed = await me.store.update((s) =>
        reopenFrom(s, logId, waiting).kind === 'fetch' ? { log: again, lastSyncedRevision: server.revision } : s,
      );
      if (placed?.log.id !== logId) throw blocked(placed);
    }
    // The workout as it was (finished automatically), for the note that must go with it.
    const was: { log: WorkoutLogDoc | null } = { log: null };
    const s = await applyEdit(me.store, (l) => {
      if (l.id !== logId) return l;
      was.log = l;
      return reopenLog(l, nowIso());
    });
    if (!s || s.log.id !== logId || s.log.status !== 'in_progress') throw new Error(REOPEN_REFUSED);
    // The saved week shows this workout as done: it is read again once the reopened one has uploaded.
    savedWeekReopened(logId, s.log.revision);
    await closeOnReopen(me.store, logId);
    // Back in progress: its Done ✓ note goes (from the store first, so a restart does not bring it back).
    const reopened = s.log;
    const notes = await carryOn(() => me.store.updateFinished((n) => notesAfterReplace(n, reopened)), null, (e) => reportError('sync', e));
    if (current.current === me) {
      // "We finished … for you" is no longer true for this workout: the person adds the sets and finishes it.
      const before = was.log;
      if (before) setBanner((b) => bannerAfterReopen(b, before));
      setSetAside((o) => (o?.logId === logId ? null : o));
      setLog(s.log);
      if (notes) setFinished(notes);
      setFinishedLog((e) => keepEnded(e, s.log));
    }
    me.sync.push();
    scheduleReminder(s.log.name, s.log.id, reminderDelaySeconds(s.log, Date.now()));
    return s.log;
  }, [setLog, setFinished]);

  const finish = useCallback(async () => {
    let sets = 0;
    let id: string | null = null;
    let doc: WorkoutLogDoc | null = null;
    workoutTask.finishing(shown.current?.id ?? null);
    try {
      const ok = await end((l) => {
        const done = finishLog(l, nowIso());
        sets = countDoneSets(done);
        id = l.id;
        doc = done;
        return done;
      }, 'completed');
      if (ok && id) workoutTask.ended(id, 'finished', sets);
      // Its AMRAP scores are in the offline list at once, before the upload (AMRAP plan, section 6).
      const uid = who.current;
      const finishedDoc = doc as WorkoutLogDoc | null;
      if (ok && uid && finishedDoc) void amrapScores.add(uid, finishedDoc).catch((e: unknown) => reportError('sync', e));
      return ok;
    } finally {
      workoutTask.finishing(null);
    }
  }, [end]);
  const discard = useCallback(async () => {
    // Discarding is the workout's real give-up (a long background no longer counts as one).
    let id: string | null = null;
    const ok = await end((l) => {
      id = l.id;
      return discardLog(l, nowIso());
    }, 'discarded');
    if (ok && id) workoutTask.ended(id, 'discarded');
  }, [end]);
  const start = useCallback((w: WorkoutDoc | Promise<WorkoutDoc>) => {
    // Timed from when the plan is in hand, as before (it used to be read before start was called).
    return trackStart(
      begin(
        Promise.resolve(w).then((doc) => {
          workoutTask.started();
          return doc;
        }),
      ),
    );
  }, [begin]);
  const startEmpty = useCallback((name: string, replacesWorkoutId: string | null = null) => {
    const { source, variant } = blankStart(name, replacesWorkoutId);
    workoutTask.started(variant);
    return trackStart(begin(source));
  }, [begin]);
  const startPast = useCallback((past: WorkoutLogDoc, replacesWorkoutId: string | null, usable: ExerciseUsable) => {
    const { source, variant } = pastStart(past, replacesWorkoutId, usable);
    workoutTask.started(variant);
    return trackStart(begin(source));
  }, [begin]);
  const startCoachPlan = useCallback((plan: WorkoutDoc | Promise<WorkoutDoc>, replacesWorkoutId: string | null) => {
    // Timed from when the plan is in hand, as for `start`.
    return trackStart(
      begin(
        Promise.resolve(plan).then((doc) => {
          const { source, variant } = coachPlanStart(doc, replacesWorkoutId);
          workoutTask.started(variant);
          return source;
        }),
      ),
    );
  }, [begin]);
  const startAnyTime = useCallback((plan: WorkoutDoc | Promise<WorkoutDoc>, itemId: string, copyId: string | null) => {
    // Timed from when the plan is in hand, as for `start`.
    return trackStart(
      begin(
        Promise.resolve(plan).then((doc) => {
          workoutTask.started();
          return anyTimeStart(itemId, doc, copyId);
        }),
      ),
    );
  }, [begin]);
  const startAdded = useCallback(async (addedId: string, from: AddedStartFrom | Promise<AddedStartFrom>) => {
    // Timed from when what it starts from is in hand, as for `start`.
    const log = await trackStart(
      begin(
        Promise.resolve(from).then((f) => {
          const { source, variant } = addedStart(addedId, f);
          workoutTask.started(variant);
          return source;
        }),
      ),
    );
    // Remembered after the log has uploaded and left the phone: the link on the server can fail without failing the save.
    if (log.addedWorkoutId === addedId) void rememberAddedStart(addedId, log.id);
    return log;
  }, [begin]);
  const takeOver = useCallback(async () => {
    const before = endedRef.current;
    try {
      return await begin({
        build: () => {
          throw new NothingToResume(null);
        },
      });
    } catch (e) {
      // Nothing to resume because the take-over itself just finished the forgotten workout: say which one.
      if (e instanceof NothingToResume && endedRef.current !== before) throw new NothingToResume(endedRef.current);
      throw e;
    }
  }, [begin]);
  const dismissBanner = useCallback(() => setBanner(null), []);
  /** "Discard it" on the set-aside card: the client gives that workout up (it stays discarded). */
  const discardSetAside = useCallback(async () => {
    setSetAside(null);
    if (current.current) await discardOffer(current.current.store);
  }, []);
  const refreshFromServer = useCallback(async () => {
    const me = current.current;
    if (!me) return;
    // Cleared first; the sync's onHeldByOther sets it again when the coach still holds it.
    heldRef.current = null;
    try {
      await me.sync.recheck();
    } finally {
      if (current.current === me) {
        setHeldId(heldRef.current);
        await me.reload();
      }
    }
  }, []);
  // One fetch at a time; a coach typing fast triggers many row changes, so later calls wait for one more round.
  const pulling = useRef<Promise<boolean> | null>(null);
  const pullAgain = useRef(false);
  const pullCoachCopy = useCallback((): Promise<boolean> => {
    if (pulling.current) {
      pullAgain.current = true;
      return pulling.current;
    }
    const round = async (): Promise<boolean> => {
      do {
        pullAgain.current = false;
        const me = current.current;
        const id = heldRef.current;
        if (!me || !id) return true; // nothing held: nothing to catch up on
        const server = await fetchLog(id).catch(() => undefined);
        if (server === undefined) return false; // offline or the server failed: retried by the caller
        if (!server || current.current !== me) return true;
        const r = { changed: false };
        await me.store.update((s) => {
          const next = adoptCoachCopy(s, server, heldRef.current);
          r.changed = next !== s;
          return next;
        });
        if (r.changed && current.current === me) await me.reload();
      } while (pullAgain.current);
      return true;
    };
    const p = round()
      .catch(() => false)
      .finally(() => {
        pulling.current = null;
      });
    pulling.current = p;
    return p;
  }, []);
  const adoptReclaimed = useCallback(async (logId: string): Promise<boolean> => {
    const me = current.current;
    if (!me) return false;
    const server = await within(fetchLog(logId), REMOTE_CHECK_MS);
    if (!server || current.current !== me) return false;
    const placed = await me.store.update((s) => adoptAfterReclaim(s, server));
    if (current.current !== me || placed?.log.id !== logId || placed.log.status !== 'in_progress') return false;
    if (heldRef.current === logId) heldRef.current = null;
    setHeldId(heldRef.current);
    setLog(placed.log);
    return true;
  }, [setLog]);
  const heldByOther = log !== null && heldId === log.id;
  // The AMRAP end notification follows the log as stored: set while a clock runs; cancelled by a pause (Edit pauses
  // first), the end, a finish or discard, and while someone else logs it (the other phone, at its next sync); set again
  // when it moves (the clock really started again, a clock fix, back in the foreground). See createAmrapAlarm.
  useEffect(() => amrapAlarm.follow(log, heldByOther, Date.now()), [log, heldByOther]);
  // "Find today's workout" never starts while a workout is in progress; null until the saved workout is read.
  const inProgress = gateWorkoutState(ready, log);
  useEffect(() => getFindTodayGate().workout(inProgress), [inProgress]);
  useEffect(() => () => getFindTodayGate().workout(null), []);
  const listPending = useMemo(() => (discardedLog ? [discardedLog, ...pending] : pending), [discardedLog, pending]);
  const judgeNotes = useCallback<FinishedRead>(
    async (kind, read, answer) => {
      // For the person signed in as this read starts; their store may not exist yet (a cold start: see the desk).
      const uid = who.current;
      const { value, judged } = await desk.read(uid, kind, read, answer);
      void judged.then((notes) => notes && who.current === uid && current.current && setFinished(notes));
      return value;
    },
    [desk, setFinished],
  );
  const finishedRead = useMemo(() => notesReads(judgeNotes), [judgeNotes]);

  const value = useMemo<ActiveLog>(
    () => ({
      log,
      pending,
      ready,
      syncStatus,
      banner,
      dismissBanner,
      setAside,
      discardSetAside,
      finished,
      finishedRead,
      start,
      startEmpty,
      startPast,
      startCoachPlan,
      startAnyTime,
      startAdded,
      resume,
      takeOver,
      op,
      amrap,
      tick,
      done,
      markDone,
      undoTicks,
      finish,
      discard,
      finishedLog,
      listPending,
      reopen,
      heldByOther,
      refreshFromServer,
      pullCoachCopy,
      adoptReclaimed,
    }),
    [
      log,
      pending,
      ready,
      syncStatus,
      banner,
      dismissBanner,
      setAside,
      discardSetAside,
      finished,
      finishedRead,
      start,
      startEmpty,
      startPast,
      startCoachPlan,
      startAnyTime,
      startAdded,
      resume,
      takeOver,
      op,
      amrap,
      tick,
      done,
      markDone,
      undoTicks,
      finish,
      discard,
      finishedLog,
      listPending,
      reopen,
      heldByOther,
      refreshFromServer,
      pullCoachCopy,
      adoptReclaimed,
    ],
  );
  return <ActiveLogContext.Provider value={value}>{children}</ActiveLogContext.Provider>;
}

export function useActiveLog(): ActiveLog {
  const ctx = useContext(ActiveLogContext);
  if (!ctx) throw new Error('useActiveLog must be used inside ActiveLogProvider');
  return ctx;
}
