import { expect, test, type Locator, type Page } from '@playwright/test';
import { demoWorkspace, unique } from './assign-helpers';
import { serviceClient, signInAsCoach, userIdByEmail, COACH_EMAIL, expectHome } from './helpers';
import { auditInPage } from './ui-audit-rules';
import type { Size } from './ui-audit-allowlist';

// Pinned forms on Home (2026-11-28; mockup docs/design/mockups/home-pinned-forms.html) at iPhone (390), iPad (820) and
// desktop (1280): the empty card, Edit → "Pinned forms on Home" (search, switches, reorder with the keyboard and by
// dragging), Back closes the sheet, ⋯ Move down and Unpin with Undo, Pin to Home from Assessments › Forms, and Fill in →
// "Who is it for?" → the in-person fill-in screen. Each pinned form has an outlined "Fill in" (2026-12-02; never copper):
// full width under the row on phones, compact at the row's end from 600 px. It opens the same "Who is it for?". "Run an assessment" sits above it.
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

/** The demo coach's pins as saved, by form name, in order. */
async function pinnedNames(): Promise<string[]> {
  const r = await admin.from('form_pins').select('position, form_templates(name)').eq('coach_id', coachId).order('position');
  if (r.error) throw r.error;
  return r.data.map((p) => (p.form_templates as { name: string } | null)?.name ?? '?');
}

/**
 * Waits until every change the card shows is saved (no save in flight), and the saved order is `names`. Before every
 * reload or page change: a reload while a save is on its way would lose it (the page asks first, which a test can't).
 */
async function settled(page: Page, names: string[]) {
  await expect(page.getByTestId('pinned-forms')).toHaveAttribute('data-pending', '0');
  await expect.poll(pinnedNames).toEqual(names);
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

      await card(page).getByRole('button', { name: '+ Pin a form' }).click();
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

      // Switched off, A stays in its place (dimmed) so a mis-tap is easy to undo; on again, it is back on top.
      await sheet.getByRole('switch', { name: a }).click();
      await expect(sheet.getByRole('switch', { name: a })).toHaveAttribute('aria-checked', 'false');
      await expect(sheet.getByRole('heading', { name: 'Pinned · 1' })).toBeVisible();
      await expect(sheetPinned(sheet)).toHaveText([a, b]);
      await sheet.getByRole('switch', { name: a }).click();
      await expect(sheet.getByRole('heading', { name: 'Pinned · 2' })).toBeVisible();
      await expect(sheetPinned(sheet)).toHaveText([a, b]);

      // ↑ on B's handle moves it above A.
      await sheet.getByRole('button', { name: `Reorder ${b}` }).focus();
      await page.keyboard.press('ArrowUp');
      await expect(sheetPinned(sheet)).toHaveText([b, a]);
      await expect(sheet.getByRole('status')).toContainText(`${b}: place 1 of 2`);
      await expect(sheet.getByRole('button', { name: `Reorder ${b}` })).toBeFocused();
      // Without dragging: ⋯ › Move down, then back up (Move up on the first row is there but unavailable).
      await sheet.getByRole('button', { name: `Move ${b}` }).click();
      await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
      await page.getByRole('menuitem', { name: 'Move down' }).click();
      await expect(sheetPinned(sheet)).toHaveText([a, b]);
      await sheet.getByRole('button', { name: `Move ${b}` }).click();
      await page.getByRole('menuitem', { name: 'Move up' }).click();
      await expect(sheetPinned(sheet)).toHaveText([b, a]);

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
      await expectHome(page);
      await expect(cardNames(page)).toHaveText([b, a]);

      // ⋯ › Move down, and it is still so after a reload (saved for the coach, on any device).
      await card(page).getByRole('button', { name: `More for ${b}` }).click();
      await expect(page.getByRole('menuitem', { name: 'Move up' })).toBeDisabled();
      await page.getByRole('menuitem', { name: 'Move down' }).click();
      await expect(cardNames(page)).toHaveText([a, b]);
      await settled(page, [a, b]);
      await page.reload();
      await expect(cardNames(page)).toHaveText([a, b]);
      // A reload keeps the scroll (down at Pinned forms; the loading placeholder is Home's full height); the audit
      // looks at the first screen.
      await page.evaluate(() => window.scrollTo(0, 0));
      await audit(page, size);

      // ⋯ › Unpin, then Undo puts it back where it was.
      await card(page).getByRole('button', { name: `More for ${a}` }).click();
      await page.getByRole('menuitem', { name: 'Unpin' }).click();
      await expect(cardNames(page)).toHaveText([b]);
      const toast = page.getByRole('status').filter({ hasText: `${a} unpinned` });
      await expect(toast).toBeVisible();
      await toast.getByRole('button', { name: 'Undo' }).click();
      await expect(cardNames(page)).toHaveText([a, b]);
      await settled(page, [a, b]);
      await page.reload();
      await expect(cardNames(page)).toHaveText([a, b]);
      await card(page).getByRole('button', { name: `More for ${a}` }).click();
      await page.getByRole('menuitem', { name: 'Unpin' }).click();
      await expect(cardNames(page)).toHaveText([b]);
      await settled(page, [b]);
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
      const pinned = page.getByRole('status').filter({ hasText: 'Pinned to Home' });
      await expect(pinned).toBeVisible();
      // Undo takes it off again; then pin it for real.
      await pinned.getByRole('button', { name: 'Undo' }).click();
      await expect.poll(pinnedNames).toEqual([]);
      await row.getByRole('button', { name: `More for ${name}` }).click();
      await page.getByRole('menuitem', { name: 'Pin to Home' }).click();
      await expect.poll(pinnedNames).toEqual([name]);
      await row.getByRole('button', { name: `More for ${name}` }).click();
      await expect(page.getByRole('menuitem', { name: 'Unpin from Home' })).toBeVisible();
      await page.keyboard.press('Escape');

      await page.goto('/home');
      await expect(cardNames(page)).toHaveText([name]);
      // An outlined "Fill in" (never copper), at every size, opens "Who is it for?": full width under the form on a
      // phone, compact at the row's end (before ⋯) from 600 px. Only one of the two is shown.
      const fillIn = card(page).getByRole('button', { name: `Fill in ${name}` });
      await expect(fillIn).toHaveCount(1);
      await expect(fillIn).toBeVisible();
      await expect(fillIn).toHaveText('Fill in');
      await expect(fillIn).toHaveAttribute('data-testid', size === 'phone' ? 'pinned-form-fill-in-below' : 'pinned-form-fill-in-row');
      const [btn, rowBox] = [await fillIn.boundingBox(), await card(page).getByTestId('pinned-form-row').boundingBox()];
      if (size === 'phone') expect(btn!.width).toBeGreaterThan(rowBox!.width * 0.9);
      else expect(btn!.width).toBeLessThan(rowBox!.width / 2);
      await fillIn.click();
      const whoFromButton = page.getByRole('dialog', { name: 'Who is it for?' });
      await expect(whoFromButton).toBeVisible();
      await whoFromButton.getByRole('button', { name: 'Cancel' }).click();
      await expect(whoFromButton).toBeHidden();
      // The audit checks the first screen, so run it from the top. Tapping Fill in may have scrolled the page (on a phone
      // another test's live workout puts Training now above the card). The dialog hides first and finishes closing
      // after: it steps Back over its ?sheet= entry, then gives focus back to Fill in, which scrolls it into view again.
      // So wait for both before scrolling up, or the scroll can be undone under the audit.
      await expect(page).not.toHaveURL(/[?&]sheet=/);
      await expect(fillIn).toBeFocused();
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await expect(page.getByRole('heading', { level: 1 })).toBeInViewport({ ratio: 1 });
      await audit(page, size);
      // The whole row starts it too.
      await card(page).getByRole('button', { name: `${name}: fill in` }).click();
      const who = page.getByRole('dialog', { name: 'Who is it for?' });
      await expect(who).toBeVisible();
      await who.getByRole('searchbox', { name: 'Find a client' }).fill(person);
      await who.getByRole('radio', { name: `New person: “${person}”` }).check();
      await who.getByRole('button', { name: 'Start' }).click();
      await expect(page).toHaveURL(/\/assessments\/forms\/filled\/[0-9a-f-]{36}$/);
      await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
    });
  });
}

