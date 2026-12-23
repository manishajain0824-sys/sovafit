import { clientResetRedirect, type ErrorCode } from '@caltracker/shared';
import type { SupabaseClient } from '@supabase/supabase-js';
import { isNetworkFailure, isNoSignal } from './network-failure';

// "Forgot password?" from the sign-in screen. The email's link is the universal link https://sovafit.app/app/reset, which
// opens this app's own set-password screen (app/app/reset.tsx). Without the app it lands on the website's page of the same
// path, which offers the App Store and, on a computer, setting the password on the website.

/** Shown after every send, whether or not the email has an account (the web shows the same words). */
export const RESET_SENT = "If that email has an account, we've sent a link. It can take a minute to arrive.";

export type ResetResult = { ok: true } | { ok: false; code: ErrorCode };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Our own code for a failed reset request. Never the raw auth message. */
export function resetErrorCode(err: unknown): ErrorCode {
  if (isNoSignal(err)) return 'network_offline';
  if (isNetworkFailure(err)) return 'reset_send_failed'; // a timeout does not say the request never arrived
  const e = (err ?? {}) as { status?: unknown; code?: unknown };
  if (e.status === 429) return 'reset_rate_limited';
  if (e.code === 'email_address_invalid' || e.code === 'validation_failed') return 'reset_email_invalid';
  return 'reset_send_failed';
}

/**
 * Asks Supabase to send the "Reset password" email. Never throws.
 * redirectTo is the app's universal link; the recovery template uses it when present (supabase/templates/recovery.html).
 * The web's forgot-password form sends none, so coach emails stay exactly as before.
 */
export async function requestPasswordReset(client: Pick<SupabaseClient, 'auth'>, rawEmail: string): Promise<ResetResult> {
  const email = rawEmail.trim();
  if (!EMAIL.test(email)) return { ok: false, code: 'reset_email_invalid' };
  try {
    const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: clientResetRedirect() });
    return error ? { ok: false, code: resetErrorCode(error) } : { ok: true };
  } catch (e) {
    return { ok: false, code: resetErrorCode(e) };
  }
}

/** The Forgot password link, carrying the email already typed on sign-in. */
export function forgotPasswordHref(email: string): { pathname: '/forgot-password'; params?: { email: string } } {
  const clean = email.trim();
  return clean ? { pathname: '/forgot-password', params: { email: clean } } : { pathname: '/forgot-password' };
}
