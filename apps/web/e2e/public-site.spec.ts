import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

// The public site (sovafit.app) before launch: hidden behind the preview cookie. The web server treats 127.0.0.1 as
// the root domain (MARKETING_DEV_HOST, playwright.config.ts), while the coach site's tests use localhost.
const port = process.env.E2E_WEB_PORT ?? '3000';
const SITE = `http://127.0.0.1:${port}`;
// Must match MARKETING_PREVIEW_TOKEN in playwright.config.ts (override with E2E_PREVIEW_TOKEN to run against another server).
const E2E_PREVIEW_TOKEN = process.env.E2E_PREVIEW_TOKEN ?? 'e2e-preview-token-0123456789abcdef';

const PAGES: [path: string, heading: RegExp][] = [
  ['/', /Any app can log a workout/],
  ['/pricing', /Pay for the clients you coach/],
  ['/features', /What you and your clients get/],
  ['/gyms', /Gym plans are coming soon/],
  // Request access while billing is off, the trial page while it is on (coach-signup.spec.ts switches it on briefly, and may run alongside).
  ['/signup', /Start your free trial|Request access/],
  ['/contact', /Talk to us/],
  ['/about', /About Sovafit/],
  ['/terms', /^Terms of Service$/],
  ['/privacy', /Privacy/],
  ['/refund', /Refund/],
  ['/delete-account', /Delete your Sovafit account/],
];

async function preview(page: Page) {
  await page.goto(`${SITE}/?preview=${E2E_PREVIEW_TOKEN}`);
  // The token is swapped for an httpOnly cookie and dropped from the address.
  await expect(page).toHaveURL(`${SITE}/`);
}

async function seriousA11y(page: Page): Promise<string[]> {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test('hidden by default: the root domain still sends visitors to the coach site', async ({ request }) => {
  const res = await request.get(`${SITE}/pricing`, { maxRedirects: 0 });
  expect(res.status()).toBe(307);
  expect(res.headers().location).toBe('https://coach.sovafit.app/pricing');
  const wrong = await request.get(`${SITE}/?preview=wrong-token-0123456789abcdef`, { maxRedirects: 0 });
  expect(wrong.status()).toBe(307);
});

test('the legal pages show their "short version" box on a desktop', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await preview(page);
  for (const path of ['/terms', '/privacy', '/refund']) {
    await page.goto(`${SITE}${path}`);
    await expect(page.getByRole('heading', { name: 'The short version' }), path).toBeVisible();
  }
});

test('with the preview link every page renders, says noindex, and fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await preview(page);
  for (const [path, heading] of PAGES) {
    const res = await page.goto(`${SITE}${path}`);
    expect(res?.status(), path).toBe(200);
    expect(res?.headers()['x-robots-tag'], path).toBe('noindex, nofollow');
    await expect(page.getByRole('heading', { level: 1, name: heading }), path).toBeVisible();
    await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute('content', /noindex/);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    expect(wide, `${path} is wider than the phone`).toBe(false);
  }
});

test('the coach site is unchanged: /pricing on localhost is not the public site', async ({ request }) => {
  const res = await request.get(`http://localhost:${port}/marketing/pricing`, { maxRedirects: 0 });
  expect(res.status()).toBe(404);
});

test('pricing calculator: plans, yearly prices and the India override', async ({ page }) => {
  await preview(page);
  await page.goto(`${SITE}/pricing`);
  const result = page.locator('[class*="res"]').first();
  await expect(result).toContainText('Pro');
  await expect(result).toContainText('$39');
  await page.getByRole('button', { name: /Yearly/ }).click();
  await expect(result).toContainText('$390');
  await page.getByRole('button', { name: /Solo/ }).click();
  await expect(result).toContainText('$290');
  await page.getByRole('button', { name: /50\+/ }).click();
  await expect(result).toContainText('Let’s talk');
  await expect(result.getByRole('link', { name: 'Contact us' })).toHaveAttribute('href', '/contact');

  await page.goto(`${SITE}/pricing?region=in`);
  await expect(page.locator('[class*="res"]').first()).toContainText('₹1,999');
  // Site links keep the override.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Features' })).toHaveAttribute('href', '/features?region=in');
});

