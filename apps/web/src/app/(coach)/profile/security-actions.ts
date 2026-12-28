'use server';

import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ErrorCode } from '@caltracker/shared';
import { requireCoach } from '@/lib/auth';
import { clearSessionStep, clearTrustedDevice, hasFreshProof, loadSecurityRow, sessionClaims, setSessionStep } from '@/lib/coach-security/server';
import * as store from '@/lib/coach-security/store';
import { clearLookHints } from '@/lib/dark-refresh';
import { rememberEndedSession } from '@/lib/ended-session';
import { createServerSupabase } from '@/lib/supabase/server';

// Profile › Sign-in security (SEC3). requireCoach first: only a secure session may change how it signs in.
// Adding a passkey or the authenticator goes through the /security actions (they also serve the first set-up).

export type SecurityOutcome = { ok: true } | { ok: false; code: ErrorCode };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One way to sign in must stay (SEC3 note 2): a passkey or the authenticator app. */
async function methodsLeft(userId: string) {
  const supabase = await createServerSupabase();
  const [passkeys, row] = await Promise.all([
    supabase.from('coach_passkeys').select('passkey_id').eq('user_id', userId),
    loadSecurityRow(supabase, userId),
  ]);
  if (passkeys.error) throw new Error(`Could not load passkeys: ${passkeys.error.message}`);
  return { passkeys: (passkeys.data ?? []).map((p) => p.passkey_id), totp: Boolean(row?.totp_factor_id) };
}

/**
 * Removing a sign-in method needs a fresh check: a code this server checked (with the lock-out) or a passkey sign-in,
 * in the last 10 minutes (the fresh-proof cookie). A hijacked open session, or a trusted device, must not be enough to
 * swap how the coach signs in. The card then asks for the code or a passkey, and tries again.
 */
async function freshlyProven(): Promise<boolean> {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims ? sessionClaims(data.claims) : null;
  const jar = await cookies();
  return claims !== null && (await hasFreshProof((name) => jar.get(name)?.value, claims));
}

/** Removing a method must not make this very session stop counting (it may have signed in with it). */
async function keepThisSession(): Promise<void> {
  const supabase = await createServerSupabase();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims ? sessionClaims(data.claims) : null;
  if (claims) await setSessionStep(await cookies(), (await headers()).get('host'), claims, 'verified');
}

export async function removePasskey(passkeyId: string): Promise<SecurityOutcome> {
  const coach = await requireCoach();
  if (typeof passkeyId !== 'string' || !UUID.test(passkeyId)) return { ok: false, code: 'request_invalid' };
  const left = await methodsLeft(coach.userId);
  if (!left.passkeys.includes(passkeyId)) return { ok: false, code: 'request_invalid' };
  if (left.passkeys.length === 1 && !left.totp) return { ok: false, code: 'two_step_last_method' };
  if (!(await freshlyProven())) return { ok: false, code: 'two_step_fresh_needed' };
  await store.removePasskey(coach.userId, passkeyId);
  await store.logEvent(coach.userId, 'method_removed', { method: 'passkey' });
  await keepThisSession();
  return { ok: true };
}

export async function turnOffAuthenticator(): Promise<SecurityOutcome> {
  const coach = await requireCoach();
  const left = await methodsLeft(coach.userId);
  if (left.passkeys.length === 0) return { ok: false, code: 'two_step_last_method' };
  if (!(await freshlyProven())) return { ok: false, code: 'two_step_fresh_needed' };
  await store.removeAuthenticator(coach.userId);
  await store.logEvent(coach.userId, 'method_removed', { method: 'authenticator' });
  await keepThisSession();
  return { ok: true };
}

/**
 * "Sign out everywhere" (SEC3 note 4): every session of this coach ends (Supabase global sign-out, which also signs the
 * coach's own phone app out) and every trusted device must enter a code again (the device epoch moves on).
 * `shownTo`: the coach whose page asked. After a switch of account in another tab that isn't the one signed in now.
 */
export async function signOutEverywhere(shownTo: string): Promise<never> {
  const coach = await requireCoach();
  await store.bumpEpoch(coach.userId);
  await store.logEvent(coach.userId, 'signed_out_everywhere');
  const supabase = await createServerSupabase();
  await supabase.auth.signOut({ scope: 'global' });
  const jar = await cookies();
  const host = (await headers()).get('host');
  clearSessionStep(jar, host);
  clearTrustedDevice(jar, host);
  clearLookHints(jar);
  // The sign-in page clears this coach's copies on this device. All of them only if this coach was asked (security-card.tsx).
  rememberEndedSession(jar, host, { userId: coach.userId, chosen: shownTo === coach.userId });
  redirect('/sign-in?error=signed-out');
}
