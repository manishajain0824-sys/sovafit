import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { secretSupabaseKey, type Database } from '@caltracker/shared';

// The public site's form limits (supabase/migrations/20261130030000_site_form_quota.sql): per visitor address, per
// email and a daily total, so the forms can't be used to flood support or spend the Resend allowance. The second
// place the coach website uses the secret key (the first is lib/coach-security/store.ts); it only ever calls
// take_site_form_quota, which the service role alone may run.

let cached: SupabaseClient<Database> | null = null;

function service(): SupabaseClient<Database> | null {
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

export type QuotaResult = 'ok' | 'limited' | 'unavailable';

/**
 * Takes one form send from the visitor's allowance. 'unavailable' when the database can't be asked (no key, network):
 * the caller refuses in production, so a broken setup fails closed instead of sending without limits.
 */
export async function takeSiteFormQuota(ip: string | null, email: string): Promise<QuotaResult> {
  const db = service();
  if (!db) return 'unavailable';
  try {
    const { error } = await db.rpc('take_site_form_quota', { p_ip: ip ?? '', p_email: email });
    if (!error) return 'ok';
    return error.code === 'PT429' ? 'limited' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
