// A workout the client added to a coming rest day (client_added_workouts), on the phone: which cards show, what they
// say, how one is started, and the words of the sheet, the alert and every refusal. The rules shared with the website
// (when one shows, what it is) are @caltracker/shared's workouts/added. Pure, so it is unit tested; added-workouts-api.ts
// reads and writes.
import {
  addedWorkoutRefusal,
  addedWorkoutState,
  addedWorkoutVisible,
  diffDays,
  emptyLog,
  formatPlainLongWeekday,
  formatPlainWeekday,
  type AddedSourceKind,
  type IsoDate,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import { isPausedRefusal } from './access';
import type { LogSource } from './active-log-logic';
import type { LocalLogs } from './extra-logs';
import { coachPlanStart, exerciseCountLabel, pastStart, swapCardView, type PlannedSwap, type SwapCardView, type SwapSource } from './workout-swap-logic';

/** `sourceId`: the coach's planned workout or the finished log it points at; null for "Build my own". */
export type AddedWorkout = { id: string; day: IsoDate; kind: AddedSourceKind; sourceId: string | null; name: string; logId: string | null };

const KINDS: readonly unknown[] = ['past', 'coach', 'blank'];

/** A saved row that can be trusted (the phone's copies are read leniently). */
export function isAddedWorkout(v: unknown): v is AddedWorkout {
  const a = v as AddedWorkout;
  return (
    typeof v === 'object' &&
    v !== null &&
    typeof a.id === 'string' &&
    typeof a.day === 'string' &&
    KINDS.includes(a.kind) &&
    (a.kind === 'blank' ? a.sourceId === null : typeof a.sourceId === 'string') &&
    typeof a.name === 'string' &&
    (a.logId === null || typeof a.logId === 'string')
  );
}

/** A row of client_added_workouts, or null when it is not one this build knows. */
export function addedFromRow(row: unknown): AddedWorkout | null {
  if (typeof row !== 'object' || row === null) return null;
  const r = row as Record<string, unknown>;
  const a = { id: r.id, day: r.day, kind: r.source_kind, sourceId: r.source_id ?? null, name: r.name, logId: r.log_id ?? null };
  return isAddedWorkout(a) ? a : null;
}

/**
 * What is known of them. 'unread': being read. 'failed': the first read failed or is slow and there is no saved copy, so a
 * day without any is not a rest day either. `rows` may already hold one added here.
 */
export type AddedRead = { state: 'unread' | 'failed' | 'read'; rows: readonly AddedWorkout[] };
export const ADDED_UNREAD: AddedRead = { state: 'unread', rows: [] };
export const addedReadOk = (rows: readonly AddedWorkout[]): AddedRead => ({ state: 'read', rows });
/** The phone's saved copy stands in until the server's; null: there is none. */
export const addedReadSaved = (r: AddedRead, saved: readonly AddedWorkout[] | null): AddedRead => (saved && r.state !== 'read' ? addedReadOk(saved) : r);
export const addedReadFailed = (r: AddedRead): AddedRead => (r.state === 'read' ? r : { ...r, state: 'failed' });
/** A change made here. It says nothing about the rows that weren't read yet. */
export const addedChanged = (r: AddedRead, next: (rows: readonly AddedWorkout[]) => AddedWorkout[]): AddedRead => ({ ...r, rows: next(r.rows) });

/** What a day with no workouts is: a rest day only once it is known that the client added nothing to it. */
export function emptyDayView(p: { state: AddedRead['state']; day: IsoDate; today: IsoDate }): 'rest' | 'waiting' | 'failed' {
  if (p.day < p.today || p.state === 'read') return 'rest';
  return p.state === 'failed' ? 'failed' : 'waiting';
}

/** The logs this phone started from an added workout, by the added workout's id: kept after the log has uploaded and left. */
export type StartedAdded = Readonly<Record<string, string>>;
const STARTED_MAX = 40;

export function parseStarted(raw: string | null): StartedAdded {
  if (raw === null) return {};
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

export function nextStarted(all: StartedAdded, addedId: string, logId: string): StartedAdded {
  const rest = Object.entries(all).filter(([id]) => id !== addedId);
  return Object.fromEntries([...rest, [addedId, logId] as [string, string]].slice(-STARTED_MAX));
}

/**
 * A session being opened again names its added workout again: the server's copy of a log doesn't say which one it came
 * from, and a discarded one was unlinked there. Without it the card would wait beside the session, to be started twice.
 */
export function withAddedLink(log: WorkoutLogDoc, started: StartedAdded): WorkoutLogDoc {
  if (log.addedWorkoutId) return log;
  const addedId = Object.keys(started).find((id) => started[id] === log.id);
  return addedId === undefined ? log : { ...log, addedWorkoutId: addedId };
}

/** The sessions discarded on this phone that are still on it. */
export const discardedHere = (local: LocalLogs): ReadonlySet<string> => new Set(localDocs(local).filter((d) => d.status === 'discarded').map((d) => d.id));

/**
 * Which discarded sessions to keep in mind once new rows are here. `still`: the ones on the phone when that read began, so
 * the server may not have heard of them. Another one the rows still name was not dropped after all: the server knows.
 */
export function keptDiscards(discarded: ReadonlySet<string>, fresh: readonly AddedWorkout[], still: ReadonlySet<string>): ReadonlySet<string> {
  const linked = new Set(fresh.flatMap((r) => r.logId ?? []));
  return new Set([...discarded].filter((id) => still.has(id) || !linked.has(id)));
}

/** The same without the ones opened again here: a copy on the phone that is not discarded says so, before and after its upload. */
export function withoutReopened(discarded: ReadonlySet<string>, local: LocalLogs): ReadonlySet<string> {
  const live = new Set(localDocs(local).filter((d) => d.status !== 'discarded').map((d) => d.id));
  return [...discarded].some((id) => live.has(id)) ? new Set([...discarded].filter((id) => !live.has(id))) : discarded;
}

const localDocs = (local: LocalLogs): WorkoutLogDoc[] => [local.finishedLog ?? null, ...(local.pending ?? []), local.log].filter((d): d is WorkoutLogDoc => d !== null);

/**
 * The added workouts still to do, for the client's own `today`: online, offline and after midnight alike, as the saved
 * rows go through the same rule. Its session takes over once started. A session discarded here brings it back before the
 * server has heard. `started` and `logIds` (the sessions that show, extrasForDays): the server links a session to its row
 * in a step that may fail without failing the save, so a row it calls unstarted is still done when the session this phone
 * started from it shows.
 */
export function addedToShow(
  rows: readonly AddedWorkout[],
  p: {
    today: IsoDate;
    local: LocalLogs;
    started: StartedAdded;
    logIds: ReadonlySet<string>;
    /** Sessions discarded here that have left the phone since the rows were read (keptDiscards). */
    discarded?: ReadonlySet<string>;
  },
): AddedWorkout[] {
  const docs = localDocs(p.local);
  const dropped = new Set([...withoutReopened(p.discarded ?? new Set(), p.local), ...discardedHere(p.local)]);
  return rows.flatMap((r) => {
    const row = r.logId !== null && dropped.has(r.logId) ? { ...r, logId: null } : r;
    const startedAs = p.started[row.id];
    if (startedAs !== undefined && p.logIds.has(startedAs) && !dropped.has(startedAs)) return [];
    return addedWorkoutVisible(row, p.today, docs) ? [row] : [];
  });
}

/** What Start builds the log from: the coach's workout, the past one again, or a blank one with its name. */
export type AddedStartFrom = SwapSource | { kind: 'blank'; name: string };

/**
 * An ordinary log of the client's (no planned workout, nothing "Swapped") that names the added workout it came from, so
 * the save links the two.
 */
export function addedStart(addedId: string, from: AddedStartFrom): { source: LogSource; variant: 'empty' | 'repeat_past' | 'coach_plan' } {
  const { source, variant } =
    from.kind === 'coach'
      ? { source: coachPlanStart(from.doc, null).source, variant: 'coach_plan' as const }
      : from.kind === 'past'
        ? { source: pastStart(from.log, null, from.usable).source, variant: 'repeat_past' as const }
        : { source: { build: (makeId: () => string, at: string) => emptyLog(from.name, makeId, at) }, variant: 'empty' as const };
  if (typeof source === 'string' || !('build' in source)) throw new Error('an added workout starts from a builder');
  return { source: { build: (makeId, at) => ({ ...source.build(makeId, at), workoutId: null, addedWorkoutId: addedId }) }, variant };
}

/** The workout it points at, in the shape the swap reads take (same sources, same copies). Null for a blank one. */
export function addedSourceRef(a: AddedWorkout): PlannedSwap | null {
  if (a.kind === 'blank' || a.sourceId === null) return null;
  return { workoutId: a.id, sourceKind: a.kind, sourceId: a.sourceId, name: a.name };
}

/** `counts`: its exercises and sets once read, in the shape a chosen swap's card takes. */
export type AddedCardView = { name: string; line: string | null; canView: boolean; canStart: boolean; counts: SwapCardView };

/** `source`: what it points at; null when that is gone, undefined while not read yet (its name shows meanwhile). */
export function addedCardView(a: AddedWorkout, source: SwapSource | null | undefined): AddedCardView {
  const state = addedWorkoutState(a.kind, source !== null);
  const base = { name: a.name, counts: { name: a.name, exercises: null, sets: null, exerciseIds: [] } };
  if (state === 'blank') return { ...base, line: 'Add exercises when you start it.', canView: false, canStart: true };
  if (state === 'deleted') return { ...base, line: 'The original workout was deleted.', canView: false, canStart: false };
  const ref = addedSourceRef(a);
  const counts = ref && source ? swapCardView(ref, source) : base.counts;
  return { name: a.name, line: counts.exercises !== null ? exerciseCountLabel(counts.exercises) : null, canView: true, canStart: true, counts };
}

export type AddedPreviewRoute = { pathname: '/plan/[id]'; params: { id: string; added: string; source?: 'past' } };

/** View: the workout it points at, as the usual Preview. Null for "Build my own" (nothing in it yet). */
export function addedPreviewRoute(a: AddedWorkout): AddedPreviewRoute | null {
  if (a.kind === 'blank' || a.sourceId === null) return null;
  return { pathname: '/plan/[id]', params: { id: a.sourceId, added: a.id, ...(a.kind === 'past' ? { source: 'past' as const } : {}) } };
}

export type AddedPreviewAction = { kind: 'continue' | 'summary'; logId: string } | { kind: 'start' } | { kind: 'later'; day: IsoDate } | { kind: 'none' };

/** The Preview's footer: its session once started, Start on its own day only, nothing once it was removed or is over. */
export function addedPreviewAction(p: {
  row: AddedWorkout | null;
  /** Whether its card still shows (addedToShow). */
  visible: boolean;
  log: { id: string; status: 'in_progress' | 'completed' } | null;
  today: IsoDate;
}): AddedPreviewAction {
  if (p.log) return { kind: p.log.status === 'completed' ? 'summary' : 'continue', logId: p.log.id };
  if (!p.row || !p.visible) return { kind: 'none' };
  return p.row.day <= p.today ? { kind: 'start' } : { kind: 'later', day: p.row.day };
}

/** The session started from an added workout: the phone's own, else the one the server linked, else the one remembered. */
export function addedLogId(a: AddedWorkout, local: LocalLogs, started: StartedAdded): string | null {
  const own = localDocs(local).filter((d) => d.addedWorkoutId === a.id && d.status !== 'discarded').at(-1);
  return own?.id ?? a.logId ?? started[a.id] ?? null;
}

/** The days the server takes one on: tomorrow to four weeks ahead. */
const ADD_MAX_DAYS = 28;
export function canAddTo(day: IsoDate, today: IsoDate): boolean {
  const ahead = diffDays(today, day);
  return ahead > 0 && ahead <= ADD_MAX_DAYS;
}

/** A trade of two days, shown before the server answers: unstarted ones move with their day, as swap_workout_days does. */
export function addedWithTrade(rows: readonly AddedWorkout[], a: IsoDate, b: IsoDate): AddedWorkout[] {
  return rows.map((r) => (r.logId !== null ? r : r.day === a ? { ...r, day: b } : r.day === b ? { ...r, day: a } : r));
}

// Words (approved 24 Dec 2026).

export function addSheetCopy(day: IsoDate) {
  const on = formatPlainLongWeekday(day);
  return {
    title: `Add a workout to ${on}`,
    intro: `It waits on ${on} until you start it. Your coach can see it.`,
    ownHint: 'Add exercises when you start it',
    ownIntro: `A blank workout for ${on}. You add the exercises when you start it.`,
    ownButton: `Add to ${on}`,
    pickFirst: 'Pick a workout',
  };
}

export const captionFor = (name: string, day: IsoDate): string => `Add ${name} to ${formatPlainLongWeekday(day)}`;
export const addedUndoMessage = (name: string, day: IsoDate): string => `Added ${name} to ${formatPlainWeekday(day)}`;

/** `others`: how many other workouts are on that day (then it does not become a rest day). */
export function removeAlert(name: string, day: IsoDate, others: number): { title: string; message: string | undefined } {
  const on = formatPlainLongWeekday(day);
  return { title: `Remove ${name} from ${on}?`, message: others > 0 ? undefined : `${on} becomes a rest day again.` };
}

/** The days, or what the client added to them, couldn't be read (the sheet's own words for its lists). */
export const WORKOUTS_UNREAD = 'Couldn’t load your workouts. Check your connection and try again.';

const PAUSED = 'Your account is paused, so workouts can’t be changed. Please contact your coach.';
type Refusal = { code?: string | null; hint?: string | null };

const ADD_WORDS: Record<string, string> = {
  swap_off: 'Your coach has turned this off, so you can’t add a workout.',
  source: 'That workout can’t be added any more. Pick another one.',
  day: 'You can only add a workout to a day in the next 4 weeks.',
  not_empty: 'That day already has a workout.',
  name: 'Give your workout a name of up to 100 characters.',
  limit: 'You’ve added a lot of workouts. Start or remove one, or try again tomorrow.',
  removed: 'That workout was just removed. Add it again.',
};

/** Why an add failed, in the client's words. No signal and anything unknown read as "couldn't, try again". */
export function addRefusalText(e: unknown): string {
  const r = (e ?? {}) as Refusal;
  if (isPausedRefusal(e) || r.hint === 'client_paused') return PAUSED;
  const known = r.hint ? ADD_WORDS[r.hint] : undefined;
  if (known) return known;
  if (r.code === '42501') return 'You can’t add workouts with this account. Ask your coach.';
  return 'Couldn’t add the workout. Check your connection and try again.';
}

/** Why a remove (or Undo) failed. */
export function removeRefusalText(e: unknown): string {
  const r = (e ?? {}) as Refusal;
  if (isPausedRefusal(e)) return PAUSED;
  switch (addedWorkoutRefusal(r)) {
    case 'client_paused':
      return PAUSED;
    case 'added_started':
      return 'You already started this workout, so it can’t be removed.';
    case 'added_removed':
      return 'This workout was already removed.';
    case 'added_not_allowed':
      return 'You can’t remove this workout. Ask your coach.';
    default:
      return 'Couldn’t remove the workout. Check your connection and try again.';
  }
}

export type AddPick = { day: IsoDate; kind: AddedSourceKind; sourceId: string | null; name: string };

/**
 * Adds with one id per pick: a second tap while the first is on its way sends nothing (null), and a retry after a lost
 * answer sends the same id, which the server answers with the workout already added. A fresh id after it worked, or when
 * the old one was removed.
 */
export function addPicker(send: (id: string, pick: AddPick) => Promise<AddedWorkout>, makeId: () => string): (pick: AddPick) => Promise<AddedWorkout | null> {
  let busy = false;
  let last: { key: string; id: string } | null = null;
  return async (pick) => {
    if (busy) return null;
    busy = true;
    const key = JSON.stringify([pick.day, pick.kind, pick.sourceId, pick.name]);
    if (last?.key !== key) last = { key, id: makeId() };
    try {
      const row = await send(last.id, pick);
      last = null;
      return row;
    } catch (e) {
      if ((e as Refusal | null)?.hint === 'removed') last = null;
      throw e;
    } finally {
      busy = false;
    }
  };
}
