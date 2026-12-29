// Pure decisions behind the active workout (use-active-log.tsx) and Today. No React, storage or network here,
// so they run in unit tests. Workout rules themselves (auto-finish, duration) come from @caltracker/shared.
import type { ClockBaseline, PlanChangeItem, UnitsLike } from '@caltracker/shared';
import {
  AMRAP_CLOCK_SKEW_MS,
  amrapAlarmAt,
  amrapClockSkew,
  amrapReminderDelayMs,
  checkAmrapClocks,
  parseDecimalText,
  AUTO_FINISH_IDLE_MS,
  autoFinish,
  hasTypedData,
  REOPEN_WINDOW_MS,
  amrapSetDone,
  isAmrap,
  completedSetCount,
  emptyLog,
  formatLogDuration,
  formatLogVolume,
  logDurationS,
  liveExercises,
  logSetCount,
  logVolumeKg,
  parseWorkoutLogDocLenient,
  MONTHS_SHORT,
  needsPick,
  readFinishNotes,
  REMINDER_DELAY_MS,
  skippedSetCount,
  withoutUntouchedAdded,
  parseClock, parseIncline, parseLevel,
  shouldAutoFinish,
  startLogFromWorkout,
  type LogStatus,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';

/**
 * The log to open when the client taps Start: the one already in progress (there is only ever one, whichever
 * workout it belongs to), or a new one from the plan. A new log starts at revision 1, because the sync sends
 * only revisions above the last uploaded one (0 for a log the server has never seen).
 */
export function startOrResume(
  existing: WorkoutLogDoc | null,
  /** The planned workout, the name of an unplanned one, or a builder of the new log (a swap: shared workout-swap). */
  from: LogSource,
  makeId: () => string,
  nowIso: string,
): WorkoutLogDoc {
  if (existing?.status === 'in_progress') return existing;
  const fresh =
    typeof from === 'string'
      ? emptyLog(from, makeId, nowIso)
      : 'build' in from
        ? from.build(makeId, nowIso)
        : startLogFromWorkout(from, makeId, nowIso);
  const log = { ...fresh, revision: 1 };
  // A new log the store could not read back would be moved aside as corrupt a second after it opened (a plan
  // with an exercise that has no sets, or an AMRAP it can't read back: the store sets such a log aside): refuse it
  // here instead, before anything is saved or sent.
  const read = parseWorkoutLogDocLenient(log);
  if (!read.success || read.amrapDropped.length > 0) {
    const empty = log.blocks.flatMap((b) => b.exercises).find((e) => e.sets.length === 0);
    throw new UnstartableWorkoutError(log.name, empty?.exerciseName ?? null);
  }
  return log;
}

/** A new workout can't be started because its plan is unreadable (e.g. an exercise with no sets). Message is for the client. */
export class UnstartableWorkoutError extends Error {
  constructor(
    readonly workoutName: string,
    readonly exerciseName: string | null,
  ) {
    super(unstartableNote(workoutName, exerciseName));
    this.name = 'UnstartableWorkoutError';
  }
}

/** What a failed start tells the client, and the report's `step` (no names or values): the plan's own note when it can't be started. */
export function startFailure(e: unknown, generic: string): { message: string; step: 'start_unstartable' | 'start_failed' } {
  return e instanceof UnstartableWorkoutError ? { message: e.message, step: 'start_unstartable' } : { message: generic, step: 'start_failed' };
}

/** "Upper A can't be started: Bench Press has no sets. Ask your coach to update it." (generic when no exercise is to blame). */
export function unstartableNote(workoutName: string, exerciseName: string | null): string {
  return exerciseName === null
    ? `${workoutName} can’t be started. Ask your coach to update it.`
    : `${workoutName} can’t be started: ${exerciseName} has no sets. Ask your coach to update it.`;
}

/** What a new log starts from: a planned workout, an unplanned workout's name, or a builder (Swap today's workout). */
export type LogSource = WorkoutDoc | string | { build: (makeId: () => string, nowIso: string) => WorkoutLogDoc };

/** "5 Nov · 10:40 AM" in the phone's own time zone, for a coach comment. */
export function formatCommentTime(iso: string): string {
  const d = new Date(iso);
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()] ?? ''} · ${formatTimeOfDay(iso)}`;
}

/** "10:40 AM" in the phone's own time zone. */
export function formatTimeOfDay(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/**
 * On open and on return to the app: a workout left idle for 3 hours is finished (or discarded when nothing was
 * ticked) with the shared rules. Returns the new log and the one-time note to show, or null when nothing changes.
 */
export function foregroundCheck(log: WorkoutLogDoc, nowMs: number): { log: WorkoutLogDoc; banner: string | null } | null {
  if (!shouldAutoFinish(log, nowMs)) return null;
  const next = autoFinish(log);
  return { log: next, banner: autoFinishNote(next) };
}

/**
 * "We finished Upper A for you at 10:40 AM." for a log finished automatically; null for anything else. A workout
 * set aside with numbers typed gets its own lasting card instead (setAsideOffer).
 */
function autoFinishNote(log: WorkoutLogDoc): string | null {
  return log.status === 'completed' && log.autoFinished && log.finishedAt !== null
    ? `We finished ${log.name} for you at ${formatTimeOfDay(log.finishedAt)}.`
    : null;
}

/**
 * Audit R1 (19 Dec 2026): a forgotten workout set aside (discarded) after 3 h because nothing was ticked, although
 * numbers or a note were typed. Kept in the log store (one, the latest) so Today offers "Reopen" on every open, after
 * a restart and whatever other note shows, until it is reopened, discarded by the client, or 24 h have passed.
 */
export type SetAsideOffer = {
  logId: string;
  workoutId: string | null;
  name: string;
  setAsideAt: string;
  /** Closed by the client ("Discard it") or by starting the same workout: kept only so it is not offered again. */
  closed?: boolean;
};

/** Pure. The offer for a log just set aside, or null (finished, discarded by the client, or nothing typed). */
export function setAsideOffer(log: WorkoutLogDoc): SetAsideOffer | null {
  if (log.status !== 'discarded' || !log.autoFinished || !hasTypedData(log)) return null;
  const setAsideAt = new Date(Date.parse(log.lastActivityAt) + AUTO_FINISH_IDLE_MS).toISOString();
  return { logId: log.id, workoutId: log.workoutId, name: log.name, setAsideAt };
}

/** Pure. Still reopenable: the same 24 h window as canReopen. */
export function offerOpen(offer: SetAsideOffer, nowMs: number): boolean {
  return nowMs - Date.parse(offer.setAsideAt) < REOPEN_WINDOW_MS;
}

/**
 * Today's card for an open offer, with the hours left (rounded up, at least 1, at most the 24 h window even when the
 * phone's clock is behind the set-aside time).
 */
export function setAsideText(offer: SetAsideOffer, nowMs: number): string {
  const H = 60 * 60 * 1000;
  const hours = Math.min(REOPEN_WINDOW_MS / H, Math.max(1, Math.ceil((Date.parse(offer.setAsideAt) + REOPEN_WINDOW_MS - nowMs) / H)));
  const left = hours === 1 ? '1 hour' : `${hours} hours`;
  return `We set ${offer.name} aside after 3 hours because no sets were ticked. Your numbers are kept: reopen it in the next ${left} to finish it.`;
}

/** The one-time note when the client starts the same workout again, which closes the set-aside offer. */
export function setAsideClosedNote(name: string): string {
  return `You started ${name} again, so the copy we set aside is closed. Its numbers aren't added to this one.`;
}

