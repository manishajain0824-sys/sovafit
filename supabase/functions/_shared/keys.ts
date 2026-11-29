import { namedSupabaseKey, publicSupabaseKey, secretSupabaseKey } from '@caltracker/shared';

// Supabase keys for Edge Functions (docs/runbooks/supabase-api-keys.md). Once the project has publishable/secret API
// keys, Supabase injects them as JSON objects in SUPABASE_PUBLISHABLE_KEYS / SUPABASE_SECRET_KEYS ({ "default": "…" })
// next to the legacy SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY. Prefer the new keys; fall back to the legacy ones
// so nothing changes until the new keys exist (and the local stack, which only injects the legacy ones, keeps working).
// The key used is the one named 'default' (what the dashboard creates), or the only one there is.

type Env = { get(key: string): string | undefined };

/** Secret key (sb_secret_…), else the legacy service_role key. Bypasses RLS: server-side only. */
export function secretKey(env: Env = Deno.env): string {
  return secretSupabaseKey(namedSupabaseKey(env.get('SUPABASE_SECRET_KEYS')), env.get('SUPABASE_SERVICE_ROLE_KEY'));
}

/** Publishable key (sb_publishable_…), else the legacy anon key. For clients acting as the caller (their JWT + RLS). */
export function publishableKey(env: Env = Deno.env): string {
  return publicSupabaseKey(namedSupabaseKey(env.get('SUPABASE_PUBLISHABLE_KEYS')), env.get('SUPABASE_ANON_KEY'));
}
