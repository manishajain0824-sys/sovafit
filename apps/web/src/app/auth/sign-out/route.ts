import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { clearSessionStep, sessionClaims } from '@/lib/coach-security/server';
import { DARK_LOOK_COOKIE } from '@/lib/dark-refresh';
import { LOOK_COOKIE } from '@/lib/light-refresh';
import { forgetSession } from '@/lib/coach-security/store';
import { createServerSupabase } from '@/lib/supabase/server';
import { errorSummary } from '@caltracker/shared';

export async function POST() {
  const supabase = await createServerSupabase();
  // This session's two-step facts go with it. The trusted-device cookie stays: that is what "trust this device" means.
  clearSessionStep(await cookies(), (await headers()).get('host'));
  // The light and dark refreshes' paint hints (lib/light-refresh.ts, lib/dark-refresh.ts) belong to this coach: the next one on this browser starts clean.
  (await cookies()).delete(LOOK_COOKIE);
  (await cookies()).delete(DARK_LOOK_COOKIE);
  // The database stops letting this session's token reach coach data now, not when the token expires (up to an hour).
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims ? sessionClaims(data.claims) : null;
  if (claims?.sessionId) {
    const { userId, sessionId } = claims;
    // One retry; if it still fails the sign-out goes on (the token expires within the hour) and the failure is logged.
    await forgetSession(userId, sessionId)
      .catch(() => forgetSession(userId, sessionId))
      .catch((e: unknown) => console.error('sign-out: could not forget the two-step session', errorSummary(e)));
  }
  // 'local': end only this browser's session. The default ('global') would also sign the coach out of the
  // mobile/iPad app and every other browser.
  await supabase.auth.signOut({ scope: 'local' });
  // 303 so the browser follows the POST with a GET. A relative Location: the browser resolves it against the address
  // it is actually on. Building it from request.url sent Safari to http://0.0.0.0:3000 on a dev server bound to all
  // interfaces (`next dev -H 0.0.0.0`), and would do the same behind any proxy that doesn't pass the public host on.
  return new NextResponse(null, { status: 303, headers: { Location: '/sign-in' } });
}