test.describe('Forms tab Undo and a save that fails', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Unpin from Home on the Forms tab, then Undo: back in its old place', async ({ page }) => {
    const tag = unique().slice(-6);
    const [x, y] = [`Pin X ${tag}`, `Pin Y ${tag}`];
    const xId = await newForm(x);
    const yId = await newForm(y);
    const ins = await admin.from('form_pins').insert([
      { coach_id: coachId, workspace_id: workspaceId, template_id: xId, position: 0 },
      { coach_id: coachId, workspace_id: workspaceId, template_id: yId, position: 1 },
    ]);
    if (ins.error) throw ins.error;
    await signInAsCoach(page);
    await page.goto('/assessments/forms');
    await page.getByRole('searchbox', { name: 'Search forms' }).fill(tag);
    await page.getByTestId('form-row').filter({ hasText: x }).getByRole('button', { name: `More for ${x}` }).click();
    await page.getByRole('menuitem', { name: 'Unpin from Home' }).click();
    await expect.poll(pinnedNames).toEqual([y]);
    await page.getByRole('status').filter({ hasText: 'Unpinned from Home' }).getByRole('button', { name: 'Undo' }).click();
    await expect.poll(pinnedNames).toEqual([x, y]);
  });

  test('a pin that can\'t be saved goes back and says so', async ({ page }) => {
    const tag = unique().slice(-6);
    const z = `Pin Z ${tag}`;
    await newForm(z);
    await signInAsCoach(page);
    await page.goto('/home');
    await card(page).getByRole('button', { name: '+ Pin a form' }).click();
    const sheet = page.getByRole('dialog', { name: 'Pinned forms on Home' });
    await sheet.getByRole('searchbox', { name: 'Search forms' }).fill(tag);
    // Every server action fails from here (as when the connection drops).
    await page.route('**/*', (route) => (route.request().method() === 'POST' && route.request().headers()['next-action'] ? route.abort() : route.continue()));
    await sheet.getByRole('switch', { name: z }).click();
    await expect(sheet.getByRole('alert')).toBeVisible();
    await expect(sheet.getByRole('switch', { name: z })).toHaveAttribute('aria-checked', 'false');
    expect(await pinnedNames()).toEqual([]);
  });
});

