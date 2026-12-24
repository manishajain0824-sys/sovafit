// A client's own workout (no planned workout, workout_logs.workout_id null) can still carry plan links
// (log_exercises.planned_workout_exercise_id, a hint with no foreign key): a coach's workout the client started from the
// phone's "From your coach" keeps them, so the phone can later compare it with that exact plan. A log whose planned
// workout was deleted also has workout_id null and links, but none of its links resolve any more (the plan's exercises
// went with it). So a client-added workout is one with no links, or with ANY link still pointing at an existing plan
// exercise (the coach may have removed some of them since). The phone only offers days up to today, which Live Sync
// never rebuilds, so a copy's links stay valid unless the coach deletes that workout.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

type LinkRows = { id: string; any_time_workout_id: string | null; log_blocks: ReadonlyArray<{ log_exercises: ReadonlyArray<{ planned_workout_exercise_id: string | null }> }> };

/** How many ids one request looks up, so no request URL grows too long. */
const BATCH = 100;

/** Every plan link of a log, once each. */
export function planLinks(log: LinkRows): string[] {
  return [...new Set(log.log_blocks.flatMap((b) => b.log_exercises.flatMap((e) => (e.planned_workout_exercise_id ? [e.planned_workout_exercise_id] : []))))];
}

/** Which of these logs' plan links still exist in the workspace (a failure resolves none). */
export async function resolvedPlanLinks(supabase: SupabaseClient<Database>, workspaceId: string, logs: readonly LinkRows[]): Promise<Set<string>> {
  const ids = [...new Set(logs.flatMap(planLinks))];
  const found = new Set<string>();
  for (let i = 0; i < ids.length; i += BATCH) {
    const { data, error } = await supabase.from('workout_exercises').select('id').eq('workspace_id', workspaceId).in('id', ids.slice(i, i + BATCH));
    // Unreadable: as before this check, a log with links is taken for one whose plan was deleted (left off).
    if (error) return new Set();
    for (const r of data) found.add(r.id);
  }
  return found;
}

/**
 * True for a workout the client added: no plan links, or any link that still resolves (a coach copy from the phone). A
 * session of a workout shared without a day always counts: the coach can edit that workout and take every exercise the
 * client did out of it, and the session must not vanish from its day. So does one started from a workout the client
 * added to a coming day (`fromAdded`, startedFromAdded), whose original may be deleted since.
 */
export function isClientAdded(log: LinkRows, resolved: ReadonlySet<string>, fromAdded: ReadonlySet<string>): boolean {
  if (log.any_time_workout_id !== null || fromAdded.has(log.id)) return true;
  const links = planLinks(log);
  return links.length === 0 || links.some((id) => resolved.has(id));
}
