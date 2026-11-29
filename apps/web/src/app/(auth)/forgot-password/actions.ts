'use server';

import { headers } from 'next/headers';
import { after } from 'next/server';
import type { ErrorCode } from '@caltracker/shared';
import { TURNSTILE_FIELD, checkHuman, hostnameOf } from '@/lib/coach-security/turnstile';
import { createServerSupabase } from '@/lib/supabase/server';

export type ForgotPasswordState = { done: boolean; code?: ErrorCode; attempt?: number };

/**
 * Sends a password-reset email. The answer is always the same, so nobody can use this form to find out
 * which emails have an account. The email link comes from the "Reset password" template and goes through
 * /auth/confirm to /set-password. GoTrue rate-limits repeated requests.
 *
 * Sending the email (SMTP) takes noticeably longer when the account exists, so waiting for it would leak
 * that fact through response time. The request therefore runs after the response has gone out (Next's
 * `after()`), and every address gets the same fast answer.
 *
 * Cloudflare Turnstile is checked first (SEC1), so a script can't use this form to flood inboxes.
 */
export async function requestPasswordReset(prev: ForgotPasswordState, formData: FormData): Promise<ForgotPasswordState> {
  const h = await headers();
  const ip = h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
  const human = await checkHuman(formData.get(TURNSTILE_FIELD), ip, { hostname: hostnameOf(h.get('host')), action: 'forgot_password' });
  if (!human.ok) {
    return { done: false, code: 'sign_in_check_failed', attempt: (prev.attempt ?? 0) + 1 };
  }
  const value = formData.get('email');
  const email = typeof value === 'string' ? value.trim() : '';
  if (email) {
    const supabase = await createServerSupabase();
    after(async () => {
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(email, human.captchaToken ? { captchaToken: human.captchaToken } : {});
        if (error) console.error('forgot-password: reset request failed', error.code ?? error.status);
      } catch {
        console.error('forgot-password: reset request threw');
      }
    });
  }
  return { done: true };
}
