import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace, unique } from './assign-helpers';
import { serviceClient, signInAsCoach, userIdByEmail, COACH_EMAIL } from './helpers';
import { auditInPage } from './ui-audit-rules';
import type { Size } from './ui-audit-allowlist';

// Pinned forms on Home (2026-11-28; mockup docs/design/mockups/home-pinned-forms.html) at iPhone (390), iPad (820) and
// desktop (1280): the empty card, Edit → "Pinned forms on Home" (search, switches, reorder with the keyboard and by
// dragging), Back closes the sheet, ⋯ Move down and Unpin with Undo, Pin to Home from Assessments › Forms, and Fill in →
// "Who is it for?" → the in-person fill-in screen. "Run an assessment" sits above it.
// Pins are the demo coach's own, so the tests of this file run one after another (serial) and start from no pins.

test.describe.configure({ mode: 'serial' });

const admin = serviceClient();
const DOC = { v: 1, sections: [{ id: 's1', title: 'Basics', questions: [{ id: 'q1', title: 'How do you feel today?', type: 'text', required: false }] }] };
let workspaceId: string;
let coachId: string;
const cleanup: (() => PromiseLike<unknown>)[] = [];

test.beforeAll(async () => {
  workspaceId = await demoWorkspace(admin);
  coachId = await userIdByEmail(COACH_EMAIL);
});
test.beforeEach(async () => {
  const { error } = await admin.from('form_pins').delete().eq('coach_id', coachId);
  if (error) throw error;
});
test.afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
  await admin.from('form_pins').delete().eq('coach_id', coachId);
});

async function newForm(name: string): Promise<string> {
  const r = await admin.from('form_templates').insert({ workspace_id: workspaceId, name, doc: DOC }).select('id').single();
  if (r.error) throw r.error;
  cleanup.push(() => admin.from('form_templates').delete().eq('id', r.data.id));
  return r.data.id;
}

const card = (page: Page) => page.getByTestId('pinned-forms');
const cardNames = (page: Page) => card(page).getByTestId('pinned-form-name');
const sheetPinned = (sheet: Locator) => sheet.getByTestId('pinned-sheet-row').locator('[id^="pin-"]');

async function audit(page: Page, size: Size) {
  const result = await page.evaluate(auditInPage, { minTarget: size === 'desktop' ? 24 : 44, allow: [{ i: 0, rule: 'logo' }] });
  expect(result.found.map((f) => `${f.rule}: ${f.detail}`)).toEqual([]);
}

