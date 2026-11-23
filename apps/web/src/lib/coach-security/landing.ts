import { cookies } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { coachNextPath } from './next-path';
import { ensureVouched, loadSecurityRow, readSecurityCookies, securityState, sessionClaims } from './server';
import { recordSignIn } from './store';

/**
 * Where a coach goes right after signing in (password, or a new password from an invite or reset link): straight to
 * the right next step (code step, set-up, or in on a trusted device), in one redirect rather than via /security.
 * `accessToken`: the token just issued, when the cookies of this request don't have it yet. Falls back to /security.
 */
export async function landingPath(supabase: SupabaseClient<Database>, nextValue: unknown, accessToken?: string): Promise<string> {
  const next = coachNextPath(typeof nextValue === 'string' ? nextValue : null);
  const viaRouter = next === '/home' ? '/security' : `/security?next=${encodeURIComponent(next)}`;
  try {
    let raw: Record<string, unknown> | null = null;
    if (accessToken) {
      // Just issued by Supabase Auth to this server over TLS; the cookies carry it from the next request on.
      raw = JSON.parse(Buffer.from(accessToken.split('.')[1] ?? '', 'base64url').toString('utf8')) as Record<string, unknown>;
    } else {
      const { data } = await supabase.auth.getClaims();
      raw = (data?.claims as Record<string, unknown> | undefined) ?? null;
    }
    const claims = raw ? sessionClaims(raw) : null;
    if (!claims) return viaRouter;
    const coach = await supabase.from('workspace_members').select('workspace_id').eq('user_id', claims.userId).in('role', ['owner', 'staff']).limit(1);
    if (coach.error) return viaRouter;
    if (coach.data.length === 0) return '/not-a-coach';
    const jar = await cookies();
    const [row, securityCookies] = await Promise.all([loadSecurityRow(supabase, claims.userId), readSecurityCookies((name) => jar.get(name)?.value)]);
    const state = await securityState(supabase, claims, row, securityCookies);
    if (state.verdict.kind === 'secure') {
      if (state.verdict.via === 'trusted_device') await recordSignIn(claims.userId, 'trusted_device');
      // A new session on a trusted device: the database learns it's secure before the first page asks for data.
      await ensureVouched(state, claims, null);
      return next;
    }
    if (!state.route) return viaRouter;
    return next === '/home' ? state.route : `${state.route}?next=${encodeURIComponent(next)}`;
  } catch {
    return viaRouter;
  }
}
