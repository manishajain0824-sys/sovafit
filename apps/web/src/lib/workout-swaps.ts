// Swap today's workout, as the coach sees it (approved swap mockup, section 3): a log done instead of a planned
// workout reads "Swapped Corrective for Monday Upper", or "Built their own: Hotel gym" with "Lower Body A was planned",
// on the client's Training tab and in Activity. workout_logs.replaces_workout_id has no foreign key (see
// 20261129100000_workout_swap.sql), so the planned workouts' names are read here, in one query.
import type { SupabaseClient } from '@supabase/supabase-js';
import { swapHeadline, type Database } from '@caltracker/shared';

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
