// Re-makes the coach-website product shots of the marketing site (apps/web/public/site/home/cw-*.webp), Light + Dark,
// from the real coach website running locally on made-up demo data. See README.md. Usage (from scripts/):
//   pnpm exec tsx marketing-shots/capture.ts [outDir]     (default: apps/web/public/site/home)
// Needs: local Supabase, the web app on E2E_WEB_PORT (default 3360), `pnpm --filter web env:local`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pw, { type BrowserContext, type Page } from '../../apps/web/node_modules/@playwright/test';
import sharp from 'sharp';
import { fillSignIn, serviceClient } from '../../apps/web/e2e/helpers';
import { addFlags, runInitial } from './flow';
import { INITIAL_DAY, LUCA, NORA, PASSWORD, assertLocalOnly, seedMarketingData } from './seed';
const { chromium } = pw;

const here = import.meta.dirname;
for (const line of readFileSync(join(here, '../../apps/web/.env.local'), 'utf8').split('\n')) {
  const m = /^(TRUSTED_DEVICE_SECRET)=(.+)$/.exec(line.trim());
  if (m) process.env[m[1]!] ??= m[2]!;
}
const BASE = `http://localhost:${process.env.E2E_WEB_PORT ?? '3360'}`;
const outDir = process.argv[2] ?? join(here, '../../apps/web/public/site/home');
const QUALITY = 82;
assertLocalOnly(BASE);
mkdirSync(outDir, { recursive: true });

type Clip = { x: number; y: number; width: number; height: number };
/** Saves a css-pixel clip of the page as WebP, resized to exactly w x h (the size the site's page code expects). */
/**
 * No page shows these since the home page became "Follow one client" (#864), and their files are deleted. Their crops
 * stay below so they are not lost: take a name out of this list to make that picture again.
 */
const NOT_SHOWN = new Set([
  'cw-correctives',
  'cw-correctives-phone',
  'cw-cycle',
  'cw-cycle-phone',
  'cw-findings-phone',
  'cw-flags',
  'cw-score',
  'cw-score-phone',
  'cw-strength',
  'cw-weight',
]);

/** `cut`: a piece of the finished w x h picture to keep instead of all of it (in its pixels). */
async function save(
  page: Page,
  file: string,
  clip: Clip,
  w: number,
  h: number,
  theme: 'light' | 'dark',
  cut?: { left: number; top: number; width: number; height: number },
) {
  const name = `${file}${theme === 'dark' ? '-dark' : ''}.webp`;
  if (NOT_SHOWN.has(file)) {
    console.log('not shown any more, not written', name);
    return;
  }
  const png = await page.screenshot({ clip, fullPage: true });
  const sized = sharp(png).resize(w, h, { fit: 'fill' });
  await (cut ? sized.extract(cut) : sized).webp({ quality: QUALITY, effort: 6 }).toFile(join(outDir, name));
  console.log('wrote', name);
}

/** Top-left of the card holding a heading: the heading's own box, less the card padding. */
async function anchor(page: Page, text: string | RegExp, dx: number, dy: number) {
  const heading = page.getByRole('heading', { name: text, exact: typeof text === 'string' });
  const target = (await heading.count()) > 0 ? heading.last() : page.getByText(text, { exact: typeof text === 'string' }).first();
  const box = await target.boundingBox();
  if (!box) throw new Error(`no ${String(text)}`);
  return { x: Math.round(box.x - dx), y: Math.round(box.y - dy) };
}

