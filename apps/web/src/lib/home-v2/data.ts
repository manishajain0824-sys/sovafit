import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, IsoDate, PrKind } from '@caltracker/shared';
import { firstPageCount, readAll } from '@/lib/coach-home';
import type { ActivityInput, ActivityPr } from './activity';
import { layoutRow, resolveLayout, type HomeLayout } from './layout';

// The redesigned Home's own reads, in the browser with the coach's own token (a shell page): RLS and the coach
// two-step apply to every one (supabase/migrations/20261203500000_coach_home.sql for the new table and function).

type Supabase = SupabaseClient<Database>;

/** The coach's saved layout in this workspace, or the default when he never saved one. */
export async function loadHomePrefs(supabase: Supabase, workspaceId: string, userId: string): Promise<HomeLayout> {
  const { data, error } = await supabase
    .from('coach_home_prefs')
    .select('section_order, hidden, collapsed, period, period_from, period_to')
    .eq('workspace_id', workspaceId)
    .eq('coach_id', userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load your Home layout: ${error.message}`);
  return resolveLayout(data);
}

export async function saveHomePrefs(supabase: Supabase, workspaceId: string, layout: HomeLayout): Promise<void> {
  const row = layoutRow(layout);
  const { error } = await supabase.rpc('save_coach_home_prefs', {
    p_workspace: workspaceId,
    p_order: row.section_order,
    p_hidden: row.hidden,
    p_collapsed: row.collapsed,
    p_period: row.period,
    // Only a custom period has dates (the function's p_from / p_to default to null).
    ...(row.period_from && row.period_to ? { p_from: row.period_from, p_to: row.period_to } : {}),
  });
  if (error) throw new Error(`Could not save your Home layout: ${error.message}`);
}

export type Overview = {
  activeClients: number;
  pausedClients: number;
  dueWorkouts: number;
  doneWorkouts: number;
  formsSent: number;
  formsReturned: number;
  newPrs: number;
};

/** The Client overview's numbers for from..to (days in the coach's time zone), in one call. */
export async function loadOverview(supabase: Supabase, workspaceId: string, range: { from: IsoDate; to: IsoDate }, timeZone: string): Promise<Overview> {
  // A read with an id, two dates and a time zone in it, so a GET: sent again once after a gateway error (supabase/retry-fetch.ts).
  const { data, error } = await supabase.rpc('coach_home_overview', { p_workspace: workspaceId, p_from: range.from, p_to: range.to, p_tz: timeZone }, { get: true });
  if (error) throw new Error(`Could not load the client overview: ${error.message}`);
  const r = data[0];
  if (!r) throw new Error('Could not load the client overview: no answer');
  return {
    activeClients: r.active_clients,
    pausedClients: r.paused_clients,
    dueWorkouts: r.due_workouts,
    doneWorkouts: r.done_workouts,
    formsSent: r.forms_sent,
    formsReturned: r.forms_returned,
    newPrs: r.new_prs,
  };
}

/** Workout adherence as a whole percent; null when nothing was due. */
export function adherencePercent(o: Pick<Overview, 'dueWorkouts' | 'doneWorkouts'>): number | null {
  return o.dueWorkouts === 0 ? null : Math.round((o.doneWorkouts / o.dueWorkouts) * 100);
}

/** Workout ids per request: keeps the address short (ids go in the URL). */
export const COUNT_CHUNK = 100;

/**
 * Exercises in each of these workouts (only the ones on screen). Ids go a chunk at a time and every chunk is read to
 * its end, page by page (readAll), so a workout with many blocks never makes the count come up short.
 */
export async function loadExerciseCounts(supabase: Supabase, workoutIds: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  const ids = [...new Set(workoutIds)];
  const chunks = Array.from({ length: Math.ceil(ids.length / COUNT_CHUNK) }, (_, i) => ids.slice(i * COUNT_CHUNK, (i + 1) * COUNT_CHUNK));
  const blocks = await Promise.all(
    chunks.map((chunk) =>
      readAll(
        (from, to, withCount) =>
          supabase
            .from('workout_blocks')
            .select('id, workout_id, workout_exercises(count)', firstPageCount(withCount))
            .in('workout_id', chunk)
            .order('id')
            .range(from, to),
        'exercise counts',
        (b) => b.id,
      ),
    ),
  );
  for (const b of blocks.flat()) counts.set(b.workout_id, (counts.get(b.workout_id) ?? 0) + (b.workout_exercises[0]?.count ?? 0));
  return counts;
}

/** Clients paused for billing: left out of Upcoming workouts and the Schedule, as they are from the overview. */
export async function loadPausedIds(supabase: Supabase, workspaceId: string): Promise<Set<string>> {
  const { data, error } = await supabase.from('paused_clients').select('user_id').eq('workspace_id', workspaceId);
  if (error) throw new Error(`Could not load paused clients: ${error.message}`);
  return new Set(data.map((p) => p.user_id));
}

const PRS_READ = 10;
const PR_KINDS: readonly PrKind[] = ['heaviest', 'reps_at_weight', 'e1rm'];

export function awardPrs(clientId: string, result: unknown): ActivityPr[] {
  const prs = typeof result === 'object' && result !== null ? (result as { prs?: unknown }).prs : null;
  if (!Array.isArray(prs)) return [];
  return prs.flatMap((p: unknown) => {
    if (typeof p !== 'object' || p === null) return [];
    const { logId, exerciseId, achievedAt, kind, valueKg, reps } = p as Record<string, unknown>;
    if (typeof logId !== 'string' || typeof exerciseId !== 'string' || typeof achievedAt !== 'string') return [];
    if (typeof valueKg !== 'number' || !PR_KINDS.includes(kind as PrKind)) return [];
    return [{ clientId, logId, exerciseId, achievedAt, kind: kind as PrKind, valueKg, reps: typeof reps === 'number' ? reps : null }];
  });
}

/** Recent activity's reads beyond Home's own: the newest PRs (with exercise names), assessments saved, forms returned. */
export async function loadActivityParts(
  supabase: Supabase,
  workspaceId: string,
): Promise<Pick<ActivityInput, 'prs' | 'exerciseNames' | 'assessments' | 'forms'>> {
  const [awards, assessments, forms] = await Promise.all([
    supabase.from('awards').select('client_id, result').eq('workspace_id', workspaceId).order('created_at', { ascending: false }).limit(PRS_READ),
    supabase
      .from('assessments')
      .select('client_id, slot, finished_at')
      .eq('workspace_id', workspaceId)
      .eq('status', 'done')
      .not('client_id', 'is', null)
      .order('finished_at', { ascending: false })
      .limit(5),
    supabase
      .from('client_forms')
      .select('client_id, name, submitted_at')
      .eq('workspace_id', workspaceId)
      .eq('filled_by', 'client')
      .eq('status', 'submitted')
      .order('submitted_at', { ascending: false })
      .limit(5),
  ]);
  if (awards.error) throw new Error(`Could not load recent PRs: ${awards.error.message}`);
  if (assessments.error) throw new Error(`Could not load recent assessments: ${assessments.error.message}`);
  if (forms.error) throw new Error(`Could not load recent forms: ${forms.error.message}`);
  const prs = awards.data.flatMap((a) => awardPrs(a.client_id, a.result));
  const ids = [...new Set(prs.map((p) => p.exerciseId))];
  const names = ids.length ? await supabase.from('exercises').select('id, name').in('id', ids) : { data: [], error: null };
  if (names.error) throw new Error(`Could not load exercise names: ${names.error.message}`);
  return {
    prs,
    exerciseNames: new Map(names.data.map((e) => [e.id, e.name])),
    assessments: assessments.data.flatMap((a) => (a.client_id && a.finished_at ? [{ clientId: a.client_id, slot: a.slot, finishedAt: a.finished_at }] : [])),
    forms: forms.data.flatMap((f) => (f.client_id && f.submitted_at ? [{ clientId: f.client_id, name: f.name, submittedAt: f.submitted_at }] : [])),
  };
}
