import type { NextConfig } from 'next';

// Browser security headers on every response: the same list as apps/web/next.config.ts (see the notes there).
// frame-ancestors / X-Frame-Options matter most here: no other site may frame the admin pages.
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

const nextConfig: NextConfig = {
  transpilePackages: ['@caltracker/shared'],
  poweredByHeader: false,
  headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default nextConfig;