/** The one-time note when a workout is found set aside only after its 24 h window passed (no Reopen). */
export function setAsideTooLateNote(name: string): string {
  return `We set ${name} aside because no sets were ticked for 3 hours. That was over a day ago, so it can no longer be reopened.`;
}

/**
 * Pure. Starting a workout ends the offer when it is the same workout (or both are unplanned), so reopening the old
 * copy can never count the same session twice (two completed logs, two awards).
 */
export function offerAfterStart(offer: SetAsideOffer | null, started: WorkoutLogDoc): SetAsideOffer | null {
  if (offer === null || offer.logId === started.id) return offer;
  return offer.workoutId === started.workoutId ? null : offer;
}

/** The one-time note after the coach removed the client and a workout could not be saved. */
export function goneNote(coach: string | null): string {
  return `You’re no longer with ${coach ?? 'your coach'}, so this workout wasn’t saved.`;
}

/** The one-time note after a workout could not be saved because one of its exercises was deleted. */
export function unavailableNote(name: string): string {
  return `${name} couldn’t be saved because one of its exercises is no longer available. Ask your coach to check it.`;
}

/**
 * The one-time note when the server keeps refusing a workout (log-sync onStuck). It stays on this phone and is
 * still retried; the others save meanwhile. `busy`: another workout is in progress on another device.
 */
export function stuckNote(name: string, reason: 'busy' | 'refused'): string {
  return reason === 'busy'
    ? `${name} is saved on this phone only for now: another workout is open on another device. Finish that one and this one will save.`
    : `${name} hasn’t saved yet. It’s kept on this phone and we’ll keep trying. Your other workouts still save.`;
}

/**
 * The banner after "Add missed sets" opened `before` (the workout as it was, finished automatically) again: its own
 * "We finished … for you" note goes, because the person is finishing it themselves now. Any other note stays.
 */
export function bannerAfterReopen(banner: string | null, before: WorkoutLogDoc): string | null {
  return banner !== null && banner === autoFinishNote(before) ? null : banner;
}

/** The stuck note on screen and the workout it is about. */
export type StuckNoteShown = { logId: string; text: string };

/**
 * The banner once workout `logId` has saved or was discarded: its own stuck note goes, because "hasn't saved yet" is
 * no longer true (or no longer matters). Any other note, also one that replaced it meanwhile, stays.
 */
export function bannerAfterSettled(banner: string | null, shown: StuckNoteShown | null, logId: string): string | null {
  return shown !== null && shown.logId === logId && banner === shown.text ? null : banner;
}

/** The one-time note after the server's copy of a workout replaced sets ticked on the phone. */
export function rejectedNote(name: string): string {
  return `Some sets from ${name} couldn’t be saved because the workout was already changed by your coach or on another device.`;
}

