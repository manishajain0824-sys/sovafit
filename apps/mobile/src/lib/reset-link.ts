import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, passwordBytes, type ErrorCode } from '@caltracker/shared';
import { isAuthRetryableFetchError, type SupabaseClient } from '@supabase/supabase-js';
import { isNoSignal } from './network-failure';

// A client's "Reset password" email opens https://sovafit.app/app/reset?token_hash=... in the app (universal link).
// The token is spent only when the client presses Save with a valid new password, so opening the screen alone does
// nothing and an abandoned screen leaves the link usable until it expires. Coaches use the website only: a coach
// account is signed straight out again and its password is never changed here.

export type ClientResetResult = { ok: true; email: string | null } | { ok: false; code: ErrorCode };

/** token_hash values are long hex strings; anything else (paths, scripts, short junk) is not one. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{16,128}$/;

/** The `token_hash` from the route param, else the link's query string. Fragments are never read. */
export function resetTokenFromLink(param: string | string[] | undefined, url: string | null): string | null {
  if (typeof param === 'string' && TOKEN_SHAPE.test(param)) return param;
  if (!url) return null;
  try {
    const t = new URL(url).searchParams.get('token_hash');
    return t && TOKEN_SHAPE.test(t) ? t : null;
  } catch {
    return null;
  }
}

function isNetworkFailure(e: unknown): boolean {
  return isAuthRetryableFetchError(e) || e instanceof TypeError;
}

/**
 * Verifies the recovery token, checks the account is not a coach's, sets the new password and ends every other
 * session. `isCoach`: true = coach, null = could not be checked (treated as a refusal). Never throws.
 */
export async function completeClientReset(
  client: Pick<SupabaseClient, 'auth'>,
  { tokenHash, password }: { tokenHash: string; password: string },
  isCoach: (userId: string) => Promise<boolean | null>,
): Promise<ClientResetResult> {
  if (password.length < PASSWORD_MIN_LENGTH) return { ok: false, code: 'password_too_short' };
  if (passwordBytes(password) > PASSWORD_MAX_LENGTH) return { ok: false, code: 'password_too_long' };
  try {
    const verified = await client.auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' });
    if (verified.error || !verified.data.user) {
      return { ok: false, code: isNoSignal(verified.error) ? 'network_offline' : isNetworkFailure(verified.error) ? 'server_error' : 'reset_link_expired' };
    }
    // The link has signed this phone in. Until the password is saved, any failure ends that session again.
    const dropSession = () => client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    const coach = await isCoach(verified.data.user.id).catch(() => null);
    if (coach !== false) {
      await dropSession();
      return { ok: false, code: coach ? 'reset_coach_account' : 'password_save_failed' };
    }
    let updated: Awaited<ReturnType<typeof client.auth.updateUser>>;
    try {
      updated = await client.auth.updateUser({ password });
    } catch (e) {
      await dropSession();
      return { ok: false, code: isNoSignal(e) ? 'network_offline' : 'password_save_failed' };
    }
    const { error } = updated;
    if (error) {
      await dropSession();
      if (isNoSignal(error)) return { ok: false, code: 'network_offline' };
      const errCode = (error as { code?: string }).code;
      if (errCode === 'insufficient_aal') return { ok: false, code: 'reset_needs_second_step' };
      return { ok: false, code: errCode === 'same_password' ? 'password_reused' : 'password_save_failed' };
    }
    // Whoever knew the old password is out everywhere else; this phone, just signed in by the link, stays.
    await client.auth.signOut({ scope: 'others' }).catch(() => undefined);
    return { ok: true, email: verified.data.user.email ?? null };
  } catch (e) {
    return { ok: false, code: isNoSignal(e) ? 'network_offline' : 'password_save_failed' };
  }
}
