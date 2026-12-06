import { createBrowserClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { supabasePublicKey } from './keys';
import type { SupabaseClient } from '@supabase/supabase-js';
import { COACH_SESSION_COOKIE_SECONDS, sessionCookieOptions, type Database } from '@caltracker/shared';

/**
 * The Supabase client in the page. It reads and writes the session cookies itself (document.cookie), so they can't be
 * HttpOnly; they are Secure (except on http://localhost), SameSite=Lax and short-lived (sessionCookieOptions).
 *
 * Client components also build it during render (useMemo, an image URL), and Next renders those on the server first,
 * where there is no `document`: there it sees no cookies and writes none, as @supabase/ssr's own default adapter does.
 * Without that, the auth start-up rejects with "document is not defined" on every server render.
 */
export function createBrowserSupabase(): SupabaseClient<Database> {
  return createBrowserClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabasePublicKey(),
    {
      cookies: {
        getAll: () => (typeof document === 'undefined' ? [] : parseCookieHeader(document.cookie)).map((c) => ({ name: c.name, value: c.value ?? '' })),
        setAll(cookiesToSet) {
          if (typeof document === 'undefined') return;
          for (const { name, value, options } of cookiesToSet) {
            document.cookie = serializeCookieHeader(name, value, sessionCookieOptions(options, { host: window.location.host, maxAge: COACH_SESSION_COOKIE_SECONDS }));
          }
        },
      },
    },
  );
}
