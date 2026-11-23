'use client';

import type { ErrorCode } from '@caltracker/shared';
import { createBrowserSupabase } from '@/lib/supabase/client';
import { finishPasskeySetup } from './actions';

/** Does this browser do passkeys at all? (Every current Safari, Chrome, Edge and Firefox does.) */
export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential === 'function';
}

export type AddPasskeyResult = { ok: true } | { ok: false; code: ErrorCode; needsCode?: boolean; cancelled?: boolean };

/**
 * Face ID / Touch ID (SEC2, and Profile › + Add passkey): the browser's own passkey prompt, then the server approves the
 * new passkey for the coach site. With the authenticator app on, Supabase wants an AAL2 session to add a passkey:
 * `needsCode` asks the caller to take the 6-digit code first.
 */
export async function addPasskey(): Promise<AddPasskeyResult> {
  const supabase = createBrowserSupabase();
  const registered = await supabase.auth.registerPasskey();
  if (registered.error) {
    const err = registered.error as { code?: string; name?: string; message?: string };
    if (err.code === 'insufficient_aal') return { ok: false, code: 'two_step_code_needed', needsCode: true };
    const cancelled = err.name === 'NotAllowedError' || /cancel|not allowed|abort/i.test(err.message ?? '');
    return { ok: false, code: 'two_step_setup_failed', cancelled };
  }
  const done = await finishPasskeySetup({ passkeyId: registered.data.id });
  return done.ok ? { ok: true } : { ok: false, code: done.code };
}

/** The step-up for the case above: the 6-digit code makes this session AAL2. True when it worked. */
export async function stepUpWithCode(code: string): Promise<boolean> {
  const supabase = createBrowserSupabase();
  const factors = await supabase.auth.mfa.listFactors();
  const factor = factors.data?.totp.find((f) => f.status === 'verified');
  if (!factor) return false;
  const verified = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code: code.trim() });
  return !verified.error;
}
