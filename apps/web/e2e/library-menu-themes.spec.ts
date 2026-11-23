import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { COACH_STATE, WEB_URL } from './helpers';

// Regression for "Library is not opening" (after the copper theme, PR #211): on an iPad (icon rail) and an iPhone
// (bottom tabs), in the dark theme (the default) and in light, a tap on Library shows its three choices on screen,
// on top of the page, in readable colours, and a tap on one opens that page. Desktop is in library-nav.spec.ts.

const SIZES = [
  { device: 'iPad portrait', width: 820, height: 1180 },
  { device: 'iPad landscape', width: 1180, height: 820 },
  { device: 'iPhone', width: 390, height: 844 },
] as const;

async function touchPage(browser: Browser, size: { width: number; height: number }, theme: 'dark' | 'light'): Promise<Page> {
  const state = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  const context = await browser.newContext({ viewport: size, hasTouch: true, isMobile: true, baseURL: WEB_URL });
  await context.addCookies([...state.cookies, { name: 'ct-theme', value: theme, url: WEB_URL }]);
  return context.newPage();
}

/** WCAG contrast of an element's text against the first opaque background behind it. */
function contrastOf(el: Element): number {
  const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const lum = ([r, g, b]: number[]) => {
    const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    return 0.2126 * f(r!) + 0.7152 * f(g!) + 0.0722 * f(b!);
  };
  let bg: number[] | null = null;
  for (let n: Element | null = el; n && !bg; n = n.parentElement) {
    const c = rgb(getComputedStyle(n).backgroundColor);
    if (c.length >= 3 && (c[3] === undefined || c[3] === 1)) bg = c;
  }
  const fg = rgb(getComputedStyle(el).color);
  const [a, b] = [lum(fg), lum(bg ?? [255, 255, 255])].sort((x, y) => y - x);
  return (a! + 0.05) / (b! + 0.05);
}

for (const theme of ['dark', 'light'] as const) {
  for (const { device, width, height } of SIZES) {
    test(`${device} (${width}), ${theme}: a tap on Library shows the three choices, readable and on top, and one opens its page`, async ({ browser }) => {
      const page = await touchPage(browser, { width, height }, theme);
      await page.goto('/home');
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const phone = width < 600;
      const button = page.getByRole('navigation', { name: phone ? 'Tabs' : 'Main' }).getByRole('button', { name: 'Library' });
      await button.tap();
      const panel = phone ? page.getByRole('dialog', { name: 'Library' }) : page.getByRole('menu', { name: 'Library' });
      await expect(panel).toBeVisible();
      const choices = panel.getByRole(phone ? 'link' : 'menuitem');
      await expect(choices).toHaveCount(3);

      for (const choice of await choices.all()) {
        await expect(choice).toBeInViewport({ ratio: 1 });
        // On top: the middle of each choice is the choice itself, not something drawn over it.
        const onTop = await choice.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return !!hit && el.contains(hit);
        });
        expect(onTop).toBe(true);
        const name = choice.locator('span').nth(2);
        expect(await name.evaluate(contrastOf)).toBeGreaterThanOrEqual(4.5);
      }

      await choices.filter({ hasText: 'Exercise library' }).tap();
      await expect(page).toHaveURL(/\/exercises$/);
      await expect(panel).toBeHidden();
      await page.context().close();
    });
  }
}
