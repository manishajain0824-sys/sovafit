import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { FRESH_CODE_SECONDS } from './fresh';

// The ONLY place the admin site uses the service-role key (SUPABASE_SECRET_KEY, the new `sb_secret_…` key, or the
// legacy SUPABASE_SERVICE_ROLE_KEY; a Worker secret). Server-only
// (a browser import is a build error; a unit test also checks no client file imports it). Every function takes the
// user and session id from the caller's verified session, never from the browser, and touches only that account's own
// two-step state (20261128210000_admin_secure_sessions.sql, 20261218300000_admin_needs_authenticator.sql):
//   * admin_mfa_attempts: wrong codes and the lock-out (5 tries, then 15 minutes);
//   * admin_secure_sessions: the sessions whose code this server checked. The database requires one for every admin_*
//     function, so an aal2 token from codes guessed straight against Supabase Auth opens nothing.

let cached: SupabaseClient<Database> | null = null;

function service(): SupabaseClient<Database> {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('admin-security: SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is not set');
  cached = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return cached;
}

function check(error: { message: string } | null, what: string): void {
  if (error) throw new Error(`admin-security: ${what}: ${error.message}`);
}

/** Takes an attempt slot before Supabase is asked (one statement: parallel requests can't race past). False = locked. */
export async function takeAttempt(userId: string): Promise<number | null> {
  const { data, error } = await service().rpc('admin_mfa_take_attempt', { p_user_id: userId });
  check(error, 'take attempt');
  return typeof data === 'number' ? data : null;
}

/**
 * Supabase Auth gave no answer to the code this slot was for: the slot goes back. Only while it is still the last one
 * taken; after another try it stays counted, so a wrong code never drops out of the count.
 */
export async function giveBackAttempt(userId: string, slot: number): Promise<void> {
  const { error } = await service().from('admin_mfa_attempts').update({ failed_attempts: slot - 1 }).eq('user_id', userId).eq('failed_attempts', slot);
  check(error, 'give back attempt');
}

/** A wrong code; the 5th in a row locks code entry. True = now locked. */
export async function noteFailure(userId: string): Promise<boolean> {
  const { data, error } = await service().rpc('admin_mfa_note_failure', { p_user_id: userId });
  check(error, 'note failure');
  return Boolean(data);
}

export async function clearFailures(userId: string): Promise<void> {
  const { error } = await service().rpc('admin_mfa_clear_failures', { p_user_id: userId });
  check(error, 'clear failures');
}

export type SessionState = 'ok' | 'missing' | 'expired';

/** Did this server check a code for this session, and is it under 12 hours old? */
export async function sessionState(userId: string, sessionId: string | null): Promise<SessionState> {
  if (!sessionId) return 'missing';
  const { data, error } = await service()
    .from('admin_secure_sessions')
    .select('user_id, expires_at')
    .eq('session_id', sessionId)
    .maybeSingle();
  check(error, 'load session');
  if (!data || data.user_id !== userId) return 'missing';
  return Date.parse(data.expires_at) > Date.now() ? 'ok' : 'expired';
}

/**
 * The code was right: record it for this session (admin_record_code). The session counts until 12 hours after Supabase
 * created it, so a code never renews an old session. False = the session is already past that: sign in again.
 */
export async function recordCode(userId: string, sessionId: string): Promise<boolean> {
  const { data, error } = await service().rpc('admin_record_code', { p_user_id: userId, p_session_id: sessionId });
  check(error, 'record code');
  return typeof data === 'string';
}

/** Did this server check a code in this session in the last 10 minutes (owner actions)? */
export async function codeFresh(userId: string, sessionId: string | null): Promise<boolean> {
  if (!sessionId) return false;
  const { data, error } = await service()
    .from('admin_secure_sessions')
    .select('user_id, code_at, expires_at')
    .eq('session_id', sessionId)
    .maybeSingle();
  check(error, 'load code time');
  return Boolean(data && data.user_id === userId && Date.parse(data.expires_at) > Date.now() && Date.now() - Date.parse(data.code_at) < FRESH_CODE_SECONDS * 1000);
}

/** Set-up for a future admin: false = too many starts this hour. Records the start in the audit log. */
export async function takeSetup(userId: string): Promise<boolean> {
  const { data, error } = await service().rpc('admin_two_step_setup_take', { p_user_id: userId });
  check(error, 'take set-up');
  return data === true;
}

export async function noteSetup(userId: string): Promise<void> {
  const { error } = await service().rpc('admin_two_step_setup_done', { p_user_id: userId });
  check(error, 'record set-up');
}

/** Sign-out: the session stops counting at once. */
export async function forgetSession(userId: string, sessionId: string): Promise<void> {
  const { error } = await service().from('admin_secure_sessions').delete().eq('session_id', sessionId).eq('user_id', userId);
  check(error, 'forget session');
}
