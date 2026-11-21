/**
 * Internal (owner, family and test) accounts are marked `internal: true` in PostHog so reports can hide them.
 *
 * The list is configuration, never code: real addresses must not live in the repository. Each app reads it from an
 * environment variable (comma separated) and passes it in; unset means nobody is internal.
 *   - web: ANALYTICS_INTERNAL_EMAILS (server-only Worker secret, never sent to the browser)
 *   - phone: EXPO_PUBLIC_ANALYTICS_INTERNAL_EMAILS (set at build time; it ends up inside the app bundle)
 * An entry also matches its plus-tagged variants: `owner@example.com` matches `owner+smoke@example.com`.
 */
export function parseInternalEmails(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter((e) => /^[^@\s]+@[^@\s]+$/.test(e));
}

/** True when the email is on the internal list (ignoring case and a `+tag` before the @). */
export function isInternalEmail(email: string | null | undefined, internal: readonly string[]): boolean {
  if (!email || internal.length === 0) return false;
  const lower = email.trim().toLowerCase();
  const untagged = lower.replace(/\+[^@]*@/, '@');
  return internal.includes(lower) || internal.includes(untagged);
}
