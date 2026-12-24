// The phone's side of "Any time" workouts (a workout the coach shared with no day), pure so it is unit tested:
// which sessions the list knows about (the server's, with this phone's own copies over them), what a start from the
// list is built from, and what the Workouts tab shows. The rules themselves live in @caltracker/shared (any-time.ts).
import {
  anyTimeStatus,
  anyTimeStatusText,
  sortAnyTime,
  startLogFromWorkout,
  type AnyTimeSession,
  type IsoDate,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import type { LogSource } from './active-log-logic';
import type { ExtraLog } from './extra-logs';
import { planMeta, planTotals } from './workouts-plan';

/** One shared workout as the phone keeps it: its plan (for Preview and Start without signal) and when it was shared. */
export type AnyTimeEntry = { doc: WorkoutDoc; createdAt: string };

/** What the Workouts tab reads and the phone saves for the list. */
export type AnyTimeData = { items: AnyTimeEntry[]; sessions: AnyTimeSession[] };

export const NO_ANY_TIME: AnyTimeData = { items: [], sessions: [] };

/** A log on this phone as a session of the list (null for one that does not name an item, or a discarded one). */
function sessionOf(doc: WorkoutLogDoc): AnyTimeSession | null {
  if (!doc.anyTimeWorkoutId || (doc.status !== 'in_progress' && doc.status !== 'completed')) return null;
  return {
    id: doc.id,
    anyTimeWorkoutId: doc.anyTimeWorkoutId,
    workoutId: doc.workoutId,
    status: doc.status,
    startedAt: doc.startedAt,
    finishedAt: doc.finishedAt,
  };
}

/**
 * The sessions of the list: the server's, with this phone's own copies over them, so one just started or finished
 * shows at once and works without signal, and one discarded here goes at once. Oldest copy first; the slot's wins.
 */
export function sessionsWithLocal(
  server: readonly AnyTimeSession[],
  local: { log: WorkoutLogDoc | null; pending?: readonly WorkoutLogDoc[]; finishedLog?: WorkoutLogDoc | null },
): AnyTimeSession[] {
  const byId = new Map(server.map((s) => [s.id, s]));
  for (const doc of [local.finishedLog ?? null, ...(local.pending ?? []), local.log]) {
    if (!doc) continue;
    const s = sessionOf(doc);
    if (s) byId.set(doc.id, s);
    else if (doc.anyTimeWorkoutId || byId.has(doc.id)) byId.delete(doc.id);
  }
  return [...byId.values()];
}

/**
 * The planned copy a Preview opened from the list may still use, or null: never one already done (coming Back to the
 * Preview after finishing), swapped for something else, or of an earlier day (the Preview left open past midnight). A
 * second go is then an ordinary session of the shared workout, not a second log on the same planned day.
 */
export function previewCopy(p: {
  copyId: string | null;
  sessions: readonly AnyTimeSession[];
  /** The copy's own log is known to be done. */
  done: boolean;
  swapped: boolean;
  openedOn: IsoDate;
  today: IsoDate;
}): string | null {
  if (!p.copyId || p.done || p.swapped || p.openedOn !== p.today) return null;
  return p.sessions.some((s) => s.workoutId === p.copyId && s.status === 'completed') ? null : p.copyId;
}

/**
 * What "Start workout" on a list item builds the log from: the planned copy's own exercises when today has one still to
 * do (so the day is ticked and nothing reads as a change), else the shared workout's. The log keeps the link to the item
 * either way, and never stores the item as its planned workout.
 */
export function anyTimeStart(itemId: string, plan: WorkoutDoc, copyId: string | null): LogSource {
  return { build: (makeId, at) => ({ ...startLogFromWorkout(plan, makeId, at), workoutId: copyId, anyTimeWorkoutId: itemId }) };
}

export type AnyTimeRowView = {
  id: string;
  name: string;
  /** "4 exercises" */
  meta: string;
  /** "In progress", "✓ Done 2 times · Last: today", or null. */
  statusText: string | null;
  tone: 'done' | 'going' | null;
  logId: string | null;
  /** Today's planned copy of this item, still to do: Preview and Start use its exercises. */
  copyId: string | null;
};

/** The list's rows, newest shared first. A finished session never changes the order. */
export function anyTimeRows(
  data: AnyTimeData,
  copyOf: (itemId: string) => { id: string } | null,
  today: IsoDate,
  timeZone?: string,
): AnyTimeRowView[] {
  const byId = new Map(data.items.map((e) => [e.doc.id, e]));
  return sortAnyTime(data.items.map((e) => ({ id: e.doc.id, name: e.doc.name, createdAt: e.createdAt }))).flatMap((item) => {
    const entry = byId.get(item.id);
    if (!entry) return [];
    const status = anyTimeStatus(item.id, data.sessions);
    return [
      {
        id: item.id,
        name: entry.doc.name,
        meta: planMeta(planTotals(entry.doc), false),
        statusText: anyTimeStatusText(status, today, timeZone),
        tone: status.kind === 'done' ? ('done' as const) : status.kind === 'in_progress' ? ('going' as const) : null,
        logId: status.kind === 'in_progress' ? status.logId : null,
        copyId: copyOf(item.id)?.id ?? null,
      },
    ];
  });
}

/** An in-progress list session is shown by the Resume bar and its row, not also as an extra card on its day. */
export function visibleExtras(extras: readonly ExtraLog[]): ExtraLog[] {
  return extras.filter((x) => !(x.anyTimeWorkoutId && x.status === 'in_progress'));
}

/** The Preview's counts line for an item: "4 exercises · 11 sets", with no date (an item has none). */
export function anyTimeMeta(doc: Pick<WorkoutDoc, 'blocks'>): string {
  return planMeta(planTotals(doc), true).replace(/ /g, '\u00A0');
}

/**
 * The summary's "Changes from the plan" is hidden for a session of the list that a planned day has taken in: the server
 * may have matched it after the phone started it from the shared workout's own exercises, and a comparison with the
 * day's copy would show changes that were never made.
 */
export function showsPlanChanges(log: Pick<WorkoutLogDoc, 'workoutId' | 'anyTimeWorkoutId'>): boolean {
  return !(log.anyTimeWorkoutId && log.workoutId);
}
