import { androidAssetLinks } from '@caltracker/shared';

// Android App Links (Android plan, E1): Android fetches this file to verify that the invite paths on this host open
// the Sovafit app (app.config.ts `android.intentFilters`, autoVerify). Like the iOS file next to it, it must be JSON,
// served straight over https with no redirect, on every host in UNIVERSAL_LINK_HOSTS: proxy.ts leaves it out of its
// matcher, so no session check or host redirect applies. The certificate fingerprints are public (they are in every
// installed app), so they live in the repo (packages/shared/src/invites/android-app-links.ts), not in a secret.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  return new Response(JSON.stringify(androidAssetLinks()), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
  });
}
