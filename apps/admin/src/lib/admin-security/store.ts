import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';

// The ONLY place the admin site uses the service-role key (SUPABASE_SERVICE_ROLE_KEY, a Worker secret). Server-only
// (a browser import is a build error; a unit test also checks no client file imports it). Every function takes the
// user and session id from the caller's verified session, never from the browser, and touches only the admin's own
// two-step state (20261128210000_admin_secure_sessions.sql):
//   * admin_mfa_attempts: wrong codes and the lock-out (5 tries, then 15 minutes);
//   * admin_secure_sessions: the sessions whose code this server checked. The database requires one for every admin_*
//     function, so an aal2 token from codes guessed straight against Supabase Auth opens nothing.

let cached: SupabaseClient<Database> | null = null;

function service(): SupabaseClient<Database> {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('admin-security: SUPABASE_SERVICE_ROLE_KEY is not set');
  cached = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return cached;
}

function check(error: { message: string } | null, what: string): void {
  if (error) throw new Error(`admin-security: ${what}: ${error.message}`);
}

/** Takes an attempt slot before Supabase is asked (one statement: parallel requests can't race past). False = locked. */
export async function takeAttempt(userId: string): Promise<boolean> {
  const { data, error } = await service().rpc('admin_mfa_take_attempt', { p_user_id: userId });
  check(error, 'take attempt');
  return typeof data === 'number';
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
 * The code was right: this session counts for 12 hours from now (the database sets the expiry). A session that already
 * has a row keeps it, so a fresh code for an owner action never stretches the 12 hours.
 */
export async function recordSession(userId: string, sessionId: string): Promise<void> {
  const db = service();
  const old = await db.from('admin_secure_sessions').delete().eq('user_id', userId).lt('expires_at', new Date().toISOString());
  check(old.error, 'clear old sessions');
  const { error } = await db
    .from('admin_secure_sessions')
    .upsert({ session_id: sessionId, user_id: userId }, { onConflict: 'session_id', ignoreDuplicates: true });
  check(error, 'record session');
}

/** Sign-out: the session stops counting at once. */
export async function forgetSession(userId: string, sessionId: string): Promise<void> {
  const { error } = await service().from('admin_secure_sessions').delete().eq('session_id', sessionId).eq('user_id', userId);
  check(error, 'forget session');
}
