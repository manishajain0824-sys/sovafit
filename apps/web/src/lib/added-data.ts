import type { SupabaseClient } from '@supabase/supabase-js';
import {
  LOG_TREE_SELECT,
  WORKOUT_TREE_SELECT,
  addedWorkoutPlan,
  addedWorkoutRows,
  addedWorkoutState,
  logRowToDoc,
  workoutPreview,
  workoutRowToDoc,
  type AddedSourceKind,
  type AddedWorkoutLine,
  type AddedWorkoutState,
  type Database,
  type IsoDate,
  type LogTreeRow,
  type UnitsLike,
  type WorkoutDoc,
  type WorkoutPreview,
  type WorkoutTreeRow,
} from '@caltracker/shared';
import { reportClientError } from '@/lib/analytics/client';

// The workouts a client added to their coming rest days, for the coach's calendar: their own read (they are not
// `workouts` rows), with what each one points at. One that was started is left out: its log has its own card. The rules
// are in packages/shared added.ts.

type AddedRow = { id: string; day: string; source_kind: string; source_id: string | null; name: string };
type Plan = Pick<WorkoutDoc, 'blocks'>;

/** One added workout, with its exercises to read ("3 × 45 sec") and the calendar card's preview. */
export type AddedWorkoutEntry = {
  id: string;
  name: string;
  date: IsoDate;
  state: AddedWorkoutState;
  lines: AddedWorkoutLine[];
  preview: WorkoutPreview | null;
};

/** The card has room for more names than the calendar's three; the line is cut where it ends. */
const PREVIEW_NAMES = 6;

/** Rows and the plans they point at (by source id) to entries. Pure: the reads are in loadAddedWorkouts. */
export function toAddedEntries(rows: readonly AddedRow[], plans: ReadonlyMap<string, Plan>, units: UnitsLike): AddedWorkoutEntry[] {
  return rows.map((r) => {
    const plan = r.source_id === null ? undefined : plans.get(r.source_id);
    return {
      id: r.id,
      name: r.name,
      date: r.day,
      state: addedWorkoutState(r.source_kind as AddedSourceKind, plan !== undefined),
      lines: plan ? addedWorkoutRows(plan, units) : [],
      preview: plan ? workoutPreview(plan, units, PREVIEW_NAMES) : null,
    };
  });
}

/** The client's added workouts still to start (at most 14 can wait, so no range), oldest day first. */
export async function loadAddedWorkouts(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string, units: UnitsLike): Promise<AddedWorkoutEntry[]> {
  const added = await supabase
    .from('client_added_workouts')
    .select('id, day, source_kind, source_id, name')
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .is('log_id', null)
    .is('removed_at', null)
    .order('day')
    .order('created_at')
    .order('id');
  if (added.error) throw new Error(`Could not load workouts the client added: ${added.error.message}`);
  const idsOf = (kind: AddedSourceKind) => [...new Set(added.data.flatMap((r) => (r.source_kind === kind && r.source_id ? [r.source_id] : [])))];
  const [coachIds, pastIds] = [idsOf('coach'), idsOf('past')];
  const [workouts, logs] = await Promise.all([
    coachIds.length ? supabase.from('workouts').select(WORKOUT_TREE_SELECT).eq('workspace_id', workspaceId).in('id', coachIds) : null,
    pastIds.length ? supabase.from('workout_logs').select(LOG_TREE_SELECT).eq('workspace_id', workspaceId).eq('client_id', clientId).in('id', pastIds) : null,
  ]);
  // A failed read must not say "The original workout was deleted."
  if (workouts?.error) throw new Error(`Could not load the workouts a client picked: ${workouts.error.message}`);
  if (logs?.error) throw new Error(`Could not load the sessions a client picked: ${logs.error.message}`);
  // Both select strings are built by concatenation, so supabase-js cannot infer their shape.
  const plans = new Map<string, Plan>([
    ...((workouts?.data ?? []) as unknown as WorkoutTreeRow[]).map((w) => [w.id, workoutRowToDoc(w)] as const),
    ...((logs?.data ?? []) as unknown as LogTreeRow[]).map((l) => [l.id, addedWorkoutPlan(logRowToDoc(l))] as const),
  ]);
  return toAddedEntries(added.data, plans, units);
}

/** The same, or none when they can't be read: their cards are not worth losing the whole Training tab for. Reported. */
export const addedWorkoutsOrNone = (...of: Parameters<typeof loadAddedWorkouts>): Promise<AddedWorkoutEntry[]> =>
  loadAddedWorkouts(...of).catch((e: unknown) => {
    reportClientError(e, 'page:rejection');
    return [];
  });

/** Which of these logs were started from a workout the client added (they count as client-added whatever became of its source). */
export async function startedFromAdded(supabase: SupabaseClient<Database>, workspaceId: string, logIds: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(logIds)];
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabase.from('client_added_workouts').select('log_id').eq('workspace_id', workspaceId).in('log_id', ids.slice(i, i + 100));
    // Unreadable: as before added workouts existed (isClientAdded falls back to the plan links).
    if (error) return new Set();
    for (const r of data) if (r.log_id) found.add(r.log_id);
  }
  return found;
}
