import { createBrowserClient, parseCookieHeader, serializeCookieHeader } from '@supabase/ssr';
import { supabasePublicKey } from './keys';
import { RETRY_DELAY_MS, refreshKeepsSession, retryingFetch } from './retry-fetch';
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
      // A read that gets a 502 or 504 is sent once more, a write never is. The library repeats a 503 or a dropped connection.
      // `fetch` is looked up at each call, so a page that replaces it later (usage statistics) is respected.
      global: { fetch: refreshKeepsSession(retryingFetch((input, init) => fetch(input, init), RETRY_DELAY_MS, { leaveToLibrary: true })) },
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
