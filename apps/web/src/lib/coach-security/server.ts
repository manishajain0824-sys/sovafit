import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { decide, lastAuthAt, routeFor, type AmrEntry, type SecurityFacts, type Verdict } from './rule';
import { usableSecret } from './signing';
import { vouchForSession, type SecureVia } from './store';
import {
  FRESH_PROOF_COOKIE,
  FRESH_PROOF_SECONDS,
  freshProofToken,
  readFreshProof,
  SESSION_STEP_COOKIE,
  SESSION_STEP_SECONDS,
  TRUSTED_DEVICE_COOKIE,
  TRUSTED_DEVICE_SECONDS,
  readSessionStep,
  readTrustedDevice,
  securityCookieOptions,
  sessionStepToken,
  trustedDeviceToken,
  type SessionStep,
  type SessionStepKind,
  type TrustedDevice,
} from './tokens';

// Glue between the pure rule and Next.js: reads the JWT claims, the two signed cookies and the coach's own
// coach_security row (RLS), and writes the cookies. Used by the proxy, requireCoach and the /security pages.

/** TRUSTED_DEVICE_SECRET when it is set and long enough, else null (then no cookie is trusted or issued). */
export function cookieSecret(): string | null {
  const s = process.env.TRUSTED_DEVICE_SECRET;
  return usableSecret(s) ? s : null;
}

/** RECOVERY_CODE_PEPPER; recovery codes can't be made or checked without it. */
export function recoveryPepper(): string {
  const s = process.env.RECOVERY_CODE_PEPPER;
  if (!usableSecret(s)) throw new Error('coach-security: RECOVERY_CODE_PEPPER is not set (32+ characters)');
  return s;
}

type Claims = { sub?: unknown; session_id?: unknown; aal?: unknown; amr?: unknown };

export type SessionClaims = { userId: string; sessionId: string | null; aal: string | null; amr: AmrEntry[] };

/** The parts of the verified JWT the rule needs. */
export function sessionClaims(claims: Claims): SessionClaims | null {
  if (typeof claims.sub !== 'string' || !claims.sub) return null;
  // A bare-string amr entry has no time: it gets 0 ("long ago"), so it can never outlast a sign-out-everywhere.
  const amr: AmrEntry[] = Array.isArray(claims.amr)
    ? claims.amr.flatMap((e: unknown): AmrEntry[] => {
        if (typeof e === 'string') return [{ method: e, timestamp: 0 }];
        if (e && typeof e === 'object' && typeof (e as AmrEntry).method === 'string' && typeof (e as AmrEntry).timestamp === 'number') {
          return [{ method: (e as AmrEntry).method, timestamp: (e as AmrEntry).timestamp }];
        }
        return [];
      })
    : [];
  return {
    userId: claims.sub,
    sessionId: typeof claims.session_id === 'string' ? claims.session_id : null,
    aal: typeof claims.aal === 'string' ? claims.aal : null,
    amr,
  };
}

export type SecurityCookies = { trustedDevice: TrustedDevice | null; sessionStep: SessionStep | null };

export async function readSecurityCookies(get: (name: string) => string | undefined): Promise<SecurityCookies> {
  const secret = cookieSecret();
  if (!secret) return { trustedDevice: null, sessionStep: null };
  const [trustedDevice, sessionStep] = await Promise.all([
    readTrustedDevice(secret, get(TRUSTED_DEVICE_COOKIE)),
    readSessionStep(secret, get(SESSION_STEP_COOKIE)),
  ]);
  return { trustedDevice, sessionStep };
}

export type SecurityRow = {
  device_epoch: number;
  epoch_at: string | null;
  epoch_keep_session: string | null;
  codes_generated_at: string | null;
  totp_factor_id: string | null;
};

/** The coach's own coach_security row through RLS (null = no row yet = epoch 0, set-up unfinished). */
export async function loadSecurityRow(supabase: SupabaseClient<Database>, userId: string): Promise<SecurityRow | null> {
  const { data, error } = await supabase
    .from('coach_security')
    .select('device_epoch, epoch_at, epoch_keep_session, codes_generated_at, totp_factor_id')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw new Error(`Could not load sign-in security: ${error.message}`);
  return data;
}

export function buildFacts(claims: SessionClaims, row: SecurityRow | null, cookies: SecurityCookies): SecurityFacts {
  return {
    ...claims,
    deviceEpoch: row?.device_epoch ?? 0,
    epochAt: row?.epoch_at ? Date.parse(row.epoch_at) / 1000 : null,
    epochKeepSession: row?.epoch_keep_session ?? null,
    codesSaved: Boolean(row?.codes_generated_at),
    trustedDevice: cookies.trustedDevice,
    sessionStep: cookies.sessionStep,
    nowSeconds: Math.floor(Date.now() / 1000),
  };
}

/**
 * Has the coach set up a passkey or the authenticator app through CalTracker (approved)? Decides set-up vs code step.
 * Unapproved ones don't count: they may be an intruder's (see the method check).
 */
export async function hasSecondMethod(
  supabase: SupabaseClient<Database>,
  userId: string,
  row: SecurityRow | null,
): Promise<{ passkey: boolean; totp: boolean }> {
  const passkeys = await supabase.from('coach_passkeys').select('passkey_id', { count: 'exact', head: true }).eq('user_id', userId);
  if (passkeys.error) throw new Error(`Could not load passkeys: ${passkeys.error.message}`);
  return { passkey: (passkeys.count ?? 0) > 0, totp: Boolean(row?.totp_factor_id) };
}

export type SecurityState = { verdict: Verdict; route: string | null; facts: SecurityFacts };

