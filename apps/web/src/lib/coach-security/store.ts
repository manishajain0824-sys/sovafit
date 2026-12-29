import 'server-only';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { secretSupabaseKey, type Database } from '@caltracker/shared';
import { supabasePublicKey } from '@/lib/supabase/keys';

// One of two places the coach website uses the secret key (the other, lib/marketing/quota.ts, only takes the public
// site's form quota). Worker secret SUPABASE_SECRET_KEY, sb_secret_… (the legacy
// SUPABASE_SERVICE_ROLE_KEY is the fallback until the cut-over, docs/runbooks/supabase-api-keys.md). Server-only
// (`import 'server-only'` above makes a browser import a build error): imported from server actions, route handlers and server components, never from a 'use client' file (a unit test
// checks). Every function takes the user id from the caller's verified session (requireCoach or the security pages),
// never from the browser, and touches only that user's sign-in security:
//   * recovery codes (no client access at all: the table has no RLS policy);
//   * approved passkeys, trusted devices, device epoch, last sign-in (coaches may read their own rows, not write them);
//   * Supabase Auth admin calls that a password-only (AAL1) session can't make itself: removing the lost authenticator
//     after a recovery code, removing a passkey or the authenticator from Settings, removing an unapproved passkey or
//     authenticator in the method check.

let cached: SupabaseClient<Database> | null = null;

function service(): SupabaseClient<Database> {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!url) throw new Error('coach-security: NEXT_PUBLIC_SUPABASE_URL is not set');
  let key: string;
  try {
    key = secretSupabaseKey(process.env.SUPABASE_SECRET_KEY, process.env.SUPABASE_SERVICE_ROLE_KEY);
  } catch (e) {
    throw new Error(`coach-security: SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY) is not usable: ${(e as Error).message}`, { cause: e });
  }
  cached = createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return cached;
}

function check(error: { message: string } | null, what: string): void {
  if (error) throw new Error(`coach-security: ${what}: ${error.message}`);
}

export type SignInMethod = 'passkey' | 'totp' | 'recovery' | 'trusted_device' | 'setup';

// ---- Recovery codes ----

export async function recoveryCodesLeft(userId: string): Promise<number> {
  const { count, error } = await service()
    .from('coach_recovery_codes')
    .select('id', { count: 'exact' })
    .limit(1)
    .eq('user_id', userId)
    .is('used_at', null);
  check(error, 'count recovery codes');
  return count ?? 0;
}

/**
 * Replaces every code of this user with `hashes`. `finished`: also mark the set-up finished (Settings "New codes");
 * the first set-up marks it only when the coach taps "I saved them" (markCodesSaved).
 */
export async function saveRecoveryCodes(userId: string, hashes: string[], finished: boolean): Promise<void> {
  const db = service();
  const removed = await db.from('coach_recovery_codes').delete().eq('user_id', userId);
  check(removed.error, 'remove old recovery codes');
  const inserted = await db.from('coach_recovery_codes').insert(hashes.map((code_hash) => ({ user_id: userId, code_hash })));
  check(inserted.error, 'save recovery codes');
  if (finished) await markCodesSaved(userId);
}

