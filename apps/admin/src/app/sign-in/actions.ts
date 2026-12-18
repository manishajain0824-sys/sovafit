'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { TURNSTILE_FIELD, checkHuman, hostnameOf } from '@/lib/turnstile';
import { createServerSupabase } from '@/lib/supabase/server';

export type SignInState = { error: string | null; attempt: number };

/**
 * Password first (after Cloudflare Turnstile, so a script can't hammer it); admins then go to two-step (/mfa), anyone
 * else is signed out and told "Not authorised".
 */
export async function signIn(prev: SignInState, formData: FormData): Promise<SignInState> {
  const attempt = (prev?.attempt ?? 0) + 1;
  const emailValue = formData.get('email');
  const passwordValue = formData.get('password');
  const email = typeof emailValue === 'string' ? emailValue.trim() : '';
  const password = typeof passwordValue === 'string' ? passwordValue : '';
  const h = await headers();
  const ip = h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
  const human = await checkHuman(formData.get(TURNSTILE_FIELD), ip, { hostname: hostnameOf(h.get('host')), action: 'admin_sign_in' });
  const checkFailed = { error: "We couldn't check you're a person. Wait a moment, then try again.", attempt };
  if (!human.ok) return checkFailed;

  const supabase = await createServerSupabase();
  const { error } = await supabase.auth.signInWithPassword({ email, password, options: human.captchaToken ? { captchaToken: human.captchaToken } : {} });
  if (error) {
    if (error.code === 'captcha_failed') return checkFailed;
    // Same message for unknown email and wrong password, so we never reveal which emails exist.
    const invalid = error.code === 'invalid_credentials' || error.status === 400;
    return { error: invalid ? 'Incorrect email or password' : 'Something went wrong. Please try again.', attempt };
  }
  // The set-up page (for someone an owner is about to make an admin) keeps them signed in just long enough to do it.
  const forSetup = formData.get('purpose') === 'two-step-setup';
  const me = await supabase.rpc('admin_me');
  if (me.error) return { error: 'Something went wrong. Please try again.', attempt };
  if (me.data.length === 0) {
    if (forSetup) redirect('/set-up-two-step');
    await supabase.auth.signOut({ scope: 'local' });
    redirect('/not-authorised');
  }
  redirect('/mfa');
}