export type LogChange = {
  /** The log that has just stopped being in progress on this phone (for ended(): Done ✓ and the summary). */
  ended: WorkoutLogDoc | null;
  /** True when the workout in progress has gone: its reminder and rest alarm must not fire. */
  clearTimers: boolean;
  /** "We finished … for you at …" when it was finished automatically. */
  banner: string | null;
};

/**
 * What the screens must do when the stored log changes behind their back: the sync finished a forgotten workout
 * on a retry, adopted a server copy that is finished, or dropped the log (removed client). Pure. Changes made
 * by the screen itself (finish, discard, reopen) do their own housekeeping; running this too does no harm.
 */
export function logChange(prev: WorkoutLogDoc | null, next: WorkoutLogDoc | null): LogChange {
  if (prev?.status !== 'in_progress') return { ended: null, clearTimers: false, banner: null };
  if (next === null || next.id !== prev.id) return { ended: null, clearTimers: true, banner: null };
  if (next.status === 'in_progress') return { ended: null, clearTimers: false, banner: null };
  return { ended: next, clearTimers: true, banner: autoFinishNote(next) };
}

export type ActualField = 'reps' | 'weight' | 'duration' | 'distance' | 'incline' | 'level';

/**
 * What the client typed into an actual box, as a number in the box's own unit (lb or kg, km or mi, seconds).
 * Blank is null (no value); anything that can't be saved is undefined, and the box keeps the last saved value.
 */
export function parseActualInput(text: string, field: ActualField): number | null | undefined {
  // A set box's comma is the decimal mark ("80,5" is 80.5; the iPhone's decimal pad only shows one where it is). A
  // comma before exactly three digits ("1,250") could be either: refused, never guessed (readTyped says why). More
  // than one separator ("1,200.5", "1.200,5") fails the checks below. Not #211's typedNumberText: no set needs a
  // thousands group, and reading one silently saves 1250 kg for a meant 1.25.
  if (ambiguousComma(text)) return undefined;
  const t = text.trim().replace(',', '.');
  if (t === '') return null;
  if (field === 'duration') {
    const s = parseClock(t);
    return s === null || Number.isNaN(s) || s > 86400 ? undefined : s;
  }
  // A minus, a letter or an "e" (the iPad's numbers keyboard has them all) fails the checks below.
  // Treadmill incline: 0-40 %, one decimal. Machine level: a whole number, 0-100.
  if (field === 'incline') {
    const p = parseIncline(t);
    return p === null || Number.isNaN(p) ? undefined : p;
  }
  if (field === 'level') {
    const l = parseLevel(t);
    return l === null || Number.isNaN(l) ? undefined : l;
  }
  const v = parseDecimalText(t);
  if (v === null || v === undefined) return undefined;
  if (field === 'reps') return Number.isInteger(v) && v <= 1000 ? v : undefined;
  return v <= (field === 'weight' ? 2000 : 1000) ? v : undefined;
}

/**
 * "1,250": a comma before exactly three digits, which reads as 1.25 or as 1250. The two readings, for the hint
 * ("Type 1250 or 1.25"), or null for any other text.
 */
export function ambiguousComma(text: string): { whole: string; decimal: string } | null {
  const m = /^(\d+),(\d{3})$/.exec(text.trim());
  if (!m) return null;
  return { whole: `${m[1]}${m[2]}`.replace(/^0+(?=\d)/, ''), decimal: String(Number(`${m[1]}.${m[2]}`)) };
}

export type WorkoutStatus = { kind: 'done'; logId: string; durationS: number } | { kind: 'in_progress'; logId: string };

type LogTimes = {
  id: string;
  workoutId: string | null;
  status: LogStatus;
  startedAt: string;
  finishedAt: string | null;
  lastActivityAt: string;
};

function statusOf(l: LogTimes): WorkoutStatus | null {
  if (l.status === 'completed') return { kind: 'done', logId: l.id, durationS: logDurationS(l) };
  if (l.status === 'in_progress') return { kind: 'in_progress', logId: l.id };
  return null;
}

/**
 * A workout finished on this phone, remembered in the log store (.finished) so it survives the app being closed:
 * it is written in the same step that stores the finished log, and it is what says "done" once the upload has
 * cleared the phone's copy, whatever the lists on screen hold (an older answer, nothing after a restart with no
 * signal). It ends when its log is reopened, discarded or refused here, by notesAfterRead, or after
 * FINISHED_MAX_AGE_MS. Without it Today offered "Start workout" for a workout already done, and a tap there began
 * a second log of it (27 Dec 2026).
 */
export type FinishedNote = {
  logId: string;
  /** The planned workout it is the log of; null for a workout done instead of a planned one (`swap`). */
  workoutId: string | null;
  /** Done instead of this planned workout, under this name. */
  swap: { replacesWorkoutId: string; kind: NonNullable<WorkoutLogDoc['swap']>['kind']; name: string } | null;
  durationS: number;
  /** When it was finished (ISO). */
  finishedAt: string;
  /** Whose it is: the signed-in person's id. A note of anyone else is never read. */
  owner: string;
};

