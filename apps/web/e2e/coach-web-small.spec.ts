import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { sampleCoachingPlan, type Database } from '@caltracker/shared';
import { expect, test, type Page } from '@playwright/test';
import { COACH_PASSWORD, deleteCoach, demoWorkspace, freshClient, newCoachWithClient, signInAs, unique } from './assign-helpers';
import { seedLog, serviceClient, signInAsCoach, vouchForSession, WEB_URL } from './helpers';

// Coach web small fixes (24 Dec): our own box instead of the browser pop-up (Plans, workout comments), tap an answer
// for arrows in the form builder, and Return = new line on a touch device in coach messages. Pictures go to
// SMALL_SHOTS_DIR when it is set (Light and Dark, 390 and 1280).

const admin = serviceClient();
const SHOTS = process.env.SMALL_SHOTS_DIR;
const users: string[] = [];
const templates: string[] = [];
const logs: string[] = [];
const coaches: Awaited<ReturnType<typeof newCoachWithClient>>[] = [];

/** A coach of their own per test, so tests running at the same time never save or delete each other's presentation. */
async function ownCoach() {
  const c = await newCoachWithClient(admin, 'Small');
  coaches.push(c);
  return c;
}

/** Saves the sample presentation for this coach, the way "Start from sample" does (that button has its own test below). */
async function saveSample(c: { email: string; workspaceId: string }) {
  const coach = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const signedIn = await coach.auth.signInWithPassword({ email: c.email, password: COACH_PASSWORD });
  if (signedIn.error) throw signedIn.error;
  await vouchForSession(coach);
  const saved = await coach.rpc('save_coaching_presentation', { p_workspace: c.workspaceId, p_expected_revision: 0, p_doc: sampleCoachingPlan('Small Gym', randomUUID) as never });
  if (saved.error) throw saved.error;
}

test.afterAll(async () => {
  if (logs.length) await admin.from('workout_logs').delete().in('id', logs);
  if (templates.length) await admin.from('form_templates').delete().in('id', templates);
  for (const id of users) await admin.auth.admin.deleteUser(id);
  for (const c of coaches) await deleteCoach(admin, c);
});

async function shot(page: Page, name: string, scheme: string, width: number) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `${name}-${scheme}-${width}.png`) });
}

