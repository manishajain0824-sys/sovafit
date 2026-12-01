// A client's own workout (no planned workout, workout_logs.workout_id null) can still carry plan links
// (log_exercises.planned_workout_exercise_id, a hint with no foreign key): a coach's workout the client started from the
// phone's "From your coach" keeps them, so the phone can later compare it with that exact plan. A log whose planned
// workout was deleted also has workout_id null and links, but its links no longer resolve (the plan's exercises went
// with it). So a client-added workout is one with no links, or whose links still point at an existing plan exercise.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

type LinkRows = { log_blocks: ReadonlyArray<{ log_exercises: ReadonlyArray<{ planned_workout_exercise_id: string | null }> }> };

/** The log's first plan link, or null. All of a log's links come from one plan, so one is enough to check. */
export function firstPlanLink(log: LinkRows): string | null {
  for (const b of log.log_blocks) for (const e of b.log_exercises) if (e.planned_workout_exercise_id) return e.planned_workout_exercise_id;
  return null;
}

/** Which of these logs' first plan links still exist in the workspace (one request; a failure resolves none). */
export async function resolvedPlanLinks(supabase: SupabaseClient<Database>, workspaceId: string, logs: readonly LinkRows[]): Promise<Set<string>> {
  const ids = [...new Set(logs.flatMap((l) => firstPlanLink(l) ?? []))];
  if (ids.length === 0) return new Set();
  const { data, error } = await supabase.from('workout_exercises').select('id').eq('workspace_id', workspaceId).in('id', ids);
  // Unreadable: as before this check, a log with links is taken for one whose plan was deleted (left off).
  if (error) return new Set();
  return new Set(data.map((r) => r.id));
}

/** True for a workout the client added: no plan links, or links that still resolve (a coach copy from the phone). */
export function isClientAdded(log: LinkRows, resolved: ReadonlySet<string>): boolean {
  const link = firstPlanLink(log);
  return link === null || resolved.has(link);
}