/** "I saved them": the set-up is finished. */
export async function markCodesSaved(userId: string): Promise<void> {
  const state = await service()
    .from('coach_security')
    .upsert({ user_id: userId, codes_generated_at: new Date().toISOString(), updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  check(state.error, 'mark set-up finished');
}

/** Spends one unused code in a single statement (two tabs can't both use it). True when it was valid. */
export async function consumeRecoveryCode(userId: string, hash: string): Promise<boolean> {
  const { data, error } = await service()
    .from('coach_recovery_codes')
    .update({ used_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('code_hash', hash)
    .is('used_at', null)
    .select('id');
  check(error, 'use recovery code');
  return (data ?? []).length === 1;
}

/**
 * After a recovery code: the coach lost their authenticator (or passkey device). Removes the approved authenticator so
 * they can set up a new one (Supabase only lets an AAL2 session remove it, and they can't reach AAL2 without it), and
 * marks the set-up unfinished so they save new codes. Only CalTracker's own authenticator goes: any other factor (an
 * admin's admin-site authenticator) is left alone. Passkeys stay; Settings lists them so a lost one can be removed.
 */
export async function resetAfterRecoveryCode(userId: string): Promise<void> {
  await deleteApprovedAuthenticator(userId);
  const state = await service()
    .from('coach_security')
    .upsert({ user_id: userId, codes_generated_at: null, totp_factor_id: null, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  check(state.error, 'mark set-up unfinished');
}

// ---- Authenticator app ----

/** Removes the authenticator the coach set up through CalTracker (coach_security.totp_factor_id), and nothing else. */
async function deleteApprovedAuthenticator(userId: string): Promise<void> {
  const db = service();
  const state = await db.from('coach_security').select('totp_factor_id').eq('user_id', userId).maybeSingle();
  check(state.error, 'load approved authenticator');
  const id = state.data?.totp_factor_id;
  if (!id) return;
  const del = await db.auth.admin.mfa.deleteFactor({ userId, id });
  if (del.error && del.error.status !== 404) check(del.error, 'remove authenticator');
}

// ---- Lock-out and events ----

export type SecurityEvent = 'code_failed' | 'recovery_failed' | 'recovery_used' | 'password_changed' | 'signed_out_everywhere' | 'method_removed';

/**
 * Before a code is checked: takes an attempt slot in one database statement (parallel requests can't slip past the
 * limit) and returns its number, 1 to 5. Null = code entry is locked (5 tries, then 15 minutes).
 */
export async function takeAttempt(userId: string): Promise<number | null> {
  const { data, error } = await service().rpc('coach_security_take_attempt', { p_user_id: userId });
  check(error, 'take attempt');
  return typeof data === 'number' ? data : null;
}

/**
 * Supabase Auth gave no answer to the code this slot was for: the slot goes back. Only while it is still the last one
 * taken; after another try it stays counted, so a wrong code never drops out of the count.
 */
export async function giveBackAttempt(userId: string, slot: number): Promise<void> {
  const { error } = await service().from('coach_security').update({ failed_attempts: slot - 1 }).eq('user_id', userId).eq('failed_attempts', slot);
  check(error, 'give back attempt');
}

/** A wrong code: logged; the 5th wrong one in a row locks code entry straight away. Returns the lock time, or null. */
export async function noteFailure(userId: string, kind: 'code_failed' | 'recovery_failed'): Promise<Date | null> {
  const { data, error } = await service().rpc('coach_security_note_failure', { p_user_id: userId, p_kind: kind });
  check(error, 'note failure');
  return data ? new Date(data) : null;
}

/** An email code for the first set-up: at most 3 per 15 minutes, none while locked. True = send it. */
export async function takeEmailSend(userId: string): Promise<boolean> {
  const { data, error } = await service().rpc('coach_security_take_email_send', { p_user_id: userId });
  check(error, 'take email send');
  return data === true;
}

/** A right code: the wrong-code count starts again. */
export async function clearFailures(userId: string): Promise<void> {
  const { error } = await service()
    .from('coach_security')
    .update({ failed_attempts: 0, locked_until: null, updated_at: new Date().toISOString() })
    .eq('user_id', userId);
  check(error, 'clear failures');
}

export async function logEvent(userId: string, kind: SecurityEvent, details: Record<string, unknown> = {}): Promise<void> {
  const { error } = await service().from('coach_security_events').insert({ user_id: userId, kind, details: details as never });
  check(error, 'log event');
}

// ---- Passkeys ----

/** Records a passkey the coach just added from CalTracker, after checking Supabase really has it for this user. */
export async function approvePasskey(userId: string, passkeyId: string, label: string): Promise<boolean> {
  const found = (await listPasskeys(userId)).find((p) => p.id === passkeyId);
  if (!found) return false;
  const { error } = await service()
    .from('coach_passkeys')
    .upsert({ passkey_id: passkeyId, user_id: userId, friendly_name: label.slice(0, 60), created_at: found.created_at }, { onConflict: 'passkey_id' });
  check(error, 'approve passkey');
  return true;
}

/** Removes one of this coach's passkeys from Supabase Auth and from the approved list. */
export async function removePasskey(userId: string, passkeyId: string): Promise<void> {
  const db = service();
  const del = await db.auth.admin.passkey.deletePasskey({ userId, passkeyId });
  if (del.error && del.error.status !== 404) check(del.error, 'remove passkey');
  const row = await db.from('coach_passkeys').delete().eq('user_id', userId).eq('passkey_id', passkeyId);
  check(row.error, 'forget passkey');
}

/**
 * A passkey the browser just registered but the server refused to approve (no fresh check): takes it off the account
 * again. Never one that is already approved (coach_passkeys), so a forged id can't remove a working passkey.
 */
export async function removeUnapprovedPasskey(userId: string, passkeyId: string): Promise<void> {
  const db = service();
  const approved = await db.from('coach_passkeys').select('passkey_id').eq('user_id', userId).eq('passkey_id', passkeyId).maybeSingle();
  check(approved.error, 'check approved passkey');
  if (approved.data) return;
  const del = await db.auth.admin.passkey.deletePasskey({ userId, passkeyId });
  if (del.error && del.error.status !== 404) check(del.error, 'remove unapproved passkey');
}

/**
 * An authenticator the browser just enrolled from Profile but the server refused to approve: removed again. Only one
 * that isn't the approved authenticator, was created in the last 15 minutes, and never on a Sovafit admin's account
 * (their admin-site authenticator must stay).
 */
export async function removeNewAuthenticator(userId: string, factorId: string): Promise<void> {
  const db = service();
  const [state, admin, listed] = await Promise.all([
    db.from('coach_security').select('totp_factor_id').eq('user_id', userId).maybeSingle(),
    db.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle(),
    db.auth.admin.mfa.listFactors({ userId }),
  ]);
  check(state.error, 'load approved authenticator');
  check(admin.error, 'check admin');
  check(listed.error, 'list factors');
  if (admin.data || state.data?.totp_factor_id === factorId) return;
  const factor = (listed.data?.factors ?? []).find((f) => f.id === factorId && f.factor_type === 'totp');
  if (!factor || Date.now() - Date.parse(factor.created_at) > 15 * 60_000) return;
  const del = await db.auth.admin.mfa.deleteFactor({ userId, id: factorId });
  if (del.error && del.error.status !== 404) check(del.error, 'remove new authenticator');
}

let passkeysOn: { value: boolean; at: number } | null = null;

/**
 * Is passkey sign-in switched on in Supabase Auth (its public settings)? Without it nobody can sign in with a passkey,
 * and older Auth (the local CI stack) has no passkey endpoints at all, so there is nothing to list. Cached 5 minutes.
 */
export async function passkeysEnabled(): Promise<boolean> {
  if (passkeysOn && Date.now() - passkeysOn.at < 5 * 60_000) return passkeysOn.value;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = supabasePublicKey();
  if (!url) throw new Error('coach-security: Supabase URL missing');
  const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: key }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`coach-security: auth settings ${res.status}`);
  const value = ((await res.json()) as { passkeys_enabled?: unknown }).passkeys_enabled === true;
  passkeysOn = { value, at: Date.now() };
  return value;
}

async function listPasskeys(userId: string): Promise<Array<{ id: string; created_at: string }>> {
  if (!(await passkeysEnabled())) return [];
  const listed = await service().auth.admin.passkey.listPasskeys({ userId });
  check(listed.error, 'list passkeys');
  return listed.data ?? [];
}

/**
 * planted     — a passkey or authenticator nobody added through CalTracker was found and removed.
 * admin_code  — an admin signed in with their admin-site authenticator, which the coach site doesn't trust (yet).
 * passkeys_off — a passkey sign-in while Supabase reports passkeys off: it can't be checked.
 */
export type MethodCheck = { ok: true; removed: number } | { ok: false; removed: number; reason: 'planted' | 'admin_code' | 'passkeys_off' };

/**
 * The method check, once per passkey or authenticator-code sign-in: every passkey and verified authenticator on the
 * account must be one the coach added through CalTracker. Supabase lets a password-only session add a passkey, or enrol
 * an authenticator, on an account that doesn't have one, so anything unapproved means someone with the password added
 * it: it is removed and the sign-in doesn't count.
 *
 * CalTracker admins: their admin-site authenticator is never removed here (the admin site needs it) and never approved
 * here either. While one that CalTracker didn't approve exists, a sign-in that used a code doesn't count, because
 * the token can't say which authenticator made it. `codeProven`: the code was just checked against the approved
 * authenticator (the code step), so that doubt doesn't arise.
 */
export async function checkMethods(
  userId: string,
  session: { usedPasskey: boolean; usedCode: boolean; codeProven: boolean },
): Promise<MethodCheck> {
  const db = service();
  const passkeysOn = await passkeysEnabled();
  // A passkey sign-in while Supabase says passkeys are off can't be checked: refuse it rather than wave it through.
  if (session.usedPasskey && !passkeysOn) return { ok: false, removed: 0, reason: 'passkeys_off' };
  const [passkeys, factors, approved, state, admin] = await Promise.all([
    listPasskeys(userId),
    db.auth.admin.mfa.listFactors({ userId }),
    db.from('coach_passkeys').select('passkey_id').eq('user_id', userId),
    db.from('coach_security').select('totp_factor_id').eq('user_id', userId).maybeSingle(),
    db.from('admin_users').select('user_id').eq('user_id', userId).maybeSingle(),
  ]);
  check(factors.error, 'list factors');
  check(approved.error, 'load approved passkeys');
  check(state.error, 'load approved authenticator');
  check(admin.error, 'check admin');

  const okPasskeys = new Set((approved.data ?? []).map((r) => r.passkey_id));
  const strangerPasskeys = passkeys.filter((p) => !okPasskeys.has(p.id));
  const okTotp = state.data?.totp_factor_id ?? null;
  const strangerTotps = (factors.data?.factors ?? []).filter((f) => f.factor_type === 'totp' && f.status === 'verified' && f.id !== okTotp);

  for (const p of strangerPasskeys) {
    const del = await db.auth.admin.passkey.deletePasskey({ userId, passkeyId: p.id });
    if (del.error && del.error.status !== 404) check(del.error, 'remove unapproved passkey');
  }
  if (admin.data) {
    if (strangerPasskeys.length > 0) return { ok: false, removed: strangerPasskeys.length, reason: 'planted' };
    const doubtfulCode = strangerTotps.length > 0 && session.usedCode && !session.codeProven;
    return doubtfulCode ? { ok: false, removed: 0, reason: 'admin_code' } : { ok: true, removed: 0 };
  }
  for (const f of strangerTotps) {
    const del = await db.auth.admin.mfa.deleteFactor({ userId, id: f.id });
    if (del.error && del.error.status !== 404) check(del.error, 'remove unapproved authenticator');
  }
  const removed = strangerPasskeys.length + strangerTotps.length;
  return removed === 0 ? { ok: true, removed } : { ok: false, removed, reason: 'planted' };
}

/** Records the authenticator the coach just set up through CalTracker (set-up, recovery, or Settings). */
export async function approveAuthenticator(userId: string, factorId: string): Promise<void> {
  const { error } = await service()
    .from('coach_security')
    .upsert({ user_id: userId, totp_factor_id: factorId, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  check(error, 'approve authenticator');
}

/** The verified authenticator factors on the account (admin view: includes ones a session can't list for itself). */
export async function verifiedAuthenticators(userId: string): Promise<Array<{ id: string; created_at: string }>> {
  const listed = await service().auth.admin.mfa.listFactors({ userId });
  check(listed.error, 'list factors');
  return (listed.data?.factors ?? []).filter((f) => f.factor_type === 'totp' && f.status === 'verified');
}

/** Turns the authenticator app off (Settings): removes the approved one from Supabase Auth and from the record. */
export async function removeAuthenticator(userId: string): Promise<void> {
  await deleteApprovedAuthenticator(userId);
  const { error } = await service()
    .from('coach_security')
    .upsert({ user_id: userId, totp_factor_id: null, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  check(error, 'forget authenticator');
}

// ---- Epoch, trusted devices, last sign-in ----

/**
 * "Sign out everywhere", a recovery code, a new password: every trusted device and every session signed in before now
 * stops counting on the coach site, except `keepSession` (the session making the change). Returns the new epoch.
 */
export async function bumpEpoch(userId: string, keepSession: string | null = null): Promise<number> {
  const { data, error } = await service().rpc('coach_security_bump_epoch', { p_user_id: userId, ...(keepSession ? { p_keep_session: keepSession } : {}) });
  check(error, 'bump epoch');
  const cleared = await service().from('coach_trusted_devices').delete().eq('user_id', userId);
  check(cleared.error, 'forget trusted devices');
  if (typeof data !== 'number') throw new Error('coach-security: bump epoch returned nothing');
  return data;
}

export async function addTrustedDevice(userId: string, label: string, epoch: number, expiresAt: Date): Promise<void> {
  const db = service();
  await db.from('coach_trusted_devices').delete().eq('user_id', userId).lt('expires_at', new Date().toISOString());
  const { error } = await db
    .from('coach_trusted_devices')
    .insert({ user_id: userId, label: label.slice(0, 60), device_epoch: epoch, expires_at: expiresAt.toISOString() });
  check(error, 'remember trusted device');
}

export async function recordSignIn(userId: string, method: SignInMethod): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await service()
    .from('coach_security')
    .upsert({ user_id: userId, last_signin_at: now, last_signin_method: method, updated_at: now }, { onConflict: 'user_id' });
  check(error, 'record sign-in');
}

// ---- Vouching for a session (database-level two-step, 20261121010000_coach_db_enforcement.sql) ----

// The `via` values live in facts.ts (shared with the Worker's /api/vouch).
export type { SecureVia } from './facts';
import type { SecureVia } from './facts';

/**
 * Tells the database this Supabase session passed the coach-site rule, so its token may reach the coach's workspace
 * data directly too (PostgREST, Storage, Realtime). Without a row a coach's token gets nothing of the workspaces they
 * coach. `authAt`: when the session last proved who it is (newest JWT amr time) — the database refuses it if that is
 * older than the last sign-out-everywhere. `expiresAt`: when the website's own proof (cookie) runs out. Also drops this
 * coach's rows that have run out.
 */
export async function vouchForSession(
  userId: string,
  sessionId: string,
  via: SecureVia,
  authAt: Date,
  expiresAt: Date,
): Promise<void> {
  const db = service();
  // Both at once: the sign-in path waits on this. The clean-up only touches rows that have already run out.
  const [vouched, old] = await Promise.all([
    db.from('coach_secure_sessions').upsert(
      // created_at is the database's own clock (its default), never this server's.
      { session_id: sessionId, user_id: userId, via, auth_at: authAt.toISOString(), expires_at: expiresAt.toISOString() },
      { onConflict: 'session_id' },
    ),
    db.from('coach_secure_sessions').delete().eq('user_id', userId).lt('expires_at', new Date().toISOString()),
  ]);
  check(vouched.error, 'vouch for session');
  check(old.error, 'forget ended sessions');
}

/** Sign-out: this session's token stops reaching coach data at once, not when it expires. */
export async function forgetSession(userId: string, sessionId: string): Promise<void> {
  const { error } = await service().from('coach_secure_sessions').delete().eq('user_id', userId).eq('session_id', sessionId);
  check(error, 'forget session');
}
