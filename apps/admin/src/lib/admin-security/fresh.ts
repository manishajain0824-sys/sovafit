// Shared constants and pure helpers for the admin site's two-step. The database applies the same rules
// (private.admin_require_fresh, admin_secure_sessions).

/** Owner actions (add/remove an admin, delete a workspace, reset a coach's two-step) need a code this recent. */
export const FRESH_CODE_SECONDS = 10 * 60;

export const MESSAGES = {
  codeWrong: "That code didn't work. Check your authenticator app and try again.",
  locked: 'Too many wrong codes. Wait 15 minutes, then try again.',
  freshNeeded: 'Enter the 6-digit code from your authenticator app to confirm.',
  sessionEnded: 'Admin sessions end after 12 hours. Sign in again.',
  extraFactor: 'Your account has more than one authenticator. Ask an owner to remove the extra one.',
  tooManySetups: 'Too many tries. Wait an hour, then try again.',
  /** Supabase Auth gave no answer: nobody knows whether the visitor is signed in. */
  unreachable: "We couldn't load this. Try again.",
  alreadySetUp: 'Two-step is already set up on this account.',
} as const;

/** Six digits, spaces ignored; anything else is null. */
export function normaliseCode(code: unknown): string | null {
  if (typeof code !== 'string') return null;
  const c = code.replace(/\s/g, '');
  return /^\d{6}$/.test(c) ? c : null;
}
