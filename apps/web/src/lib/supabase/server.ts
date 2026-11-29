import { createServerClient } from '@supabase/ssr';
import { supabasePublicKey } from './keys';
import type { SupabaseClient } from '@supabase/supabase-js';
import { COACH_SESSION_COOKIE_SECONDS, sessionCookieOptions, type Database } from '@caltracker/shared';
import { cookies, headers } from 'next/headers';

export async function createServerSupabase(): Promise<SupabaseClient<Database>> {
  const [cookieStore, h] = await Promise.all([cookies(), headers()]);
  const host = h.get('host');
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabasePublicKey(),
    {
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll(cookiesToSet) {
          try {
            for (const { name, value, options } of cookiesToSet) {
              cookieStore.set(name, value, sessionCookieOptions(options, { host, maxAge: COACH_SESSION_COOKIE_SECONDS }));
            }
          } catch {
            // Called from a Server Component, where cookies are read-only. The proxy refreshes the session.
          }
        },
      },
    },
  );
}
