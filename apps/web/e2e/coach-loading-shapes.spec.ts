import { mkdirSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { Database } from '@caltracker/shared';
import { createClient } from '@supabase/supabase-js';
import { COACH_PASSWORD, deleteCoach, freshClient, newCoachWithClient, seedLibraryWorkout, seedMeal, seedProgram, signInAs } from './assign-helpers';
import { serviceClient, vouchForSession } from './helpers';

// C7: grey loading shapes on Messages, Community, Assessments, Nutrition (recipes, meal plans, a meal), Workouts,
// Exercises, Clients, Programs and Planner. The shapes are read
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
  { name: 'nutrition', path: '/nutrition/recipes', first: 'nav[aria-label="Nutrition"]', single: true },
  { name: 'workouts', path: '/workouts', first: '[aria-label="Workouts"] li' },
  { name: 'exercises', path: '/exercises', first: '[aria-label="Exercises"] li' },
  { name: 'clients', path: '/clients', first: '[aria-label="Clients"] li' },
  { name: 'programs', path: '/programs', first: '[aria-label="Programs"] li' },
  // One thing to place: the tab row above the planner, and above a meal's panel.
  { name: 'planner', path: '/planner', first: 'nav[aria-label="Library sections"]', single: true },
  { name: 'meal-plans', path: '/nutrition/plans', first: '[aria-label="Meal plans"] li' },
  { name: 'meal', path: '/meals/:meal', first: 'nav[aria-label="Nutrition"]', shape: '[data-loading-shapes] nav[aria-label="Nutrition"]', single: true },
] as const;

const SIZES = [
  { name: 'phone', width: 390, height: 844 },
  { name: 'ipad', width: 820, height: 1180 },
  { name: 'desktop', width: 1280, height: 900 },
] as const;
// Where a row lands does not depend on the theme, so the places are measured once, in the coach site's own Dark.
const THEME = 'dark';

// A coach of our own with rows on every page: a fresh database has no post, no workout and nothing unread, and in the
// shared demo workspace other tests add and remove rows while these measure. Six clients: enough to scroll the inbox,
// and not more than the eight after which the desktop Assessments page shows its search box.
let coach: Awaited<ReturnType<typeof newCoachWithClient>>;
const extraClients: string[] = [];
let mealId = '';
const pathOf = (p: (typeof PAGES)[number]) => p.path.replace(':meal', mealId);
let cookies: Parameters<BrowserContext['addCookies']>[0] = [];

test.beforeAll(async ({ browser }) => {
  test.setTimeout(120_000);
  const admin = serviceClient();
  coach = await newCoachWithClient(admin, 'Shapes');
  const ws = coach.workspaceId;
  // Short names, like most real ones: the shapes stand for one-line rows.
  const named = await admin.from('profiles').update({ last_name: 'Fox' }).eq('id', coach.clientId);
  if (named.error) throw named.error;
  for (const first of ['Ana', 'Ben', 'Dev', 'Eli', 'Fay']) extraClients.push(await freshClient(admin, ws, first, 'Fox'));
  // An unread message from each client: "Unread only" keeps them all in the list.
  for (const id of [coach.clientId, ...extraClients]) {
    const conv = await admin.from('conversations').upsert({ workspace_id: ws, client_id: id }, { onConflict: 'workspace_id,client_id' }).select('id').single();
    if (conv.error) throw conv.error;
    const sent = await admin.from('messages').insert({ conversation_id: conv.data.id, workspace_id: ws, sender_id: id, body: 'Hello coach' });
    if (sent.error) throw sent.error;
  }
  for (const name of ['Shapes workout A', 'Shapes workout B']) await seedLibraryWorkout(admin, ws, name);
  for (const name of ['Shapes program A', 'Shapes program B']) await seedProgram(admin, ws, name, 4, []);
  // Meal plans are saved only through the coach's own session.
  const signedIn = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const login = await signedIn.auth.signInWithPassword({ email: coach.email, password: COACH_PASSWORD });
  if (login.error) throw login.error;
  await vouchForSession(signedIn);
  for (const name of ['Shapes plan A', 'Shapes plan B']) {
    const plan = await signedIn.rpc('save_meal_plan', { p_plan: { workspace_id: ws, name, cycle_weeks: 1, items: [] } });
    if (plan.error) throw plan.error;
  }
  mealId = (await seedMeal(admin, ws)).id;
  const community = await admin.from('communities').select('id').eq('workspace_id', ws).eq('is_default', true).single();
  if (community.error) throw community.error;
  for (const body of ['Shapes post one', 'Shapes post two']) {
    const post = await admin.from('community_posts').insert({ community_id: community.data.id, workspace_id: ws, author_id: coach.coachId, body });
    if (post.error) throw post.error;
  }
  const context = await browser.newContext();
  await signInAs(await context.newPage(), coach.email);
  cookies = await context.cookies();
  await context.close();
});

test.afterAll(async () => {
  const admin = serviceClient();
  if (coach) await deleteCoach(admin, coach);
  for (const id of extraClients) await admin.auth.admin.deleteUser(id);
});