test.describe('Desktop (1280) with 5 pins', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Fill in sits at each row\'s end and rows stay one line tall', async ({ page }) => {
    const tag = unique().slice(-6);
    const names = [1, 2, 3, 4, 5].map((n) => `Pin D${n} ${tag}`);
    const ids: string[] = [];
    for (const n of names) ids.push(await newForm(n));
    const ins = await admin.from('form_pins').insert(ids.map((template_id, position) => ({ coach_id: coachId, workspace_id: workspaceId, template_id, position })));
    if (ins.error) throw ins.error;
    await signInAsCoach(page);
    await page.goto('/home');
    await expect(cardNames(page)).toHaveText(names);
    for (const n of names) {
      const row = card(page).getByTestId('pinned-form-row').filter({ hasText: n });
      const fillIn = row.getByRole('button', { name: `Fill in ${n}` });
      await expect(fillIn).toHaveCount(1);
      await expect(fillIn).toHaveAttribute('data-testid', 'pinned-form-fill-in-row');
      const [r, b, m] = [await row.boundingBox(), await fillIn.boundingBox(), await row.getByRole('button', { name: `More for ${n}` }).boundingBox()];
      expect(r!.height).toBeLessThan(80);
      expect(b!.x + b!.width).toBeLessThanOrEqual(m!.x);
    }
    await card(page).getByRole('button', { name: `Fill in ${names[2]}` }).click();
    await expect(page.getByRole('dialog', { name: 'Who is it for?' })).toBeVisible();
  });
});

test.describe('Who is it for?: Someone else and New person keep their own state', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('typing a Name equal to the search keeps the field; typing more after New person keeps the search focused', async ({ page }) => {
    test.slow();
    const tag = unique().slice(-6);
    const form = `Pin W ${tag}`;
    const person = `Zed${tag}`;
    const formId = await newForm(form);
    cleanup.push(() => admin.from('client_forms').delete().eq('workspace_id', workspaceId).eq('person_name', person));
    const ins = await admin.from('form_pins').insert({ coach_id: coachId, workspace_id: workspaceId, template_id: formId, position: 0 });
    if (ins.error) throw ins.error;
    await signInAsCoach(page);
    await page.goto('/home');

    // Someone else: the Name typed letter by letter, ending equal to the search text, stays a Name field with focus.
    await card(page).getByRole('button', { name: `Fill in ${form}` }).click();
    let who = page.getByRole('dialog', { name: 'Who is it for?' });
    await who.getByRole('searchbox', { name: 'Find a client' }).fill('Bo');
    await who.getByRole('radio', { name: /Someone else/ }).check();
    const name = who.getByRole('textbox', { name: 'Name' });
    await name.pressSequentially('Bo');
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('Bo');
    await expect(who.getByRole('radio', { name: /Someone else/ })).toBeChecked();
    await expect(who.getByRole('radio', { name: 'New person: “Bo”' })).not.toBeChecked();
    // A typed Name is work: Cancel asks first, and Discard closes.
    await who.getByRole('button', { name: 'Cancel' }).click();
    await expect(who.getByText('Discard changes?')).toBeVisible();
    await who.getByRole('button', { name: 'Discard' }).click();
    await expect(who).toBeHidden();

    // New person: picked after three letters, then the search keeps focus while the rest is typed, and Start uses it all.
    await card(page).getByRole('button', { name: `Fill in ${form}` }).click();
    who = page.getByRole('dialog', { name: 'Who is it for?' });
    const search = who.getByRole('searchbox', { name: 'Find a client' });
    await search.fill(person.slice(0, 3));
    await who.getByRole('radio', { name: `New person: “${person.slice(0, 3)}”` }).check();
    await search.focus();
    await search.pressSequentially(person.slice(3));
    await expect(search).toBeFocused();
    await expect(who.getByRole('textbox', { name: 'Name' })).toHaveCount(0);
    await expect(who.getByRole('radio', { name: `New person: “${person}”` })).toBeChecked();
    await who.getByRole('button', { name: 'Start' }).click();
    await expect(page).toHaveURL(/\/assessments\/forms\/filled\/[0-9a-f-]{36}$/);
    await expect.poll(async () => (await admin.from('client_forms').select('id').eq('workspace_id', workspaceId).eq('person_name', person)).data?.length).toBe(1);
  });
});
