import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { demoWorkspace, unique } from './assign-helpers';
import { COACH_EMAIL, expectHome, serviceClient, signInAsCoach, userIdByEmail } from './helpers';
import { THEME_COOKIE } from '../src/lib/theme';

// Home's "Run an assessment" picture card (2026-12-02, option B; mockup home-card-backgrounds): dark in both themes,
// our own copper silk picture (a static file), and every line of words on it at least 4.5 : 1, measured on the
// rendered pixels behind the words (the worst pixel counts), in Light and Dark, at iPhone and desktop width.

const THEMES = ['light', 'dark'] as const;
const SIZES = [
  { name: 'phone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
] as const;

async function openHome(page: Page, theme: (typeof THEMES)[number]) {
  await signInAsCoach(page);
  await page.context().addCookies([{ name: THEME_COOKIE, value: theme, url: page.url() }]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/home');
  await expectHome(page);
  const hero = page.getByTestId('run-hero');
  await expect(hero).toBeVisible();
  // The picture has loaded and been drawn.
  await expect.poll(() => hero.getByTestId('run-hero-picture').evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(800);
  return hero;
}

type Line = { name: string; ratio: number; text: string };

/**
 * The lowest contrast of each line of words on the card against the pixels behind it. The words are made transparent,
 * the area under each line is captured, and every pixel is compared with the line's colour.
 */
async function measure(page: Page): Promise<Line[]> {
  const targets = await page.evaluate(() => {
    const hero = document.querySelector('[data-testid="run-hero"]')!;
    const textRect = (el: Element) => {
      const r = document.createRange();
      r.selectNodeContents(el);
      return r.getBoundingClientRect();
    };
    const input = hero.querySelector('input')!;
    const box = input.getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(input).paddingLeft);
    const inputText = { x: box.left + pad, y: box.top + box.height / 2 - 9, width: Math.min(220, box.width - pad - 48), height: 18 };
    const startLabel = hero.querySelector('[data-testid="run-hero-start"]')!;
    const list = [
      { name: 'Title', rect: textRect(hero.querySelector('h2')!), color: getComputedStyle(hero.querySelector('h2')!).color },
      { name: 'Hint', rect: textRect(hero.querySelector('p[id]')!), color: getComputedStyle(hero.querySelector('p[id]')!).color },
      input.value
        ? { name: 'Typed name', rect: inputText, color: getComputedStyle(input).color }
        : { name: 'Placeholder', rect: inputText, color: getComputedStyle(input, '::placeholder').color },
      { name: 'Start assessment', rect: textRect(startLabel), color: getComputedStyle(startLabel).color },
    ];
    return list.map((t) => ({ name: t.name, color: t.color, rect: { x: t.rect.x, y: t.rect.y, width: t.rect.width, height: t.rect.height } }));
  });
  const hide = await page.addStyleTag({
    content:
      '[data-testid="run-hero"] *, [data-testid="run-hero"] *::placeholder { color: transparent !important; caret-color: transparent !important; text-shadow: none !important; }',
  });
  const out: Line[] = [];
  for (const t of targets) {
    const png = await page.screenshot({ clip: t.rect, animations: 'disabled' });
    const ratio = await page.evaluate(
      async ({ b64, color }) => {
        const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
        const c = new OffscreenCanvas(img.width, img.height);
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0);
        const px = ctx.getImageData(0, 0, img.width, img.height).data;
        const lin = (v: number) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        };
        const lum = (r: number, g: number, b: number) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
        const [r, g, b] = color.match(/[\d.]+/g)!.map(Number);
        const fg = lum(r!, g!, b!);
        let worst = Infinity;
        for (let i = 0; i < px.length; i += 4) {
          const bg = lum(px[i]!, px[i + 1]!, px[i + 2]!);
          const ratio = (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
          if (ratio < worst) worst = ratio;
        }
        return worst;
      },
      { b64: png.toString('base64'), color: t.color },
    );
    out.push({ name: t.name, ratio: Math.round(ratio * 100) / 100, text: t.color });
  }
  await hide.evaluate((el) => (el as HTMLElement).remove());
  return out;
}

for (const theme of THEMES)
  for (const { name, use } of SIZES) {
    test.describe(`${name}, ${theme}`, () => {
      test.use(use);

      test('Run an assessment is the dark picture card, and every line of words on it is at least 4.5 : 1', async ({ page }, testInfo) => {
        const hero = await openHome(page, theme);
        // Dark in both themes; the dark base shows under the picture while it loads.
        const base = theme === 'dark' ? 'rgb(31, 28, 26)' : 'rgb(19, 18, 17)';
        await expect(hero).toHaveCSS('background-color', base);
        // The silk band above the title, on iPhone too (the phone padding rule once reset it to 16 px).
        await expect(hero).toHaveCSS('padding-top', '64px');
        // One picture, decorative, sized (no layout shift), decoded off the main thread.
        const pic = hero.getByTestId('run-hero-picture');
        await expect(pic).toHaveAttribute('alt', '');
        await expect(pic).toHaveAttribute('decoding', 'async');
        await expect(pic).toHaveAttribute('width', '800');
        await expect(pic).toHaveAttribute('height', '520');
        await expect(page.locator('main img[src*="/art/"]')).toHaveCount(1);

        const atRest = await measure(page);
        // Start is enabled once a name is typed (at rest it is dimmed: an unavailable control, measured once enabled).
        await page.getByTestId('run-hero-input').fill('Picture Check');
        await page.getByTestId('run-hero-input').press('Escape');
        await page.getByTestId('run-hero-input').blur();
        await expect(page.getByTestId('run-hero-start')).not.toHaveAttribute('aria-disabled', 'true');
        const typed = (await measure(page)).filter((l) => l.name !== 'Title' && l.name !== 'Hint');
        const lines = [...atRest.filter((l) => l.name !== 'Start assessment'), ...typed];
        testInfo.annotations.push({ type: 'contrast', description: lines.map((l) => `${l.name} ${l.ratio}:1`).join(', ') });
        for (const l of lines) expect(l.ratio, `${l.name} (${theme}, ${name})`).toBeGreaterThanOrEqual(4.5);
      });
    });
  }

test('the picture is a small static WebP, cached like any public file', async ({ request }) => {
  const res = await request.get('/art/silk-copper.webp');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/webp');
  expect((await res.body()).byteLength).toBeLessThanOrEqual(30 * 1024);
});

// Review screenshots (not part of CI): HOME_PICTURE_SHOTS=<folder> saves Home in Light and Dark at 390 and 1280 with 1
// and 5 pinned forms. Pins are the demo coach's own, so this runs alone (home-pinned-forms.spec clears them too).
test.describe('review screenshots', () => {
  const dir = process.env.HOME_PICTURE_SHOTS;
  test.skip(!dir, 'HOME_PICTURE_SHOTS not set');
  test.describe.configure({ mode: 'serial' });

  test('Light and Dark, 390 and 1280, 1 and 5 pins', async ({ browser }) => {
    test.setTimeout(240_000);
    mkdirSync(dir!, { recursive: true });
    const admin = serviceClient();
    const ws = await demoWorkspace(admin);
    const coachId = await userIdByEmail(COACH_EMAIL);
    const tag = unique().slice(-4);
    const names = ['Assessment Questionnaire', 'PAR-Q Health Screen', 'Weekly Check-in', 'Movement Screen', 'Nutrition Habits'];
    const doc = { v: 1, sections: [{ id: 's1', title: 'Basics', questions: [{ id: 'q1', title: 'How do you feel today?', type: 'text', required: false }] }] };
    const made = await admin
      .from('form_templates')
      .insert(names.map((n) => ({ workspace_id: ws, name: `${n} ${tag}`, doc })))
      .select('id');
    if (made.error) throw made.error;
    const ids = made.data.map((r) => r.id);
    try {
      for (const pins of [1, 5]) {
        await admin.from('form_pins').delete().eq('coach_id', coachId);
        const ins = await admin.from('form_pins').insert(ids.slice(0, pins).map((id, i) => ({ coach_id: coachId, workspace_id: ws, template_id: id, position: i })));
        if (ins.error) throw ins.error;
        for (const theme of THEMES)
          for (const { use } of SIZES) {
            const ctx = await browser.newContext({ ...use, deviceScaleFactor: 2 });
            const page = await ctx.newPage();
            await openHome(page, theme);
            await expect(page.getByTestId('pinned-form-row')).toHaveCount(pins);
            await page.screenshot({ path: join(dir!, `${theme}-${use.viewport.width}-${pins}pin.png`), fullPage: true });
            if (theme === 'dark' && use.viewport.width === 390 && pins === 1) {
              // The name suggestions open over the card (they keep the page's colours).
              await page.getByTestId('run-hero-input').fill('a');
              await expect(page.getByRole('listbox', { name: 'Who is it for?' })).toBeVisible();
              await page.screenshot({ path: join(dir!, 'dark-390-suggestions.png') });
            }
            await ctx.close();
          }
      }
    } finally {
      await admin.from('form_pins').delete().eq('coach_id', coachId);
      await admin.from('form_templates').delete().in('id', ids);
    }
  });
});