/** How many notes are kept (newest last) and for how long one stays whose log no list ever shows. */
export const FINISHED_KEPT = 20;
export const FINISHED_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** A finished log of a planned workout, or one done instead of a planned workout, as a note; null for anything else. */
export function finishedFrom(log: WorkoutLogDoc | null, owner: string): FinishedNote | null {
  if (!log || log.status !== 'completed') return null;
  const swap = log.swap ? { replacesWorkoutId: log.swap.replacesWorkoutId, kind: log.swap.kind, name: log.name } : null;
  if (!log.workoutId && !swap) return null;
  return { logId: log.id, workoutId: log.workoutId ?? null, swap, durationS: logDurationS(log), finishedAt: log.finishedAt ?? log.lastActivityAt, owner };
}

/** The stored notes as read: a list of whole notes of this person; anything else in it is left out. */
export function parseFinishedNotes(raw: string | null, owner: string): FinishedNote[] {
  if (raw === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const text = (v: unknown): v is string => typeof v === 'string' && v !== '';
  return (value as unknown[]).filter((e): e is FinishedNote => {
    if (typeof e !== 'object' || e === null) return false;
    const n = e as Partial<Record<keyof FinishedNote, unknown>>;
    const swap = n.swap as Partial<Record<'replacesWorkoutId' | 'kind' | 'name', unknown>> | null | undefined;
    const swapOk = swap === null || (typeof swap === 'object' && text(swap.replacesWorkoutId) && text(swap.kind) && typeof swap.name === 'string');
    return (
      text(n.logId) &&
      (n.workoutId === null || text(n.workoutId)) &&
      swapOk &&
      (n.workoutId !== null || swap !== null) &&
      typeof n.durationS === 'number' &&
      Number.isFinite(n.durationS) &&
      text(n.finishedAt) &&
      n.owner === owner
    );
  });
}

/** True when both lists say the same, so nothing needs writing or drawing again. */
export const sameNotes = (a: readonly FinishedNote[], b: readonly FinishedNote[]): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** The notes with this one in (in place of an older note of the same log), newest last, the latest FINISHED_KEPT. */
export function notesWith(notes: readonly FinishedNote[], note: FinishedNote): FinishedNote[] {
  const at = notes.findIndex((n) => n.logId === note.logId);
  const next = at < 0 ? [...notes, note] : notes.map((n, i) => (i === at ? note : n));
  return next.slice(-FINISHED_KEPT);
}

/** The notes without this log's: it was discarded, reopened, or refused by the server for good. */
export const notesWithout = (notes: readonly FinishedNote[], logId: string): FinishedNote[] => notes.filter((n) => n.logId !== logId);

/**
 * The notes after a newer copy of a log replaced the phone's (taken from the server, or reopened): the log's note
 * goes when that copy is no longer completed (discarded on another phone, reopened), and stays otherwise.
 */
export function notesAfterReplace(notes: readonly FinishedNote[], doc: WorkoutLogDoc | null): FinishedNote[] {
  return doc && doc.status !== 'completed' ? notesWithout(notes, doc.id) : [...notes];
}

/**
 * The logs of the notes that are no longer on the phone (neither the active log nor one waiting to upload): their
 * upload has cleared them, so the server has them. Taken when a read of a server list STARTS: only these notes can
 * be ended by that read's answer. An answer that began while the log was still here may be older than its upload.
 */
export function notesOffPhone(notes: readonly FinishedNote[], onPhone: readonly { id: string }[]): string[] {
  const here = new Set(onPhone.map((l) => l.id));
  return notes.filter((n) => !here.has(n.logId)).map((n) => n.logId);
}

/**
 * One read of a server list, as the notes see it. `kind`: Today's list of logs by planned workout, or the list of
 * the logs done instead of planned workouts. `asked`: notesOffPhone when the read started. `covered`: the planned
 * workout ids the read asked the server about. `listed`: its answer, from the server (never a saved copy).
 */
export type NotesRead = { kind: 'planned' | 'swap'; asked: readonly string[]; covered: readonly string[]; listed: readonly { id: string; status: string }[] };

/**
 * The one rule that ends a note (besides its log changing on this phone, and FINISHED_MAX_AGE_MS): a read from the
 * server that began after the log left the phone, and that covers the note's workout, does not have the log as
 * completed. It was discarded or reopened somewhere else. A log the read does list as completed keeps its note:
 * the lists themselves are not all saved on the phone (the swap logs are not), so after a restart with no signal
 * the note is what still says Done.
 */
export function notesAfterRead(notes: readonly FinishedNote[], read: NotesRead): FinishedNote[] {
  const asked = new Set(read.asked);
  const covered = new Set(read.covered);
  const done = new Set(read.listed.filter((l) => l.status === 'completed').map((l) => l.id));
  return notes.filter((n) => {
    const workout = read.kind === 'planned' ? n.workoutId : (n.swap?.replacesWorkoutId ?? null);
    return !(workout !== null && asked.has(n.logId) && covered.has(workout) && !done.has(n.logId));
  });
}

/**
 * The notes put right against the logs on the phone (the active one and those waiting to upload), when the app
 * starts: every finished one of them has its note (also one finished by an app version from before the notes, or
 * closed before its note was written); a log that is here and no longer completed loses its note; and a note whose
 * log has left the phone is forgotten FINISHED_MAX_AGE_MS after the finish.
 */
export function tidyNotes(notes: readonly FinishedNote[], onPhone: readonly WorkoutLogDoc[], owner: string, nowMs: number): FinishedNote[] {
  const here = new Map(onPhone.map((l) => [l.id, l]));
  let next = notes.filter((n) => {
    if (n.owner !== owner) return false;
    const log = here.get(n.logId);
    if (log) return log.status === 'completed';
    const at = Date.parse(n.finishedAt);
    return !Number.isNaN(at) && nowMs - at < FINISHED_MAX_AGE_MS;
  });
  for (const log of onPhone) {
    const note = finishedFrom(log, owner);
    if (note) next = notesWith(next, note);
  }
  return next;
}

/** What Today knows about the sync at one moment: its status, the log on the phone, and the ones waiting to upload. */
export type SyncMoment = { status: 'synced' | 'pending' | 'offline'; log: WorkoutLogDoc | null; pending?: readonly WorkoutLogDoc[] };

/**
 * Whether Today reads the server's list again after this change. Yes the moment a finished or discarded log leaves
 * the phone (its upload cleared it), the active one or one of those waiting behind a newer workout, whatever the
 * status said: after a restart the status starts at synced and may never pass through another value. Yes too when
 * the sync settles while a Done ✓ note is held for a log that is not on the phone and no workout is going. Never for
 * the uploads of a workout in progress (one per ticked set): the note itself keeps the Done ✓ until the next read.
 */
export function todayReloadAfterSync(was: SyncMoment, now: SyncMoment, notes: readonly FinishedNote[]): boolean {
  const ended = (l: WorkoutLogDoc | null): l is WorkoutLogDoc => l !== null && l.status !== 'in_progress';
  const here = new Set([...(now.log ? [now.log.id] : []), ...(now.pending ?? []).map((l) => l.id)]);
  const wasEnded = [...(ended(was.log) ? [was.log] : []), ...(was.pending ?? []).filter(ended)];
  if (wasEnded.some((l) => !here.has(l.id))) return true;
  // A finished log still here reads when it leaves (above), not twice.
  return now.status === 'synced' && was.status !== 'synced' && now.log?.status !== 'in_progress' && notes.some((n) => !here.has(n.logId));
}

/**
 * The finished log remembered for its summary, after a newer copy of a log arrives: that newer copy while it is
 * still completed (a coach correction, say), forgotten when it no longer is, unchanged for any other log.
 */
export function keepEnded(ended: WorkoutLogDoc | null, doc: WorkoutLogDoc | null): WorkoutLogDoc | null {
  if (!ended || !doc || doc.id !== ended.id) return ended;
  return doc.status === 'completed' ? doc : null;
}

/**
 * The phone's own copy of a finished workout, for the card that counts its sets: the workout as stored on the phone
 * (still there after the app is opened again, until its upload goes through), the one just finished here, or one
 * moved aside to upload later. The newest of them; the stored one when they are equally new. Null: the phone has none.
 */
export function phoneCopy(
  logId: string,
  stored: WorkoutLogDoc | null,
  finished: WorkoutLogDoc | null,
  pending: readonly WorkoutLogDoc[],
): WorkoutLogDoc | null {
  let best: WorkoutLogDoc | null = null;
  for (const l of [stored, finished, ...pending]) if (l?.id === logId && (best === null || l.revision > best.revision)) best = l;
  return best;
}

/**
 * The copy of a finished workout its done card counts from: the phone's own copy (it may be newer than what has
 * uploaded), else the server's, else the last copy the phone had (`kept`, while the server's answer is on its way
 * after the upload cleared the phone's). Revisions are not compared: an auto-finish, a coach correction or a refused
 * upload leaves the server's copy at the same or a lower revision, and it must still show. The server's copy here is
 * always one read after the phone's copy was gone (watchServerCopy), never an answer from before the upload.
 */
export function doneCardLog(
  logId: string,
  local: WorkoutLogDoc | null,
  remote: WorkoutLogDoc | null,
  kept: WorkoutLogDoc | null,
): WorkoutLogDoc | null {
  if (local?.id === logId) return local;
  if (remote?.id === logId) return remote;
  return kept?.id === logId ? kept : null;
}

/**
 * Keeps the done card's server copy in step with the phone's: call it whenever the phone's copy (or the log asked
 * for) changes, and call what it returns before the next call. While the phone has a copy the server's is dropped
 * (`set(null)`): whatever was read before is older than the phone's. Once the phone has none it is read again, and
 * only that read's answer is taken: a read begun before is ignored when it answers late.
 */
export function watchServerCopy(
  logId: string,
  local: WorkoutLogDoc | null,
  fetch: (id: string) => Promise<WorkoutLogDoc | null>,
  set: (doc: WorkoutLogDoc | null) => void,
): () => void {
  let alive = true;
  if (local) set(null);
  else
    void fetch(logId).then(
      (doc) => {
        if (alive) set(doc);
      },
      () => undefined,
    );
  return () => {
    alive = false;
  };
}

/**
 * The log discarded on this phone, kept after its upload clears the phone's copy: until the lists are read again they
 * still say it is going, and the card would offer Resume. Forgotten when that same log is no longer discarded.
 */
export function keepDiscarded(kept: WorkoutLogDoc | null, doc: WorkoutLogDoc | null): WorkoutLogDoc | null {
  if (doc?.status === 'discarded') return doc;
  return kept && doc && doc.id === kept.id ? null : kept;
}

export type SummaryLines = { duration: string; volume: string | null; sets: string };

/** The summary's lines in the client's units. Volume is left out when nothing weighted was lifted. */
export function summaryLines(log: WorkoutLogDoc, units: UnitsLike): SummaryLines {
  const kg = logVolumeKg(log);
  const n = completedSetCount(log);
  return {
    duration: formatLogDuration(logDurationS(log)),
    volume: kg > 0 ? formatLogVolume(kg, units) : null,
    sets: `${n} ${n === 1 ? 'set' : 'sets'} completed`,
  };
}

/**
 * The summary's line under the name: "17 of 19 sets · 2 skipped · 46 min", sets by the shared rule (a pick-one group
 * nobody chose counts as its smallest option). An exercise added for this session and never started is left out
 * (shared withoutUntouchedAdded): it was never in the plan. The weight lifted shows once, in the progress recap's
 * Total Load card (head coach #46), not here.
 */
export function summaryHeadline(log: WorkoutLogDoc): string {
  const { done, total } = logSetCount(withoutUntouchedAdded(log));
  const skipped = skippedSetCount(log);
  return [
    // No count for an AMRAP-only workout (an AMRAP is not a set).
    total.min > 0 ? `${done} of ${total.min} ${total.min === 1 ? 'set' : 'sets'}` : null,
    skipped > 0 ? `${skipped} skipped` : null,
    formatLogDuration(logDurationS(log)),
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "You told Luca: Just right · “Knee felt fine”" from the finish sheet's answers; null when nothing was said. */
export function effortLine(notes: string | null, coachFirstName: string | null): string | null {
  const { feel, note } = readFinishNotes(notes);
  const said = [feel, note.trim() ? `“${note.trim()}”` : null].filter(Boolean).join(' · ');
  return said ? `You told ${coachFirstName ?? 'your coach'}: ${said}` : null;
}

/**
 * Planned exercises not finished, for the summary's Changes from the plan: "Leg Extension · 2 of 3 sets" (part done)
 * or skipped. An added exercise never started isn't skipped (it was never planned): it shows only as added. Nothing of
 * an AMRAP with something counted is listed: it was done, even at 0 rounds.
 */
export function unfinishedLines(log: WorkoutLogDoc): PlanChangeItem[] {
  const out: PlanChangeItem[] = [];
  for (const b of withoutUntouchedAdded(log).blocks) {
    if (isAmrap(b) && amrapSetDone(b)) continue;
    if (needsPick(b)) {
      out.push({ kind: 'skipped', name: b.exercises.map((e) => e.exerciseName).join(' or ') });
      continue;
    }
    for (const { exercise } of liveExercises(b)) {
      const done = exercise.sets.filter((x) => x.completedAt !== null).length;
      if (done === exercise.sets.length) continue;
      out.push(
        done === 0
          ? { kind: 'skipped', name: exercise.exerciseName }
          : { kind: 'partial', name: exercise.exerciseName, detail: `${done} of ${exercise.sets.length} sets` },
      );
    }
  }
  return out;
}

/**
 * The heading over the summary's changes box. A planned workout: "Changes from the plan". One with no planned workout
 * (an extra one, or a swap) has no plan to change: "Sets you skipped" when the box only lists unfinished sets, else
 * "Changes" (Fable review of #99).
 */
export function changesHeading(log: Pick<WorkoutLogDoc, 'workoutId'>, planChangeCount: number): string {
  if (log.workoutId !== null) return 'Changes from the plan';
  return planChangeCount > 0 ? 'Changes' : 'Sets you skipped';
}

export type ReopenFrom = { kind: 'local' } | { kind: 'fetch' } | { kind: 'blocked'; name: string };

/**
 * Where "Add missed sets" starts from, given the phone's stored log: that log itself, or the server's copy when
 * the phone has nothing that matters (the finished log has uploaded and been cleared). Another workout in
 * progress, or another finished one still waiting to upload, blocks it: the phone holds one log at a time.
 */
export function reopenFrom(
  stored: { log: WorkoutLogDoc; lastSyncedRevision: number } | null,
  logId: string,
  /** Finished logs still waiting to upload (the store's pending list). One of them can't be reopened yet. */
  pending: readonly { log: WorkoutLogDoc }[] = [],
): ReopenFrom {
  const waiting = pending.find((p) => p.log.id === logId);
  if (waiting && stored?.log.id !== logId) return { kind: 'blocked', name: waiting.log.name };
  if (stored === null) return { kind: 'fetch' };
  if (stored.log.id === logId) return { kind: 'local' };
  const busy = stored.log.status === 'in_progress' || stored.log.revision > stored.lastSyncedRevision;
  return busy ? { kind: 'blocked', name: stored.log.name } : { kind: 'fetch' };
}

/**
 * Per planned workout id: done (with its duration) or in progress. Server logs are matched by the planned
 * workout they belong to (fetched by its scheduled date, never by the finish time). Workouts finished on this
 * phone keep their Done ✓ after the phone's copy is cleared on upload (their notes, `finished`), and so
 * do finished logs still waiting to upload (pending), so they are never started twice; the phone's own copy
 * wins over all of them, since it may be newer than what has uploaded.
 */
export function workoutStatuses(
  server: readonly LogTimes[],
  local: WorkoutLogDoc | null,
  finished: readonly FinishedNote[] = [],
  pending: readonly WorkoutLogDoc[] = [],
): Record<string, WorkoutStatus> {
  const out: Record<string, WorkoutStatus> = {};
  for (const l of server) {
    const s = l.workoutId ? statusOf(l) : null;
    if (s && l.workoutId) out[l.workoutId] = s;
  }
  for (const l of pending) {
    const s = l.workoutId ? statusOf(l) : null;
    if (s && l.workoutId) out[l.workoutId] = s;
    // Discarded: its own row goes, never another log of the same workout.
    else if (l.workoutId && out[l.workoutId]?.logId === l.id) delete out[l.workoutId];
  }
  for (const n of finished) if (n.workoutId) out[n.workoutId] = { kind: 'done', logId: n.logId, durationS: n.durationS };
  if (local?.workoutId) {
    const s = statusOf(local);
    if (s) out[local.workoutId] = s;
    else delete out[local.workoutId];
  }
  return out;
}

/** The promise's value, or null when it fails or takes longer than `ms` (poor signal must never hang a tap). */
export function within<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(null);
      },
    );
  });
}

