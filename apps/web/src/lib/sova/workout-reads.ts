import type { SupabaseClient } from '@supabase/supabase-js';
import { diffDays, exerciseLibrary, localDateOf, type Database, type IsoDate } from '@caltracker/shared';
import { loadExerciseIndex } from '@/lib/exercise-index';
import type { WorkoutReads } from './workout';

// What the workout skill reads in the browser, with the coach's own sign-in: the exercise list the workout builder
// uses (this workspace's own and the built-in ones), and through the assistant_read_* functions, which leave out every
// client who switched the assistant off, when clients last trained and what is already planned.

export function supabaseWorkoutReads(supabase: SupabaseClient<Database>, workspaceId: string, today: IsoDate, /** The coach's time zone; the browser's own when left out. */ timeZone?: string): WorkoutReads {
  return {
    async library() {
      const { index, favourites, recent } = await loadExerciseIndex(supabase, workspaceId);
      return exerciseLibrary(index, { favourites, recent });
    },
    async lastTrained() {
      const since = new Date(Date.parse(`${today}T00:00:00Z`) - 31 * 86_400_000).toISOString();
      const { data, error } = await supabase.rpc('assistant_read_finished', { p_workspace: workspaceId, p_since: since }, { get: true });
      if (error) throw new Error('finished');
      const out = new Map<string, number>();
      for (const l of data) {
        const days = diffDays(localDateOf(l.finished_at, timeZone), today);
        out.set(l.client_id, Math.min(days, out.get(l.client_id) ?? days));
      }
      return out;
    },
    async planned(clientId, from, to) {
      const { data, error } = await supabase.rpc('assistant_read_week', { p_workspace: workspaceId, p_client: clientId, p_from: from, p_to: to }, { get: true });
      if (error) throw new Error('planned');
      return data.map((w) => ({ date: w.scheduled_on, name: w.name }));
    },
  };
}
