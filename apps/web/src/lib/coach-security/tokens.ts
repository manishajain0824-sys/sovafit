import { signToken, verifyToken } from './signing';

// The two signed cookies of coach sign-in security. Both are HttpOnly, Secure (except on http://localhost), SameSite=Lax
// and signed with TRUSTED_DEVICE_SECRET. The `k` field keeps one kind from being passed off as the other.

/** "Trust this device for 30 days": skips the code step for this user on this browser. */
export const TRUSTED_DEVICE_COOKIE = 'ct_trusted_device';
/** Facts about the current Supabase session that the JWT can't carry (bound to its session_id). */
export const SESSION_STEP_COOKIE = 'ct_session_step';
/**
 * "This session proved it's the coach in the last 10 minutes": set only by the server after it checked a code itself
 * (verifyCode, stepUpCode, with the lock-out) or after a passkey sign-in passed the method check. Changing sign-in
 * methods and making new recovery codes need it. Not the JWT's amr time: codes sent straight to Supabase Auth move it.
 */
export const FRESH_PROOF_COOKIE = 'ct_fresh_proof';
export const FRESH_PROOF_SECONDS = 10 * 60;

export const TRUSTED_DEVICE_DAYS = 30;
export const TRUSTED_DEVICE_SECONDS = TRUSTED_DEVICE_DAYS * 24 * 60 * 60;
/** Session facts last as long as a Supabase session realistically does on the coach site; the session id binds them. */
export const SESSION_STEP_SECONDS = 7 * 24 * 60 * 60;

export type TrustedDevice = { k: 'td'; uid: string; ep: number; exp: number };

/**
 * checked  — this passkey or authenticator-code session passed the method check (every passkey and authenticator on the
 *            account was added through CalTracker).
 * verified — this session finished the first set-up, or kept its standing while the coach removed a method.
 * recovery — this session used a recovery code: it may only set up a new method, then save new codes.
 * email    — this session proved the account's email with a one-time code: it may do the FIRST set-up (so someone with
 *            only the password can't set two-step up before the coach does). Never makes a session secure by itself.
 */
export type SessionStepKind = 'checked' | 'verified' | 'recovery' | 'email';
export type SessionStep = { k: 'ss'; uid: string; sid: string; kind: SessionStepKind; exp: number };

export type FreshProof = { k: 'fp'; uid: string; sid: string; exp: number };

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function freshProofToken(secret: string, uid: string, sid: string, now = nowSeconds()): Promise<string> {
  const payload: FreshProof = { k: 'fp', uid, sid, exp: now + FRESH_PROOF_SECONDS };
  return signToken(secret, payload);
}

/** A correctly signed fresh-proof payload for this user and session that hasn't run out, else null. */
export async function readFreshProof(secret: string, token: string | undefined, uid: string, sid: string | null, now = nowSeconds()): Promise<FreshProof | null> {
  const p = await verifyToken(secret, token);
  if (!isRecord(p) || p.k !== 'fp' || p.uid !== uid || typeof p.sid !== 'string' || p.sid !== sid || typeof p.exp !== 'number') return null;
  if (p.exp <= now) return null;
  return { k: 'fp', uid: p.uid, sid: p.sid, exp: p.exp };
}

export function trustedDeviceToken(secret: string, uid: string, epoch: number, now = nowSeconds()): Promise<string> {
  const payload: TrustedDevice = { k: 'td', uid, ep: epoch, exp: now + TRUSTED_DEVICE_SECONDS };
  return signToken(secret, payload);
}

export function sessionStepToken(secret: string, uid: string, sid: string, kind: SessionStepKind, now = nowSeconds()): Promise<string> {
  const payload: SessionStep = { k: 'ss', uid, sid, kind, exp: now + SESSION_STEP_SECONDS };
  return signToken(secret, payload);
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A correctly signed, well-formed trusted-device payload (expiry and epoch are checked by the rule). */
export async function readTrustedDevice(secret: string, token: string | undefined): Promise<TrustedDevice | null> {
  const p = await verifyToken(secret, token);
  if (!isRecord(p) || p.k !== 'td' || typeof p.uid !== 'string' || typeof p.ep !== 'number' || typeof p.exp !== 'number') return null;
  return { k: 'td', uid: p.uid, ep: p.ep, exp: p.exp };
}

export async function readSessionStep(secret: string, token: string | undefined): Promise<SessionStep | null> {
  const p = await verifyToken(secret, token);
  if (!isRecord(p) || p.k !== 'ss' || typeof p.uid !== 'string' || typeof p.sid !== 'string' || typeof p.exp !== 'number') return null;
  if (p.kind !== 'checked' && p.kind !== 'verified' && p.kind !== 'recovery' && p.kind !== 'email') return null;
  return { k: 'ss', uid: p.uid, sid: p.sid, kind: p.kind, exp: p.exp };
}

/** Cookie options for both cookies. `secure` is off only for a localhost host (plain-http local dev and CI). */
export function securityCookieOptions(maxAge: number, host: string | null) {
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? '');
  return { httpOnly: true, secure: !local, sameSite: 'lax' as const, path: '/', maxAge };
}
