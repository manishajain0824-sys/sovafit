'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ErrorCode } from '@caltracker/shared';
import { landingPath } from '@/lib/coach-security/landing';
import { TURNSTILE_FIELD, hostnameOf, verifyTurnstile } from '@/lib/coach-security/turnstile';
import { createServerSupabase } from '@/lib/supabase/server';

export type SignInState = { code: ErrorCode | null; attempt: number };

/** The visitor's address for Cloudflare's check: Cloudflare's own header first, then the usual proxy header. */
function clientIp(h: Headers): string | null {
  return h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

/**
 * Email + password (SEC1). Turnstile first, so a script can't hammer the password check. A password alone never opens
 * the coach site: /security sends the coach on to the code step, the set-up, or (trusted device) straight in.
 */
export async function signIn(prev: SignInState, formData: FormData): Promise<SignInState> {
  const attempt = prev.attempt + 1;
  const emailValue = formData.get('email');
  const passwordValue = formData.get('password');
  const nextValue = formData.get('next');
  const email = typeof emailValue === 'string' ? emailValue.trim() : '';
  const password = typeof passwordValue === 'string' ? passwordValue : '';
  const h = await headers();
  const human = await verifyTurnstile(formData.get(TURNSTILE_FIELD), clientIp(h), { hostname: hostnameOf(h.get('host')), action: 'sign_in' });
  if (!human) return { code: 'sign_in_check_failed', attempt };

  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    // Same message for unknown email and wrong password, so we never reveal which emails exist.
    const invalid = error.code === 'invalid_credentials' || error.status === 400;
    return { code: invalid ? 'sign_in_failed' : 'server_error', attempt };
  }

  redirect(await landingPath(supabase, nextValue, data.session.access_token));
}