type Box = { x: number; y: number; width: number; height: number };

async function open(browser: Browser, size: (typeof SIZES)[number], theme: string, js: boolean, reducedMotion = false) {
  const context = await browser.newContext({ viewport: { width: size.width, height: size.height }, javaScriptEnabled: js, reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  await context.addCookies(cookies);
  await context.addCookies([{ name: 'ct-theme', value: theme, url: `http://localhost:${process.env.E2E_WEB_PORT ?? '3000'}` }]);
  return { context, page: await context.newPage() };
}

/** Pages whose list is a card with a row of column names on top (wide screens). */
const HAS_CARD = new Set(['assessments', 'workouts']);

/** The card the first real row sits in. */
async function cardOf(page: Page, firstSelector: string): Promise<Box | null> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel)?.closest('[data-columns]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y + window.scrollY, width: r.width, height: r.height };
  }, firstSelector);
}

/** Measures the real page: `hydrated` false blocks the app's scripts so only the server's HTML shows. */
async function openReal(browser: Browser, size: (typeof SIZES)[number], theme: string, p: (typeof PAGES)[number], hydrated: boolean) {
  const { context, page } = await open(browser, size, theme, true);
  if (!hydrated) await page.route(/\/_next\/static\/.*\.js/, (route) => route.abort());
  await page.goto(pathOf(p));
  // Without scripts, a page that draws its list in the browser (Exercises) has no row to measure: nothing to compare.
  const seen = await page
    .locator(p.first)
    .first()
    .waitFor({ state: 'visible', timeout: hydrated ? 30_000 : 8_000 })
    .then(() => true, () => false);
  if (!seen) {
    expect(hydrated, 'the loaded page must show its first row').toBe(false);
    await context.close();
    return { first: null, card: null, second: null };
  }
  if (hydrated) {
    // No wait for a quiet network: wait until the first row stays put for half a second.
    let last = -1;
    let still = 0;
    for (let i = 0; i < 40 && still < 5; i++) {
      const y = (await nthDrawn(page, p.first, 0))?.y ?? -1;
      still = y === last ? still + 1 : 0;
      last = y;
      await page.waitForTimeout(100);
    }
  }
  const first = await nthDrawn(page, p.first, 0);
  const card = HAS_CARD.has(p.name) ? await cardOf(page, p.first) : null;
  const second = 'single' in p ? null : await nthDrawn(page, p.first, 1);
  if (PICS && hydrated) {
    const again = await open(browser, size, theme, true);
    await again.page.goto(pathOf(p));
    await again.page.waitForTimeout(1500);
    await again.page.screenshot({ path: `${PICS}/${size.name}-${p.name}-${theme}-real.png` });
    await again.context.close();
  }
  await context.close();
  return { first, card, second };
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
  test.describe(`${size.name} ${THEME}`, () => {
    for (const p of PAGES) {
      test(`${p.name}: the first real row lands where its shape was`, async ({ browser }) => {
        test.setTimeout(120_000);
        const shapes = await open(browser, size, THEME, false);
        await shapes.page.goto(pathOf(p));
        await expect(shapes.page.locator('[data-loading-shapes]')).toHaveCount(1);
        // A meal's pages keep their shell, whose title is a line of text (the meal's own name is the page's heading).
        await expect(p.name === 'meal' ? shapes.page.locator('[data-loading-shapes]').getByText('Nutrition', { exact: true }).filter({ visible: true }).first() : shapes.page.locator('h1, [role="heading"]').first()).toBeVisible();
        const shape1 = await nthDrawn(shapes.page, 'shape' in p ? p.shape : '[data-shape-row="first"]');
        if (size.name === 'phone') {
          // Nothing is drawn past the page's side margin (shapes cut by their row count as cut).
          const over = await shapes.page.evaluate(() => {
            const margin = 16;
            const limit = window.innerWidth - margin;
            const bad: string[] = [];
            for (const el of document.querySelectorAll('[data-loading-shapes] [data-shape]')) {
              let right = el.getBoundingClientRect().right;
              for (let a = el.parentElement; a; a = a.parentElement) {
                const o = getComputedStyle(a).overflowX;
                if (o === 'hidden' || o === 'clip') right = Math.min(right, a.getBoundingClientRect().right);
              }
              if (right > limit + 0.5 && el.closest('[data-shape-card]') === null) bad.push(`${Math.round(right)}`);
            }
            return { bad, scroll: document.documentElement.scrollWidth - document.documentElement.clientWidth };
          });
          expect(over.bad, 'shapes past the right margin').toEqual([]);
          expect(over.scroll, 'sideways scroll').toBeLessThanOrEqual(0);
        }
        const shapeCard = await nthDrawn(shapes.page, '[data-shape-card]');
        // The meal's card and picture are no wider than the loaded page's (760 and 420 px), so neither shrinks.
        if (p.name === 'meal') {
          expect((await nthDrawn(shapes.page, '[data-shape-card]'))?.width, 'meal card width').toBeLessThanOrEqual(760);
          expect((await nthDrawn(shapes.page, '[data-shape-card] [data-shape]', 2))?.width, 'meal picture width').toBeLessThanOrEqual(420);
        }
        const shape2 = await nthDrawn(shapes.page, '[data-shape-row="second"]');
        if (PICS) await shapes.page.screenshot({ path: `${PICS}/${size.name}-${p.name}-${THEME}.png` });
        await shapes.context.close();

        // The real page twice: as the server drew it (the app's scripts blocked, so nothing hydrates: first paint) and
        // after it has loaded (hydrated, and the row has stopped moving). The shape must match both.
        const painted = await openReal(browser, size, THEME, p, false);
        const real = await openReal(browser, size, THEME, p, true);
        const real1 = real.first;
        const realCard = real.card;
        const real2 = real.second;
        if (painted.first) expect(Math.abs(painted.first.y - (real1?.y ?? 0)), 'first paint vs loaded: the first row jumped').toBeLessThanOrEqual(1);
        if (!shape1 || !real1) throw new Error('no first row drawn');
        const dy = real1.y - shape1.y;
        const dx = real1.x - shape1.x;
        const dy2 = shape2 && real2 ? real2.y - shape2.y : null;
        const line = `${size.name} ${p.name}: top ${dy.toFixed(1)} left ${dx.toFixed(1)} row2 ${dy2 === null ? 'n/a' : dy2.toFixed(1)} (row h shape ${shape1.height.toFixed(1)} real ${real1.height.toFixed(1)}; w shape ${shape1.width.toFixed(0)} real ${real1.width.toFixed(0)})`;
        console.log(`OFFSET ${line}`);
        test.info().annotations.push({ type: 'first-row offset (real minus shape)', description: line });
        if (realCard && shapeCard) {
          console.log(`CARD ${size.name} ${p.name}: top ${(realCard.y - shapeCard.y).toFixed(1)} left ${(realCard.x - shapeCard.x).toFixed(1)} right ${(realCard.x + realCard.width - shapeCard.x - shapeCard.width).toFixed(1)} bottomless`);
        }
        if (process.env.SHAPES_MEASURE) return;
        // The white card starts where the real card starts (its column names strip included).
        if (realCard && shapeCard) {
          expect(Math.abs(realCard.y - shapeCard.y), 'card top').toBeLessThanOrEqual(1);
          expect(Math.abs(realCard.x - shapeCard.x), 'card left').toBeLessThanOrEqual(1);
        }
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

for (const p of PAGES) {
  test(`${p.name}: one "Loading" for a screen reader, shapes hidden and still`, async ({ browser }) => {
    const { context, page } = await open(browser, SIZES[0], 'light', false, true);
    await page.goto(pathOf(p));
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

// The inbox is one layout for every Messages route: opening a conversation must not rebuild it.
test('opening a conversation keeps the inbox: Unread only, list scroll, focus, no shapes', async ({ browser }) => {
  const { context, page } = await open(browser, { ...SIZES[2], height: 240 } as unknown as (typeof SIZES)[number], 'light', true);
  await page.goto('/messages');
  const toggle = page.getByRole('button', { name: /^Unread/ });
  await expect(toggle).toBeVisible({ timeout: 30_000 });
  const href = await page.locator('[aria-label="Conversations"] li a').first().getAttribute('href');
  expect(href).toBeTruthy();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await toggle.focus();
  // Mark the elements: a rebuilt inbox has new ones without the mark.
  const scroller = await page.evaluate(() => {
    const el = [...document.querySelectorAll('#inbox-heading ~ *, [aria-label="Conversations"], main *')].find((e) => e.scrollHeight > e.clientHeight && ['auto', 'scroll'].includes(getComputedStyle(e).overflowY));
    if (el) el.scrollTop = 40;
    if (el) (el as unknown as { __kept?: number }).__kept = 1;
    (document.querySelector('#inbox-heading') as unknown as { __kept?: number }).__kept = 1;
    return { scrollable: !!el, top: el ? el.scrollTop : 0 };
  });
  // A short window, so the list has to scroll: a check that skipped when it did not would prove nothing.
  expect(scroller.scrollable, 'the inbox list must scroll in this window').toBe(true);
  expect(scroller.top, 'the list must have scrolled').toBeGreaterThan(0);
  await page.evaluate((to) => (window as unknown as { next: { router: { push: (u: string) => void } } }).next.router.push(to), href as string);
  await page.waitForURL((u) => u.pathname === href);
  const after = await page.evaluate(() => ({
    sameInbox: (document.querySelector('#inbox-heading') as unknown as { __kept?: number } | null)?.__kept === 1,
    focused: document.activeElement?.textContent?.startsWith('Unread') ?? false,
    shapes: document.querySelectorAll('[data-loading-shapes]').length,
    top: [...document.querySelectorAll('main *')].find((e) => (e as unknown as { __kept?: number }).__kept === 1 && e.id !== 'inbox-heading')?.scrollTop ?? 0,
  }));
  expect(after.sameInbox, 'the inbox was rebuilt').toBe(true);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(after.focused, 'focus was lost').toBe(true);
  expect(after.shapes).toBe(0);
  expect(after.top).toBe(scroller.top);
  await context.close();
});
