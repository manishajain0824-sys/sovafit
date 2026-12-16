import type { Page } from '@playwright/test';
import { ALL_VIEWPORTS, VIEWPORTS, expect, snap, test, type ViewportName } from './visual-fixtures';

// The public site (sovafit.app), seen through the preview cookie on 127.0.0.1 (see e2e/public-site.spec.ts).
const port = process.env.E2E_WEB_PORT ?? '3000';
const SITE = `http://127.0.0.1:${port}`;
const PREVIEW_TOKEN = process.env.E2E_PREVIEW_TOKEN ?? 'e2e-preview-token-0123456789abcdef';

async function preview(page: Page) {
  await page.goto(`${SITE}/?preview=${PREVIEW_TOKEN}`);
  await expect(page).toHaveURL(`${SITE}/`);
}

const PAGES: { name: string; path: string; heading: RegExp; viewports: readonly ViewportName[] }[] = [
  { name: 'site-home', path: '/', heading: /Sovafit knows the body doing it/, viewports: ALL_VIEWPORTS },
  { name: 'site-features', path: '/features', heading: /What you and your clients get/, viewports: ['iphone', 'ipad-portrait', 'desktop'] },
  { name: 'site-pricing', path: '/pricing', heading: /Pay for the clients you coach/, viewports: ALL_VIEWPORTS },
];

for (const p of PAGES) {
  for (const viewport of p.viewports) {
    test(`${p.name} · ${viewport}`, async ({ page }) => {
      await page.setViewportSize(VIEWPORTS[viewport]);
      await preview(page);
      await page.goto(`${SITE}${p.path}`);
      await expect(page.getByRole('heading', { level: 1, name: p.heading })).toBeVisible();
      await snap(page, p.name, viewport);
    });
  }
}
