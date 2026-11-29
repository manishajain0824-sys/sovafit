// Shared constants and pure helpers for the admin site's two-step. The database applies the same rules
// (private.admin_require_fresh, admin_secure_sessions).

/** Owner actions (add/remove an admin, delete a workspace, reset a coach's two-step) need a code this recent. */
export const FRESH_CODE_SECONDS = 10 * 60;

export const MESSAGES = {
  codeWrong: "That code didn't work. Check your authenticator app and try again.",
  locked: 'Too many wrong codes. Wait 15 minutes, then try again.',
  freshNeeded: 'Enter the 6-digit code from your authenticator app to confirm.',
  sessionEnded: 'Admin sessions end after 12 hours. Sign in again.',
} as const;

/** Six digits, spaces ignored; anything else is null. */
export function normaliseCode(code: unknown): string | null {
  if (typeof code !== 'string') return null;
  const c = code.replace(/\s/g, '');
  return /^\d{6}$/.test(c) ? c : null;
}
