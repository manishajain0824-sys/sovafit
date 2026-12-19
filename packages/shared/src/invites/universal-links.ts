// iOS universal links (security review 2026-11-28, M2). An invite link carries a one-time token that creates the
// account, so it must open Sovafit itself, never whichever app registered the custom `caltracker://` scheme. The site
// serves /.well-known/apple-app-site-association (apps/web) naming this app for the invite paths, on every host below,
// and the app lists `applinks:<host>` for each (apps/mobile/app.config.ts). Both read the hosts from here.
//
// iOS keeps a tap on a link to the SAME domain in Safari, so the invite page (on coach.sovafit.app) opens the app
// through the OTHER host: https://sovafit.app/invite/<token>. With the app installed iOS opens it; without, the apex
// sends the browser back to the coach site (apps/web/src/proxy.ts).

/**
 * The coach site's address: invite emails, auth email redirects, the invite page and the apex redirect all use it.
 * Served by the web Worker (apps/web/wrangler.jsonc). Before the cut-over this was staging.sovafit.app (LEGACY_SITE_HOST).
 */
export const COACH_HOST = 'coach.sovafit.app';

/** Where the site lives (invite emails and the invite page): the coach host. */
export const SITE_HOST = COACH_HOST;

/**
 * The coach site's old address. It now sends every page to COACH_HOST with a permanent redirect, except the
 * apple-app-site-association file and the invite pages (apps/web/src/proxy.ts): iPhone builds before 18 only claim this
 * host and the apex, and invite emails sent before the cut-over link here. Stays in UNIVERSAL_LINK_HOSTS for them.
 */
export const LEGACY_SITE_HOST = 'staging.sovafit.app';

/** The host the invite page's "Open in Sovafit" points at: a different domain from the page, so iOS opens the app. */
export const APP_LINK_HOST = 'sovafit.app';

/** Every host whose invite links the app claims (associated domains) and that serves the association file. */
export const UNIVERSAL_LINK_HOSTS = [LEGACY_SITE_HOST, APP_LINK_HOST, COACH_HOST] as const;

/** The iPhone app's bundle id (apps/mobile/app.json), on Apple team 2FLKGUL793. */
export const APP_BUNDLE_ID = 'app.sovafit.client';

/** The iPhone app's old bundle id on the old Apple team. Stays in the association file until that app is retired (docs/runbooks/apple-team-move.md). */
export const LEGACY_APP_BUNDLE_ID = 'app.caltracker.client';

/** The app's old custom scheme: only a fallback for an iPhone that hasn't picked up the universal link. */
export const APP_SCHEME = 'caltracker';

/** The paths the app claims. Everything else on the site stays in Safari. */
export const UNIVERSAL_LINK_PATHS = ['/invite/*', '/app/reset'] as const;

/**
 * Where a client's "Reset password" email link points when the request came from the phone app: a universal link, so
 * it opens Sovafit itself (never another app that registered the custom scheme). Without the app the apex sends the
 * browser to the coach site's page of the same path. The token travels as ?token_hash=.
 */
export const CLIENT_RESET_PATH = '/app/reset';
export function clientResetRedirect(host: string = APP_LINK_HOST): string {
  return `https://${host}${CLIENT_RESET_PATH}`;
}

/** How the invite web page opens the app: the https universal link first, the custom scheme as a fallback. */
export function inviteAppLinks(token: string, host: string = APP_LINK_HOST): { universal: string; fallback: string } {
  const t = encodeURIComponent(token);
  return { universal: `https://${host}/invite/${t}`, fallback: `${APP_SCHEME}://invite/${t}` };
}

/** An Apple Developer Team ID: 10 upper-case letters or digits. */
export function isAppleTeamId(value: string | undefined | null): value is string {
  return typeof value === 'string' && /^[A-Z0-9]{10}$/.test(value);
}

/** An app id for the association file: Team ID, a dot, the bundle id. */
export function appleAppId(teamId: string, bundleId: string = APP_BUNDLE_ID): string {
  return `${teamId}.${bundleId}`;
}

/** The apple-app-site-association document (iOS 13+ `components` format) for one or more app ids (old and new app while the Apple team moves). */
export function appleAppSiteAssociation(appIds: readonly string[]) {
  return {
    applinks: {
      details: [
        {
          appIDs: [...appIds],
          components: UNIVERSAL_LINK_PATHS.map((path) => ({
            '/': path,
            comment: 'Invite and client password-reset links open the app (the token never goes through a custom URL scheme).',
          })),
        },
      ],
    },
  };
}
