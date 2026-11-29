// Pure helpers for the admin site's two-step (unit-tested). The database applies the same rules
// (private.admin_require_fresh, admin_secure_sessions).

export type AmrEntry = { method: string; timestamp: number };

/** Owner actions (add/remove an admin, delete a workspace, reset a coach's two-step) need a code this recent. */
export const FRESH_CODE_SECONDS = 10 * 60;

export const MESSAGES = {
  codeWrong: "That code didn't work. Check your authenticator app and try again.",
  locked: 'Too many wrong codes. Wait 15 minutes, then try again.',
  freshNeeded: 'Enter the 6-digit code from your authenticator app to confirm.',
  sessionEnded: 'Admin sessions end after 12 hours. Sign in again.',
} as const;

/** The JWT's amr list, keeping only well-formed entries. */
export function amrOf(claims: { amr?: unknown } | null | undefined): AmrEntry[] {
  const amr = claims?.amr;
  if (!Array.isArray(amr)) return [];
  return amr.flatMap((e: unknown): AmrEntry[] =>
    e && typeof e === 'object' && typeof (e as AmrEntry).method === 'string' && typeof (e as AmrEntry).timestamp === 'number'
      ? [{ method: (e as AmrEntry).method, timestamp: (e as AmrEntry).timestamp }]
      : [],
  );
}

/** An authenticator code in this session within the last 10 minutes (not from the future). */
export function freshCode(amr: AmrEntry[], nowSeconds: number, windowSeconds = FRESH_CODE_SECONDS): boolean {
  return amr.some((e) => e.method === 'totp' && e.timestamp <= nowSeconds + 60 && nowSeconds - e.timestamp <= windowSeconds);
}

/** Six digits, spaces ignored; anything else is null. */
export function normaliseCode(code: unknown): string | null {
  if (typeof code !== 'string') return null;
  const c = code.replace(/\s/g, '');
  return /^\d{6}$/.test(c) ? c : null;
}
