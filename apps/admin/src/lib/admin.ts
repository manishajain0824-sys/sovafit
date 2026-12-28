import { cache } from 'react';
import { redirect } from 'next/navigation';
import type { User } from '@supabase/supabase-js';
import { authUnreachable } from '@caltracker/shared';
import { createServerSupabase } from '@/lib/supabase/server';
import { roleAtLeast, type AdminRole } from '@/lib/roles';
import { sessionState } from '@/lib/admin-security/store';

export type AdminContext = { userId: string; name: string; role: AdminRole };

/** First name for "Signed in as …": from the sign-up metadata, else the start of the email. */
function displayName(user: User): string {
  const meta = user.user_metadata as Record<string, unknown>;
  const first = typeof meta.first_name === 'string' ? meta.first_name.trim() : '';
  if (first) return first;
  const full = typeof meta.full_name === 'string' ? meta.full_name.trim().split(/\s+/)[0] : '';
  if (full) return full;
  return (user.email ?? '').split('@')[0] ?? '';
}

/** Supabase Auth gave no answer: an error, never "signed out" or "no two-step" (the proxy normally got there first). */
function mustAnswer(error: unknown): void {
  if (authUnreachable(error)) throw new Error('Could not check the session: Supabase Auth did not answer');
}

/**
 * Who is signed in, once per request. Signed out → /sign-in; not an admin → "Not authorised" (with a sign-out button);
 * password only (aal1), or aal2 without a code this server checked (codes guessed straight against Supabase Auth), →
 * /mfa; a checked session older than 12 hours → /mfa, which asks them to sign in again. The database checks all of
 * this again on every admin_* call.
 */
const loadAdmin = cache(async (): Promise<AdminContext> => {
  const supabase = await createServerSupabase();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  mustAnswer(authError);
  if (!auth.user) redirect('/sign-in');

  const me = await supabase.rpc('admin_me');
  if (me.error) throw new Error(`Could not check admin access: ${me.error.message}`);
  const row = me.data[0];
  if (!row) redirect('/not-authorised?reason=account');

  const aal = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  mustAnswer(aal.error);
  if (aal.data?.currentLevel !== 'aal2') redirect('/mfa');
  const { data: claims, error: claimsError } = await supabase.auth.getClaims();
  mustAnswer(claimsError);
  const sessionId = typeof claims?.claims.session_id === 'string' ? claims.claims.session_id : null;
  const state = await sessionState(auth.user.id, sessionId);
  if (state !== 'ok') redirect(state === 'expired' ? '/mfa?ended=1' : '/mfa');

  return { userId: auth.user.id, name: displayName(auth.user), role: row.role };
});

/**
 * The signed-in admin, or a redirect. An admin below `min` sees "Not authorised" but stays signed in (only
 * non-admins are offered a sign-out, on /not-authorised?reason=account).
 */
export async function requireAdmin(min: AdminRole = 'readonly'): Promise<AdminContext> {
  const admin = await loadAdmin();
  if (!roleAtLeast(admin.role, min)) redirect('/not-authorised?reason=role');
  return admin;
}
