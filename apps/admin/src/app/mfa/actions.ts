'use server';

import { authUnreachable } from '@caltracker/shared';
import { checkAdminCode } from '@/lib/admin-security/verify';
import { MESSAGES } from '@/lib/admin-security/fresh';
import * as store from '@/lib/admin-security/store';
import { createServerSupabase } from '@/lib/supabase/server';

export type MfaResult = { ok: true } | { ok: false; error: string; ended?: true };

/**
 * The two-step code after the password (or the first code of a new authenticator: `factorId`). Checked here, never in
 * the browser: 5 wrong codes lock code entry for 15 minutes (per account, stored in the database). A right code makes
 * this session count until 12 hours after it began (admin_secure_sessions, which every admin_* function requires).
 */
export async function submitMfaCode(input: { code: string; factorId?: string | null }): Promise<MfaResult> {
  const supabase = await createServerSupabase();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authUnreachable(authError)) return { ok: false, error: MESSAGES.unreachable };
  if (!auth.user) return { ok: false, error: MESSAGES.sessionEnded, ended: true };
  const me = await supabase.rpc('admin_me');
  if (me.error || me.data.length === 0) return { ok: false, error: "You don't have permission to do that." };

  const before = await supabase.auth.getClaims();
  if (authUnreachable(before.error)) return { ok: false, error: MESSAGES.unreachable };
  const sessionId = typeof before.data?.claims.session_id === 'string' ? before.data.claims.session_id : null;
  if (!sessionId) return { ok: false, error: MESSAGES.sessionEnded, ended: true };
  // A session past its 12 hours can't be renewed with a code: sign in again (password, then code).
  if ((await store.sessionState(auth.user.id, sessionId)) === 'expired') return { ok: false, error: MESSAGES.sessionEnded, ended: true };

  const checked = await checkAdminCode(supabase, auth.user.id, input?.code, input?.factorId ?? undefined);
  if (!checked.ok) return checked;
  // Counts until 12 hours after this Supabase session began (the database decides).
  if (!(await store.recordCode(auth.user.id, sessionId))) return { ok: false, error: MESSAGES.sessionEnded, ended: true };
  return { ok: true };
}
