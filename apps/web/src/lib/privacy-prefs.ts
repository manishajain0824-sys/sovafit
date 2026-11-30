import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

/**
 * The coach's "Share anonymous usage statistics" switch (public.privacy_prefs; RLS: their own row). No row = on, as
 * before the switch existed. Throws when it cannot be read; the layout then starts no analytics for that page.
 */
export async function loadShareUsage(supabase: SupabaseClient<Database>, userId: string): Promise<boolean> {
  const { data, error } = await supabase.from('privacy_prefs').select('share_usage').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(`Could not load the usage statistics setting: ${error.message}`);
  return data?.share_usage ?? true;
}
