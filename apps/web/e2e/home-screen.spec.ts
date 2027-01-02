import { expect, test } from '@playwright/test';

// "Add to Home Screen" (iPhone): the manifest and icons load signed out, and the sign-in page links them, so the
// shortcut opens without browser bars.
test('the sign-in page links a manifest and icons that need no session', async ({ page, request }) => {
  await page.goto('/sign-in');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Sovafit');
  const res = await request.get(href!, { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  const manifest = (await res.json()) as { display: string; icons: { src: string }[] };
  expect(manifest.display).toBe('standalone');
  const touchIcon = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  for (const src of [touchIcon!, ...manifest.icons.map((i) => i.src)]) {
    const icon = await request.get(src, { maxRedirects: 0 });
    expect(icon.status(), src).toBe(200);
    expect(icon.headers()['content-type']).toBe('image/png');
  }
});
