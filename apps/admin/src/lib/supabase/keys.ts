import { publicSupabaseKey } from '@caltracker/shared';

/**
 * The public Supabase key for this site: NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (sb_publishable_…) when set, else the
 * legacy NEXT_PUBLIC_SUPABASE_ANON_KEY (docs/runbooks/supabase-api-keys.md). Both are inlined at build time, so they
 * must stay spelled out here. Refuses a secret key: anything NEXT_PUBLIC_ ships inside the page.
 */
export function supabasePublicKey(): string {
  return publicSupabaseKey(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}
