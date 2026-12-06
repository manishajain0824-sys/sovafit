// The "<client> asked to log on their phone" banner on the coach's session screen (migration 20261206100000): pure rules.

/** Poll while the page is open, in case Realtime dropped (the live feed is the fast path). */
export const HAND_BACK_POLL_MS = 20_000;

/** What workout_logs.hand_back_requested_at as Realtime or a read gives: an ISO time, or null/absent for no ask. */
export function requestedAtOf(value: unknown): string | null {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

/**
 * Whether the banner shows: an ask is pending and the coach has not dismissed that very ask ("Keep logging" hides one
 * ask; a newer ask, asked again after 2 minutes, shows again). The log must still be in progress and not being handed back.
 */
export function showHandBackBanner(requestedAt: string | null, dismissedAt: string | null, active: boolean): boolean {
  return active && requestedAt !== null && requestedAt !== dismissedAt;
}

/** "Parv asked to log on their phone" ("Your client asked…" without a name). */
export function handBackBannerText(clientFirstName: string): string {
  return `${clientFirstName.trim() || 'Your client'} asked to log on their phone`;
}
