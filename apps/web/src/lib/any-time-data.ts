import type { SupabaseClient } from '@supabase/supabase-js';
import { readAllPages, sortAnyTime, type AnyTimePlannedCopy, type AnyTimeSession, type Database, type LogStatus } from '@caltracker/shared';

// The coach's view of a client's "Any time" list (workouts shared without a day): the items, their sessions (logs that
// name the item, from a query of their own: the calendar's own reads drop undated workouts) and the planned copies made
// by "Give it a day". The rules (status words, "Also planned for…", take back) are in packages/shared any-time.ts.

type ItemRow = {
  id: string;
  name: string;
  created_at: string;
  source_workout_id: string | null;
  workout_blocks: { workout_exercises: { id: string }[] }[];
};
type SessionRow = {
  id: string;
  any_time_workout_id: string | null;
  workout_id: string | null;
  status: string;
  started_at: string;
  finished_at: string | null;
  logged_by: string | null;
};
type CopyRow = { id: string; scheduled_on: string | null; from_any_time_id: string | null };
type CopyLogRow = { workout_id: string | null; status: string };

/** One item of the list, with what the box needs to word it. */
export type AnyTimeEntry = {
  id: string;
  name: string;
  createdAt: string;
  sourceWorkoutId: string | null;
  exercises: number;
  sessions: AnyTimeSession[];
  /** The session in progress now, for Watch live (or Continue when the coach logs it). */
  live: { id: string; mine: boolean } | null;
  planned: (AnyTimePlannedCopy & { id: string })[];
  copyLogs: { workoutId: string | null; status: LogStatus }[];
};

/** Rows to entries, newest shared first. Pure: the reads are in loadAnyTime. */
export function toAnyTimeItems(input: { items: readonly ItemRow[]; sessions: readonly SessionRow[]; copies: readonly CopyRow[]; copyLogs: readonly CopyLogRow[]; coachId: string }): AnyTimeEntry[] {
  const sorted = sortAnyTime(input.items.map((i) => ({ ...i, createdAt: i.created_at })));
  return sorted.map((i) => {
    const sessions: AnyTimeSession[] = input.sessions
      .filter((s) => s.any_time_workout_id === i.id)
      .map((s) => ({
        id: s.id,
        anyTimeWorkoutId: s.any_time_workout_id,
        workoutId: s.workout_id,
        status: s.status as LogStatus,
        startedAt: s.started_at,
        finishedAt: s.finished_at,
      }));
    const going = input.sessions.find((s) => s.any_time_workout_id === i.id && s.status === 'in_progress');
    const planned = input.copies.flatMap((c) =>
      c.from_any_time_id === i.id && c.scheduled_on ? [{ id: c.id, scheduledOn: c.scheduled_on, fromAnyTimeId: c.from_any_time_id }] : [],
    );
    const copyIds = new Set(planned.map((p) => p.id));
    return {
      id: i.id,
      name: i.name,
      createdAt: i.created_at,
      sourceWorkoutId: i.source_workout_id,
      exercises: i.workout_blocks.reduce((n, b) => n + b.workout_exercises.length, 0),
      sessions,
      live: going ? { id: going.id, mine: going.logged_by === input.coachId } : null,
      planned,
      copyLogs: input.copyLogs.flatMap((l) => (l.workout_id && copyIds.has(l.workout_id) ? [{ workoutId: l.workout_id, status: l.status as LogStatus }] : [])),
    };
  });
}

/** The client's Any time items (not taken back) with their sessions and planned copies, in three reads. */
export async function loadAnyTime(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string, coachId: string): Promise<AnyTimeEntry[]> {
  const items = await supabase
    .from('workouts')
    .select('id, name, created_at, source_workout_id, workout_blocks(workout_exercises(id))')
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .eq('any_time', true)
    .is('taken_back_at', null);
  if (items.error) throw new Error(`Could not load workouts without a day: ${items.error.message}`);
  const rows = items.data as unknown as ItemRow[];
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const [sessions, copies] = await Promise.all([
    // Finished and going sessions of each item (a discarded one never counts).
    // Page by page: "Done N times" and "Last" must stay right past the 1000 rows one answer holds.
    readAllPages<SessionRow>(async (from, to, first) => {
      const { data, error, count } = await supabase
        .from('workout_logs')
        .select('id, any_time_workout_id, workout_id, status, started_at, finished_at, logged_by', first ? { count: 'exact' } : undefined)
        .eq('workspace_id', workspaceId)
        .eq('client_id', clientId)
        .in('any_time_workout_id', ids)
        .in('status', ['in_progress', 'completed'])
        .order('started_at', { ascending: false })
        .order('id')
        .range(from, to);
      if (error) throw new Error(`Could not load sessions: ${error.message}`);
      return { rows: data, total: count };
    }),
    supabase.from('workouts').select('id, scheduled_on, from_any_time_id').eq('workspace_id', workspaceId).eq('client_id', clientId).in('from_any_time_id', ids),
  ]);
  if (copies.error) throw new Error(`Could not load planned copies: ${copies.error.message}`);
  const copyIds = copies.data.map((c) => c.id);
  const copyLogs = copyIds.length
    ? await supabase.from('workout_logs').select('workout_id, status').eq('workspace_id', workspaceId).eq('client_id', clientId).in('workout_id', copyIds).in('status', ['in_progress', 'completed'])
    : { data: [] as CopyLogRow[], error: null };
  if (copyLogs.error) throw new Error(`Could not load planned copies' sessions: ${copyLogs.error.message}`);
  return toAnyTimeItems({ items: rows, sessions, copies: copies.data, copyLogs: copyLogs.data, coachId });
}
