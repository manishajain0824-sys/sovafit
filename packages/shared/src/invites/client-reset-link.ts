import { APP_LINK_HOST, appleAppId, appleAppSiteAssociation } from './universal-links';

// The client "Reset password" link. Kept out of universal-links.ts on purpose: apps/mobile/app.config.ts imports that
// file, so Expo hashes it into the iOS native fingerprint, and any edit there would cut every iPhone build off from OTA
// updates. This path reaches iOS only through the server's apple-app-site-association file (no fingerprint change). The
// Android intent filter for it needs a new Android build and is added separately; until then Android opens the web page.

/**
 * Where a client's "Reset password" email link points when the request came from the phone app: a universal link, so
 * it opens Sovafit itself (never another app that registered the custom scheme). Without the app the apex sends the
 * browser to the coach site's page of the same path. The token travels as ?token_hash=.
 */
export const CLIENT_RESET_PATH = '/app/reset';

export function clientResetRedirect(host: string = APP_LINK_HOST): string {
  return `https://${host}${CLIENT_RESET_PATH}`;
}

/**
 * The only app that may fill in saved passwords for the website (webcredentials): the new app on the new Apple team.
 * The old app (app.caltracker.client) must never be listed. The Team ID is public (it is in every app id Apple serves).
 */
export const WEBCREDENTIALS_APP_ID = appleAppId('2FLKGUL793');

/** The AASA file: the invite paths plus the client reset path, plus webcredentials for the new app. */
export function clientAppSiteAssociation(appIds: readonly string[]) {
  const base = appleAppSiteAssociation(appIds);
  const [details] = base.applinks.details;
  return {
    ...base,
    webcredentials: { apps: [WEBCREDENTIALS_APP_ID] },
    applinks: {
      ...base.applinks,
      details: [
        {
          ...details,
          components: [
            ...(details?.components ?? []),
            { '/': CLIENT_RESET_PATH, comment: 'Client password-reset links open the app (the token never goes through a custom URL scheme).' },
          ],
        },
      ],
    },
  };
}
