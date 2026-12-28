import { cookies } from 'next/headers';
import { NextResponse, type NextRequest } from 'next/server';
import { coachNextPath } from '@/lib/coach-security/next-path';
import { clearLookHints } from '@/lib/dark-refresh';
import { rememberEndedSession } from '@/lib/ended-session';
import { clearSessionStep, freshStepExpiry, setFreshProof, setSessionStep, vouch } from '@/lib/coach-security/server';
import * as store from '@/lib/coach-security/store';
import { loadSecurityContext } from '../context';

const go = (location: string) => new NextResponse(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });

/**
 * The method check, once per passkey sign-in (a code alone goes to the code step instead). Every passkey and authenticator on the account
 * must have been added through CalTracker; anything else is removed and this sign-in is ended. A passkey sign-in while
 * Supabase reports passkeys off is refused (it can't be checked). Passing marks this session "checked" (a signed cookie
 * bound to its session id).
 */
export async function GET(request: NextRequest) {
  const ctx = await loadSecurityContext();
  const next = coachNextPath(request.nextUrl.searchParams.get('next'));
  const v = ctx.state.verdict;
  if (v.kind !== 'method_check') {
    return go(ctx.state.route ? `${ctx.state.route}?next=${encodeURIComponent(next)}` : next);
  }
  const jar = await cookies();
  const usedPasskey = ctx.claims.amr.some((e) => e.method === 'passkey');
  const usedCode = ctx.claims.amr.some((e) => e.method === 'totp');
  // Never for a code alone: the rule already sends those to the code step (verifyCode, with its lock-out), because a
  // code can be guessed against Supabase Auth directly. Kept here too so this route can't vouch for one by mistake.
  if (!usedPasskey) return go(`/security/verify?next=${encodeURIComponent(next)}`);
  const result = await store.checkMethods(ctx.claims.userId, { usedPasskey, usedCode, codeProven: false });
  if (!result.ok) {
    // An admin's admin-site authenticator, not (yet) trusted here: with nothing set up for the coach site (say after an
    // admin reset), straight on to the set-up, which can take that same app; otherwise sign in again with the code step.
    if (result.reason === 'admin_code' && !(await ctx.methods()).passkey && !ctx.row?.totp_factor_id) {
      return go(`/security/setup?next=${encodeURIComponent(next)}`);
    }
    await ctx.supabase.auth.signOut({ scope: 'local' });
    clearSessionStep(jar, ctx.host);
    clearLookHints(jar);
    rememberEndedSession(jar, ctx.host, { userId: ctx.claims.userId, chosen: false });
    const error = result.reason === 'planted' ? 'method-removed' : result.reason === 'passkeys_off' ? 'passkeys-off' : 'two-step-again';
    return go(`/sign-in?error=${error}`);
  }
  await setSessionStep(jar, ctx.host, ctx.claims, 'checked');
  // A passkey can't be guessed: this sign-in also counts as a fresh check for changing methods in Profile.
  await setFreshProof(jar, ctx.host, ctx.claims);
  await store.recordSignIn(ctx.claims.userId, 'passkey');
  // Secure now (once the set-up is finished): the database may let this session's token reach the coach's data.
  if (ctx.state.facts.codesSaved) await vouch(ctx.claims, 'passkey', freshStepExpiry());
  return go(ctx.state.facts.codesSaved ? next : `/security/setup?next=${encodeURIComponent(next)}`);
}
