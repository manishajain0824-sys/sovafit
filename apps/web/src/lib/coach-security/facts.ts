import { type AmrEntry, type SecurityFacts } from './rule';
import {
  SESSION_STEP_COOKIE,
  SESSION_STEP_SECONDS,
  TRUSTED_DEVICE_COOKIE,
  readSessionStep,
  readTrustedDevice,
  type SessionStep,
  type TrustedDevice,
} from './tokens';

// The inputs of the coach sign-in rule (rule.ts), gathered from the verified JWT claims, the two signed cookies and the
// coach's coach_security row. Pure and host-free (no Next.js, no `server-only`, no Supabase client): the Next.js glue
// (server.ts) and the Worker's /api/vouch handler (src/worker/vouch.ts) share it, so both apply exactly the same rule.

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

/** The two signed cookies, signature-checked with `secret` (null: no usable secret, so no cookie is trusted). */
export async function readSecurityCookiesWith(secret: string | null, get: (name: string) => string | undefined): Promise<SecurityCookies> {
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

/** The coach_security columns the rule reads (PostgREST select list). */
export const SECURITY_ROW_SELECT = 'device_epoch, epoch_at, epoch_keep_session, codes_generated_at, totp_factor_id';

export function buildFacts(claims: SessionClaims, row: SecurityRow | null, cookies: SecurityCookies, nowSeconds = Math.floor(Date.now() / 1000)): SecurityFacts {
  return {
    ...claims,
    deviceEpoch: row?.device_epoch ?? 0,
    epochAt: row?.epoch_at ? Date.parse(row.epoch_at) / 1000 : null,
    epochKeepSession: row?.epoch_keep_session ?? null,
    codesSaved: Boolean(row?.codes_generated_at),
    trustedDevice: cookies.trustedDevice,
    sessionStep: cookies.sessionStep,
    nowSeconds,
  };
}

/** How a session counts as secure in coach_secure_sessions.via. */
export type SecureVia = 'passkey' | 'totp' | 'verified' | 'trusted_device' | 'setup';

/** When the proof behind a secure verdict runs out: the trusted-device cookie, else the session-step cookie. */
export function proofExpiry(facts: SecurityFacts, via: SecureVia): Date {
  const exp = via === 'trusted_device' ? facts.trustedDevice?.exp : facts.sessionStep?.exp;
  return new Date((exp ?? facts.nowSeconds + SESSION_STEP_SECONDS) * 1000);
}

/** Vouch again when the database's row is missing, refused, or runs out within this long (an upload in flight). */
export const VOUCH_SLACK_MS = 5 * 60_000;

/** Does the database already accept this session with a row that isn't about to run out? */
export function vouchIsFresh(existing: { expires_at: string | null; ok: boolean } | null, nowMs = Date.now()): boolean {
  return Boolean(existing?.ok && existing.expires_at && Date.parse(existing.expires_at) > nowMs + VOUCH_SLACK_MS);
}
