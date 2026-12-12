import type { SupabaseClient } from '@supabase/supabase-js';
import {
  LOG_TREE_SELECT,
  awardHasPrs,
  completedSetCount,
  errorSummary,
  formatLogDuration,
  formatLogVolume,
  isLoggedByCoach,
  isPlannedLog,
  logDurationS,
  logReviewByLog,
  logRowToDoc,
  logVolumeKg,
  type Database,
  type LogTreeRow,
  type Units,
} from '@caltracker/shared';
import { loadPlannedNames, swapText, type SwapColumns } from '@/lib/workout-swaps';
import type { FeedRow } from '@/app/(coach-shell)/activity/activity-feed';

// The Activity page's data (app/(coach-shell)/activity), read in the browser with the coach's own token: row-level
// security limits every query to the coach's workspace, and the database refuses the token outright until the session
// has been vouched for (two-step). The same queries and rules the page ran on the server before it became a shell.

export const ACTIVITY_PAGE_SIZE = 25;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export type ActivityQuery = { clientFilter: string | null; pageNumber: number };

/** ?client=<uuid>&page=<n> as the page reads them (anything else: everyone, page 1). */
export function activityQuery(params: { get(name: string): string | null }): ActivityQuery {
  const client = params.get('client');
  const pageNumber = Math.max(1, Math.min(10_000, Number.parseInt(params.get('page') ?? '1', 10) || 1));
  return { clientFilter: client && UUID.test(client) ? client : null, pageNumber };
}

/** The page's own address for a page number, keeping the client filter. */
export function activityHref(clientFilter: string | null, n: number): string {
  const params = new URLSearchParams();
  if (clientFilter) params.set('client', clientFilter);
  if (n > 1) params.set('page', String(n));
  const qs = params.toString();
  return qs ? `/activity?${qs}` : '/activity';
}

export type ActivityData = {
  rows: FeedRow[];
  options: { id: string; name: string }[];
  toReview: number;
  hasNext: boolean;
};

export async function loadActivity(
  supabase: SupabaseClient<Database>,
  { workspaceId, units }: { workspaceId: string; units: Units },
  { clientFilter, pageNumber }: ActivityQuery,
): Promise<ActivityData> {
  const from = (pageNumber - 1) * ACTIVITY_PAGE_SIZE;
  let logsQuery = supabase
    .from('workout_logs')
    .select(`client_id, logged_by, replaces_workout_id, swap_kind, ${LOG_TREE_SELECT}`)
    .eq('workspace_id', workspaceId)
    .eq('status', 'completed')
    .order('finished_at', { ascending: false })
    .order('id', { ascending: false })
    // One extra row tells whether there is a next page.
    .range(from, from + ACTIVITY_PAGE_SIZE);
  if (clientFilter) logsQuery = logsQuery.eq('client_id', clientFilter);

  const [logs, members, past, waiting] = await Promise.all([
    logsQuery,
    supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client'),
    supabase.from('past_clients').select('user_id, email, full_name').eq('workspace_id', workspaceId),
    // Every finished workout still waiting for the coach, not just this page's (same rule as logReviewByLog).
    supabase.rpc('activity_to_review_count', { p_workspace: workspaceId, ...(clientFilter ? { p_client: clientFilter } : {}) }),
  ]);
  if (logs.error) throw new Error(`Could not load activity: ${logs.error.message}`);
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  if (past.error) throw new Error(`Could not load past clients: ${past.error.message}`);

  // Built by concatenation, so supabase-js cannot infer the shape; LogTreeRow describes it.
  const logRows = (logs.data as unknown as (LogTreeRow & SwapColumns & { client_id: string; logged_by: string | null })[]).slice(0, ACTIVITY_PAGE_SIZE);
  const logIds = logRows.map((l) => l.id);
  // No direct foreign key links workspace_members to profiles, so load names separately.
  const memberIds = members.data.map((m) => m.user_id);
  // Independent reads, at once (the server ran them one after another; nothing here depends on another's answer).
  const [awards, comments, profiles, plannedNames] = await Promise.all([
    // Logs that set a personal best get a PR chip.
    logIds.length ? supabase.from('awards').select('log_id, result').in('log_id', logIds) : Promise.resolve({ data: [], error: null }),
    // Comment counts, and whether the coach has commented yet (nothing records the coach opening a log).
    logIds.length
      ? supabase.from('workout_log_comments').select('log_id, author_id').in('log_id', logIds)
      : Promise.resolve({ data: [], error: null }),
    memberIds.length ? supabase.from('profiles').select('id, full_name').in('id', memberIds) : Promise.resolve({ data: [], error: null }),
    // Swap today's workout: "Swapped Corrective for Monday Upper". A failed name read just shows the plain names.
    loadPlannedNames(supabase, workspaceId, logRows).catch(() => new Map<string, string>()),
  ]);
  if (awards.error) throw new Error(`Could not load awards: ${awards.error.message}`);
  if (comments.error) throw new Error(`Could not load comments: ${comments.error.message}`);
  if (profiles.error) throw new Error(`Could not load client names: ${profiles.error.message}`);
  const prLogs = new Set((awards.data ?? []).filter((a) => awardHasPrs(a.result)).map((a) => a.log_id));
  const names = new Map<string, string>();
  for (const p of past.data) names.set(p.user_id, p.full_name || p.email);
  for (const p of profiles.data ?? []) names.set(p.id, p.full_name || 'Client');
  const options = [...names].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) => ({ id, name }));

  const review = logReviewByLog(
    logRows.map((r) => ({ id: r.id, clientId: r.client_id, loggedBy: r.logged_by })),
    (comments.data ?? []).map((c) => ({ logId: c.log_id, authorId: c.author_id })),
  );
  const rows: FeedRow[] = logRows.flatMap((row) => {
    if (!row.finished_at) return [];
    const log = logRowToDoc(row);
    const volumeKg = logVolumeKg(log);
    const state = review.get(row.id) ?? { comments: 0, reviewed: false };
    const swap = swapText(row, plannedNames);
    return [
      {
        id: row.id,
        href: `/clients/${row.client_id}/logs/${row.id}`,
        clientId: row.client_id,
        clientName: names.get(row.client_id) ?? 'Client',
        workoutName: swap?.title ?? row.name,
        finishedAt: row.finished_at,
        facts: [
          formatLogDuration(logDurationS(log)),
          count(completedSetCount(log), 'set', 'sets'),
          ...(volumeKg > 0 ? [formatLogVolume(volumeKg, units)] : []),
          ...(swap?.note ? [swap.note] : []),
        ].join(' · '),
        hasPr: prLogs.has(row.id),
        autoFinished: row.auto_finished,
        byCoach: isLoggedByCoach({ loggedBy: row.logged_by, clientId: row.client_id }),
        // A swap was done instead of a planned workout: its line says so, no "Unplanned" chip.
        planned: isPlannedLog(log) || swap !== null,
        reviewed: state.reviewed,
        comments: state.comments,
      },
    ];
  });
  // A failed count is not worth an error page: fall back to this page's own count.
  if (waiting.error) console.warn(`[activity] could not count workouts to review: ${errorSummary(waiting.error)}`);
  const toReview = waiting.error ? rows.filter((r) => !r.reviewed).length : (waiting.data ?? 0);
  return { rows, options, toReview, hasNext: logs.data.length > ACTIVITY_PAGE_SIZE };
}