// Legal review (29 Nov 2026): no popularity badge, no GST or payment claims until SITE_GST_REGISTERED /
// SITE_CHECKOUT_LIVE are set (unset in playwright.config.ts), and only claims the product backs up.
test('copy makes only claims that are true today', async ({ page }) => {
  await preview(page);
  const banned = [
    /Most coaches/,
    /GST/,
    /Pay by card|UPI AutoPay|processed securely|Cancel any time from Settings|Change plans from Settings|Upgrades start right away/,
    /Works offline/,
    /every feature in every plan|Everything is in every plan|no locked features/i,
    /nothing is ever deleted/i,
    /never your notes/,
  ];
  for (const path of ['/', '/pricing', '/features', '/gyms', '/signup', '/about']) {
    for (const region of ['us', 'in']) {
      await page.goto(`${SITE}${path}?region=${region}`);
      // Includes closed FAQ answers. Script and style text is left out: it is the page's own data (build ids, hashed
      // chunk names), where a random run of letters matched /GST/ once on main (31 Dec) though no page said it.
      const text = await page.locator('body').evaluate((body) => {
        const copy = body.cloneNode(true) as HTMLElement;
        for (const el of copy.querySelectorAll('script, style')) el.remove();
        return copy.textContent;
      });
      for (const re of banned) expect(text, `${path}?region=${region}`).not.toMatch(re);
    }
  }
  await page.goto(`${SITE}/pricing?region=in`);
  await expect(page.getByText(/Paid plans open soon\./).first()).toBeVisible();
  await expect(page.getByText('Nothing is deleted if you change plans')).toBeVisible();
  await page.goto(`${SITE}/refund`);
  // The sentence sits in the intro paragraph; id="delivery" is on the section heading only.
  await expect(page.getByText(/Nothing is shipped/).first()).toBeVisible();
  await expect(page.locator('#delivery')).toBeVisible();
  await page.goto(`${SITE}/`);
  await expect(page.getByText('Log without signal')).toBeVisible();
  await page.goto(`${SITE}/features`);
  await expect(page.getByText(/doesn’t diagnose or replace medical advice/)).toBeVisible();
});