const VIEWS = [
  { width: 390, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { width: 1280, use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
] as const;

test('Plans: "Start from sample" saves the sample', async ({ page }) => {
  const coach = await ownCoach();
  await signInAs(page, coach.email);
  await page.goto('/plans');
  await page.getByRole('button', { name: 'Start from sample' }).click();
  await expect(page.getByRole('region', { name: 'Saved presentation' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Start from sample' })).toBeHidden();
});

for (const scheme of ['light', 'dark'] as const) {
  for (const v of VIEWS) {
    test.describe(`${scheme} ${v.width}`, () => {
      test.use({ ...v.use, colorScheme: scheme });

      test('item 3: our own box (Plans discard, leave, remove package; delete comment)', async ({ page }) => {
        test.slow();
        const confirms: string[] = [];
        page.on('dialog', (d) => {
          // Closing the tab keeps the browser's own message (beforeunload): leaving here accepts it.
          if (d.type() === 'beforeunload') return void d.accept();
          confirms.push(d.message());
          void d.dismiss();
        });
        const coach = await ownCoach();
        await saveSample(coach);
        await signInAs(page, coach.email);
        await page.context().addCookies([{ name: 'ct-theme', value: scheme, url: WEB_URL }]);
        await page.goto('/plans/edit');
        const name = page.locator('input[type="text"]').first();
        await expect(name).toBeVisible({ timeout: 30_000 });
        const before = await name.inputValue();
        await name.fill(`${before} x`);
        // Discard
        await page.getByRole('button', { name: 'Discard', exact: true }).click();
        const box = page.getByRole('alertdialog', { name: 'Discard changes?' });
        await expect(box).toContainText('You have unsaved changes. They will be lost.');
        await shot(page, 'i3-discard', scheme, v.width);
        await box.getByRole('button', { name: 'Keep editing' }).click();
        await expect(name).toHaveValue(`${before} x`);
        // Leave by a link
        await page.locator('a[href="/clients"]:visible').first().click({ noWaitAfter: true });
        await expect(page.getByRole('alertdialog', { name: 'Discard changes?' })).toBeVisible();
        await shot(page, 'i3-leave', scheme, v.width);
        await page.getByRole('alertdialog').getByRole('button', { name: 'Keep editing' }).click();
        // Remove package
        await page.getByRole('button', { name: 'Remove package' }).click();
        const rm = page.getByRole('alertdialog');
        await expect(rm).toContainText('The package and its prices will be removed.');
        await expect(rm).toContainText(/^Remove .+\?/);
        await shot(page, 'i3-remove', scheme, v.width);
        await rm.getByRole('button', { name: 'Keep it' }).click();
        await expect(rm).toBeHidden();
        expect(confirms).toEqual([]);

        // Delete comment
        const ws = coach.workspaceId;
        const client = await freshClient(admin, ws, 'Dana', `Lee${unique()}`);
        users.push(client);
        const logId = await seedLog(admin, { workspaceId: ws, clientId: client, name: `Talk ${unique()}`, startedAt: new Date(Date.now() - 6_000_000).toISOString(), finishedAt: new Date(Date.now() - 3_600_000).toISOString() });
        logs.push(logId);
        await page.goto(`/clients/${client}/logs/${logId}`);
        await page.getByRole('textbox', { name: 'Comment' }).fill('Great depth today');
        await page.getByRole('button', { name: 'Post comment' }).click();
        await expect(page.getByRole('region', { name: 'Comments' }).getByRole('listitem').filter({ hasText: 'Great depth today' })).toBeVisible({ timeout: 30_000 });
        await page.getByRole('button', { name: 'Delete comment' }).click();
        const del = page.getByRole('alertdialog', { name: 'Delete this comment?' });
        await expect(del).toContainText('Dana won’t see it any more.');
        await shot(page, 'i3-comment', scheme, v.width);
        await del.getByRole('button', { name: 'Delete', exact: true }).click();
        await expect(page.getByRole('region', { name: 'Comments' }).getByRole('listitem')).toHaveCount(0, { timeout: 30_000 });
        expect(confirms).toEqual([]);
      });

      test('item 6: tap an answer for arrows', async ({ page }) => {
        test.slow();
        await signInAsCoach(page);
        await page.context().addCookies([{ name: 'ct-theme', value: scheme, url: WEB_URL }]);
        await page.goto('/assessments/forms');
        await page.getByRole('button', { name: 'New form' }).click();
        await expect(page).toHaveURL(/\/forms\/[0-9a-f-]{36}$/);
        templates.push(page.url().split('/').pop()!);
        await page.getByRole('button', { name: '+ Question' }).first().click();
        const dialog = page.getByRole('dialog', { name: 'New question' });
        await dialog.getByRole('textbox', { name: 'Question' }).fill('How often do you stretch?');
        await dialog.getByRole('radio', { name: 'Single choice' }).click();
        const answers = dialog.locator('[class*="answers"]');
        // A new single-choice question starts with two placeholder answers: clear them for the drawn four.
        while ((await dialog.getByRole('button', { name: /^Remove Answer/ }).count()) > 0) await dialog.getByRole('button', { name: /^Remove Answer/ }).first().click();
        for (const a of ['Never', 'Sometimes', 'Often', 'Every day']) {
          await dialog.getByRole('button', { name: '+ Answer' }).click();
          await page.keyboard.type(a);
          await page.keyboard.press('Enter');
        }
        await answers.scrollIntoViewIfNeeded();
        await shot(page, 'i6-today', scheme, v.width);
        await dialog.getByRole('button', { name: 'Rename Often' }).click();
        await expect(dialog.getByRole('button', { name: 'Move Often left' })).toBeVisible();
        await shot(page, 'i6-new', scheme, v.width);
        await page.keyboard.type('ly');
        await dialog.getByRole('button', { name: 'Move Oftenly left' }).click();
        await expect(dialog.getByRole('textbox', { name: 'Answer' })).toBeFocused();
        await expect(dialog.getByRole('textbox', { name: 'Answer' })).toHaveValue('Oftenly');
        await dialog.getByRole('textbox', { name: 'Question' }).click();
        await expect(dialog.getByRole('group', { name: /^Move/ })).toHaveCount(0);
        const order = await dialog.locator('[class*="answerLabel"]').allTextContents();
        expect(order).toEqual(['Never', 'Oftenly', 'Sometimes', 'Every day']);
      });
    });
  }
}

/** A new question with the drawn four answers, none of them open. */
async function fourAnswers(page: Page, scheme: string) {
  await signInAsCoach(page);
  await page.context().addCookies([{ name: 'ct-theme', value: scheme, url: WEB_URL }]);
  await page.goto('/assessments/forms');
  await page.getByRole('button', { name: 'New form' }).click();
  await expect(page).toHaveURL(/\/forms\/[0-9a-f-]{36}$/);
  templates.push(page.url().split('/').pop()!);
  await page.getByRole('button', { name: '+ Question' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'New question' });
  await dialog.getByRole('textbox', { name: 'Question' }).fill('How often do you stretch?');
  await dialog.getByRole('radio', { name: 'Single choice' }).click();
  while ((await dialog.getByRole('button', { name: /^Remove Answer/ }).count()) > 0) await dialog.getByRole('button', { name: /^Remove Answer/ }).first().click();
  for (const a of ['Never', 'Sometimes', 'Often', 'Every day']) {
    await dialog.getByRole('button', { name: '+ Answer' }).click();
    await page.keyboard.type(a);
    await page.keyboard.press('Enter');
  }
  return dialog;
}

test.describe('item 6: one click is enough while another answer is open', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test('another answer, an X and "+ Answer" all take the first click', async ({ page }) => {
    test.slow();
    const dialog = await fourAnswers(page, 'light');
    const field = dialog.getByRole('textbox', { name: 'Answer', exact: true });
    /** A real press: the button stays down for a moment, so a target that slides away loses the click. */
    const press = async (name: string) => {
      const box = (await dialog.getByRole('button', { name, exact: true }).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(150);
      await page.mouse.up();
    };
    await press('Rename Never');
    await expect(field).toHaveValue('Never');
    await press('Rename Often');
    await expect(field).toHaveValue('Often');
    await expect(dialog.getByRole('group', { name: 'Move Often' })).toBeVisible();
    await expect(dialog.getByRole('group', { name: /^Move/ })).toHaveCount(1);
    await press('Remove Every day');
    await expect(dialog.getByRole('button', { name: 'Remove Every day' })).toHaveCount(0);
    await expect(dialog.getByRole('group', { name: /^Move/ })).toHaveCount(0);
    await press('+ Answer');
    await page.keyboard.type('Daily');
    await press('+ Answer');
    await page.keyboard.type('Weekly');
    await page.keyboard.press('Enter');
    expect(await dialog.locator('[class*="answerLabel"]').allTextContents()).toEqual(['Never', 'Sometimes', 'Often', 'Daily', 'Weekly']);
  });
});

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`item 6, the line under the word, ${scheme}`, () => {
    test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: scheme, deviceScaleFactor: 3 });
    test('the word keeps its place and width when tapped, and a long answer stays inside', async ({ page }) => {
      test.slow();
      const dialog = await fourAnswers(page, scheme);
      const answers = dialog.locator('[class*="answers"]');
      const field = dialog.getByRole('textbox', { name: 'Answer', exact: true });
      const size = (el: HTMLElement) => parseFloat(getComputedStyle(el).fontSize);
      const word = dialog.getByRole('button', { name: 'Rename Often' });
      const text = (await word.boundingBox())!;
      const wordSize = await word.evaluate(size);
      await dialog.getByRole('button', { name: 'Rename Often' }).tap();
      const open = (await field.boundingBox())!;
      expect(Math.abs(open.x - text.x)).toBeLessThan(1);
      // On a phone the open field has 16 px text (iPhone zooms in on anything smaller), so the word itself is a little wider.
      // Plus 2 px for the cursor.
      expect(Math.abs(open.width - 2 - (text.width * (await field.evaluate(size))) / wordSize)).toBeLessThan(1);
      expect(open.height).toBeGreaterThanOrEqual(44);
      expect(await field.evaluate((el) => el.scrollLeft)).toBe(0);
      await answers.scrollIntoViewIfNeeded();
      if (SHOTS) {
        await page.waitForTimeout(400);
        await answers.screenshot({ path: join(SHOTS, `i6-zoom-${scheme}-390.png`) });
      }
      await field.fill('Only when something hurts or my coach reminds me');
      const pill = (await dialog.locator('[class*="answer"][data-picked]').boundingBox())!;
      const row = (await answers.boundingBox())!;
      expect(pill.x + pill.width).toBeLessThanOrEqual(row.x + row.width + 1);
      await shot(page, 'i6-long', scheme, 390);
      await page.setViewportSize({ width: 820, height: 1180 });
      // With the cursor at the end, the first letter is not cut off.
      for (const name of ['Sometimes', 'Every day', 'Never']) {
        await dialog.getByRole('button', { name: `Rename ${name}` }).tap();
        await expect(field).toHaveValue(name);
        await field.press('End');
        expect(await field.evaluate((el) => el.scrollLeft), name).toBe(0);
      }
      await expect(dialog.getByRole('button', { name: 'Move Never left' })).toBeDisabled();
      await answers.scrollIntoViewIfNeeded();
      await shot(page, 'i6-first', scheme, 820);
    });
  });
}

test.describe('item 9: Return in coach messages', () => {
  async function thread(page: Page) {
    const ws = await demoWorkspace(admin);
    const client = await freshClient(admin, ws, 'Dana', `Msg${unique()}`);
    users.push(client);
    await signInAsCoach(page);
    await page.goto(`/messages/${client}`);
    const box = page.getByRole('textbox', { name: 'Message' });
    await expect(box).toBeVisible({ timeout: 30_000 });
    return { client, box };
  }
  const sent = async (client: string) => {
    const conv = await admin.from('conversations').select('id').eq('client_id', client);
    const ids = (conv.data ?? []).map((c) => c.id);
    if (!ids.length) return 0;
    return (await admin.from('messages').select('id', { count: 'exact', head: true }).in('conversation_id', ids)).count ?? 0;
  };

  test.describe('iPad with a keyboard', () => {
    test.use({ viewport: { width: 820, height: 1180 }, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' });
    test('Return makes a new line and sends nothing; Send sends', async ({ page }) => {
      const { client, box } = await thread(page);
      await box.fill('Line one');
      await box.press('Enter');
      await box.pressSequentially('Line two');
      await expect(box).toHaveValue('Line one\nLine two');
      await page.waitForTimeout(800);
      expect(await sent(client)).toBe(0);
      await page.getByRole('button', { name: 'Send', exact: true }).click();
      await expect.poll(() => sent(client), { timeout: 30_000 }).toBe(1);
    });
  });
  test.describe('desktop', () => {
    test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
    test('Enter sends, Shift+Enter makes a new line', async ({ page }) => {
      const { client, box } = await thread(page);
      await box.fill('Hello');
      await box.press('Shift+Enter');
      await box.pressSequentially('there');
      await expect(box).toHaveValue('Hello\nthere');
      expect(await sent(client)).toBe(0);
      await box.press('Enter');
      await expect.poll(() => sent(client), { timeout: 30_000 }).toBe(1);
    });
  });
});
