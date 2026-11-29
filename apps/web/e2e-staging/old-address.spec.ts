import { expect, test } from '@playwright/test';
import { LEGACY_SITE_HOSTS, SITE_URL } from '@caltracker/shared';

// The site moved to the root domain (docs/runbooks/apex-cutover.md). Every old address must answer with a permanent
// redirect to the same path and query there, or invite and reset emails already sent, bookmarks and iPhone builds up
// to 16 would break. Runs against the live hosts after each deploy; no sign-in needed.

for (const host of LEGACY_SITE_HOSTS) {
  test(`${host} redirects to ${SITE_URL}, keeping path and query`, async ({ request }) => {
    const paths = ['/', '/sign-in', '/privacy', '/invite/smoke-not-a-token', '/auth/confirm?token_hash=smoke&type=recovery&next=/set-password'];
    for (const path of paths) {
      const res = await request.get(`https://${host}${path}`, { maxRedirects: 0 });
      expect(res.status(), path).toBe(301);
      expect(res.headers()['location'], path).toBe(`${SITE_URL}${path}`);
    }
  });
}

test(`${SITE_URL} serves the site itself`, async ({ request }) => {
  const signIn = await request.get(`${SITE_URL}/sign-in`, { maxRedirects: 0 });
  expect(signIn.status()).toBe(200);
  const privacy = await request.get(`${SITE_URL}/privacy`, { maxRedirects: 0 });
  expect(privacy.status()).toBe(200);
});
