'use server';

import { redirect } from 'next/navigation';
import { PASSWORD_MIN_LENGTH, authUnreachable, type ErrorCode } from '@caltracker/shared';
import { SHOWN_FIELD } from '@/lib/agreement-texts';
import { landingPath } from '@/lib/coach-security/landing';
import { linkSignInFresh } from '@/lib/coach-security/rule';
import { sessionClaims } from '@/lib/coach-security/server';
import { bumpEpoch, logEvent } from '@/lib/coach-security/store';
import { saveSetPasswordAgreement, setPasswordSource } from '@/lib/join-consent';
import { createServerSupabase } from '@/lib/supabase/server';

export type SetPasswordState = { code: ErrorCode | null };

export async function setPassword(_prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  const password = formData.get('password');
  const confirm = formData.get('confirm');
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) {
    return { code: 'password_too_short' };
  }
  if (password !== confirm) return { code: 'password_mismatch' };

  const supabase = await createServerSupabase();
  // Only a session the reset or invite link just signed in (last 15 minutes). Any other session (a password, passkey or
  // trusted-device sign-in) changes the password from Profile, which asks for the current one: otherwise someone with
  // only the password could set a new one here and sign the real coach out everywhere.
  const before = await supabase.auth.getClaims();
  if (authUnreachable(before.error)) return { code: 'coach_gate_unavailable' };
  const signedIn = before.data?.claims ? sessionClaims(before.data.claims) : null;
  if (!signedIn) return { code: 'session_expired' };
  if (!linkSignInFresh(signedIn.amr, Math.floor(Date.now() / 1000))) return { code: 'set_password_link_needed' };
  // Whoever knew the old password is out: every OTHER session and trusted device ends (this one, just signed in by the
  // email link, stays). Harmless for a brand-new coach from an invite, who has no other sessions.
  const endOthers = async (details: Record<string, unknown>) => {
    const others = await supabase.auth.signOut({ scope: 'others' });
    // No answer: once more. If that fails too, bumpEpoch below still shuts those sessions out of the coach site.
    if (authUnreachable(others.error)) await supabase.auth.signOut({ scope: 'others' });
    // The session read above, not asked for again: a new password doesn't change it, and without an answer this step would
    // be skipped.
    await bumpEpoch(signedIn.userId, signedIn.sessionId);
    await logEvent(signedIn.userId, 'password_changed', details);
  };
  const { data: updated, error } = await supabase.auth.updateUser({ password });
  if (authUnreachable(error)) {
    // The answer got lost, so the new password may be saved.
    await endOthers({ via: 'email_link', confirmed: false });
    return { code: 'coach_gate_unavailable' };
  }
  if (error) {
    // With the authenticator app on, Supabase wants the 6-digit code before a new password (AAL2).
    if (error.code === 'insufficient_aal') return { code: 'two_step_code_needed' };
    return { code: error.code === 'same_password' ? 'password_reused' : 'password_save_failed' };
  }
  // The page showed the agreement sentence. Whether this coach is new is read now: endOthers below leaves the same trace
  // as an earlier password.
  const shown = formData.get(SHOWN_FIELD);
  const source = shown === null ? null : await setPasswordSource(supabase, signedIn.userId, updated.user?.invited_at);
  await endOthers({ via: 'email_link' });
  // On to the code step or the set-up: a password alone never opens the coach site.
  const next = await landingPath(supabase, null);
  // Last: a refused password records nothing, and nobody else is still signed in to the account. If it can't be saved,
  // the coach still goes on with the new password.
  if (source) await saveSetPasswordAgreement(supabase, signedIn.userId, shown, source);
  redirect(next);
}