/* ---------- Single active logger (coach-logging.ts) ---------- */

/** What workout_log_logger says about one of the client's logs. */
export type LoggerState = {
  status: LogStatus;
  heldByOther: boolean;
  canReclaim: boolean;
  lastActivityAt: string;
  /** The coach holding it (first name), when a coach does. */
  coachFirstName: string | null;
  /** The client already asked the coach to hand it back (request_workout_hand_back). */
  handBackAsked: boolean;
  /** Seconds until the client may ask again (the server's clock, so a wrong phone clock can't matter); 0 = may ask. */
  handBackWaitSeconds: number;
};

const LOG_STATUS_VALUES: readonly LogStatus[] = ['in_progress', 'completed', 'discarded'];

/** The function's JSON, or null when it is missing or not readable (not the client's log, signed out). */
export function parseLoggerState(data: unknown): LoggerState | null {
  if (typeof data !== 'object' || data === null) return null;
  const r = data as Record<string, unknown>;
  if (!LOG_STATUS_VALUES.includes(r.status as LogStatus) || typeof r.heldByOther !== 'boolean') return null;
  return {
    status: r.status as LogStatus,
    heldByOther: r.heldByOther,
    canReclaim: r.canReclaim === true,
    lastActivityAt: typeof r.lastActivityAt === 'string' ? r.lastActivityAt : '',
    coachFirstName: typeof r.coachFirstName === 'string' && r.coachFirstName.trim() ? r.coachFirstName.trim() : null,
    handBackAsked: r.handBackAsked === true,
    handBackWaitSeconds: typeof r.handBackWaitSeconds === 'number' && r.handBackWaitSeconds > 0 ? Math.ceil(r.handBackWaitSeconds) : 0,
  };
}

