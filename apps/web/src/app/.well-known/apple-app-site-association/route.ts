import { appleAppId, clientAppSiteAssociation, isAppleTeamId, LEGACY_APP_BUNDLE_ID } from '@caltracker/shared';

// iOS universal links (security review 2026-11-28, M2): Apple's CDN fetches this file to learn that the invite paths
// open the Sovafit app. It must be JSON, served directly over https with no redirect (proxy.ts leaves it out of its
// matcher, so no session or host redirect applies). The Team IDs come from Worker secrets (set by Deploy production,
// _deploy.yml), not from the public repo; with neither the file is 404 and invite links simply open the web page.
// Apple team move (docs/runbooks/apple-team-move.md): APPLE_TEAM_ID is the old team's id for the old app
// (app.caltracker.client) and APPLE_TEAM_ID_NEW is the new team's id for app.sovafit.client. Each one set is listed,
// so both apps open invite links until the old one is retired.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const oldTeam = process.env.APPLE_TEAM_ID?.trim();
  const newTeam = process.env.APPLE_TEAM_ID_NEW?.trim();
  const appIds = [
    ...(isAppleTeamId(oldTeam) ? [appleAppId(oldTeam, LEGACY_APP_BUNDLE_ID)] : []),
    ...(isAppleTeamId(newTeam) ? [appleAppId(newTeam)] : []),
  ];
  if (appIds.length === 0) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(JSON.stringify(clientAppSiteAssociation(appIds)), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
  });
}
