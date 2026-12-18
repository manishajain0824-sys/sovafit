import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { fillSignIn, expectHome } from './helpers';
import { THEME_COOKIE } from '../src/lib/theme';
import {
  CLIENT_CSV_MAX_ROWS,
  EMAIL_HEADERS,
  EMAIL_LOGO_PATH,
  FIRST_NAME_HEADERS,
  LAST_NAME_HEADERS,
  NAME_HEADERS,
  parseClientCsv,
} from '@caltracker/shared';

test('sign-in page is branded', async ({ page }) => {
  await page.goto('/sign-in');
  const logo = page.getByRole('img', { name: 'Sovafit' }).first();
  await expect(logo).toBeVisible();
  // One drawing: the Sova owl and the drawn lowercase "sovafit" wordmark (no font text).
  await expect(logo.locator('svg')).toHaveCount(1);
  await expect(logo.locator('svg[data-logo="lockup"]')).toBeVisible();
  await expect(page.getByText('Welcome back, coach!')).toBeVisible();

  const primary = await page.evaluate(() =>
    getComputedStyle(document.documentElement).getPropertyValue('--ct-primary').trim(),
  );
  expect(['#8E5030', '#B8734F', '#E27D3D']).toContain(primary);

  const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(bodyFont).toContain('Bricolage');

  const button = page.getByRole('button', { name: 'Sign in with passkey' });
  // Copper = primary (UI rules §2.1), no under-shadow.
  const bg = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(['rgb(142, 80, 48)', 'rgb(184, 115, 79)', 'rgb(226, 125, 61)']).toContain(bg);
  expect(await button.evaluate((el) => getComputedStyle(el).boxShadow)).toBe('none');
});

