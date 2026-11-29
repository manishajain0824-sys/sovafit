// iOS universal links (security review 2026-11-28, M2). An invite link carries a one-time token that creates the
// account, so it must open Sovafit itself, never whichever app registered the custom `caltracker://` scheme. The site
// serves /.well-known/apple-app-site-association (apps/web) naming this app for the invite paths, and the app lists
// `applinks:<host>` in its associated domains (apps/mobile/app.config.ts). Both read the host from here.

/** The one site whose invite links the app claims. Staging until go-live; change it here only. */
export const UNIVERSAL_LINK_HOST = 'staging.sovafit.app';

/** The iPhone app's bundle id (apps/mobile/app.json). */
export const APP_BUNDLE_ID = 'app.caltracker.client';

/** The app's old custom scheme: only a fallback for an iPhone that hasn't picked up the universal link. */
export const APP_SCHEME = 'caltracker';

/** The paths the app claims. Everything else on the site stays in Safari. */
export const UNIVERSAL_LINK_PATHS = ['/invite/*'] as const;

/** How the invite web page opens the app: the https universal link first, the custom scheme as a fallback. */
export function inviteAppLinks(token: string, host: string = UNIVERSAL_LINK_HOST): { universal: string; fallback: string } {
  const t = encodeURIComponent(token);
  return { universal: `https://${host}/invite/${t}`, fallback: `${APP_SCHEME}://invite/${t}` };
}

/** An Apple Developer Team ID: 10 upper-case letters or digits. */
export function isAppleTeamId(value: string | undefined | null): value is string {
  return typeof value === 'string' && /^[A-Z0-9]{10}$/.test(value);
}

/** The apple-app-site-association document (iOS 13+ `components` format). */
export function appleAppSiteAssociation(teamId: string, bundleId: string = APP_BUNDLE_ID) {
  return {
    applinks: {
      details: [
        {
          appIDs: [`${teamId}.${bundleId}`],
          components: UNIVERSAL_LINK_PATHS.map((path) => ({
            '/': path,
            comment: 'Invite links open the app (the token never goes through a custom URL scheme).',
          })),
        },
      ],
    },
  };
}
