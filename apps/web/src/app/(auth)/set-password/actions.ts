'use server';

import { redirect } from 'next/navigation';
import type { ErrorCode } from '@caltracker/shared';
import { landingPath } from '@/lib/coach-security/landing';
import { createServerSupabase } from '@/lib/supabase/server';

export type SetPasswordState = { code: ErrorCode | null };

export async function setPassword(_prev: SetPasswordState, formData: FormData): Promise<SetPasswordState> {
  const password = formData.get('password');
  const confirm = formData.get('confirm');
  if (typeof password !== 'string' || password.length < 8) {
    return { code: 'password_too_short' };
  }
  if (password !== confirm) return { code: 'password_mismatch' };

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) {
    // With the authenticator app on, Supabase wants the 6-digit code before a new password (AAL2).
    if (error.code === 'insufficient_aal') return { code: 'two_step_code_needed' };
    return { code: error.code === 'same_password' ? 'password_reused' : 'password_save_failed' };
  }
  // On to the code step or the set-up: a password alone never opens the coach site.
  redirect(await landingPath(supabase, null));
}