test('forms: request access, contact and gym plans have labelled fields; Log in goes to the coach site', async ({ page }) => {
  await preview(page);
  await page.goto(`${SITE}/signup`);
  // Request access while billing is off, the trial form while it is on (coach-signup.spec.ts switches it on briefly and
  // may run alongside). Both forms have these labelled fields.
  const form = page.getByRole('form', { name: /Start your free trial|Request access/ });
  for (const label of ['Your name', 'Business name', 'Email']) await expect(form.getByLabel(label, { exact: true })).toBeVisible();
  await expect(form.getByRole('button', { name: /Start free trial|Request access/ })).toBeVisible();
  // While billing is off the page is "Request access" and must not promise a trial or say no card is needed.
  if (await page.getByRole('form', { name: 'Request access' }).count()) {
    await expect(page.getByText(/After 30 days/)).toHaveCount(0);
    await expect(page.getByText(/No card needed/i)).toHaveCount(0);
  }
  await page.goto(`${SITE}/contact`);
  await expect(page.getByRole('form', { name: 'Send us a message' }).getByLabel('Message')).toBeVisible();
  await page.goto(`${SITE}/gyms`);
  await expect(page.getByRole('form', { name: 'Get notified about gym plans' }).getByLabel('Email address')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Log in' }).first()).toHaveAttribute('href', 'https://coach.sovafit.app/sign-in');
});

// One test per page: an axe pass takes 4-5 s on a CI runner, so all nine pages in one test ran past its 30 s budget.
test.describe('no serious accessibility problems', () => {
  for (const [path, heading] of PAGES) {
    test(`on ${path}`, async ({ page }) => {
      await preview(page);
      await page.goto(`${SITE}${path}`);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      expect(await seriousA11y(page), path).toEqual([]);
    });
  }
});

// The home page's "Follow one client" (approved 24 Dec 2026): five steps on one phone.
const FOLLOW_STEPS = [
  { name: 'Assess', say: /Dana’s knees cave in when she squats/ },
  { name: 'Program', say: /Those muscles become her corrective workout/ },
  { name: 'Track', say: /Tick off each set as she trains/ },
  { name: 'Adapt', say: /Her left knee starts to hurt/ },
  { name: 'Grow', say: /Her movement score went from 63 to 87/ },
];

test.describe('home: Follow one client', () => {
  test('every step and its words are in the page without JavaScript', async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await preview(page);
    await expect(page.getByRole('heading', { name: 'Follow one client' })).toBeVisible();
    for (const st of FOLLOW_STEPS) await expect(page.getByText(st.say), st.name).toBeVisible();
    // Each step's picture is there and visible (Light), not just in the markup.
    const pics = page.locator('[data-follow] img:visible');
    await expect(pics).toHaveCount(FOLLOW_STEPS.length);
    await ctx.close();
  });

  test('taps, undo, keys, Next and Start again', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await preview(page);
    const follow = page.locator('[data-follow]');
    await follow.scrollIntoViewIfNeeded();
    const tabs = follow.getByRole('tab');
    await expect(tabs).toHaveCount(5);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await expect(follow.getByText(FOLLOW_STEPS[0]!.say)).toBeVisible();
    // Tap a step, then the arrow, Home and End keys (wrapping), with focus following.
    await tabs.nth(2).click();
    await expect(follow.getByText(FOLLOW_STEPS[2]!.say)).toBeVisible();
    await tabs.nth(2).press('ArrowRight');
    await expect(tabs.nth(3)).toBeFocused();
    await tabs.nth(3).press('End');
    await expect(tabs.nth(4)).toBeFocused();
    await tabs.nth(4).press('ArrowRight');
    await expect(tabs.nth(0)).toBeFocused();
    await tabs.nth(0).press('ArrowLeft');
    await expect(tabs.nth(4)).toBeFocused();
    await tabs.nth(4).press('Home');
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    // Next names the next step.
    await follow.getByRole('button', { name: 'Next: Program' }).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    // Track: tick set 3, then undo.
    await tabs.nth(2).click();
    await expect(follow.getByText('Try it: tap ✓ on set 3')).toBeVisible();
    await follow.getByRole('button', { name: 'Tick set 3' }).click();
    await expect(follow.getByText('7 of 10 sets done')).toBeVisible();
    await follow.getByRole('button', { name: 'Untick set 3' }).click();
    await expect(follow.getByText('Try it: tap ✓ on set 3')).toBeVisible();
    // Adapt: swap, then Start again clears it and goes back to step 1.
    await tabs.nth(3).click();
    await follow.getByRole('button', { name: 'Swap Step-Down' }).click();
    await expect(follow.getByText('Step-Down is now Glute Bridge')).toBeVisible();
    await tabs.nth(4).click();
    await expect(follow.getByRole('link', { name: /Request access|Start free trial/ })).toBeVisible();
    await follow.getByRole('button', { name: 'Start again' }).click();
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await tabs.nth(3).click();
    await expect(follow.getByRole('button', { name: 'Swap Step-Down' })).toBeVisible();
  });

  test('a sideways swipe changes step, a small nudge stays and a vertical drag scrolls the page', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await preview(page);
    const follow = page.locator('[data-follow]');
    await follow.scrollIntoViewIfNeeded();
    const tabs = follow.getByRole('tab');
    const box = (await follow.locator('[class*="phone"]').first().boundingBox())!;
    const y = box.y + box.height / 2;
    const x = box.x + box.width / 2;
    const drag = async (dx: number, dy = 0) => {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx / 2, y + dy / 2, { steps: 4 });
      await page.mouse.move(x + dx, y + dy, { steps: 4 });
      await page.mouse.up();
    };
    await drag(-12);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await drag(-200);
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    await drag(200);
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    await drag(200); // at the first step it pulls back and stays
    await expect(tabs.nth(0)).toHaveAttribute('aria-selected', 'true');
    // The frame never takes vertical drags from the page.
    expect(await follow.locator('[class*="phone"]').first().evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-y pinch-zoom');
  });

  test('a second finger never strands the swipe, and a key works right after one', async ({ page }) => {
    await preview(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${SITE}/`);
    const follow = page.locator('[data-follow]');
    const tabs = follow.getByRole('tab');
    await tabs.nth(1).click();
    await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
    // Finger 1 swipes, finger 2 lands and lifts mid-swipe, finger 1 lifts: the swipe still ends on the next step.
    await follow.locator('[class*="phone"]').first().evaluate((el) => {
      const send = (type: string, pointerId: number, x: number) =>
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId, isPrimary: pointerId === 1, pointerType: 'touch', button: 0, clientX: x, clientY: 200 }));
      send('pointerdown', 1, 300);
      send('pointermove', 1, 200);
      send('pointerdown', 2, 100);
      send('pointerup', 2, 100);
      send('pointermove', 1, 80);
      send('pointerup', 1, 80);
    });
    await expect(tabs.nth(2)).toHaveAttribute('aria-selected', 'true');
    // No pointer press in between: Enter ticks the set at the first try.
    const tick = follow.getByRole('button', { name: 'Tick set 3' });
    await tick.focus();
    await page.keyboard.press('Enter');
    await expect(follow.getByRole('button', { name: 'Untick set 3' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('no sideways scroll from 320 to 1280, 44 px targets and 12 px text', async ({ page }) => {
    await preview(page);
    for (const width of [320, 360, 390, 640, 820, 1100, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto(`${SITE}/`);
      const follow = page.locator('[data-follow]');
      await follow.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${width}`).toBe(true);
      const small = await follow.evaluate((root) => {
        const bad: string[] = [];
        for (const el of root.querySelectorAll<HTMLElement>('p, b, span, button, a')) {
          if (!el.textContent?.trim() || el.closest('[aria-hidden="true"]')) continue;
          if (parseFloat(getComputedStyle(el).fontSize) < 12) bad.push(`${el.tagName}:${el.textContent.slice(0, 20)}`);
        }
        return bad;
      });
      expect(small, `${width} text under 12px`).toEqual([]);
      for (const b of await follow.locator('button:visible, a:visible').all()) {
        const r = (await b.boundingBox())!;
        const name = (await b.textContent()) || (await b.getAttribute('aria-label')) || '';
        // The two marked taps in the picture are measured on their own, in the next test.
        if (/set 3|Step-Down/.test(name)) continue;
        expect(r.height, `${width} ${name}`).toBeGreaterThanOrEqual(44);
      }
    }
  });
  test('at 200% text nothing runs past the edge of the page', async ({ page }) => {
    await preview(page);
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${SITE}/`);
      await page.locator('[data-follow]').scrollIntoViewIfNeeded();
      const cut = await page.evaluate(() => {
        const sizes = [...document.querySelectorAll<HTMLElement>('body *')].map((el) => [el, parseFloat(getComputedStyle(el).fontSize)] as const);
        for (const [el, size] of sizes) el.style.fontSize = `${size * 2}px`;
        const edge = document.documentElement.clientWidth;
        const texts = [...document.querySelectorAll<HTMLElement>('main h1, main h2, main h3, main p')];
        return texts.filter((el) => !el.closest('[aria-hidden="true"]') && el.getBoundingClientRect().right > edge + 1).map((el) => el.textContent?.slice(0, 40));
      });
      expect(cut, `cut off at ${width}`).toEqual([]);
    }
  });
  test('at 200% text no words sit on each other in the header, the photo labels, the five steps and the progress cards', async ({ page }) => {
    await preview(page);
    for (const width of [320, 390, 641, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`${SITE}/`);
      await page.locator('#progress').scrollIntoViewIfNeeded();
      const bad = await page.evaluate(() => {
        const sizes = [...document.querySelectorAll<HTMLElement>('body *')].map((el) => [el, parseFloat(getComputedStyle(el).fontSize)] as const);
        for (const [el, size] of sizes) el.style.fontSize = `${size * 2}px`;
        const edge = document.documentElement.clientWidth;
        const out: string[] = [];
        for (const root of document.querySelectorAll('header, figure ul, [data-follow] [role=tablist], [data-follow] [id$=-panel], #progress [data-move]')) {
          // Every visible line of text, with the element it belongs to.
          const lines: { text: string; el: Element; r: DOMRect }[] = [];
          const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
          for (let n = walk.nextNode(); n; n = walk.nextNode()) {
            const el = n.parentElement!;
            if (!n.textContent?.trim() || getComputedStyle(el).visibility === 'hidden') continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            for (const r of range.getClientRects()) if (r.width > 1) lines.push({ text: n.textContent.trim().slice(0, 20), el, r });
          }
          // The photo labels must also stay inside the photo and clear of the body map card on it.
          const photo = root.matches('figure ul') ? root.getBoundingClientRect() : null;
          const card = photo ? root.parentElement!.nextElementSibling!.getBoundingClientRect() : null;
          lines.forEach((a, i) => {
            if (photo && (a.r.left < photo.left || a.r.right > photo.right || a.r.top < photo.top || a.r.bottom > photo.bottom)) out.push(`off the photo: ${a.text}`);
            if (card && Math.min(a.r.right, card.right) - Math.max(a.r.left, card.left) > 1 && Math.min(a.r.bottom, card.bottom) - Math.max(a.r.top, card.top) > 1) out.push(`under the card: ${a.text}`);
            if (a.r.right > edge + 1 || a.r.left < -1) out.push(`off the page: ${a.text}`);
            for (const b of lines.slice(i + 1)) {
              const x = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
              const y = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
              // Line boxes are taller than their letters, so a third of a line may touch.
              if (a.el !== b.el && x > 1 && y > Math.min(a.r.height, b.r.height) * 0.35) out.push(`${a.text} / ${b.text}`);
            }
          });
          if (lines.length === 0 && root.getBoundingClientRect().width > 0 && !root.matches('[id$=-panel]')) out.push('no words found');
        }
        const menu = document.querySelector('header summary[aria-label="Menu"]')?.getBoundingClientRect();
        if (menu && menu.width > 0 && (menu.right > edge + 1 || menu.left < -1)) out.push('off the page: menu button');
        if (!menu) out.push('no menu button found');
        return out;
      });
      expect(bad, `at ${width}`).toEqual([]);
    }
  });
  test('the page does not move while it loads, at 390 and 1280', async ({ page }) => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await preview(page);
      await page.addInitScript(() => {
        const w = window as unknown as { __shift: number };
        w.__shift = 0;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources?: { node?: Node | null }[] }[]) {
            if (e.hadRecentInput) continue;
            const root = document.querySelector('[data-follow]');
            if (e.sources?.some((s) => s.node && root?.contains(s.node))) w.__shift += e.value;
          }
        }).observe({ type: 'layout-shift', buffered: true });
      });
      await page.goto(`${SITE}/`);
      await page.locator('[data-follow]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(1500);
      const shift = await page.evaluate(() => (window as unknown as { __shift: number }).__shift);
      expect(shift, `layout shift in Follow one client at ${width}`).toBeLessThan(0.01);
    }
  });

  test('the lines in the Strength card stay small (Safari stretches an svg without a height)', async ({ page }) => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await preview(page);
      const line = page.locator('#progress svg[viewBox="0 0 60 20"]').first();
      const box = await line.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { w: r.width, h: r.height };
      });
      expect(box.h, `${width}`).toBeLessThanOrEqual(30);
      if (box.w) expect(box.w / box.h, `${width}`).toBeCloseTo(3, 1);
    }
  });

  test('the two taps in the picture have a real touch area (reported in px each way from the centre)', async ({ page }) => {
    for (const width of [390, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await preview(page);
      const follow = page.locator('[data-follow]');
      await follow.scrollIntoViewIfNeeded();
      for (const [step, label] of [[2, 'Tick set 3'], [3, 'Swap Step-Down']] as const) {
        await follow.getByRole('tab').nth(step).click();
        const btn = follow.getByRole('button', { name: label });
        // Measure once the slide has stopped: the whole button is inside the phone, on its own picture.
        await expect
          .poll(() =>
            btn.evaluate((el) => {
              const b = el.getBoundingClientRect();
              const v = el.parentElement!.parentElement!.parentElement!.getBoundingClientRect();
              const p = el.parentElement!.getBoundingClientRect();
              return Math.abs(p.left - v.left) < 1 && b.left >= v.left && b.right <= v.right && b.top >= v.top && b.bottom <= v.bottom;
            }),
          )
          .toBe(true);
        const reach = await btn.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const cx = r.x + r.width / 2;
          const cy = r.y + r.height / 2;
          const hits = (x: number, y: number) => {
            const t = document.elementFromPoint(x, y);
            return !!t && (t === el || el.contains(t));
          };
          const run = (dx: number, dy: number) => {
            let d = 0;
            while (d < 60 && hits(cx + dx * (d + 1), cy + dy * (d + 1))) d++;
            return d;
          };
          return { left: run(-1, 0), right: run(1, 0), up: run(0, -1), down: run(0, 1) };
        });
        test.info().annotations.push({ type: 'touch-area', description: `${width}px ${label}: ${JSON.stringify(reach)}` });
        console.log(`touch area ${width}px ${label}: ${JSON.stringify(reach)}`);
        // The tap itself is small on purpose (it sits on the picture's own button); its padded area must reach 22 px each way.
        for (const d of Object.values(reach)) expect(d, `${width} ${label}`).toBeGreaterThanOrEqual(22);
      }
    }
  });
});
