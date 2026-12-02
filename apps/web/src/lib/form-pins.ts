import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

// Pinned forms on Home (2026-11-28): the coach's own pinned form templates, in his order. Read under his session, so
// RLS (supabase/migrations/20261128000400_form_pins.sql) only ever returns his own pins in a workspace he coaches.

// Also read in the browser (Home, a coach shell page: lib/home-data.ts) with the coach's own token: the same RLS applies.
type Supabase = SupabaseClient<Database>;

/** The template ids this coach pinned in this workspace, in his order (ties: the earlier pin first). */
export async function loadFormPins(supabase: Supabase, workspaceId: string, userId: string): Promise<string[]> {
  const { data, error } = await supabase
    .from('form_pins')
    .select('template_id')
    .eq('workspace_id', workspaceId)
    .eq('coach_id', userId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw new Error(`Could not load pinned forms: ${error.message}`);
  return data.map((p) => p.template_id);
}