const SIZES: { size: Size; width: number; use: { viewport: { width: number; height: number }; isMobile: boolean; hasTouch: boolean } }[] = [
  { size: 'phone', width: 390, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { size: 'tablet', width: 820, use: { viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true } },
  { size: 'desktop', width: 1280, use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
];

for (const { size, width, use } of SIZES) {
  test.describe(`${size} (${width})`, () => {
    test.use(use);

    test('pin from Edit, reorder, Back closes the sheet, Move down, Unpin with Undo', async ({ page }) => {
      test.slow();
      const tag = unique().slice(-6);
      const a = `Pin A ${tag}`;
      const b = `Pin B ${tag}`;
      await newForm(a);
      await newForm(b);
      await signInAsCoach(page);
      await page.goto('/home');

      // "Run an assessment" is on Home too, above the empty card.
      await expect(page.getByTestId('run-hero')).toBeVisible();
      await expect(card(page).getByText('Pin forms you fill in during sessions')).toBeVisible();
      await audit(page, size);

      await card(page).getByRole('button', { name: 'Edit pinned forms' }).click();
      const sheet = page.getByRole('dialog', { name: 'Pinned forms on Home' });
      await expect(sheet).toBeVisible();
      await expect(page).toHaveURL(/sheet=pinned-forms/);
      await sheet.getByRole('searchbox', { name: 'Search forms' }).fill(tag);
      await sheet.getByRole('switch', { name: a }).click();
      await expect(sheet.getByRole('status')).toContainText(`${a} pinned`);
      await sheet.getByRole('switch', { name: b }).click();
      await expect(sheet.getByRole('switch', { name: b })).toHaveAttribute('aria-checked', 'true');
      await sheet.getByRole('searchbox', { name: 'Search forms' }).fill('');
      await expect(sheet.getByRole('heading', { name: 'Pinned · 2' })).toBeVisible();
      await expect(sheetPinned(sheet)).toHaveText([a, b]);

      // ↑ on B's handle moves it above A.
      await sheet.getByRole('button', { name: `Reorder ${b}` }).focus();
      await page.keyboard.press('ArrowUp');
      await expect(sheetPinned(sheet)).toHaveText([b, a]);
      await expect(sheet.getByRole('status')).toContainText(`${b}: place 1 of 2`);
      await expect(sheet.getByRole('button', { name: `Reorder ${b}` })).toBeFocused();

      if (size === 'desktop') {
        // Dragging A's handle back above B.
        const handle = sheet.getByRole('button', { name: `Reorder ${a}` });
        const target = await sheet.getByTestId('pinned-sheet-row').first().boundingBox();
        const box = await handle.boundingBox();
        await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await page.mouse.down();
        await page.mouse.move(box!.x + box!.width / 2, target!.y + 4, { steps: 8 });
        await page.mouse.up();
        await expect(sheetPinned(sheet)).toHaveText([a, b]);
        await sheet.getByRole('button', { name: `Reorder ${a}` }).focus();
        await page.keyboard.press('ArrowDown');
        await expect(sheetPinned(sheet)).toHaveText([b, a]);
      }

      // Back (iOS swipe-back) closes the sheet only.
      await page.goBack();
      await expect(sheet).toBeHidden();
      await expect(page).toHaveURL(/\/home$/);
      await expect(cardNames(page)).toHaveText([b, a]);

      // ⋯ › Move down, and it is still so after a reload (saved for the coach, on any device).
      await card(page).getByRole('button', { name: `More for ${b}` }).click();
      await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
      await page.getByRole('menuitem', { name: 'Move down' }).click();
      await expect(cardNames(page)).toHaveText([a, b]);
      await expect.poll(async () => (await admin.from('form_pins').select('template_id, position, form_templates(name)').eq('coach_id', coachId).order('position')).data?.map((p) => (p.form_templates as { name: string } | null)?.name)).toEqual([a, b]);
      await page.reload();
      await expect(cardNames(page)).toHaveText([a, b]);
      await audit(page, size);

      // ⋯ › Unpin, then Undo puts it back where it was.
      await card(page).getByRole('button', { name: `More for ${a}` }).click();
      await page.getByRole('menuitem', { name: 'Unpin' }).click();
      await expect(cardNames(page)).toHaveText([b]);
      const toast = page.getByRole('status').filter({ hasText: `${a} unpinned` });
      await expect(toast).toBeVisible();
      await toast.getByRole('button', { name: 'Undo' }).click();
      await expect(cardNames(page)).toHaveText([a, b]);
      await page.reload();
      await expect(cardNames(page)).toHaveText([a, b]);
      await card(page).getByRole('button', { name: `More for ${a}` }).click();
      await page.getByRole('menuitem', { name: 'Unpin' }).click();
      await expect(cardNames(page)).toHaveText([b]);
      await page.reload();
      await expect(cardNames(page)).toHaveText([b]);
    });

    test('Pin to Home from Assessments › Forms, then Fill in from Home for someone new', async ({ page }) => {
      test.slow();
      const tag = unique().slice(-6);
      const name = `Pin C ${tag}`;
      const person = `Walk In${tag}`;
      await newForm(name);
      cleanup.push(() => admin.from('client_forms').delete().eq('workspace_id', workspaceId).eq('person_name', person));
      await signInAsCoach(page);

      await page.goto('/assessments/forms');
      await page.getByRole('searchbox', { name: 'Search forms' }).fill(tag);
      const row = page.getByTestId('form-row').filter({ hasText: name });
      await row.getByRole('button', { name: `More for ${name}` }).click();
      await page.getByRole('menuitem', { name: 'Pin to Home' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Pinned to Home' })).toBeVisible();
      await row.getByRole('button', { name: `More for ${name}` }).click();
      await expect(page.getByRole('menuitem', { name: 'Unpin from Home' })).toBeVisible();
      await page.keyboard.press('Escape');

      await page.goto('/home');
      await expect(cardNames(page)).toHaveText([name]);
      await card(page).getByRole('button', { name: `Fill in ${name}` }).click();
      const who = page.getByRole('dialog', { name: 'Who is it for?' });
      await expect(who).toBeVisible();
      await who.getByRole('radio', { name: /Someone else/ }).check();
      await who.getByRole('textbox', { name: 'Name' }).fill(person);
      await who.getByRole('button', { name: 'Start' }).click();
      await expect(page).toHaveURL(/\/assessments\/forms\/filled\/[0-9a-f-]{36}$/);
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    });
  });
}
