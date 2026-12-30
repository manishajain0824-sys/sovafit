// Logger v2's Last time sheet: an exercise's last few finished sessions, read from the client's OWN logs (RLS limits
// the log tables and the coach's comments to them). Plain reads of existing tables: no new server function, no
// schema change. The sheet opens straight away on the logger's last_results copy and swaps this in when it arrives.
import { parsePastSessions, PAST_SESSIONS, type PastSession } from './past-sessions';
import { requireMyId } from './me';
import { supabase } from './supabase';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Finished logs with this exercise, newest first; only that exercise's blocks, exercises and sets are embedded. */
const SELECT =
  'id, name, finished_at, notes, ' +
  'log_blocks!inner(position, amrap_seconds, amrap_rounds, log_exercises!inner(position, exercise_id, swapped_from, note, ' +
  'log_sets(id, position, set_type, actual_reps, actual_weight_kg, actual_duration_s, actual_distance_m, actual_incline_pct, ' +
  'actual_level, completed_at)))';

export async function fetchPastSessions(exerciseId: string, excludeLogId: string | null): Promise<PastSession[]> {
  if (!UUID.test(exerciseId)) return [];
  const me = await requireMyId();
  let q = supabase
    .from('workout_logs')
    .select(SELECT)
    .eq('client_id', me)
    .eq('status', 'completed')
    .eq('log_blocks.log_exercises.exercise_id', exerciseId)
    .order('finished_at', { ascending: false })
    .limit(PAST_SESSIONS + 1);
  if (excludeLogId && UUID.test(excludeLogId)) q = q.neq('id', excludeLogId);
  const { data, error } = await q;
  if (error) throw new Error(`past sessions: ${error.message}`);
  const ids = (data as unknown as Array<{ id: string }>).map((r) => r.id).filter((id) => UUID.test(id));
  let comments: Array<{ logId: string; body: string }> = [];
  if (ids.length > 0) {
    const c = await supabase.from('workout_log_comments').select('log_id, author_id, body, created_at').in('log_id', ids).order('created_at');
    // Only the coach's words (a client never comments); a failure just leaves the notes out.
    if (!c.error) comments = c.data.filter((x) => x.author_id !== me).map((x) => ({ logId: x.log_id, body: x.body }));
  }
  return parsePastSessions(data, comments).slice(0, PAST_SESSIONS);
}
