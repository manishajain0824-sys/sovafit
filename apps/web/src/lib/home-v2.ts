// The redesigned coach Home (approved mockup, 3 Dec 2026: sovafit-ops/mockups/coach-home-redesign; design note
// docs/superpowers/specs/2026-12-03-coach-home-redesign-design.md).
//
// Who sees it: ONLY internal accounts (the owner, the head coach and the team), from the answer the site already has
// for the light/dark refresh (public.analytics_internal(), read with the shell's chrome data). Everyone else gets
// today's Home, unchanged.
// - HOME_V2_EVERYONE = true gives it to every coach: a one-line web deploy.

/** Every coach gets the redesigned Home (not only internal accounts). Flip to true to roll it out. */
export const HOME_V2_EVERYONE = false;

/** Whether the redesigned Home is on for this coach; null while the internal answer isn't known yet. */
export function homeV2On({ everyone, internal }: { everyone: boolean; internal: boolean | null }): boolean | null {
  if (everyone) return true;
  return internal;
}