test('"Forgot password?" on sign-in is a 44 px tap target', async ({ page }) => {
  await page.goto('/sign-in');
  const box = await page.getByRole('link', { name: 'Forgot password?' }).boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

// Approved design D (2026-11-30), painter G6: a coaching photo with a solid panel (the theme's page colour) docked on the
// right on desktop and a landscape iPad; on iPad portrait and phones the photo is a band on top. The heading is the
// painter serif at 30 px (26 px on phones).
for (const [width, height, docked] of [[390, 844, false], [768, 1024, false], [1024, 768, true], [1440, 900, true]] as const) {
  test(`sign-in photo and panel lay out at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/sign-in');
    const photo = (await page.locator('picture img').boundingBox())!;
    const panel = (await page.locator('[data-auth-panel]').boundingBox())!;
    expect(await page.locator('picture img').getAttribute('alt')).toBe('');
    if (docked) {
      // Side by side: the photo fills the page height, the panel is on the right (tucked 28 px under the photo).
      expect(panel.x).toBeGreaterThan(width / 3);
      expect(Math.round(panel.x + panel.width)).toBe(width);
      expect(photo.height).toBeGreaterThanOrEqual(height - 1);
    } else {
      // Stacked: a full-width photo band, then the panel overlapping it by its rounded top.
      expect(Math.round(photo.width)).toBe(width);
      expect(panel.y).toBeGreaterThan(photo.y);
      expect(Math.round(panel.width)).toBe(width);
    }
    const h1 = await page.getByRole('heading', { name: 'Sign in' }).evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(h1).toBe(width < 700 ? 26 : 30);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

// Painter G6 (P21): the signed-out pages follow Light and Dark, and their error and notice text stays at least 4.5 : 1
// on its own fill in both (UI rules §2.4).
for (const theme of ['light', 'dark'] as const) {
  test(`sign-in notices and errors meet 4.5 : 1 in ${theme}`, async ({ page, baseURL }) => {
    await page.context().addCookies([{ name: THEME_COOKIE, value: theme, url: baseURL ?? 'http://localhost:3000' }]);
    for (const query of ['error=link', 'error=signed-out', 'welcome=1']) {
      await page.goto(`/sign-in?${query}`);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      const notice = page.locator('[data-auth-panel] [role="status"], [data-auth-panel] [role="alert"]').first();
      await expect(notice).toBeVisible();
      const ratio = await notice.evaluate((el) => {
        const rgb = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
        const lum = ([r, g, b]: number[]) =>
          [r!, g!, b!].map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; })
            .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
        const bg = rgb(getComputedStyle(el).backgroundColor);
        if (bg[3] === 0) throw new Error('the notice has no fill of its own');
        const [a, b] = [lum(rgb(getComputedStyle(el).color)), lum(bg)];
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      });
      expect(ratio, `${query} in ${theme}`).toBeGreaterThanOrEqual(4.5);
    }
  });
}

const OLD_ERROR_RED = 'rgb(176, 0, 32)';
const PAGES = [
  { name: 'forgot-password', path: '/forgot-password', signInAs: null },
  { name: 'set-password', path: '/set-password', signInAs: 'coach@demo.local', heading: 'Set your password' },
  { name: 'auth confirm', path: '/auth/confirm?token_hash=x&type=recovery', signInAs: null, button: 'Continue' },
  { name: 'not-a-coach', path: '/not-a-coach', signInAs: 'client@demo.local' },
  { name: 'invite (not found)', path: '/invite/not-a-real-token', signInAs: null },
] as const;

for (const p of PAGES) {
  test(`${p.name} page is branded`, async ({ page }) => {
    if (p.signInAs) {
      await fillSignIn(page, p.signInAs, 'demo-password-123');
      await expect(page).not.toHaveURL(/sign-in/);
    }
    await page.goto(p.path);
    await expect(page).toHaveURL(new RegExp(p.path.split('?')[0]!));
    if ('heading' in p) await expect(page.getByRole('heading', { name: p.heading })).toBeVisible();
    if ('button' in p) await expect(page.getByRole('button', { name: p.button })).toBeVisible();
    await expect(page.getByLabel('Sovafit').first()).toBeVisible();
    const bodyFont = await page.evaluate(() => getComputedStyle(document.body).fontFamily);
    expect(bodyFont).toContain('Bricolage');
    const hasOldRed = await page.evaluate(
      (red) => [...document.querySelectorAll('*')].some((el) => getComputedStyle(el).color === red),
      OLD_ERROR_RED,
    );
    expect(hasOldRed).toBe(false);
  });
}

async function signInAsDemoCoach(page: Page) {
  await fillSignIn(page, 'coach@demo.local', 'demo-password-123');
  await expectHome(page);
  await page.goto('/clients');
}

test('coach shell: sidebar nav marks Clients as the current page and the list uses token dividers', async ({ page }) => {
  await signInAsDemoCoach(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await expect(nav.getByRole('link', { name: 'Clients' })).toBeVisible();
  await expect(nav.getByRole('button', { name: 'Library' })).toBeVisible();
  const clients = nav.getByRole('link', { name: 'Clients' });
  await expect(clients).toHaveAttribute('aria-current', 'page');
  // Dark is the coach site's default (TH8): the current item is a filled tile (the selected tint), ivory text, a copper icon.
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(clients).toHaveCSS('background-color', 'rgb(58, 47, 40)');
  await expect(clients).toHaveCSS('color', 'rgb(243, 233, 222)');
  await expect(clients.locator('svg')).toHaveCSS('color', 'rgb(215, 126, 71)');
  await expect(nav.getByRole('button', { name: 'Library' })).not.toHaveAttribute('aria-current');
  // Sign out lives on Profile now (it asks first), not in the sidebar.
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toHaveCount(0);

  const cardBorders = await page.evaluate(() => {
    const token = getComputedStyle(document.documentElement).getPropertyValue('--ct-border').trim();
    const probe = document.createElement('i');
    probe.style.color = token;
    document.body.append(probe);
    const tokenRgb = getComputedStyle(probe).color;
    probe.remove();
    return [...document.querySelectorAll('main *')].filter((el) => {
      const s = getComputedStyle(el);
      return s.borderBottomStyle === 'solid' && s.borderBottomColor === tokenRgb;
    }).length;
  });
  // The Clients list is plain rows with token dividers (no box around it, UI rules §7).
  expect(cardBorders).toBeGreaterThanOrEqual(1);
});

test('coach shell collapses to a labelled icon rail below 1200 px (iPad portrait)', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 1366 });
  await signInAsDemoCoach(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  const sidebar = page.locator('[data-coach-sidebar]');
  // A 96 px rail (painter G7) with a short label under each icon (touch has no hover tooltips; UX review C, approved rail mockup).
  expect((await sidebar.boundingBox())!.width).toBe(96);
  // Luca (iPad): every item is the same height, evenly spaced in both groups, inside the rail, and no label is cut off.
  const items = await sidebar.evaluate((rail) => {
    const r = rail.getBoundingClientRect();
    return Array.from(rail.querySelectorAll<HTMLElement>('nav[aria-label="Main"] > *, a[href="/help"], a[href="/profile"]'))
      .filter((el) => el.getClientRects().length > 0)
      .map((el) => {
        const b = el.getBoundingClientRect();
        const labels = Array.from(el.querySelectorAll<HTMLElement>('span')).filter((s) => s.getClientRects().length > 0 && !s.hasAttribute('data-nav-badge') && s.textContent);
        return { name: el.getAttribute('aria-label') ?? '', top: b.top, height: b.height, inside: b.left >= r.left && b.right <= r.right - 1, clipped: labels.some((s) => s.scrollWidth > s.clientWidth) };
      });
  });
  expect(items.length).toBe(11);
  for (const item of items) expect(item, item.name).toMatchObject({ height: 52, inside: true, clipped: false });
  const gaps = items.slice(1).map((it, i) => Math.round(it.top - items[i]!.top - items[i]!.height));
  // Within each group the gap is 4 px (Help starts the bottom group, pushed down).
  expect(gaps.filter((_, i) => i !== 8)).toEqual(Array(9).fill(4));
  for (const name of ['Clients', 'Library', 'Nutrition']) {
    const link = nav.getByRole(name === 'Library' ? 'button' : 'link', { name });
    await expect(link).toHaveAttribute('aria-label', name);
    await expect(link.getByText(name, { exact: true })).toBeVisible();
    const box = (await link.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await expect(page.locator('[data-coach-sidebar]').getByRole('link', { name: 'Profile' })).toBeVisible();
  // Mouse users get the name as a tooltip.
  await expect(nav.getByRole('button', { name: 'Library' })).toHaveAttribute('title', 'Library');
});

test('on a landscape iPad in Safari (1180 x 746) the whole rail fits, with a clear gap before Help', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 746 });
  await signInAsDemoCoach(page);
  const sidebar = page.locator('[data-coach-sidebar]');
  // No scrolling needed: every item, down to Terms, is on screen.
  expect(await sidebar.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  for (const link of await sidebar.getByRole('link').all()) await expect(link).toBeInViewport({ ratio: 1 });
  await expect(sidebar.getByRole('button', { name: 'Library' })).toBeInViewport({ ratio: 1 });
  // The bottom group (Help, Profile, Privacy, Terms) stays visibly apart from the main group.
  const assessments = (await sidebar.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Coaching Plans' }).boundingBox())!;
  const help = (await sidebar.getByRole('link', { name: 'Help' }).boundingBox())!;
  expect(help.y - (assessments.y + assessments.height)).toBeGreaterThanOrEqual(16);
});

test('on a short screen the icon rail scrolls, so Help and Profile stay reachable', async ({ page }) => {
  // About what an iPad in landscape split view or a 200% zoom leaves.
  await page.setViewportSize({ width: 1024, height: 420 });
  await signInAsDemoCoach(page);
  const sidebar = page.locator('[data-coach-sidebar]');
  expect(await sidebar.evaluate((el) => getComputedStyle(el).overflowY)).toBe('auto');
  const profile = sidebar.getByRole('link', { name: 'Profile' });
  await profile.scrollIntoViewIfNeeded();
  await expect(profile).toBeInViewport();
  await expect(sidebar.getByRole('link', { name: 'Help' })).toBeVisible();
});

test('coach shell keeps the same 96 px icon rail on iPad landscape and laptop (painter G7)', async ({ page }) => {
  await signInAsDemoCoach(page);
  for (const [width, height] of [[1366, 1024], [1440, 900]] as const) {
    await page.setViewportSize({ width, height });
    expect((await page.locator('[data-coach-sidebar]').boundingBox())!.width).toBe(96);
  }
});

test('clients page: clients show round initials avatars', async ({ page }) => {
  await signInAsDemoCoach(page);
  const clients = page.getByRole('list', { name: 'Clients', exact: true });
  const demo = clients.getByRole('listitem').filter({ hasText: 'Demo Rivera' });
  await expect(demo.locator('[data-avatar]')).toHaveText('DR');
  await expect(demo.locator('[data-avatar]')).toHaveCSS('border-radius', '999px');
  // "+ Invite client" sits in the page header, above the list, so it is always in view on a laptop.
  const invite = page.getByRole('button', { name: 'Invite client', exact: true });
  expect((await invite.boundingBox())!.y).toBeLessThan((await clients.boundingBox())!.y);
  await expect(invite).toBeInViewport();
});

test('bulk CSV invite is its own tab of the invite window, explains itself and offers an example file', async ({ page }) => {
  await signInAsDemoCoach(page);
  // The invite window opens on One client; the CSV upload is the second tab.
  await page.getByRole('button', { name: 'Invite client', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Invite a client' });
  const tab = dialog.getByRole('tab', { name: 'Many (CSV)' });
  await expect(tab).toHaveAttribute('aria-selected', 'false');
  await expect(page.locator('input[type="file"][aria-labelledby="csv-heading"]')).toBeHidden();
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Invite many clients from a spreadsheet (CSV)' })).toBeVisible();
  await expect(page.locator('input[type="file"][aria-labelledby="csv-heading"]')).toBeVisible();
  await expect(
    page.getByText('Bring your client list from Everfit or Excel: one row per client with first name, last name and email.'),
  ).toBeVisible();
  for (const header of [...FIRST_NAME_HEADERS, ...LAST_NAME_HEADERS, ...NAME_HEADERS, ...EMAIL_HEADERS]) {
    await expect(page.locator('[data-csv-headers]').getByText(header, { exact: true })).toBeVisible();
  }
  await expect(page.getByText('Last name column (optional), any of:')).toBeVisible();
  await expect(page.getByText('Or one name column, split at the first space:')).toBeVisible();
  await expect(page.getByText(`Up to ${CLIENT_CSV_MAX_ROWS} clients per file.`)).toBeVisible();

  const link = page.getByRole('link', { name: 'Download example CSV' });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const [download] = await Promise.all([page.waitForEvent('download'), link.click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const text = readFileSync(await download.path(), 'utf8');
  expect(text.split('\n')[0]).toBe('First name,Last name,Email');
  const parsed = parseClientCsv(text);
  expect(parsed.errors).toEqual([]);
  expect(parsed.rows).toHaveLength(2);
});

// One test (one sign-in): local Supabase allows 30 sign-ins per 5 minutes and the suite is close to that.
test('exercise library: list, detail and new-exercise form use the UI kit', async ({ page }) => {
  await signInAsDemoCoach(page);
  await page.goto('/exercises');
  await expect(page.getByLabel('Search exercises')).toBeVisible();
  const group = page.getByRole('group', { name: 'Tracking type' });
  const chips = group.getByRole('button');
  await expect(chips).toHaveCount(5); // weight and reps, reps only, time, distance, weight and time
  for (const chip of await chips.all()) {
    await expect(chip).toHaveAttribute('aria-pressed', 'false');
    expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await group.getByRole('button', { name: 'Time', exact: true }).click();
  await expect(page).toHaveURL(/tracking=time/);
  await expect(page.getByRole('group', { name: 'Tracking type' }).getByRole('button', { name: 'Time', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: 'New exercise' })).toHaveCSS('background-color', 'rgb(226, 125, 61)'); // create = copper primary (rulebook §2.1), dark theme
  expect((await page.getByLabel('Search exercises').boundingBox())!.height).toBeGreaterThanOrEqual(44);

  // Detail page, reached from the preview.
  await page.goto('/exercises?q=Barbell Squat');
  await page.getByRole('option', { name: 'Barbell Squat', exact: true }).click();
  await page.getByRole('region', { name: 'Exercise preview' }).getByRole('link', { name: 'Details' }).click();
  const link = page.getByRole('link', { name: 'Watch form on YouTube' });
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(link).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(page.getByLabel('Pinned YouTube video')).toHaveCSS('background-color', 'rgb(35, 37, 39)'); // card, dark theme

  // New-exercise form.
  await page.goto('/exercises/new');
  for (const l of ['Name', 'Tracking type', 'Instructions (one step per line)']) {
    expect((await page.getByLabel(l).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  }
  await page.getByRole('button', { name: 'Create exercise' }).click();
  await expect(page.locator('main').getByRole('alert')).toContainText('⚠');
});

test('the browser tab and home-screen icons are the Sovafit owl, served without signing in', async ({ request }) => {
  const html = await (await request.get('/sign-in')).text();
  const icons = [...html.matchAll(/<link rel="icon" href="([^"]+)"/g)].map((m) => m[1]!);
  const apple = /<link rel="apple-touch-icon" href="([^"]+)"/.exec(html)?.[1];
  // favicon.ico (16 + 32), the app icon as SVG and at 32 px, and the hand-pixelled 16 px PNG (scripts/generate-logo.ts).
  expect(icons.length, 'favicon links').toBeGreaterThanOrEqual(4);
  expect(apple, 'apple-touch-icon link').toBeTruthy();
  for (const href of icons) {
    const res = await request.get(href, { maxRedirects: 0 });
    expect(res.status(), href).toBe(200);
  }
  const svgHref = icons.find((h) => h.includes('.svg'));
  expect(svgHref, 'svg favicon').toBeTruthy();
  const svg = await request.get(svgHref!, { maxRedirects: 0 });
  expect(svg.headers()['content-type']).toContain('image/svg+xml');
  // The iPhone app icon itself: the shiny owl with its O eye (the full S-O-V-A mark; PO, 2026-11-29).
  const svgText = await svg.text();
  expect(svgText).toContain('filter="url(#bevelL)"');
  expect(svgText).toContain('<circle cx="455" cy="600" r="69"');
  const png = await request.get(apple!, { maxRedirects: 0 });
  expect(png.status()).toBe(200);
  expect(png.headers()['content-type']).toContain('image/png');
});

test('the email logo PNG is served without signing in (every Sovafit email loads it)', async ({ playwright, baseURL }) => {
  // A fresh context with no cookies, like a mail client fetching the image.
  const anon = await playwright.request.newContext({ ...(baseURL ? { baseURL } : {}), storageState: { cookies: [], origins: [] } });
  const res = await anon.get(EMAIL_LOGO_PATH, { maxRedirects: 0 });
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('image/png');
  expect((await res.body()).subarray(1, 4).toString()).toBe('PNG');
  await anon.dispose();
});

