// A coach account (workspace owner or staff) signed into the client app: which "no coach" screen to show, and the coach
// site it points to. No network, no React.

import { SITE_URL } from '@caltracker/shared';

export type NoCoachScreen = 'coach-account' | 'invite';

/**
 * The screen for a signed-in user with no coach, from their own workspace roles. Owners and staff get "This is a coach
 * account" (they can never become a client by waiting); anyone with a client role, or none, keeps "Ask your coach".
 */
export function noCoachScreen(roles: readonly string[]): NoCoachScreen {
  if (roles.includes('client')) return 'invite';
  return roles.includes('owner') || roles.includes('staff') ? 'coach-account' : 'invite';
}

/** The coach site when EXPO_PUBLIC_COACH_SITE_URL isn't set (builds up to 16 have the old staging address, which redirects here). */
export const COACH_SITE_DEFAULT = SITE_URL;

/** The configured coach site (an http(s) address), else the default. */
export function coachSiteUrl(configured: string | undefined): string {
  const url = configured?.trim() ?? '';
  return /^https?:\/\/[^\s/?#]+/i.test(url) ? url : COACH_SITE_DEFAULT;
}

/** "sovafit.app": the address shown under the button (no scheme, path or query). */
export function siteHost(url: string): string {
  return url.replace(/^https?:\/\//i, '').replace(/[/?#].*$/, '');
}

/** The name in "You're signed in as …": the profile name, else the email. */
export function signedInAs(name: string | null | undefined, email: string | null | undefined): string {
  return name?.trim() || email?.trim() || 'a coach';
}
