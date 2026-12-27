// The phone's side of "Any time" workouts (a workout the coach shared with no day), pure so it is unit tested:
// which sessions the list knows about (the server's, with this phone's own copies over them), what a start from the
// list is built from, and what the Workouts tab shows. The rules themselves live in @caltracker/shared (any-time.ts).
import {
  anyTimeStatus,
  anyTimeStatusText,
  plannedCopyForStart,
  sortAnyTime,
  startLogFromWorkout,
  type AnyTimeSession,
  type IsoDate,
  type WorkoutDoc,
  type WorkoutLogDoc,
} from '@caltracker/shared';
import type { LogSource, WorkoutStatus } from './active-log-logic';
import type { ExtraLog } from './extra-logs';
import { planMeta, planTotals } from './workouts-plan';

/** One shared workout as the phone keeps it: its plan (for Preview and Start without signal) and when it was shared. */
export type AnyTimeEntry = { doc: WorkoutDoc; createdAt: string };

/** What the Workouts tab reads and the phone saves for the list. */
export type AnyTimeData = { items: AnyTimeEntry[]; sessions: AnyTimeSession[] };

export const NO_ANY_TIME: AnyTimeData = { items: [], sessions: [] };

/**
 * The sessions of the list: the server's, with this phone's own copies over them, so one just started or finished
 * shows at once and works without signal, and one discarded here goes at once. Oldest copy first; the slot's wins.
 *
 * A log started from Today or the planned day carries no link on the phone (the server adds it when it saves): the link
 * is then the server row's, or before the upload the one of the planned copy it was started from (`linkOf`).
 */
export function sessionsWithLocal(
  server: readonly AnyTimeSession[],
  local: { log: WorkoutLogDoc | null; pending?: readonly WorkoutLogDoc[]; finishedLog?: WorkoutLogDoc | null },
  linkOf: (plannedWorkoutId: string) => string | null = () => null,
): AnyTimeSession[] {
  const byId = new Map(server.map((s) => [s.id, s]));
  for (const doc of [local.finishedLog ?? null, ...(local.pending ?? []), local.log]) {
    if (!doc) continue;
    if (doc.status !== 'in_progress' && doc.status !== 'completed') {
      byId.delete(doc.id);
      continue;
    }
    const row = byId.get(doc.id);
    const link = doc.anyTimeWorkoutId ?? row?.anyTimeWorkoutId ?? (doc.workoutId ? linkOf(doc.workoutId) : null);
    if (!link) continue;
    byId.set(doc.id, {
      id: doc.id,
      anyTimeWorkoutId: link,
      workoutId: doc.workoutId ?? row?.workoutId ?? null,
      status: doc.status,
      startedAt: doc.startedAt,
      finishedAt: doc.finishedAt,
    });
  }
  return [...byId.values()];
}

/** The shared workout each planned copy came from ("Give it a day"), for `sessionsWithLocal`. */
export function copyLinks(planned: ReadonlyArray<{ doc: { id: string }; fromAnyTimeId?: string | null }>): (plannedWorkoutId: string) => string | null {
  const links = new Map(planned.flatMap((w) => (w.fromAnyTimeId ? [[w.doc.id, w.fromAnyTimeId] as const] : [])));
  return (id) => links.get(id) ?? null;
}

/**
 * Today's planned copy of an item, still to do, whichever week the tab shows: `planned` must hold today's workouts (the
 * week on screen may not). Null when it is done, going, or swapped (`swapped`: planned workout ids).
 */
export function todaysCopy(p: {
  planned: ReadonlyArray<{ doc: { id: string }; scheduledOn: IsoDate; fromAnyTimeId?: string | null }>;
  statuses: Readonly<Record<string, WorkoutStatus>>;
  swapped: Readonly<Record<string, unknown>>;
  today: IsoDate;
}): (itemId: string) => { id: string } | null {
  const copies = p.planned.map((w) => ({ id: w.doc.id, scheduledOn: w.scheduledOn, fromAnyTimeId: w.fromAnyTimeId ?? null }));
  const logs = Object.entries(p.statuses).map(([workoutId, s]) => ({ workoutId, status: s.kind === 'done' ? ('completed' as const) : ('in_progress' as const) }));
  return (itemId) => plannedCopyForStart(itemId, copies, logs, p.swapped, p.today);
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
 * What Start on a shared workout's Preview uses: what is on screen when that is the shared workout, or its planned copy
 * on the copy's own day. Anything else on screen (a copy whose day is over or that was done meanwhile) is not used: the
 * shared workout is read instead. Null when it can't be read; the wrong exercises are never started.
 */
export async function sharedStart(p: {
  itemId: string;
  shown: WorkoutDoc;
  /** The planned copy on screen that may still be used (previewCopy), or null. */
  copyId: string | null;
  openedOn: IsoDate;
  today: IsoDate;
  readItem: () => Promise<WorkoutDoc | null>;
}): Promise<{ plan: WorkoutDoc; copyId: string | null } | null> {
  if (p.shown.id === p.itemId) return { plan: p.shown, copyId: null };
  if (p.copyId === p.shown.id && p.openedOn === p.today) return { plan: p.shown, copyId: p.copyId };
  const own = await p.readItem().catch(() => null);
  return own ? { plan: own, copyId: null } : null;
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