/** The verdict and where it sends the coach (null = through). */
export async function securityState(
  supabase: SupabaseClient<Database>,
  claims: SessionClaims,
  row: SecurityRow | null,
  cookies: SecurityCookies,
): Promise<SecurityState> {
  const facts = buildFacts(claims, row, cookies);
  const verdict = decide(facts);
  const route = await routeFor(verdict, async () => {
    const m = await hasSecondMethod(supabase, claims.userId, row);
    return m.passkey || m.totp;
  });
  return { verdict, route, facts };
}

// ---- Writing the cookies (server actions and route handlers only) ----

type CookieJar = { set: (name: string, value: string, options: ReturnType<typeof securityCookieOptions>) => unknown };

export async function setSessionStep(jar: CookieJar, host: string | null, claims: SessionClaims, kind: SessionStepKind): Promise<void> {
  const secret = cookieSecret();
  if (!secret) throw new Error('coach-security: TRUSTED_DEVICE_SECRET is not set (32+ characters)');
  if (!claims.sessionId) throw new Error('coach-security: the session has no id');
  jar.set(SESSION_STEP_COOKIE, await sessionStepToken(secret, claims.userId, claims.sessionId, kind), securityCookieOptions(SESSION_STEP_SECONDS, host));
}

export async function setTrustedDevice(jar: CookieJar, host: string | null, userId: string, epoch: number): Promise<Date> {
  const secret = cookieSecret();
  if (!secret) throw new Error('coach-security: TRUSTED_DEVICE_SECRET is not set (32+ characters)');
  jar.set(TRUSTED_DEVICE_COOKIE, await trustedDeviceToken(secret, userId, epoch), securityCookieOptions(TRUSTED_DEVICE_SECONDS, host));
  return new Date(Date.now() + TRUSTED_DEVICE_SECONDS * 1000);
}

/** The server just checked a code (or a passkey sign-in): this session counts as freshly proven for 10 minutes. */
export async function setFreshProof(jar: CookieJar, host: string | null, claims: SessionClaims): Promise<void> {
  const secret = cookieSecret();
  if (!secret || !claims.sessionId) return;
  jar.set(FRESH_PROOF_COOKIE, await freshProofToken(secret, claims.userId, claims.sessionId), securityCookieOptions(FRESH_PROOF_SECONDS, host));
}

/** Did the server see this session prove itself in the last 10 minutes (fresh-proof cookie)? */
export async function hasFreshProof(get: (name: string) => string | undefined, claims: SessionClaims): Promise<boolean> {
  const secret = cookieSecret();
  if (!secret) return false;
  return (await readFreshProof(secret, get(FRESH_PROOF_COOKIE), claims.userId, claims.sessionId)) !== null;
}

export function clearSessionStep(jar: CookieJar, host: string | null): void {
  jar.set(SESSION_STEP_COOKIE, '', securityCookieOptions(0, host));
}

export function clearTrustedDevice(jar: CookieJar, host: string | null): void {
  jar.set(TRUSTED_DEVICE_COOKIE, '', securityCookieOptions(0, host));
}

// ---- Telling the database (20261121010000_coach_db_enforcement.sql) ----

export type VouchState = { expires_at: string | null; ok: boolean };

/**
 * What the database thinks of this session: its coach_secure_sessions row (own rows through RLS) and whether the
 * database's own check passes (coach_session_ok, with this token). A row the database refuses — say it was written
 * before a sign-out-everywhere it didn't hear about — gets written again.
 */
export async function loadVouch(supabase: SupabaseClient<Database>, sessionId: string | null): Promise<VouchState> {
  if (!sessionId) return { expires_at: null, ok: false };
  const [row, ok] = await Promise.all([
    supabase.from('coach_secure_sessions').select('expires_at').eq('session_id', sessionId).maybeSingle(),
    supabase.rpc('coach_session_ok'),
  ]);
  if (row.error) throw new Error(`Could not load the session's two-step state: ${row.error.message}`);
  if (ok.error) throw new Error(`Could not check the session's two-step state: ${ok.error.message}`);
  return { expires_at: row.data?.expires_at ?? null, ok: ok.data === true };
}

/** When the proof behind a secure verdict runs out: the trusted-device cookie, else the session-step cookie. */
export function proofExpiry(facts: SecurityFacts, via: SecureVia): Date {
  const exp = via === 'trusted_device' ? facts.trustedDevice?.exp : facts.sessionStep?.exp;
  return new Date((exp ?? facts.nowSeconds + SESSION_STEP_SECONDS) * 1000);
}

/**
 * The website's rule passed for this session: vouch for it so the same token reaches the coach's data in the database.
 * `expiresAt`: when the proof (cookie) behind it runs out.
 */
export async function vouch(claims: SessionClaims, via: SecureVia, expiresAt: Date): Promise<void> {
  if (!claims.sessionId) throw new Error('coach-security: the session has no id');
  const authAt = lastAuthAt(claims.amr) ?? 0;
  await vouchForSession(claims.userId, claims.sessionId, via, new Date(authAt * 1000), expiresAt);
}

/** A fresh session-step cookie's expiry (for vouching right after setSessionStep). */
export function freshStepExpiry(): Date {
  return new Date(Date.now() + SESSION_STEP_SECONDS * 1000);
}

/**
 * On a secure page load: vouch unless the database already accepts this session with a row that isn't about to run
 * out (so it is one service-role write per session, not per page). Five minutes of slack so a browser upload in flight isn't cut off.
 */
export async function ensureVouched(
  state: SecurityState,
  claims: SessionClaims,
  existing: VouchState | null,
): Promise<void> {
  if (state.verdict.kind !== 'secure') return;
  if (existing?.ok && existing.expires_at && Date.parse(existing.expires_at) > Date.now() + 5 * 60_000) return;
  const via = state.verdict.via;
  await vouch(claims, via, proofExpiry(state.facts, via));
}
