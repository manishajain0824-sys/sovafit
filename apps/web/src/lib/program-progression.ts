import type { SupabaseClient } from '@supabase/supabase-js';
import { LOG_TREE_SELECT, addDays, logRowToDoc, pickProgramRun, programWeeks, runEndDate, safeTimeZone } from '@caltracker/shared';
import type { Database, IsoDate, LogTreeRow, ProgramRun, ProgramWeeks } from '@caltracker/shared';

/** The most recent finished workouts read for one program run (12 weeks of a busy client is well under this). */
export const PROGRESSION_LOG_LIMIT = 400;

export type ProgramProgression = { run: ProgramRun; weeks: ProgramWeeks; timeZone: string };

/**
 * The client's running program (the assignment that covers today) with each week's totals and per-exercise top sets,
 * from the logs finished inside the run, read through the coach's own session. Null when no program is running.
 * "Today" is the client's own day (their time zone), as on Metrics.
 */
export async function loadProgramProgression(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
  today: (timeZone: string) => IsoDate,
): Promise<ProgramProgression | null> {
  const [assignments, profile] = await Promise.all([
    supabase
      .from('program_assignments')
      .select('program_name, start_date, end_date, weeks, cancelled_on')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .order('start_date', { ascending: false })
      .limit(20),
    supabase.from('profiles').select('time_zone').eq('id', clientId).maybeSingle(),
  ]);
  if (assignments.error) throw new Error(`Could not load the program: ${assignments.error.message}`);
  const timeZone = safeTimeZone(profile.data?.time_zone);
  const runs: ProgramRun[] = (assignments.data ?? []).map((a) => ({
    programName: a.program_name,
    startDate: a.start_date,
    endDate: a.end_date,
    weeks: a.weeks,
    cancelledOn: a.cancelled_on,
  }));
  const run = pickProgramRun(runs, today(timeZone));
  if (!run) return null;
  // A day either side of the run, so a workout finished near midnight in the client's zone is not cut off.
  const { data, error } = await supabase
    .from('workout_logs')
    .select(LOG_TREE_SELECT)
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .eq('status', 'completed')
    .gte('finished_at', `${addDays(run.startDate, -1)}T00:00:00Z`)
    .lt('finished_at', `${addDays(runEndDate(run), 2)}T00:00:00Z`)
    .order('finished_at', { ascending: false })
    .limit(PROGRESSION_LOG_LIMIT);
  if (error) throw new Error(`Could not load the program's workouts: ${error.message}`);
  // Built by concatenation, so supabase-js cannot infer the shape; LogTreeRow describes it.
  const logs = (data as unknown as LogTreeRow[]).map(logRowToDoc);
  return { run, weeks: programWeeks(run, logs, timeZone), timeZone };
}
