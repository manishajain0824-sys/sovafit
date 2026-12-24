// "Any time" workouts: a workout the coach shared with a client without a day (one undated `workouts` row with
// any_time = true). Each session is an ordinary workout_logs row that names the item in any_time_workout_id. These are
// the pure rules both the phone and the web read: the list's order and status words, which planned copy a session
// started from the list belongs to, and when a coach may share or take back. No network, no React.
import { diffDays, localDateOf, type IsoDate } from '../dates/dates';
import { formatNearDay } from '../dates/format';
import type { LogStatus } from '../logs/schema';

/** What the rules need of a shared item (the phone's and the web's own rows both fit). */
export type AnyTimeItem = {
  id: string;
  name: string;
  /** When it was shared (workouts.created_at). */
  createdAt: string;
  takenBackAt?: string | null;
};

/** A session of the item: a log that names it. `workoutId` is set when the server matched it to a planned day. */
export type AnyTimeSession = {
  id: string;
  anyTimeWorkoutId: string | null;
  workoutId: string | null;
  status: LogStatus;
  startedAt: string;
  finishedAt: string | null;
};

/** A planned workout that may be a copy made by "Give it a day". */
export type AnyTimePlannedCopy = {
  id: string;
  scheduledOn: IsoDate;
  fromAnyTimeId?: string | null;
};

/** The list: newest shared first, taken-back items left out. A finished session never changes the order. */
export function sortAnyTime<T extends AnyTimeItem>(items: readonly T[]): T[] {
  return items
    .filter((i) => !i.takenBackAt)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
}

export type AnyTimeStatus =
  | { kind: 'not_started' }
  | { kind: 'in_progress'; logId: string; times: number; lastAt: string | null }
  | { kind: 'done'; times: number; lastAt: string };

/** Not started / In progress / Done n times with the last finish. Discarded sessions never count. */
export function anyTimeStatus(itemId: string, sessions: readonly AnyTimeSession[]): AnyTimeStatus {
  const mine = sessions.filter((s) => s.anyTimeWorkoutId === itemId);
  const done = mine.filter((s) => s.status === 'completed' && s.finishedAt !== null);
  const lastAt = done.reduce<string | null>((best, s) => (best === null || (s.finishedAt ?? '') > best ? s.finishedAt : best), null);
  const going = mine.find((s) => s.status === 'in_progress');
  if (going) return { kind: 'in_progress', logId: going.id, times: done.length, lastAt };
  if (lastAt === null) return { kind: 'not_started' };
  return { kind: 'done', times: done.length, lastAt };
}

/** The row's status line: null, "In progress", or "✓ Done 2 times · Last: today". */
export function anyTimeStatusText(status: AnyTimeStatus, today: IsoDate, timeZone?: string): string | null {
  if (status.kind === 'not_started') return null;
  if (status.kind === 'in_progress') return 'In progress';
  const times = `${status.times} ${status.times === 1 ? 'time' : 'times'}`;
  return `✓ Done ${times} · Last: ${formatNearDay(localDateOf(status.lastAt, timeZone), today)}`;
}

/** The Preview's small line over the title: "ANY TIME", plus " · LAST DONE TODAY" once done today. Never an empty date. */
export function anyTimeEyebrow(lastAt: string | null, today: IsoDate, timeZone?: string): string {
  return lastAt !== null && localDateOf(lastAt, timeZone) === today ? 'ANY TIME · LAST DONE TODAY' : 'ANY TIME';
}

type CopyLog = { workoutId: string | null; status: LogStatus };

/** A planned copy that has not been started: no finished or going log of it. */
function undone(copyId: string, logs: readonly CopyLog[]): boolean {
  return !logs.some((l) => l.workoutId === copyId && (l.status === 'completed' || l.status === 'in_progress'));
}

/**
 * The planned copy (made by "Give it a day") of this item on `day`, still to do: a session started from the list that
 * day belongs to it, so the day is ticked and never missed. Not a copy that is done or going, or one swapped for
 * another workout (`swaps` is keyed by planned workout id). The first by id when there are several.
 */
export function plannedCopyForStart<P extends AnyTimePlannedCopy>(
  itemId: string,
  planned: readonly P[],
  logs: readonly CopyLog[],
  swaps: Readonly<Record<string, unknown>>,
  day: IsoDate,
): P | null {
  const found = planned
    .filter((p) => p.fromAnyTimeId === itemId && p.scheduledOn === day && undone(p.id, logs) && !(p.id in swaps))
    .sort((a, b) => a.id.localeCompare(b.id));
  return found[0] ?? null;
}

/** "Also planned for …": the earliest copy of the item from `today` on that is not done; null when there is none. */
export function nextPlannedDay(itemId: string, planned: readonly AnyTimePlannedCopy[], logs: readonly CopyLog[], today: IsoDate): IsoDate | null {
  const days = planned
    .filter((p) => p.fromAnyTimeId === itemId && diffDays(today, p.scheduledOn) >= 0 && undone(p.id, logs))
    .map((p) => p.scheduledOn)
    .sort();
  return days[0] ?? null;
}

/** Take back is allowed any time except while a session of the item is going. */
export function canTakeBack(itemId: string, sessions: readonly AnyTimeSession[]): boolean {
  return !sessions.some((s) => s.anyTimeWorkoutId === itemId && s.status === 'in_progress');
}

/** A library workout can be shared with a client once: "Already has it" until it is taken back (done or not). */
export function canShare(items: ReadonlyArray<{ sourceWorkoutId: string | null; takenBackAt?: string | null }>, libraryWorkoutId: string): boolean {
  return !items.some((i) => i.sourceWorkoutId === libraryWorkoutId && !i.takenBackAt);
}
