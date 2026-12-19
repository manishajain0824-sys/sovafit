import { createServerClient } from '@supabase/ssr';
import { supabasePublicKey } from './keys';
import { COACH_SESSION_COOKIE_SECONDS, sessionCookieOptions, type Database } from '@caltracker/shared';
import { NextResponse, type NextRequest } from 'next/server';
import { plausiblySecure } from '@/lib/coach-security/rule';
import { readSecurityCookies, sessionClaims } from '@/lib/coach-security/server';

/**
 * Pages a signed-in but not-yet-secure user may open: the sign-in screens, the two-step pages themselves, setting a
 * password from an invite or reset link, the invite page, and the not-a-coach notice for clients.
 */
export function skipsSecurityCheck(path: string): boolean {
  return (
    path === '/sign-in' || path === '/forgot-password' || path === '/set-password' || path === '/not-a-coach' ||
    path === '/security' || path.startsWith('/security/') || path.startsWith('/auth/') || path.startsWith('/invite/') || path === '/app/reset' ||
    path === '/csp-report' || path === '/api/vouch'
  );
}

/**
 * Refreshes the Supabase session cookies on every request and redirects signed-out visitors to /sign-in. Signed-in
 * visitors whose session can't be secure (a password alone: no authenticator code, checked passkey, trusted device or
 * set-up/recovery step) go to /security, which picks the set-up or the code step. This is the quick check without the
 * database; requireCoach (every coach page, the layout and every server action) applies the full rule.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request });
  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    supabasePublicKey(),
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, sessionCookieOptions(options, { host: request.headers.get('host'), maxAge: COACH_SESSION_COOKIE_SECONDS }));
          }
        },
      },
    },
  );

  // getClaims refreshes an expired session (that's what writes the new cookies above) and verifies the token's
  // signature locally with the project's public signing key, so a signed-in page load makes no extra trip to
  // Supabase Auth. (getUser asked the Auth server every time.) Data access is still checked by the database's
  // row-level security on every query, which is the real guard.
  const { data } = await supabase.auth.getClaims();
  const path = request.nextUrl.pathname;
  const isPublic = path === '/sign-in' || path === '/forgot-password' || path === '/auth/confirm' || path === '/csp-report' || path.startsWith('/invite/') || path === '/app/reset';

  const redirectTo = (pathname: string, next?: string) => {
    const url = request.nextUrl.clone();
    url.pathname = pathname;
    url.search = '';
    if (next) url.searchParams.set('next', next);
    const redirect = NextResponse.redirect(url);
    for (const c of response.cookies.getAll()) redirect.cookies.set(c);
    return redirect;
  };

  if (!data?.claims && !isPublic) return redirectTo('/sign-in');

  // Server actions (a POST with a Next-Action header) are left to requireCoach, which every coach action calls: a
  // redirect here would turn the action's POST into a broken navigation.
  const claims = data?.claims ? sessionClaims(data.claims) : null;
  if (claims && !skipsSecurityCheck(path) && !request.headers.has('next-action')) {
    const cookies = await readSecurityCookies((name) => request.cookies.get(name)?.value);
    if (!plausiblySecure({ ...claims, ...cookies, nowSeconds: Math.floor(Date.now() / 1000) })) {
      return redirectTo('/security', path === '/' ? undefined : path + request.nextUrl.search);
    }
  }
  return response;
}
