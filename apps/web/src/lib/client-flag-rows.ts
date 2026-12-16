import type { SupabaseClient } from '@supabase/supabase-js';
import { isBodyRegionId, type ClientFlag, type Database } from '@caltracker/shared';

// Client flags (pains, injuries, limitations): rows in public.client_flags; the table is coach-only (clients use their
// own functions, which never return the coach's note). Read under the coach's own
// session, so RLS limits them to the coach's workspace; the workspace id comes from requireCoach(). No server-only
// imports here (client-overview.ts is reached from client components); getOpenClientFlags is in client-flags.ts.

export const FLAG_COLUMNS =
  'id, client_id, region, side, type, since, note, status, resolved_on, created_at, created_by, client_note, client_change, client_changed_at, coach_seen_at';

type FlagRow = Pick<
  Database['public']['Tables']['client_flags']['Row'],
  | 'id'
  | 'client_id'
  | 'region'
  | 'side'
  | 'type'
  | 'since'
  | 'note'
  | 'status'
  | 'resolved_on'
  | 'created_at'
  | 'created_by'
  | 'client_note'
  | 'client_change'
  | 'client_changed_at'
  | 'coach_seen_at'
>;

const CHANGES = ['added', 'updated', 'healed'] as const;

/** A row as the apps use it. An unknown region (from a newer catalogue) reads as General. */
export function rowToFlag(r: FlagRow): ClientFlag {
  return {
    id: r.id,
    region: r.region !== null && isBodyRegionId(r.region) ? r.region : null,
    ...(r.region !== null && !isBodyRegionId(r.region) ? { unknownRegion: true } : {}),
    side: r.side as ClientFlag['side'],
    type: r.type as ClientFlag['type'],
    since: r.since,
    note: r.note,
    status: r.status as ClientFlag['status'],
    resolvedOn: r.resolved_on,
    createdAt: r.created_at,
    clientNote: r.client_note,
    // The client added it (the iPhone app's You tab): its author is the client.
    addedByClient: r.created_by !== null && r.created_by === r.client_id,
    clientChange: (CHANGES as readonly string[]).includes(r.client_change ?? '') ? (r.client_change as (typeof CHANGES)[number]) : null,
    clientChangedAt: r.client_changed_at,
    coachSeen: r.coach_seen_at !== null,
  };
}

/** Every flag of one or more clients (open and resolved), by client. */
export async function loadClientFlags(
  supabase: SupabaseClient<Database>,
  workspaceId: string,
  clientIds: readonly string[],
  { openOnly = false }: { openOnly?: boolean } = {},
): Promise<Map<string, ClientFlag[]>> {
  const out = new Map<string, ClientFlag[]>(clientIds.map((id) => [id, []]));
  if (clientIds.length === 0) return out;
  let query = supabase.from('client_flags').select(FLAG_COLUMNS).eq('workspace_id', workspaceId).in('client_id', [...clientIds]);
  if (openOnly) query = query.eq('status', 'open');
  const { data, error } = await query.order('since', { ascending: false }).order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load flags: ${error.message}`);
  for (const r of data) if (r.client_id) out.get(r.client_id)?.push(rowToFlag(r));
  return out;
}

/** The flags noted in one in-person assessment before the person was a client (its Limitations & injuries step). */
export async function loadAssessmentFlags(supabase: SupabaseClient<Database>, workspaceId: string, assessmentId: string): Promise<ClientFlag[]> {
  const { data, error } = await supabase
    .from('client_flags')
    .select(FLAG_COLUMNS)
    .eq('workspace_id', workspaceId)
    .eq('assessment_id', assessmentId)
    .is('client_id', null)
    .order('since', { ascending: false })
    .order('created_at', { ascending: false });
  if (error) throw new Error(`Could not load flags: ${error.message}`);
  return data.map(rowToFlag);
}