/**
 * Whether the phone must take the server's copy of its active log now: the coach took it over (and the phone
 * doesn't know yet), handed it back or the client reclaimed it (the phone still thinks it is held), or it was
 * finished or discarded elsewhere while the phone still has it in progress. Pure.
 */
export function needsServerCopy(
  server: LoggerState | null,
  local: { status: LogStatus; heldByOther: boolean } | null,
): boolean {
  if (!server || !local || local.status !== 'in_progress') return false;
  if (server.status !== 'in_progress') return true;
  return server.heldByOther !== local.heldByOther;
}

/** Whole minutes since the coach's last activity, for "Your coach stopped logging 25 min ago". Never below 0. */
export function idleMinutes(lastActivityAt: string, nowMs: number): number {
  const t = Date.parse(lastActivityAt);
  return Number.isNaN(t) ? 0 : Math.max(0, Math.floor((nowMs - t) / 60_000));
}

/**
 * The heading of the "your coach logs this" screen. Once the coach has stopped (20 minutes without activity, or they
 * are no longer a coach of the business) the screen offers "Continue on my phone", so it says they stopped. Pure.
 */
export function coachBannerHeading(coach: { status: LogStatus | null; canReclaim: boolean }): string {
  if (coach.status === 'completed') return 'Your coach logged this session';
  return coach.canReclaim ? 'Your coach stopped logging' : 'Your coach is logging this session';
}

