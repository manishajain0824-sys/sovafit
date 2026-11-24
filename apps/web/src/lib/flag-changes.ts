import type { SupabaseClient } from '@supabase/supabase-js';
import { isBodyRegionId, type ClientFlag, type Database, type FlagChange } from '@caltracker/shared';

export type FlagChangeRow = {
  clientId: string;
  flag: Pick<ClientFlag, 'region' | 'side' | 'type'>;
  change: FlagChange;
  clientNote: string;
  changedAt: string;
};

const CHANGES: readonly string[] = ['added', 'updated', 'healed'];

/**
 * Flags clients added, changed or healed in the iPhone app that the coach hasn't looked at yet (Home › Needs
 * attention), newest first. Read under the coach's session (RLS: his workspace only). None before any client uses it.
 */
export async function loadFlagChanges(supabase: SupabaseClient<Database>, workspaceId: string): Promise<FlagChangeRow[]> {
  const { data, error } = await supabase
    .from('client_flags')
    .select('client_id, region, side, type, client_note, client_change, client_changed_at')
    .eq('workspace_id', workspaceId)
    .not('client_changed_at', 'is', null)
    .is('coach_seen_at', null)
    .order('client_changed_at', { ascending: false })
    .limit(50);
  if (error) throw new Error(`Could not load injury updates: ${error.message}`);
  return data.flatMap((r) =>
    // client_id is null only on a flag of an in-person assessment not linked yet, which no client ever changes.
    r.client_id !== null && r.region !== null && isBodyRegionId(r.region) && r.client_changed_at && CHANGES.includes(r.client_change ?? '')
      ? [
          {
            clientId: r.client_id,
            flag: { region: r.region, side: r.side as ClientFlag['side'], type: r.type as ClientFlag['type'] },
            change: r.client_change as FlagChange,
            clientNote: r.client_note,
            changedAt: r.client_changed_at,
          },
        ]
      : [],
  );
}
