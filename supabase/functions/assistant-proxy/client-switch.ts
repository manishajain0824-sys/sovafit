import type { SupabaseClient } from '@supabase/supabase-js';

// "My coach's AI assistant may read my data" (migration 20261231230000). The database already leaves switched-off
// clients out of every read the website makes; this is the second check, on the whole conversation: a tab opened before
// the client switched off, or an old website build, still holds what it read then. Every read result carries the
// client's id, so an id of someone who is off anywhere in the conversation means nothing is sent to the provider.

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Every id in the conversation, wherever it sits: typed text, calls, results, the model's own words. */
export const idsIn = (messages: unknown): string[] => [...new Set((JSON.stringify(messages).match(UUID) ?? []).map((id) => id.toLowerCase()))];

/** 'error' when the database can't say: the caller then sends nothing (fails closed). */
export async function clientSwitch(db: SupabaseClient, workspaceId: string, messages: unknown): Promise<'ok' | 'client_off' | 'error'> {
  const ids = idsIn(messages);
  if (ids.length === 0) return 'ok';
  const { data, error } = await db.rpc('assistant_ids_off', { p_workspace: workspaceId, p_ids: ids });
  if (error || !Array.isArray(data)) return 'error';
  return data.length === 0 ? 'ok' : 'client_off';
}

/**
 * For the phone's one-time notice and Profile row: is Sova on for the coach of this signed-in client? Their own
 * memberships, with their own token.
 */
export async function sovaReachesClient(db: SupabaseClient, allowed: ReadonlySet<string>): Promise<boolean> {
  const { data, error } = await db.rpc('my_assistant_choices');
  if (error || !Array.isArray(data)) return false;
  return (data as { workspace_id?: unknown }[]).some((r) => typeof r.workspace_id === 'string' && allowed.has(r.workspace_id.toLowerCase()));
}
