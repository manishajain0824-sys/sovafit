import { appleAppSiteAssociation, isAppleTeamId } from '@caltracker/shared';

// iOS universal links (security review 2026-11-28, M2): Apple's CDN fetches this file to learn that the invite paths
// open the Sovafit app. It must be JSON, served directly over https with no redirect (proxy.ts leaves it out of its
// matcher, so no session or host redirect applies). The Apple Team ID comes from the APPLE_TEAM_ID Worker secret
// (set by Deploy production, _deploy.yml), not from the public repo; without it the file is 404 and invite links simply open the web page.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  if (!isAppleTeamId(teamId)) return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
  return new Response(JSON.stringify(appleAppSiteAssociation(teamId)), {
    status: 200,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' },
  });
}