/**
 * The "Still training?" reminder after Undo of Mark all (build 9 review): Mark all had moved it to 20 min from then.
 * Back to 20 min after the newest tick still standing, or cancelled when no tick is left (or that time has passed, so
 * it would already have gone off). Pure.
 */
export function reminderAfterUndo(log: WorkoutLogDoc, nowMs: number): { kind: 'cancel' } | { kind: 'schedule'; seconds: number } {
  let latest = -Infinity;
  for (const b of log.blocks)
    for (const e of b.exercises)
      for (const s of e.sets) {
        const at = s.completedAt === null ? NaN : Date.parse(s.completedAt);
        if (!Number.isNaN(at) && at > latest) latest = at;
      }
  if (latest === -Infinity) return { kind: 'cancel' };
  // A running AMRAP: never before it ends (AMRAP plan, section 5).
  if (amrapAlarmAt(log, nowMs) !== null) return { kind: 'schedule', seconds: reminderDelaySeconds(log, nowMs) };
  const ms = latest + REMINDER_DELAY_MS - nowMs;
  return ms > 0 ? { kind: 'schedule', seconds: Math.ceil(ms / 1000) } : { kind: 'cancel' };
}

/**
 * The "Still training?" wait after a change made now, in seconds: REMINDER_DELAY_MS, after the end of a running AMRAP
 * (while paused it counts from the pause; amrapReminderDelayMs). Pure.
 */
