import { createBrowserClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { supabasePublicKey } from './keys';
import type { SupabaseClient } from '@supabase/supabase-js';
import { ADMIN_SESSION_COOKIE_SECONDS, sessionCookieOptions, type Database } from '@caltracker/shared';

/**
 * The Supabase client in the page. It reads and writes the session cookies itself (document.cookie), so they can't be
 * HttpOnly; they are Secure (except on http://localhost), SameSite=Lax and short-lived (sessionCookieOptions).
 */
export function createBrowserSupabase(): SupabaseClient<Database> {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabasePublicKey(),
    {
      cookies: {
        getAll: () => parseCookieHeader(document.cookie).map((c) => ({ name: c.name, value: c.value ?? '' })),
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            document.cookie = serializeCookieHeader(name, value, sessionCookieOptions(options, { host: window.location.host, maxAge: ADMIN_SESSION_COOKIE_SECONDS }));
          }
        },
      },
    },
  );
}
