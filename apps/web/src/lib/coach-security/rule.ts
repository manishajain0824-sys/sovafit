import type { SessionStep, TrustedDevice } from './tokens';

// The coach-site rule (PO-approved mockups SEC1–SEC4). A coach session is "secure" only if:
//   1. it was signed in with a passkey (JWT amr method "passkey"), or
//   2. it is at AAL2 through the authenticator app (JWT aal "aal2", amr "totp"), or
//   3. a recovery code was used in it — then the only thing it may do is set up a new method and save new codes, or
//   4. this browser holds a valid trusted-device cookie (server-signed, this user, this device epoch, not expired).
// Otherwise: a coach who has set nothing up goes to the set-up (SEC2); one who has goes to the code step (SEC1).
// Any sign-in older than the last "Sign out everywhere" or admin reset (epoch_at) no longer counts at all.
// 1 and 2 also need the method check once per session (a "checked" session-step cookie): Supabase lets a password-only
// session add a passkey, or enrol an authenticator, on an account that doesn't have one yet, so the check makes sure
// every passkey and authenticator on the account was added through CalTracker (and removes any that weren't).
// Pure: the callers (proxy, requireCoach, the /security pages) gather the inputs.

export type AmrEntry = { method: string; timestamp: number };

export type SecurityFacts = {
  userId: string;
  /** JWT session_id. */
  sessionId: string | null;
  /** JWT aal. */
  aal: string | null;
  /** JWT amr (Supabase lists every method used in this session). */
  amr: AmrEntry[];
  /** coach_security.device_epoch (0 when there is no row). */
  deviceEpoch: number;
  /** coach_security.epoch_at in unix seconds, or null. */
  epochAt: number | null;
  /** coach_security.epoch_keep_session: the one session the last epoch change didn't end (it made the change). */
  epochKeepSession?: string | null;
  /** coach_security.codes_generated_at is set. */
  codesSaved: boolean;
  /** Signature-checked cookies, or null. */
  trustedDevice: TrustedDevice | null;
  sessionStep: SessionStep | null;
  nowSeconds: number;
};

export type Verdict =
  | { kind: 'secure'; via: 'passkey' | 'totp' | 'verified' | 'trusted_device' }
  /** Secure, but the set-up isn't finished: save recovery codes first (SEC2 step 3). */
  | { kind: 'save_codes' }
  /** A recovery code was used: set up a new method, then save new codes. */
  | { kind: 'recovery_setup' }
  /** A passkey or authenticator-code sign-in that has not been through the method check yet. */
  | { kind: 'method_check' }
  /** Not secure. `needsSetupCheck`: ask Supabase whether they have anything set up (setup vs code step). */
  | { kind: 'not_secure' }
  /** Signed in before the last sign-out-everywhere / reset: sign this session out. */
  | { kind: 'stale' };

/** When this session last proved who it is (newest amr entry), in unix seconds. */
export function lastAuthAt(amr: AmrEntry[]): number | null {
  let best: number | null = null;
  for (const e of amr) if (typeof e.timestamp === 'number' && (best === null || e.timestamp > best)) best = e.timestamp;
  return best;
}

/** amr timestamps are whole seconds, epoch_at is not: anything from the same second as the bump still counts as after. */
function notBefore(ts: number, epochAt: number | null): boolean {
  return epochAt === null || ts >= Math.floor(epochAt);
}

export function trustedDeviceValid(t: TrustedDevice | null, f: Pick<SecurityFacts, 'userId' | 'deviceEpoch' | 'nowSeconds'>): boolean {
  return t !== null && t.uid === f.userId && t.ep === f.deviceEpoch && t.exp > f.nowSeconds;
}

export function sessionStepFor(f: Pick<SecurityFacts, 'userId' | 'sessionId' | 'sessionStep' | 'nowSeconds'>): SessionStep['kind'] | null {
  const s = f.sessionStep;
  if (!s || !f.sessionId || s.uid !== f.userId || s.sid !== f.sessionId || s.exp <= f.nowSeconds) return null;
  return s.kind;
}

