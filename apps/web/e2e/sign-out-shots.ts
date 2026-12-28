import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Locator, type Page } from '@playwright/test';

export const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 860 } };

/** With SIGN_OUT_SHOTS=<dir>: pictures of what is open now, at every size, theme and text size; the page itself is put back after. */
export async function shots(page: Page, name: string, window: Locator) {
  const dir = process.env.SIGN_OUT_SHOTS;
  if (!dir) return;
  const before = page.viewportSize()!;
  const theme = await page.evaluate(() => document.documentElement.dataset.theme);
  for (const text of ['', '-largest']) {
    for (const [label, size] of Object.entries({ ...SIZES, ...(text ? {} : { ipad: { width: 820, height: 1180 } }) })) {
      await page.setViewportSize(size);
      if (text) {
        await page.evaluate(() => {
          const all = [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => !el.closest('svg')).map((el) => [el, parseFloat(getComputedStyle(el).fontSize), parseFloat(getComputedStyle(el).lineHeight)] as const);
          for (const [el, font, line] of all) {
            if (el.dataset.grown) continue;
            el.dataset.grown = '1';
            el.style.fontSize = `${font * 1.6}px`;
            if (line) el.style.lineHeight = `${line * 1.6}px`;
          }
        });
      }
      for (const t of ['light', 'dark']) {
        await page.evaluate((v) => { document.documentElement.dataset.theme = v; }, t);
        mkdirSync(join(dir, t), { recursive: true });
        await page.waitForTimeout(400);
        await expect(window).toBeVisible();
        await page.screenshot({ path: join(dir, t, `${name}-${label}${text}.png`) });
      }
    }
  }
  await page.evaluate((t) => {
    document.documentElement.dataset.theme = t;
    for (const el of document.querySelectorAll<HTMLElement>('[data-grown]')) {
      el.style.fontSize = el.style.lineHeight = '';
      delete el.dataset.grown;
    }
  }, theme);
  await page.setViewportSize(before);
}
