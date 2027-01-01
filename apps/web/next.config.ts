import type { NextConfig } from 'next';

// Browser security headers on every response. frame-ancestors / X-Frame-Options stop other sites from loading
// the app inside a hidden frame (clickjacking). This enforced CSP holds only frame-ancestors; the full script policy
// (nonce-based, Report-Only for now) is written per request by src/proxy.ts (packages/shared/src/auth/csp.ts). HSTS has no includeSubDomains, so it covers
// this host alone. The admin app (apps/admin/next.config.ts) sends the same list.
const PERMISSIONS_POLICY = [
  'camera=()', 'microphone=()', 'geolocation=()', 'payment=()', 'usb=()', 'serial=()', 'bluetooth=()', 'hid=()',
  'magnetometer=()', 'gyroscope=()', 'accelerometer=()', 'display-capture=()', 'browsing-topics=()',
  'publickey-credentials-get=(self)', 'publickey-credentials-create=(self)',
].join(', ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Same list as PERMISSIONS_POLICY in packages/shared/src/auth/csp.ts (next.config can't import the TS package).
  { key: 'Permissions-Policy', value: PERMISSIONS_POLICY },
];

// "<target>:<commit>", set only by the deploy workflow's build (SOVAFIT_BUILD): the deploy checks the live site answers
// with the target and commit it just built (scripts/deploy-target.ts). Not secret: the repo is public.
const buildHeaders = process.env.SOVAFIT_BUILD ? [{ key: 'X-Sovafit-Build', value: process.env.SOVAFIT_BUILD }] : [];

const nextConfig: NextConfig = {
  // Set by the staging deploy only when skew protection is on (open-next.config.ts): unique per build, so a tab from an
  // older build is recognised and served by that build. Left out everywhere else (local, CI, a future Vercel move).
  ...(process.env.NEXT_DEPLOYMENT_ID ? { deploymentId: process.env.NEXT_DEPLOYMENT_ID } : {}),
  transpilePackages: ['@caltracker/shared'],
  // The same "<target>:<commit>" in the browser, so an error report says which deploy it came from (not secret).
  env: { NEXT_PUBLIC_SOVAFIT_BUILD: process.env.SOVAFIT_BUILD ?? '' },
  // The profile photo (a WebP of at most 1600 px plus its thumbnail) is posted to a server action; the default
  // limit is 1 MB, which a detailed photo can pass.
  experimental: { serverActions: { bodySizeLimit: '4mb' } },
  // Development only: Next's dev badge defaults to bottom-left, where the phone menu button sits.
  devIndicators: { position: 'bottom-right' },
  // Development only: the public site is previewed on http://127.0.0.1:3000 (MARKETING_DEV_HOST, lib/marketing/gate.ts)
  // while the coach site stays on localhost; without this, next dev refuses its live-reload connection there.
  allowedDevOrigins: ['127.0.0.1'],
  // Don't announce the framework in an x-powered-by header.
  poweredByHeader: false,
  // Moved pages: old links, bookmarks and notifications keep working. Corrective and Forms moved to Assessments (AS1).
  redirects() {
    return Promise.resolve([
      // The Meals list is part of the one recipe list (a meal's own pages stay under /meals). Not permanent: browsers keep those.
      { source: '/meals', destination: '/nutrition/recipes', permanent: false },
      { source: '/corrective', destination: '/assessments/corrective', permanent: true },
      { source: '/corrective/:path*', destination: '/assessments/corrective/:path*', permanent: true },
      { source: '/forms', destination: '/assessments/forms', permanent: true },
      { source: '/forms/:path*', destination: '/assessments/forms/:path*', permanent: true },
      // A client's Forms tab briefly linked to /clients/<id>/assessments/forms (a 404: "forms" was read as an
      // assessment id). Bookmarks and shared links from then land on the tab.
      { source: '/clients/:clientId/assessments/forms', destination: '/clients/:clientId/forms', permanent: true },
      { source: '/clients/:clientId/assessments/forms/:path*', destination: '/clients/:clientId/forms/:path*', permanent: true },
    ]);
  },
  // The client page (/clients/<uuid> and its tabs) and one logged workout (/clients/<uuid>/logs/<uuid>) are prebuilt
  // coach shell pages, app/(coach-shell)/client-shell and app/(coach-shell)/log-shell (Workers free plan: worker.ts
  // serves them for a plain load; these serve them to in-app navigations). Only uuids qualify, and afterFiles keeps real
  // pages (/clients/choose-active) first. Same lists as CLIENT_SHELL_REWRITES in src/lib/client-shell-paths.ts and
  // LOG_SHELL_REWRITES in src/lib/log-shell-paths.ts (tests check; this file keeps to plain values so the config loads
  // anywhere). Drop either and that page 404s on in-app navigation.
  rewrites() {
    const uuid = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}';
    const tabs = 'training|metrics|limitations|food|nutrition|documents|forms|settings|body';
    return Promise.resolve({
      beforeFiles: [],
      afterFiles: [
        { source: `/clients/:clientId(${uuid})`, destination: '/client-shell' },
        { source: `/clients/:clientId(${uuid})/:tab(${tabs})`, destination: '/client-shell' },
        { source: `/clients/:clientId(${uuid})/forms/:formId`, destination: '/client-shell' },
        { source: `/clients/:clientId(${uuid})/logs/:logId(${uuid})`, destination: '/log-shell' },
      ],
      fallback: [],
    });
  },
  headers() {
    return [{ source: '/:path*', headers: [...securityHeaders, ...buildHeaders] }];
  },
};

export default nextConfig;
