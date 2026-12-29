import type { SupabaseClient } from '@supabase/supabase-js';
import { coachSessionState } from '@caltracker/shared';
import { MAX_IDS_IN_ADDRESS } from './supabase/retry-fetch';
import type { CoachSessionState, Database, ResultSet, SetType, SessionLog } from '@caltracker/shared';

// Reads for the coach's session logging page (docs/superpowers/specs/2026-11-06-coach-session-logging-design.md).
// Everything goes through the coach's own session, so row-level security limits it to their workspace.

/** Per exercise id: the completed sets of the client's most recent finished log that has any ("Last time: …"). */
export type LastTimes = Record<string, ResultSet[]>;

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** The client's last results for these exercises (coach_last_results: the same rule the phone uses for itself). */
export async function loadLastTimes(supabase: SupabaseClient<Database>, clientId: string, exerciseIds: string[]): Promise<LastTimes> {
  const ids = [...new Set(exerciseIds)];
  if (ids.length === 0) return {};
  // A read with only ids in it, so a GET: it is sent again once after a gateway error (supabase/retry-fetch.ts). A list too
  // long for a web address goes as before.
  const { data, error } = await supabase.rpc('coach_last_results', { p_client_id: clientId, p_exercise_ids: ids }, { get: ids.length <= MAX_IDS_IN_ADDRESS });
  if (error) throw new Error(`Could not load last results: ${error.message}`);
  const out: LastTimes = {};
  // Rows come ordered by exercise, then block, exercise and set position. Numerics may arrive as strings and any
  // actual may be null, whatever the generated types say.
  for (const row of data as Array<Record<string, unknown>>) {
    (out[row.exercise_id as string] ??= []).push({
      setType: row.set_type as SetType,
      actualReps: num(row.actual_reps),
      actualWeightKg: num(row.actual_weight_kg),
      actualDurationS: num(row.actual_duration_s),
      actualDistanceM: num(row.actual_distance_m),
      // Cardio incline and level, once coach_last_results returns them (older databases don't: no key).
      ...('actual_incline_pct' in row ? { actualInclinePct: num(row.actual_incline_pct) } : {}),
      ...('actual_level' in row ? { actualLevel: num(row.actual_level) } : {}),
      ...('target_weight_kg' in row ? { targetWeightKg: num(row.target_weight_kg) } : {}),
    });
  }
  return out;
}

/** Shown instead of Start session for a workout on a later day. */
export function laterDayNotice(firstName: string): string {
  return `This workout is on a later day. You can log it with ${firstName || 'your client'} on the day, or afterwards if it is missed.`;
}

type LogRow = { id: string; workout_id: string | null; any_time_workout_id: string | null; status: string; logged_by: string | null; name: string };

/**
 * The logs the session rules read, for `workoutId`. A session started from the client's "Any time" list names the
 * item (any_time_workout_id) and has no workout of its own (or the planned copy of that day): it counts as a session of
 * the item. A finished one is left out: a list workout can be done again, so "Log session" starts a new one instead of
 * opening the old log. A planned workout's own logs are read as before.
 */
export function sessionLogsFor(rows: readonly LogRow[], workoutId: string): SessionLog[] {
  return rows.flatMap((l) => {
    const ofItem = l.any_time_workout_id === workoutId;
    if (ofItem && l.status === 'completed') return [];
    return [{ id: l.id, workoutId: ofItem ? workoutId : l.workout_id, status: l.status, loggedBy: l.logged_by, name: l.name } as SessionLog];
  });
}

/** Who is logging this planned workout (or this workout shared without a day), if anyone (single active logger). */
export async function loadSessionState(
  supabase: SupabaseClient<Database>,
  input: { clientId: string; workoutId: string; coachId: string },
): Promise<CoachSessionState> {
  const { data, error } = await supabase
    .from('workout_logs')
    .select('id, workout_id, any_time_workout_id, status, logged_by, name')
    .eq('client_id', input.clientId)
    .or(`workout_id.eq.${input.workoutId},any_time_workout_id.eq.${input.workoutId},status.eq.in_progress`)
    .neq('status', 'discarded')
    .order('started_at', { ascending: false });
  if (error) throw new Error(`Could not load the session: ${error.message}`);
  return coachSessionState({ ...input, logs: sessionLogsFor(data, input.workoutId) });
}