export function decide(f: SecurityFacts): Verdict {
  const authAt = lastAuthAt(f.amr);
  // The session that made the last epoch change (a recovery code, a new password) keeps going; every other older one ends.
  const kept = Boolean(f.epochKeepSession && f.sessionId && f.epochKeepSession === f.sessionId);
  const epochAt = kept ? null : f.epochAt;
  if (authAt === null || !notBefore(authAt, epochAt)) return { kind: 'stale' };

  const step = sessionStepFor(f);
  const secure = (via: 'passkey' | 'totp' | 'verified' | 'trusted_device'): Verdict =>
    f.codesSaved ? { kind: 'secure', via } : { kind: 'save_codes' };

  // A recovery code was used in this session: nothing else counts until a new method is set up.
  if (step === 'recovery') return { kind: 'recovery_setup' };

  const checked = step === 'checked' || step === 'verified';
  const totp = f.amr.find((e) => e.method === 'totp');
  const viaTotp = f.aal === 'aal2' && totp !== undefined && notBefore(totp.timestamp, epochAt);
  const passkey = f.amr.find((e) => e.method === 'passkey');
  const viaPasskey = passkey !== undefined && notBefore(passkey.timestamp, epochAt);

  if (viaTotp && checked) return secure('totp');
  if (viaPasskey && checked) return secure('passkey');
  if (step === 'verified') return secure('verified');
  if (trustedDeviceValid(f.trustedDevice, f)) return secure('trusted_device');
  // Only a passkey sign-in goes to the method check. An authenticator code counts only when the site's own code step
  // checked it (verifyCode sets "checked"): that is where the 5-tries-then-15-minutes lock-out lives. An AAL2 session
  // reached by sending codes straight to Supabase Auth (no per-account limit there) is sent back to the code step.
  if (viaPasskey) return { kind: 'method_check' };
  return { kind: 'not_secure' };
}

/** Where a not-secure coach goes: the set-up when they have no method yet, else the code step. */
export function notSecureRoute(hasMethod: boolean): '/security/setup' | '/security/verify' {
  return hasMethod ? '/security/verify' : '/security/setup';
}

/** The page each verdict sends the coach to (null = let them through). */
export function routeFor(v: Verdict, hasMethod: () => Promise<boolean>): Promise<string | null> {
  switch (v.kind) {
    case 'secure':
      return Promise.resolve(null);
    case 'save_codes':
    case 'recovery_setup':
      return Promise.resolve('/security/setup');
    case 'method_check':
      return Promise.resolve('/security/check');
    case 'stale':
      return Promise.resolve('/security/signed-out');
    case 'not_secure':
      return hasMethod().then(notSecureRoute);
  }
}

/** How long a fresh check (passkey or authenticator code) counts for removing a sign-in method: 10 minutes. */
export const FRESH_PROOF_SECONDS = 10 * 60;

/** Did this session prove itself with a passkey or an authenticator code in the last `windowSeconds`? */
export function recentlyProven(amr: AmrEntry[], nowSeconds: number, windowSeconds = FRESH_PROOF_SECONDS): boolean {
  return amr.some(
    (e) => (e.method === 'passkey' || e.method === 'totp') && e.timestamp <= nowSeconds + 60 && nowSeconds - e.timestamp <= windowSeconds,
  );
}

/** The email-link sign-ins (Supabase amr methods) that may set a new password on /set-password without the old one. */
const LINK_METHODS = new Set(['recovery', 'invite', 'otp', 'email', 'magiclink', 'email/signup']);
export const LINK_SIGN_IN_SECONDS = 15 * 60;

/**
 * /set-password: the session's newest sign-in is a reset or invite link (or an email code) from the last 15 minutes.
 * Anyone else (a password, passkey or code session) changes the password from Profile, which asks for the current one.
 */
export function linkSignInFresh(amr: AmrEntry[], nowSeconds: number): boolean {
  let newest: AmrEntry | null = null;
  for (const e of amr) if (!newest || e.timestamp > newest.timestamp) newest = e;
  return newest !== null && LINK_METHODS.has(newest.method) && nowSeconds - newest.timestamp <= LINK_SIGN_IN_SECONDS && newest.timestamp <= nowSeconds + 60;
}

/** The light check the proxy can do without the database (no epoch): could this session be secure at all? */
export function plausiblySecure(f: Omit<SecurityFacts, 'deviceEpoch' | 'epochAt' | 'epochKeepSession' | 'codesSaved'>): boolean {
  const step = sessionStepFor(f);
  if (step === 'verified' || step === 'recovery') return true;
  if (step === 'checked' && (f.amr.some((e) => e.method === 'passkey') || (f.aal === 'aal2' && f.amr.some((e) => e.method === 'totp')))) return true;
  const t = f.trustedDevice;
  return t !== null && t.uid === f.userId && t.exp > f.nowSeconds;
}
