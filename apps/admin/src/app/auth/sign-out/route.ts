import { NextResponse, type NextRequest } from 'next/server';
import { forgetSession } from '@/lib/admin-security/store';
import { createServerSupabase } from '@/lib/supabase/server';

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabase();
  // The checked session stops counting for the database straight away.
  const { data } = await supabase.auth.getClaims();
  const userId = typeof data?.claims.sub === 'string' ? data.claims.sub : null;
  const sessionId = typeof data?.claims.session_id === 'string' ? data.claims.session_id : null;
  if (userId && sessionId) await forgetSession(userId, sessionId).catch(() => undefined);
  // 'local': end only this browser's session, not the admin's phone app.
  await supabase.auth.signOut({ scope: 'local' });
  // 303 so the browser follows the POST with a GET.
  return NextResponse.redirect(new URL('/sign-in', request.url), 303);
}
