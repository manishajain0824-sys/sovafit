import type { SupabaseClient } from '@supabase/supabase-js';
import { LOG_TREE_SELECT, amrapHistoryOf, logRowToDoc, type AmrapHistoryEntry, type Database, type LogTreeRow } from '@caltracker/shared';

// One client's AMRAP scores, newest first, for the coach's pages (scores, in-person logging, live view). Read with the
// coach's own token: row-level security limits it to their workspace; the filters narrow it to this client.

/** Enough for years of weekly AMRAPs. */
const LIMIT = 200;

export async function loadAmrapScores(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string): Promise<AmrapHistoryEntry[]> {
  const { data, error } = await supabase
    .from('workout_logs')
    // The aliased inner join only picks the logs with an AMRAP; the tree itself stays whole.
    .select(`${LOG_TREE_SELECT}, only:log_blocks!inner(id)`)
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .eq('status', 'completed')
    .not('only.amrap_seconds', 'is', null)
    .order('finished_at', { ascending: false })
    .limit(LIMIT);
  if (error) throw new Error(`Could not load AMRAP scores: ${error.message}`);
  // The select string is built by concatenation, so supabase-js cannot infer its shape; LogTreeRow describes it.
  return (data as unknown as LogTreeRow[]).flatMap((row) => amrapHistoryOf(logRowToDoc(row)));
}
