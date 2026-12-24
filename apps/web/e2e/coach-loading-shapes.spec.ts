import { mkdirSync, readFileSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { COACH_STATE } from './helpers';

// C7: grey loading shapes on Messages, Community, Assessments, Nutrition, Workouts and Exercises. The shapes are read
// with JavaScript off (the server sends the loading screen first and the page's own content only completes with
// scripts), then the real page is read in a normal browser: the first real row must sit where its shape was, and a
// screen reader must hear one "Loading".

// Scrollbars off, so a tall page of shapes and a short real page have the same width.
test.use({ launchOptions: { args: ['--hide-scrollbars'] } });

const PICS = process.env.SHAPES_PICS_DIR;
if (PICS) mkdirSync(PICS, { recursive: true });

const PAGES = [
  { name: 'messages', path: '/messages', first: '[aria-label="Conversations"] li' },
  { name: 'community', path: '/community', first: '[data-testid="community-post"]' },
  { name: 'assessments', path: '/assessments', first: '[data-testid="assessment-clients"] li' },
  { name: 'nutrition', path: '/meals', first: 'nav[aria-label="Nutrition"]' },
  { name: 'workouts', path: '/workouts', first: '[aria-label="Workouts"] li' },
  { name: 'exercises', path: '/exercises', first: '[aria-label="Exercises"] li' },
] as const;

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'ipad', width: 820, height: 1180 },
  { name: 'desktop', width: 1280, height: 900 },
] as const;
const THEMES = ['light', 'dark'] as const;

type Box = { x: number; y: number; width: number; height: number };

async function open(browser: Browser, size: (typeof SIZES)[number], theme: string, js: boolean, reducedMotion = false) {
  const { cookies } = JSON.parse(readFileSync(COACH_STATE, 'utf8')) as { cookies: Parameters<BrowserContext['addCookies']>[0] };
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, javaScriptEnabled: js, reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  await context.addCookies(cookies);
  await context.addCookies([{ name: 'ct-theme', value: theme, url: `http://localhost:${process.env.E2E_WEB_PORT ?? '3000'}` }]);
  return { context, page: await context.newPage() };
}

/** The nth of the matches that is drawn (a phone and a wide version of the same shape can both be in the page). */
async function nthDrawn(page: Page, selector: string, n = 0): Promise<Box | null> {
  return page.evaluate(
    ([sel, index]) => {
      let seen = 0;
      for (const el of document.querySelectorAll(sel)) {
        if (el.getClientRects().length === 0) continue;
        if (seen++ < (index)) continue;
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height };
      }
      return null;
    },
    [selector, n] as const,
  );
}

for (const size of SIZES) {
  for (const theme of THEMES) {
    test.describe(`${size.name} ${theme}`, () => {
      for (const p of PAGES) {
        test(`${p.name}: the first real row lands where its shape was`, async ({ browser }) => {
          test.setTimeout(120_000);
          const shapes = await open(browser, size, theme, false);
          await shapes.page.goto(p.path);
          await expect(shapes.page.locator('[data-loading-shapes]')).toHaveCount(1);
          await expect(shapes.page.locator('h1, [role="heading"]').first()).toBeVisible();
          const shape1 = await nthDrawn(shapes.page, '[data-shape-row="first"]');
          const shape2 = await nthDrawn(shapes.page, '[data-shape-row="second"]');
          if (PICS) await shapes.page.screenshot({ path: `${PICS}/${size.name}-${p.name}-${theme}.png` });
          await shapes.context.close();

          const real = await open(browser, size, theme, true);
          await real.page.goto(p.path);
          await expect(real.page.locator(p.first).first()).toBeVisible({ timeout: 30_000 });
          const real1 = await nthDrawn(real.page, p.first, 0);
          const real2 = p.name === 'nutrition' ? null : await nthDrawn(real.page, p.first, 1);
          await real.context.close();
          if (!shape1 || !real1) throw new Error('no first row drawn');
          const dy = real1.y - shape1.y;
          const dx = real1.x - shape1.x;
          const dy2 = shape2 && real2 ? real2.y - shape2.y : null;
          const line = `${size.name} ${p.name}: top ${dy.toFixed(1)} left ${dx.toFixed(1)} row2 ${dy2 === null ? 'n/a' : dy2.toFixed(1)} (row h shape ${shape1.height.toFixed(1)} real ${real1.height.toFixed(1)}; w shape ${shape1.width.toFixed(0)} real ${real1.width.toFixed(0)})`;
          console.log(`OFFSET ${line}`);
          test.info().annotations.push({ type: 'first-row offset (real minus shape)', description: line });
          if (process.env.SHAPES_MEASURE) return;
          // Nothing jumps: the same top (within a pixel) and left edge (a real list row sits a few pixels inside its
          // card: its own hover area), and the second row where its shape was (within 2 px).
          expect(Math.abs(dy), `top: shape ${shape1.y}, real ${real1.y}`).toBeLessThanOrEqual(1);
          expect(Math.abs(dx), `left: shape ${shape1.x}, real ${real1.x}`).toBeLessThanOrEqual(4);
          // Community posts are as tall as their text and pictures, so only the first post is placed.
          if (dy2 !== null && p.name !== 'community') expect(Math.abs(dy2), `second row: shape ${shape2?.y}, real ${real2?.y}`).toBeLessThanOrEqual(2);
        });
      }
    });
  }
}

for (const p of PAGES) {
  test(`${p.name}: one "Loading" for a screen reader, shapes hidden and still`, async ({ browser }) => {
    const { context, page } = await open(browser, SIZES[0], 'light', false, true);
    await page.goto(p.path);
    const status = page.getByRole('status');
    await expect(status).toHaveCount(1);
    await expect(status).toHaveAttribute('aria-busy', 'true');
    // One "Loading" message, and nothing else in it that is not the page's real title and its bell.
    await expect(status.getByText('Loading', { exact: true })).toHaveCount(1);
    const moving = await page.evaluate(() =>
      [...document.querySelectorAll('[data-loading-shapes] i')].filter((el) => {
        const s = getComputedStyle(el);
        return s.animationName !== 'none' || s.transitionDuration.split(',').some((d) => parseFloat(d) > 0.001);
      }).length,
    );
    expect(moving).toBe(0);
    // The shapes are hidden from screen readers; the page title is not (the real title is shown at once).
    const hidden = await page.evaluate(() => [...document.querySelectorAll('[data-loading-shapes] i')].every((el) => el.getAttribute('aria-hidden') === 'true'));
    expect(hidden).toBe(true);
    await context.close();
  });
}
