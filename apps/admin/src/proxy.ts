import type { NextRequest } from 'next/server';
import { CSP_HEADER, REPORTING_ENDPOINTS, buildCsp, makeNonce } from '@caltracker/shared';
import { updateSession } from '@/lib/supabase/middleware';

// Next 16 renamed the `middleware` file convention to `proxy`.
export async function proxy(request: NextRequest) {
  // A fresh nonce per page: Next.js reads it from the request's CSP header and puts it on its own scripts.
  const nonce = makeNonce();
  const csp = buildCsp({ nonce, supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL, dev: process.env.NODE_ENV === 'development' });
  request.headers.set('x-nonce', nonce);
  request.headers.set(CSP_HEADER, csp);
  const response = await updateSession(request);
  response.headers.set(CSP_HEADER, csp);
  response.headers.set('Reporting-Endpoints', REPORTING_ENDPOINTS);
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg|icon1.png|icon2.png).*)'],
};
