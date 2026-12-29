'use server';

import { redirect } from 'next/navigation';
import { authUnreachable } from '@caltracker/shared';
import { MESSAGES } from '@/lib/admin-security/fresh';
import { finishSetup, startSetup, type SetupStart } from '@/lib/admin-security/setup';
import { createServerSupabase } from '@/lib/supabase/server';

export async function startTwoStepSetup(): Promise<SetupStart> {
  const supabase = await createServerSupabase();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authUnreachable(authError)) return { ok: false, error: MESSAGES.unreachable };
  if (!auth.user) return { ok: false, error: MESSAGES.sessionEnded };
  return startSetup(supabase, auth.user.id);
}

export type SetupState = { error: string | null };

/**
 * A right code finishes the set-up and signs this browser out: the account has no business here until an owner adds it.
 * Redirects, because signing out re-renders the page and would drop any state the form holds.
 */
export async function finishTwoStepSetup(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const supabase = await createServerSupabase();
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authUnreachable(authError)) return { error: MESSAGES.unreachable };
  if (!auth.user) return { error: MESSAGES.sessionEnded };
  const result = await finishSetup(supabase, auth.user.id, formData.get('code'), formData.get('factorId'));
  if (!result.ok) return { error: result.error };
  await supabase.auth.signOut({ scope: 'local' });
  redirect('/set-up-two-step?done=1');
}
