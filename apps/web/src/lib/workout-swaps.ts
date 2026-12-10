// Swap today's workout, as the coach sees it (approved swap mockup, section 3): a log done instead of a planned
// workout reads "Swapped Corrective for Monday Upper", or "Built their own: Hotel gym" with "Lower Body A was planned",
// on the client's Training tab and in Activity. workout_logs.replaces_workout_id has no foreign key (see
// 20261129100000_workout_swap.sql), so the planned workouts' names are read here, in one query.
import type { SupabaseClient } from '@supabase/supabase-js';
import { plannedSwapNote, swapHeadline, type Database, type IsoDate, type PlannedSwapNote } from '@caltracker/shared';

/** The swap columns of a workout_logs row (null on every log that isn't a swap). */
export type SwapColumns = { replaces_workout_id: string | null; swap_kind: string | null };

export type SwapText = { title: string; note: string | null };

/** The names of these planned workouts in the workspace, by id (a deleted one is simply missing). */
export async function loadPlannedNames(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  rows: readonly SwapColumns[],
): Promise<Map<string, string>> {
  const ids = [...new Set(rows.flatMap((r) => (r.replaces_workout_id ? [r.replaces_workout_id] : [])))];
  if (ids.length === 0) return new Map();
  const { data, error } = await supabase.from('workouts').select('id, name').eq('workspace_id', workspaceId).in('id', ids);
  if (error) throw new Error(`Could not load swapped workouts: ${error.message}`);
  return new Map(data.map((w) => [w.id, w.name]));
}

/** The coach's line for a swapped log, or null when the log isn't a swap. */
export function swapText(row: SwapColumns & { name: string }, plannedNames: ReadonlyMap<string, string>): SwapText | null {
  if (!row.replaces_workout_id || (row.swap_kind !== 'past' && row.swap_kind !== 'own')) return null;
  return swapHeadline(row.name, { kind: row.swap_kind, plannedName: plannedNames.get(row.replaces_workout_id) ?? null });
}

/** A planned_swaps row as the coach's calendar needs it: the planned workout and the chosen workout's name. */
export type PlannedSwapRow = { workout_id: string; name: string };

type SwapEntryState = { logId?: string | null; inProgress?: boolean; swapped?: boolean; swappedFor?: string };

/** The planned workout has a log of its own (done or in progress) or a completed swap log: no pending swap shows. */
const settled = (e: SwapEntryState): boolean => !!e.logId || !!e.inProgress || !!e.swapped;

/**
 * Swap today's workout without starting it: a planned workout the client swapped but hasn't done yet gets
 * `swappedFor` (the chosen workout's name). A finished log, the planned workout's own log in progress (`inProgress`)
 * or a completed swap log (`swapped`) always wins, so those get nothing (the stored swap is kept after the swap is
 * saved). Returns new entries; the input is left as it was.
 */
export function applyPlannedSwaps<T extends { id: string } & SwapEntryState>(
  entries: readonly T[],
  rows: readonly PlannedSwapRow[],
): T[] {
  const chosen = new Map(rows.map((r) => [r.workout_id, r.name]));
  return entries.map((e) => {
    const name = chosen.get(e.id);
    return name !== undefined && !settled(e) ? { ...e, swappedFor: name } : e;
  });
}

/**
 * The status for a planned workout the client swapped but hasn't done: the chip ("Swapped · not done yet", or
 * "Swapped · not done" once its day has passed; such a workout is never Missed) and the line "Client swapped to B", or
 * null when there is none. A done workout, its own log in progress or a completed swap log wins. Before the browser
 * knows its today, the day counts as not passed.
 */
export function pendingSwapNote(w: SwapEntryState, date: IsoDate, today: IsoDate | null): PlannedSwapNote | null {
  return !settled(w) && w.swappedFor ? plannedSwapNote(w.swappedFor, date, today ?? date) : null;
}

/** A planned workout's done fields on the calendar (CalendarEntry's), as detachRedoneLogs reads and clears them. */
type DoneEntry = {
  id: string;
  name: string;
  logId?: string | null;
  finishedAt?: string;
  durationS?: number;
  loggedExercises?: number;
  loggedByCoach?: boolean;
  changes?: unknown;
  swapped?: boolean;
};

/** A log moved off its planned workout, shown on the day it finished like one the client added (ClientLogEntry). */
export type MovedLog = { id: string; name: string; finishedAt: string; durationS?: number };

/**
 * #68 (head coach, 10 Dec): a planned workout the client swapped (a completed log replaces it) has had its day. Its own
 * completed log, done later (on another day), is not "done on its day": the workout stays Swapped and that log moves to
 * the day it finished, as one the client added. Every other planned workout keeps its own log (a late catch-up still
 * ticks its day). `logNames`: each done log's own name, by log id.
 */
export function detachRedoneLogs<T extends DoneEntry>(
  entries: readonly T[],
  swappedIds: ReadonlySet<string>,
  logNames: ReadonlyMap<string, string>,
  /** The finish times read for the days on screen ([from, to), ISO): a log outside them stays on its card. */
  window?: { from: string; to: string },
): { entries: T[]; moved: MovedLog[] } {
  const moved: MovedLog[] = [];
  const out = entries.map((e) => {
    if (!e.logId || !e.finishedAt || !swappedIds.has(e.id)) return e;
    if (window && (Date.parse(e.finishedAt) < Date.parse(window.from) || Date.parse(e.finishedAt) >= Date.parse(window.to))) return e;
    moved.push({ id: e.logId, name: logNames.get(e.logId) ?? e.name, finishedAt: e.finishedAt, ...(e.durationS !== undefined ? { durationS: e.durationS } : {}) });
    const rest: T = { ...e, logId: null, loggedByCoach: false, swapped: true };
    delete rest.finishedAt;
    delete rest.durationS;
    delete rest.loggedExercises;
    delete rest.changes;
    return rest;
  });
  return { entries: out, moved };
}
