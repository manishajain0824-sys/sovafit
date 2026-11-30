import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { secretSupabaseKey, type Database } from '@caltracker/shared';

// The public site's service-role client (secret key), for the form quota (quota.ts) and coach sign-up (signup-db.ts).
// It only ever calls functions the service role alone may run, plus Supabase Auth's admin createUser / deleteUser for
// a sign-up whose email code was checked. Null when the URL or key is missing (the callers fail closed).

let cached: SupabaseClient<Database> | null = null;

export function siteServiceClient(): SupabaseClient<Database> | null {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) return null;
  try {
    cached = createClient<Database>(url, secretSupabaseKey(process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  } catch {
    return null;
  }
  return cached;
}
