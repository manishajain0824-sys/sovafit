import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { clearSessionStep } from '@/lib/coach-security/server';
import { DARK_LOOK_COOKIE } from '@/lib/dark-refresh';
import { LOOK_COOKIE } from '@/lib/light-refresh';
import { loadSecurityContext } from '../context';

const go = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });

/**
 * A session signed in before the coach's last "Sign out everywhere" (or an admin reset) is ended here. Only such a
 * stale session is signed out, so a link to this page can't sign anyone else out.
 */
export async function GET() {
  const ctx = await loadSecurityContext();
  if (ctx.state.verdict.kind !== 'stale') return go('/security');
  await ctx.supabase.auth.signOut({ scope: 'local' });
  clearSessionStep(await cookies(), ctx.host);
  (await cookies()).delete(LOOK_COOKIE);
  (await cookies()).delete(DARK_LOOK_COOKIE);
  return go('/sign-in?error=signed-out');
}
