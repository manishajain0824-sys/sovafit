import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A client of the workspace. `firstName` falls back to the full name when they have none. `removedAt` is set for a
 * past client (removed; their history stays readable).
 */
export type ClientRef = {
  id: string;
  name: string;
  firstName: string;
  removedAt: string | null;
  /** A current client's own photo (set in the app) and when their profile last changed; a past client has none. */
  avatarPath?: string | null;
  avatarUpdatedAt?: string | null;
};

/** A client uuid (anything else is never a client, and is not sent to the database). */
export const isClientId = (id: string): boolean => UUID.test(id);

/**
 * What the same three reads say beyond the ClientRef, for the client's Overview (so it doesn't ask again): the
 * client's time zone (their profile; hidden once removed), when they joined, and a past client's kept email.
 */
export type ClientDetails = { timeZone: string | null; joinedAt: string | null; pastEmail: string | null };

/**
 * A current or past client of the coach's workspace, or null: not a uuid, a coach or staff member, or someone who
 * was never a client here. The workspace comes from requireCoach(), never from the browser.
 */
export async function loadClient(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
): Promise<ClientRef | null> {
  return (await loadClientWithDetails(supabase, workspaceId, clientId))?.client ?? null;
}

/**
 * loadClient with the ClientDetails. The three reads go out together (one trip to the database, not two): the
 * profile is only used for a current client, and RLS hides a removed client's profile anyway.
 */
export async function loadClientWithDetails(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientId: string,
): Promise<{ client: ClientRef; details: ClientDetails } | null> {
  if (!isClientId(clientId)) return null;
  const [member, past, profile] = await Promise.all([
    supabase
      .from('workspace_members')
      .select('user_id, created_at')
      .eq('workspace_id', workspaceId)
      .eq('user_id', clientId)
      .eq('role', 'client')
      .maybeSingle(),
    supabase
      .from('past_clients')
      .select('full_name, first_name, email, removed_at, joined_at')
      .eq('workspace_id', workspaceId)
      .eq('user_id', clientId)
      .maybeSingle(),
    supabase.from('profiles').select('full_name, first_name, time_zone, avatar_path, updated_at').eq('id', clientId).maybeSingle(),
  ]);
  if (member.error) throw new Error(`Could not load the client: ${member.error.message}`);
  if (past.error) throw new Error(`Could not load the client: ${past.error.message}`);

  if (member.data) {
    if (profile.error) throw new Error(`Could not load the client's name: ${profile.error.message}`);
    const name = profile.data?.full_name || 'Client';
    return {
      client: {
        id: clientId,
        name,
        firstName: profile.data?.first_name || name,
        removedAt: null,
        avatarPath: profile.data?.avatar_path ?? null,
        avatarUpdatedAt: profile.data?.updated_at ?? null,
      },
      details: { timeZone: profile.data?.time_zone || null, joinedAt: member.data.created_at ?? past.data?.joined_at ?? null, pastEmail: past.data?.email ?? null },
    };
  }
  // A removed client's profile is no longer visible to the coach; past_clients kept their name and email.
  if (past.data) {
    const name = past.data.full_name || past.data.email;
    return {
      client: { id: clientId, name, firstName: past.data.first_name || name, removedAt: past.data.removed_at },
      details: { timeZone: profile.data?.time_zone || null, joinedAt: past.data.joined_at ?? null, pastEmail: past.data.email },
    };
  }
  return null;
}
