import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, SwitchCard } from '@caltracker/shared';

// The one write of a workout swap or units card, with the coach's own sign-in and no AI call or question count. Only the
// Confirm button's click handler calls it (components/sova/switch-confirm-card.tsx; sova-imports.test.ts checks the
// import graph). The database checks everything again: whose client this is, that they did not switch Sova off, and that
// the clients with swaps off, or the coach's units, are still what the card showed.

/** `changed`: the card is out of date. Only `saved` wrote anything; `unknown` may have. */
export type SwitchOutcome = 'saved' | 'off' | 'changed' | 'failed' | 'unknown';
const ANSWERS: readonly unknown[] = ['saved', 'off', 'changed'];

function write(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string | null, { ask, mark }: SwitchCard, ticked: boolean) {
  switch (ask.kind) {
    case 'swap':
      // Without a client the database refuses it.
      return supabase.rpc('assistant_set_client_swaps', { p_workspace: workspaceId, p_client: clientId ?? '', p_on: ask.on });
    case 'swap_all':
      return supabase.rpc('assistant_swaps_on_for_all', { p_workspace: workspaceId, p_new_clients: ticked, p_mark: mark ?? '' });
    case 'units':
      // Null means "leave this one as it is"; the generated types never say an argument may be null.
      return supabase.rpc('assistant_set_my_units', { p_workspace: workspaceId, p_weight: (ask.weight ?? null) as string, p_distance: (ask.distance ?? null) as string, p_mark: mark ?? '' });
  }
}

export async function confirmSovaSwitch(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string | null, card: SwitchCard, ticked: boolean): Promise<SwitchOutcome> {
  try {
    const { data, error } = await write(supabase, workspaceId, clientId, card, ticked);
    // A database refusal has a five-character code; anything else never got an answer.
    if (error) return /^[0-9A-Z]{5}$/.test(error.code ?? '') ? 'failed' : 'unknown';
    const status = (data as { status?: unknown } | null)?.status;
    return ANSWERS.includes(status) ? (status as SwitchOutcome) : 'unknown';
  } catch {
    return 'unknown';
  }
}