export function reminderDelaySeconds(log: WorkoutLogDoc, nowMs: number): number {
  return Math.ceil(amrapReminderDelayMs(log, nowMs) / 1000);
}

/** What to do with the AMRAP end notification (fixed id) after the log changed: `at` rounded to the second. */
export type AmrapAlarmChange = { kind: 'keep' } | { kind: 'cancel' } | { kind: 'set'; at: number; seconds: number };

/**
 * The AMRAP end notification for `log` as it is now, against the one set before (`scheduledAt`, null = none). Set
 * while a clock runs; cancelled by a pause (Edit pauses first), the end, a finish, a discard (no log), and while
 * someone else logs the workout (`held`); set again when the clock really starts, or when its end moved (a clock fix,
 * a resume). `keep` when nothing changed, so it is not set again every second. Pure.
 */
export function amrapAlarmChange(scheduledAt: number | null, log: WorkoutLogDoc | null, held: boolean, nowMs: number): AmrapAlarmChange {
  const end = log && !held ? amrapAlarmAt(log, nowMs) : null;
  const at = end === null ? null : Math.round(end / 1000) * 1000;
  if (at === scheduledAt) return { kind: 'keep' };
  if (end === null || at === null) return { kind: 'cancel' };
  return { kind: 'set', at, seconds: Math.max(1, Math.ceil((end - nowMs) / 1000)) };
}

/**
 * What opening the app does to the stored log (the provider's checkStale, after the lock-screen ticks): an AMRAP whose
 * time ran out while closed or locked ends at its real end (no clock fix from the gap; not activity), then a forgotten
 * workout is finished (foregroundCheck), with its note. `finished` says the second happened. Pure.
 */
export function staleCheck(log: WorkoutLogDoc, nowMs: number): { log: WorkoutLogDoc; banner: string | null; finished: boolean } {
  const l = checkAmrapClocks(log, nowMs, 0);
  const checked = foregroundCheck(l, nowMs);
  return checked ? { log: checked.log, banner: checked.banner, finished: true } : { log: l, banner: null, finished: false };
}

/** The AMRAP end notification as the provider drives it: one per app (its id is fixed). */
export type AmrapAlarm = {
  /** Brings the notification in line with the log as stored (amrapAlarmChange). */
  follow(log: WorkoutLogDoc | null, held: boolean, nowMs: number): void;
  /** Back in the foreground: the next follow sets it again from the stored clock. */
  forget(): void;
  /** Sign-out, another user, or notifications cleared. */
  cancel(): void;
};

export function createAmrapAlarm(schedule: (seconds: number) => unknown, cancel: () => unknown): AmrapAlarm {
  let at: number | null = null;
  return {
    follow(log, held, nowMs) {
      const c = amrapAlarmChange(at, log, held, nowMs);
      if (c.kind === 'set') {
        at = c.at;
        schedule(c.seconds);
      } else if (c.kind === 'cancel') {
        at = null;
        cancel();
      }
    },
    forget() {
      at = null;
    },
    cancel() {
      at = null;
      cancel();
    },
  };
}

/**
 * The once-a-second AMRAP check while the app is in the foreground: `wall` is Date.now(), `mono` performance.now().
 * The first call (null `base`: just opened, or back from the background) only takes the baseline, so nothing is fixed
 * from a gap (review 28 Dec); a later one fixes a changed phone clock (over AMRAP_CLOCK_SKEW_MS apart) and takes a new
 * baseline. Then an AMRAP whose time ran out is ended at its real end (checkAmrapClocks). Pure.
 */
export function amrapTick(log: WorkoutLogDoc, base: ClockBaseline | null, wall: number, mono: number): { log: WorkoutLogDoc; base: ClockBaseline } {
  if (!base) return { log: checkAmrapClocks(log, wall, 0), base: { wall, mono } };
  const skew = amrapClockSkew(base, wall, mono);
  if (Math.abs(skew) > AMRAP_CLOCK_SKEW_MS) return { log: checkAmrapClocks(log, wall, skew), base: { wall, mono } };
  return { log: checkAmrapClocks(log, wall, 0), base };
}
