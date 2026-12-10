// Where the Workouts tab shows a planned workout's own log when that workout was also swapped (#68, head coach 10 Dec).
//
// A planned workout W done as a swap (a log replaces it) has had its day: W's card says "Swapped" and shows the log done
// instead. If W itself is then also logged (started later, from its preview, on another day), that log is not "W done
// on W's day": it is what the client did on the day it finished. Keyed by its planned workout it used to land on W's
// card ("Swapped" and "Done ✓ 1h10" at once) while the day it was really done still offered Start.
//
// Here such a log moves to the day it finished (else started), in the phone's zone: it stands in for that day's
// planned workout that has neither a log nor a swap (the card says "Swapped for <name>", no Start), or, with none, it
// shows as an extra workout on that day. Every other log keeps its planned workout's day (a late catch-up of an
// unswapped workout still ticks its own day).
import type { IsoDate } from '@caltracker/shared';
import type { WorkoutStatus } from './active-log-logic';
import { extraLogDay, type ExtraLog } from './extra-logs';
import type { SwapLog } from './workout-swap-logic';

/** A planned workout's own log, with its times (the server's LogForDay, or the phone's copy). */
export type PlannedLog = {
  id: string;
  workoutId: string | null;
  status: string;
  name: string;
  startedAt: string;
  finishedAt: string | null;
  lastActivityAt: string;
};

export type Placed = {
  statuses: Record<string, WorkoutStatus>;
  swaps: Record<string, SwapLog>;
  /** Logs moved off their planned workout that no planned workout of their day stands for: extra workouts. */
  extras: ExtraLog[];
};

export function placeRedoneLogs(p: {
  week: ReadonlyArray<{ id: string; scheduledOn: IsoDate }>;
  statuses: Readonly<Record<string, WorkoutStatus>>;
  swaps: Readonly<Record<string, SwapLog>>;
  logs: readonly PlannedLog[];
  /** The days on screen: a log done outside them stays on its own card (no other week reads it). */
  from: IsoDate;
  to: IsoDate;
  timeZone?: string;
}): Placed {
  const statuses = { ...p.statuses };
  const swaps = { ...p.swaps };
  const byId = new Map(p.logs.map((l) => [l.id, l]));
  const moved: (PlannedLog & { status: 'in_progress' | 'completed' })[] = [];
  for (const w of p.week) {
    const own = statuses[w.id];
    // Only a finished swap has had the day (as the coach web counts it); one still in progress doesn't.
    if (!own || swaps[w.id]?.status !== 'completed') continue;
    const log = byId.get(own.logId);
    // Without its times it can't be placed: it stays where it was rather than vanish.
    if (!log || (log.status !== 'in_progress' && log.status !== 'completed')) continue;
    // Done on a day outside the week on screen: no week would show it there, so it stays on its card.
    const day = extraLogDay(log, p.timeZone);
    if (day < p.from || day > p.to) continue;
    delete statuses[w.id];
    moved.push({ ...log, status: log.status });
  }
  moved.sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id));
  const extras: ExtraLog[] = [];
  for (const log of moved) {
    const day = extraLogDay(log, p.timeZone);
    const stands = p.week.find((w) => w.scheduledOn === day && !statuses[w.id] && !swaps[w.id]);
    if (stands) swaps[stands.id] = { logId: log.id, name: log.name, kind: 'past', status: log.status };
    else
      extras.push({
        id: log.id,
        name: log.name,
        status: log.status,
        startedAt: log.startedAt,
        finishedAt: log.finishedAt,
        lastActivityAt: log.lastActivityAt,
      });
  }
  return { statuses, swaps, extras };
}

/**
 * The planned workout's own logs to place: the server's, with the phone's copies over them (newer), discarded ones
 * dropped.
 */
export function plannedLogs(server: readonly PlannedLog[], local: ReadonlyArray<PlannedLog | null>): PlannedLog[] {
  const byId = new Map(server.map((l) => [l.id, l]));
  for (const l of local) if (l?.workoutId) byId.set(l.id, l);
  return [...byId.values()].filter((l) => l.status === 'in_progress' || l.status === 'completed');
}
