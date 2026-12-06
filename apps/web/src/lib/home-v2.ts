// The redesigned coach Home (approved mockup, 3 Dec 2026: sovafit-ops/mockups/coach-home-redesign; design note
// docs/superpowers/specs/2026-12-03-coach-home-redesign-design.md).
//
// Who sees it: EVERY coach since 4 Dec 2026 (HOME_V2_EVERYONE; the owner's "Release for everyone"). Before that, only
// internal accounts (public.analytics_internal(), read with the shell's chrome data), which is still what false means.
// - Rollback is the one-line flip back to false: today's Home (home-view.tsx) is kept until v2 has settled.

/** Every coach gets the redesigned Home (not only internal accounts). False = internal accounts only (rollback). */
export const HOME_V2_EVERYONE = true;

/** Whether the redesigned Home is on for this coach; null while the internal answer isn't known yet. */
export function homeV2On({ everyone, internal }: { everyone: boolean; internal: boolean | null }): boolean | null {
  if (everyone) return true;
  return internal;
}

/**
 * This browser's last answer for this coach (a paint hint, like the ct-look cookie): Home picks a version at once from
 * it instead of waiting for the internal-accounts answer, so a coach outside the list never waits and never sees the
 * redesigned Home. The real answer, when it lands, wins and is remembered. Missing or unreadable storage: today's Home.
 */
const HINT_KEY = (userId: string) => `ct-home-v2:${userId}`;

export function readHomeV2Hint(userId: string): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(HINT_KEY(userId)) === '1';
  } catch {
    return false;
  }
}

export function writeHomeV2Hint(userId: string, on: boolean): void {
  try {
    if (on) window.localStorage.setItem(HINT_KEY(userId), '1');
    else window.localStorage.removeItem(HINT_KEY(userId));
  } catch {
    // No storage (private mode): the next visit waits for nothing and shows today's Home first.
  }
}

/** Which Home to show now: the real answer when known, else this browser's hint (never a wait). */
export function homeV2Shown(on: boolean | null, hint: boolean): boolean {
  return on ?? hint;
}
