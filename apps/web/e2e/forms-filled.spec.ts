import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { demoWorkspace, freshClient, unique } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';
import { auditInPage } from './ui-audit-rules';
import type { Size } from './ui-audit-allowlist';

// The coach fills a form in himself (boards QN9–QN11) at iPhone (390), iPad (820) and desktop (1280): Fill in myself
// from a form's ⋯ for someone who isn't a client yet (Not linked), a chip and a Yes that opens its follow-up, Mark
// complete with blanks ("… left blank — complete anyway?"), Assessments › Forms › Filled with search, Add to client with
// Undo, "Filled by … · in person" on the client's Forms tab, Fill in myself from that tab, and the Invite hint.
// Screenshots go to FORMS_SHOTS_DIR when it is set.

const admin = serviceClient();
const SHOTS = process.env.FORMS_SHOTS_DIR;
const cleanup: (() => PromiseLike<unknown>)[] = [];
test.afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
});

const SIZES: { size: Size; width: number; use: { viewport: { width: number; height: number }; isMobile: boolean; hasTouch: boolean } }[] = [
  { size: 'phone', width: 390, use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { size: 'tablet', width: 820, use: { viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true } },
  { size: 'desktop', width: 1280, use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
];

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
}

async function audit(page: Page, size: Size) {
  const result = await page.evaluate(auditInPage, { minTarget: size === 'desktop' ? 24 : 44, allow: [{ i: 0, rule: 'logo' }] });
  expect(result.found.map((f) => `${f.rule}: ${f.detail}`)).toEqual([]);
}

for (const { size, width, use } of SIZES) {
  test.describe(`${size} (${width})`, () => {
    test.use(use);

    test('fill in myself for someone new, complete with blanks, find it in Filled, add to a client with Undo', async ({ page }) => {
      test.slow();
      const tag = unique().slice(-5);
      const last = `Kim${tag}`;
      const person = `Vera ${last}`;
      const workspaceId = await demoWorkspace(admin);
      cleanup.push(() => admin.from('client_forms').delete().eq('workspace_id', workspaceId).eq('person_name', person));
      await signInAsCoach(page);

      // ⋯ › Fill in myself › Who is it for?
      await page.goto('/assessments/forms');
      await page.getByTestId('form-row').filter({ hasText: 'Initial client interview' }).first().getByRole('button', { name: /^More for/ }).click();
      await page.getByRole('menuitem', { name: 'Fill in myself' }).click();
      const who = page.getByRole('dialog', { name: 'Who is it for?' });
      await expect(who.getByRole('searchbox', { name: 'Find a client' })).toHaveAttribute('placeholder', 'Find a client');
      // Start with nobody picked says what to do.
      await who.getByRole('button', { name: 'Start' }).click();
      await expect(who.getByRole('alert')).toContainText('Someone else');
      await who.getByRole('radio', { name: /Someone else/ }).check();
      await who.getByRole('button', { name: 'Start' }).click();
      await expect(who.getByText('Type their name.')).toBeVisible();
      await who.getByRole('textbox', { name: 'Name' }).fill(person);
      await shot(page, `qn9-who-${size}`);
      await who.getByRole('button', { name: 'Start' }).click();
      await expect(page).toHaveURL(/\/forms\/filled\/[0-9a-f-]{36}$/);
      const formId = page.url().split('/').pop()!;

      await expect(page.getByRole('heading', { level: 1, name: 'Initial client interview' })).toBeVisible();
      await expect(page.getByText('Not linked')).toBeVisible();
      await page.getByRole('radio', { name: 'Get stronger' }).click();
      await expect(page.getByRole('radio', { name: 'Get stronger' })).toHaveAttribute('aria-checked', 'true');
      await page.getByRole('group', { name: 'Other goals' }).getByRole('checkbox', { name: 'Feel better' }).click();
      await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });
      await page.evaluate(() => window.scrollTo(0, 0));
      await audit(page, size);
      await shot(page, `qn9-fill-${size}`);

      // The last section: a Yes shows its follow-up.
      await page.getByRole('button', { name: /^Next: Exercise/ }).click();
      await page.getByRole('button', { name: /^Next: Barriers/ }).click();
      await page.getByRole('button', { name: /^Next: Health/ }).click();
      await page.getByRole('radiogroup', { name: 'Any pain or limits right now?' }).getByRole('radio', { name: 'Yes' }).click();
      await page.getByRole('group', { name: 'Where?' }).getByRole('checkbox', { name: 'Knee' }).click();
      await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });
      await shot(page, `qn9-last-${size}`);
      const saved = await admin.from('client_form_answers').select('question_id').eq('form_id', formId);
      expect((saved.data ?? []).map((a) => a.question_id).sort()).toEqual(['main_goal', 'other_goals', 'pain', 'pain_where']);

      // Last section: Mark complete at the top (outlined) and in the bottom bar (filled).
      await expect(page.getByRole('button', { name: 'Mark complete' })).toHaveCount(2);
      await page.getByRole('button', { name: 'Mark complete' }).last().click();
      const blanks = page.getByRole('alertdialog', { name: /left blank — complete anyway\?$/ });
      await expect(blanks).toBeVisible();
      await blanks.getByRole('button', { name: 'Complete anyway' }).click();
      await expect(page).toHaveURL(/\/forms\?view=filled$/);

      // Assessments › Forms › Filled, with smart search.
      const row = page.getByTestId('filled-row').filter({ hasText: person });
      await expect(row).toContainText('Complete');
      await audit(page, size);
      await shot(page, `qn10-filled-${size}`);
      await page.getByRole('searchbox', { name: 'Search forms' }).fill(`vera ${last.toLowerCase().slice(0, -1)}`);
      await expect(row).toBeVisible();

      // Add to client, then Undo.
      const vera = await freshClient(admin, workspaceId, 'Vera', last);
      cleanup.push(() => admin.auth.admin.deleteUser(vera));
      await page.reload();
      await row.getByRole('button', { name: /^More for/ }).click();
      await page.getByRole('menuitem', { name: 'Add to client…' }).click();
      const add = page.getByRole('dialog', { name: 'Add to a client' });
      await add.getByRole('searchbox', { name: 'Search clients' }).fill(person);
      await add.getByRole('radio', { name: new RegExp(person) }).check();
      await shot(page, `qn10-add-${size}`);
      await add.getByRole('button', { name: `Add to ${person}` }).click();
      await expect(page.getByRole('status').filter({ hasText: `Added to ${person}` })).toBeVisible();
      await expect(row).toHaveCount(0);
      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(row).toHaveCount(1);
      const back = await admin.from('client_forms').select('client_id, person_name').eq('id', formId).single();
      expect(back.data).toEqual({ client_id: null, person_name: person });

      // Add it for real: it reads "Filled by … · in person" on her Forms tab, locked and flagged.
      await row.getByRole('button', { name: /^More for/ }).click();
      await page.getByRole('menuitem', { name: 'Add to client…' }).click();
      await page.getByRole('dialog', { name: 'Add to a client' }).getByRole('radio', { name: new RegExp(person) }).check();
      await page.getByRole('dialog', { name: 'Add to a client' }).getByRole('button', { name: `Add to ${person}` }).click();
      await expect(page.getByRole('status').filter({ hasText: `Added to ${person}` })).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.goto(`/clients/${vera}/forms`);
      const submitted = page.getByTestId('submitted-form');
      await expect(submitted).toContainText(/Filled by .+ · in person/);
      await expect(submitted).toContainText('1');
      await audit(page, size);
      await shot(page, `qn10-client-tab-${size}`);

      // Detach (the wrong person): back to Filled, with Undo.
      await submitted.getByRole('button', { name: /^More for/ }).click();
      await page.getByRole('menuitem', { name: 'Move back to Filled' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Moved back to Filled' })).toBeVisible();
      await expect(submitted).toHaveCount(0, { timeout: 15_000 });
      expect((await admin.from('client_forms').select('client_id').eq('id', formId).single()).data?.client_id).toBeNull();
      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(submitted).toHaveCount(1, { timeout: 15_000 });

      // Fill in myself from her Forms tab: no "Who is it for?", straight to her.
      await page.getByRole('button', { name: 'Fill in myself' }).click();
      const pick = page.getByRole('dialog', { name: 'Fill in myself' });
      await pick.getByRole('radio', { name: /Initial client interview/ }).check();
      await pick.getByRole('button', { name: 'Start' }).click();
      await expect(page).toHaveURL(/\/forms\/filled\/[0-9a-f-]{36}$/);
      await expect(page.getByText(person)).toBeVisible();
      await expect(page.getByText('Not linked')).toHaveCount(0);
      const second = page.url().split('/').pop()!;
      cleanup.push(() => admin.from('client_forms').delete().eq('id', second));
    });

    test('the invite offers a saved form for the same name, ticked', async ({ page }) => {
      const tag = unique().slice(-5);
      const last = `Kim${tag}`;
      const workspaceId = await demoWorkspace(admin);
      const template = await admin.from('form_templates').select('id').eq('workspace_id', workspaceId).eq('ready_made', true).limit(1).single();
      const saved = await admin
        .from('client_forms')
        .insert({ workspace_id: workspaceId, filled_by: 'coach', person_name: `Vera ${last}`, template_id: template.data!.id } as never)
        .select('id')
        .single();
      if (saved.error) throw saved.error;
      cleanup.push(() => admin.from('client_forms').delete().eq('id', saved.data.id));
      await signInAsCoach(page);
      await page.goto('/clients');
      await page.getByRole('button', { name: 'Invite client' }).click();
      const dialog = page.getByRole('dialog', { name: 'Invite a client' });
      await dialog.getByRole('textbox', { name: 'First name' }).fill('Vera');
      await dialog.getByRole('textbox', { name: 'Last name' }).fill(last);
      // One header for the person, then a tick per form.
      const box = dialog.getByRole('group', { name: `Vera ${last} has 1 saved form` });
      await expect(box).toBeVisible();
      const hint = box.getByRole('checkbox', { name: /^Add “Initial client interview” \(.+\) to their profile$/ });
      await expect(hint).toBeChecked();
      await shot(page, `qn11-invite-${size}`);
      await dialog.getByRole('textbox', { name: 'Last name' }).fill(`${last}x`);
      await expect(hint).toHaveCount(0);
    });
  });
}
