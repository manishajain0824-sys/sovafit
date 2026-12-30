import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace, freshClient, unique } from './assign-helpers';
import { COACH_EMAIL, serviceClient, signInAsCoach, userIdByEmail } from './helpers';

// The React and "···" buttons beside a bubble (mouse), and the "···" by its time (touch), never take room from the
// bubble: it is as wide, and breaks its lines, as it would with no buttons at all.

const admin = serviceClient();
const created: string[] = [];
let clientId: string;

const LINES = ['Squats felt strong today. Hit all three sets!', 'Great work Lena. We go up 2.5 kg on Wednesday.', 'Sounds good. See you at 8.'];

test.beforeAll(async () => {
  const workspaceId = await demoWorkspace(admin);
  clientId = await freshClient(admin, workspaceId, 'Bubble', `Width${unique().slice(-6)}`);
  created.push(clientId);
  const coachId = await userIdByEmail(COACH_EMAIL);
  const conv = await admin.from('conversations').upsert({ workspace_id: workspaceId, client_id: clientId }, { onConflict: 'workspace_id,client_id' }).select('id').single();
  if (conv.error) throw conv.error;
  for (const [i, body] of LINES.entries()) {
    const sent = await admin.from('messages').insert({ conversation_id: conv.data.id, workspace_id: workspaceId, sender_id: i === 1 ? coachId : clientId, body, created_at: new Date(Date.now() - (3 - i) * 60_000).toISOString() });
    if (sent.error) throw sent.error;
  }
});

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id);
});

/** Each bubble's size as shown, and as it would be with no buttons (a direct child of its message). */
const sizes = (log: Locator) =>
  log.evaluate((el) => {
    const measure = () =>
      [...el.querySelectorAll('[data-bubble]')].map((b) => {
        const r = b.getBoundingClientRect();
        return [Math.round(r.width), Math.round(r.height)];
      });
    const shown = measure();
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = '[data-bubble-row] { display: contents !important } [data-bubble-tools], [data-bubble-meta-tools] { display: none !important }';
    const bare = measure();
    style.remove();
    return { shown, bare, sideways: el.scrollWidth - el.clientWidth };
  });

/** The menu takes focus a frame after it opens; Escape is heard only from inside it. */
async function closeWithEscape(page: Page, popup: Locator) {
  await expect(popup).toBeVisible();
  await expect.poll(() => popup.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
}

async function open(page: Page, scheme: 'light' | 'dark') {
  await signInAsCoach(page);
  // The coach site's Appearance is a cookie, not the device's setting.
  await page.context().addCookies([{ name: 'ct-theme', value: scheme, url: page.url() }]);
  await page.goto(`/messages/${clientId}`);
  await expect(page.locator('html')).toHaveAttribute('data-theme', scheme);
  const log = page.getByRole('log');
  await expect(log.getByText(LINES[2]!)).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return log;
}

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}, mouse: the buttons beside a bubble do not narrow it, and are reachable by mouse and keyboard`, async ({ page }) => {
    test.slow();
    const log = await open(page, scheme);
    for (const width of [820, 768, 390, 1280]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(async () => (await sizes(log)).sideways, { message: `sideways scroll at ${width}` }).toBeLessThanOrEqual(0);
      const got = await sizes(log);
      expect(got.shown, `bubble sizes at ${width}`).toEqual(got.bare);
      expect(got.shown).toHaveLength(3);
      for (const text of LINES.slice(0, 2)) {
        const message = log.locator('[data-message]').filter({ hasText: text });
        await message.getByText(text).hover();
        const tools = message.locator('[data-bubble-tools]');
        await expect(tools).toHaveCSS('opacity', '1');
        const bounds = (await log.boundingBox())!;
        for (const name of ['React', 'More actions']) {
          const button = tools.getByRole('button', { name });
          const box = (await button.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(bounds.x);
          expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width);
          // A real click reaches it from the bubble (nothing covers it, and hover holds on the way).
          await button.hover();
          await button.click();
          await closeWithEscape(page, page.getByRole(name === 'React' ? 'group' : 'menu', { name: name === 'React' ? 'React to this message' : 'Message actions' }));
          await message.getByText(text).hover();
        }
      }
      await page.mouse.move(0, 0);
      const more = log.locator('[data-message]').filter({ hasText: LINES[0]! }).getByRole('button', { name: 'More actions' });
      await more.focus();
      await page.keyboard.press('Enter');
      await closeWithEscape(page, page.getByRole('menu', { name: 'Message actions' }));
      await more.focus();
      await expect(more.locator('..')).toHaveCSS('opacity', '1');
      await page.screenshot({ path: test.info().outputPath(`chat-mouse-${width}-${scheme}.png`) });
    }
  });
}

test.describe('touch', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const scheme of ['light', 'dark'] as const) {
    test(`${scheme}: the "···" by the time does not narrow the bubble`, async ({ page }) => {
      test.slow();
      const log = await open(page, scheme);
      for (const width of [390, 768, 820]) {
        await page.setViewportSize({ width, height: 1000 });
        const got = await sizes(log);
        expect(got.sideways).toBeLessThanOrEqual(0);
        expect(got.shown, `bubble sizes at ${width}`).toEqual(got.bare);
        await expect(log.getByRole('button', { name: 'More actions' }).filter({ visible: true }).first()).toBeVisible();
        await page.screenshot({ path: test.info().outputPath(`chat-touch-${width}-${scheme}.png`) });
      }
    });
  }
});
