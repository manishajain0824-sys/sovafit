import 'server-only';
import type { createServerSupabase } from '@/lib/supabase/server';

// Pinned forms on Home (2026-11-28): the coach's own pinned form templates, in his order. Read under his session, so
// RLS (supabase/migrations/20261128000200_form_pins.sql) only ever returns his own pins in a workspace he coaches.

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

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