async function setTheme(ctx: BrowserContext, theme: 'light' | 'dark') {
  await ctx.addCookies([{ name: 'ct-theme', value: theme, url: BASE }]);
}
async function open(page: Page, path: string, ready: string | RegExp) {
  await page.goto(path);
  await page.addStyleTag({ content: 'nextjs-portal { display: none !important; }' });
  await page.getByText(ready, { exact: typeof ready === 'string' }).first().waitFor();
  await page.waitForTimeout(1500);
}
async function login(browser: pw.Browser, email: string, viewport: { width: number; height: number }, dsf: number) {
  const ctx = await browser.newContext({ baseURL: BASE, viewport, deviceScaleFactor: dsf, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await fillSignIn(page, email, PASSWORD);
  return { ctx, page };
}

const ids = await seedMarketingData();
mkdirSync(join(here, '.out'), { recursive: true });
writeFileSync(join(here, '.out', 'ids.json'), JSON.stringify(ids, null, 2));
await serviceClient().from('assessments').delete().eq('client_id', ids.nora.danaId);

const browser = await chromium.launch();
const DESKTOP = { width: 1280, height: 900 };
const dana = ids.nora.danaId;

// Nora's browser: runs Dana's Initial for real (tests, two flags, confirm every muscle, exercises, finish).
const nora = await login(browser, NORA.email, DESKTOP, 2);
await setTheme(nora.ctx, 'light');
await runInitial(nora.page, dana);
await nora.page.getByRole('button', { name: /Confirm all/ }).click();
await nora.page.getByText('Draft saved').waitFor();
await nora.page.waitForTimeout(1500);
// A finished assessment cannot change, so back-date it while it is still a draft: the page copy says "done on 30 November".
{
  const r = await serviceClient().from('assessments').update({ assessed_on: INITIAL_DAY }).eq('client_id', dana).eq('status', 'draft');
  if (r.error) throw r.error;
}
const assessmentUrl = nora.page.url().replace(/\/findings$/, '');
await nora.page.getByTestId('pick-exercises').click();
await nora.page.getByTestId('assessment-exercises').waitFor();
// Finished with its workout kept ("Finish without a workout" would keep no exercises); the builder it opens is not saved.
await nora.page.getByTestId('suggested-main').click();
await nora.page.getByRole('dialog', { name: 'Suggested workout' }).waitFor();
await nora.page.goto(assessmentUrl);
await nora.page.getByTestId('assessment-summary').waitFor();
const summaryUrl = nora.page.url();
const exercisesUrl = `${summaryUrl}/exercises`;

// Phone: the findings review at iPhone width.
const phone = await login(browser, NORA.email, { width: 460, height: 900 }, 2);

const luca = await login(browser, LUCA.email, DESKTOP, 2);

// Correctives first, before any flag exists (a flag adds "not checked against" notes to the exercise cards).
for (const theme of ['light', 'dark'] as const) {
  await setTheme(nora.ctx, theme);
  const p = nora.page;
  let a: { x: number; y: number };
  await open(p, exercisesUrl, 'Glute medius');
  // The two group cards of the Suggested workout screen (check the crops by eye: the screen changed on 23 Dec 2026).
  a = await anchor(p, 'Release and stretch', 15, 16);
  await save(p, 'cw-correctives', { ...a, width: 730, height: 386 }, 1400, 741, theme);
  const gm = await anchor(p, 'Strengthen', 15, 16);
  await save(p, 'cw-correctives-phone', { ...gm, width: 345, height: 376 }, 720, 784, theme);

}
await addFlags(nora.page, dana);
// Page copy: Initial done 30 November (Retest 1 is due 28 days later, 28 December), flags "since 30 November".
{
  const r = await serviceClient().from('client_flags').update({ since: INITIAL_DAY }).eq('client_id', dana);
  if (r.error) throw r.error;
}

for (const theme of ['light', 'dark'] as const) {
  await setTheme(nora.ctx, theme);
  await setTheme(phone.ctx, theme);
  await setTheme(luca.ctx, theme);
  const p = nora.page;

  // Report: bodymap + score
  await open(p, summaryUrl, 'Muscles · coach-confirmed');
  let a = await anchor(p, 'Muscles · coach-confirmed', 18, 27);
  await save(p, 'cw-bodymap', { ...a, width: 543, height: 516 }, 1086, 1033, theme);
  await save(p, 'cw-bodymap-phone', { ...a, width: 543, height: 344 }, 1086, 688, theme);
  a = await anchor(p, 'Movement score', 19, 27);
  await save(p, 'cw-score', { ...a, width: 543, height: 416 }, 1086, 833, theme);
  await save(p, 'cw-score-phone', { ...a, width: 543, height: 201 }, 1086, 403, theme);

  // Limitations & injuries: cycle + flags
  await open(p, `/clients/${dana}/limitations`, /Dana sees these flags/);
  a = await anchor(p, 'Assessments', 19, 28);
  await save(p, 'cw-cycle', { ...a, width: 664, height: 224 }, 1351, 456, theme);
  await save(p, 'cw-cycle-phone', { x: a.x + 10, y: a.y + 46, width: 420, height: 163 }, 838, 325, theme);
  a = await anchor(p, 'Limitations & injuries', 18, 28);
  await save(p, 'cw-flags', { ...a, width: 428, height: 674 }, 873, 1374, theme);

  // Metrics: weight + strength
  await open(p, `/clients/${dana}/metrics`, 'Strength');
  a = await anchor(p, 'Weight', 16, 25);
  await save(p, 'cw-weight', { ...a, width: 360, height: 129 }, 735, 259, theme);
  // Strength at a narrower window, so its table (and text) is drawn the size the site shows it.
  await p.setViewportSize({ width: 900, height: 900 });
  await p.waitForTimeout(1200);
  a = await anchor(p, /^Strength$/, 0, 20);
  await save(p, 'cw-strength', { x: 136, y: a.y, width: 724, height: 261 }, 1464, 528, theme);
  await p.setViewportSize(DESKTOP);

  // Intake form
  await open(p, '/assessments/forms', 'Goals & Motivation');
  const { x: cx, y: cy } = await anchor(p, 'Initial client interview', 17, 17);
  await save(p, 'cw-intake', { x: cx, y: cy, width: 578, height: 396 }, 1234, 845, theme);
  // #864 recut this one by hand from the 873 x 621 picture: less 13 px left, 10 px top and the bottom 145 px. The page
  // gives it 860 x 466, so the same cut is made here, or a re-run would put the old size back.
  await save(p, 'cw-intake-phone', { x: cx + 10, y: cy + 124, width: 470, height: 334 }, 873, 621, theme, { left: 13, top: 10, width: 860, height: 466 });

  // Phone findings review
  const f = phone.page;
  await open(f, `${assessmentUrl}/findings`, 'Findings');
  const sec = await f.getByText(/Suspected · Possibly overactive/i).first().boundingBox();
  if (!sec) throw new Error('cw-findings-phone: findings section not found, refusing to keep the old picture');
  await save(f, 'cw-findings-phone', { x: 0, y: Math.round(sec.y - 24), width: 458, height: 462 }, 917, 924, theme);

  // Luca: builder + Clients list
  const l = luca.page;
  await open(l, `/clients/${ids.luca.clients.maya}/workouts/${ids.luca.builderWorkoutId}`, /touch your library/);
  await save(l, 'cw-builder', { x: 130, y: 100, width: 1120, height: 705 }, 1160, 730, theme);
  await save(l, 'cw-builder-phone', { x: 137, y: 372, width: 345, height: 300 }, 460, 400, theme);
  await open(l, '/clients', 'Maya Reyes');
  await save(l, 'cw-clients', { x: 120, y: 100, width: 1120, height: 473 }, 1160, 490, theme);
  await save(l, 'cw-clients-phone', { x: 136, y: 325, width: 664, height: 240 }, 660, 238, theme);
}
await browser.close();
