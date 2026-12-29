import { createServerClient } from '@supabase/ssr';
import { supabasePublicKey } from './keys';
import { ADMIN_SESSION_COOKIE_SECONDS, authUnreachable, sessionCookieOptions, type Database } from '@caltracker/shared';
import { NextResponse, type NextRequest } from 'next/server';

function redirectTo(request: NextRequest, response: NextResponse, pathname: string): NextResponse {
  const url = request.nextUrl.clone();
  url.pathname = pathname;
  url.search = '';
  const redirect = NextResponse.redirect(url);
  for (const c of response.cookies.getAll()) redirect.cookies.set(c);
  return redirect;
}

/**
 * Supabase Auth can't be reached: the page stays shut. A page load gets the try-again page (app/unavailable) at its own
 * address; anything else (an in-app navigation, which Next.js then turns into a page load, a server action) a plain 503.
 */
function unavailable(request: NextRequest, response: NextResponse): NextResponse {
  const headers = { 'Cache-Control': 'no-store' };
  const pageLoad = (request.method === 'GET' || request.method === 'HEAD') && (request.headers.get('accept') ?? '').includes('text/html');
  const answer = pageLoad
    ? NextResponse.rewrite(new URL('/unavailable', request.url), { request: { headers: request.headers }, headers })
    : new NextResponse(null, { status: 503, headers });
  // A session renewed just before the failure is kept (its old refresh token is used up): all its pieces, also the emptied
  // ones, or what's left of a longer old session would break the new one. Only emptied ones is a sign-out, and without an
  // answer nobody is signed out.
  const renewed = response.cookies.getAll();
  if (renewed.some((c) => c.value !== '')) for (const c of renewed) answer.cookies.set(c);
  return answer;
}

/**
 * Refreshes the Supabase session cookies on every request. Signed-out visitors go to /sign-in, and a password-only
 * (aal1) session goes to /mfa from every page, existing or not. Pages check the admin role (requireAdmin) and the
 * database checks role and aal2 again on every call.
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
            response.cookies.set(name, value, sessionCookieOptions(options, { host: request.headers.get('host'), maxAge: ADMIN_SESSION_COOKIE_SECONDS }));
          }
        },
      },
    },
  );

  const { data, error } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const isPublic = path === '/sign-in' || path === '/not-authorised' || path === '/set-up-two-step' || path === '/csp-report' || path.startsWith('/auth/');

  if (isPublic) return response;
  if (!data.user && authUnreachable(error)) return unavailable(request, response);
  if (!data.user) return redirectTo(request, response, '/sign-in');
  if (path !== '/mfa') {
    const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (authUnreachable(aal.error)) return unavailable(request, response);
    if (aal.data?.currentLevel !== 'aal2') return redirectTo(request, response, '/mfa');
  }
  return response;
}
