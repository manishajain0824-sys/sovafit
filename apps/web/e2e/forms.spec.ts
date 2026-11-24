import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import type { Database } from '@caltracker/shared';
import { demoWorkspace, freshClient, unique } from './assign-helpers';
import { serviceClient, signInAsCoach } from './helpers';
import { auditInPage } from './ui-audit-rules';
import type { Size } from './ui-audit-allowlist';

// Questionnaires (boards QN1–QN5, QN8) at iPhone (390), iPad (820) and desktop (1280): Assessments › Forms with the
// ready-made interview and smart search; the builder (new form, a flagged Yes / No question, autosave survives a
// reload, delete); Send form from the client's Forms tab with Undo, Remind; and a submitted form's answers with its
// flags, plus the coach's Needs attention row. Screenshots go to FORMS_SHOTS_DIR when it is set.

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

async function audit(page: Page, size: Size, scope?: string) {
  const allow = scope ? [] : [{ i: 0, rule: 'logo' }];
  const result = await page.evaluate(auditInPage, { minTarget: size === 'desktop' ? 24 : 44, allow, ...(scope ? { scope } : {}) });
  expect(result.found.map((f) => `${f.rule}: ${f.detail}`)).toEqual([]);
}

async function readyMadeId(workspaceId: string): Promise<string> {
  const r = await admin.from('form_templates').select('id').eq('workspace_id', workspaceId).eq('ready_made', true).limit(1).single();
  if (r.error) throw r.error;
  return r.data.id;
}

type FormInsert = Database['public']['Tables']['client_forms']['Insert'];

/** A form Vera has sent: the ready-made interview with a few answers, two of them flagged. */
async function submittedForm(workspaceId: string, clientId: string, templateId: string): Promise<string> {
  const form = await admin
    .from('client_forms')
    .insert({ workspace_id: workspaceId, client_id: clientId, template_id: templateId } as unknown as FormInsert)
    .select('id')
    .single();
  if (form.error) throw form.error;
  const answers: [string, Record<string, unknown>][] = [
    ['main_goal', { choices: ['get_stronger'] }],
    ['other_goals', { choices: ['move_without_pain', 'feel_better'] }],
    ['why', { text: 'I want to hike with my kids without my knee hurting.' }],
    ['in_months', { text: 'Climb stairs pain-free, train 3× a week.' }],
    ['importance', { n: 8 }],
    ['confidence', { n: 6 }],
    ['gym_experience', { choices: ['under_1_year'] }],
    ['outside_gym', { choices: ['walking', 'yoga', 'other'], other: 'climbing twice a month' }],
    ['work_activity', { choices: ['mostly_sitting'] }],
    ['sleep', { n: 6.5 }],
    ['stress', { n: 6 }],
    ['medical', { yes: false }],
    ['medication', { yes: true }],
    ['medication_which', { text: 'Ibuprofen some days' }],
    ['surgeries', { yes: false }],
    ['pain', { yes: true }],
    ['pain_where', { choices: ['knee', 'other'], other: 'left, on stairs' }],
  ];
  const a = await admin.from('client_form_answers').insert(
    answers.map(([question_id, value]) => ({ form_id: form.data.id, question_id, value }) as unknown as Database['public']['Tables']['client_form_answers']['Insert']),
  );
  if (a.error) throw a.error;
  const s = await admin.from('client_forms').update({ status: 'submitted' }).eq('id', form.data.id);
  if (s.error) throw s.error;
  return form.data.id;
}

for (const { size, width, use } of SIZES) {
  test.describe(`${size} (${width})`, () => {
    test.use(use);

    test('Assessments › Forms lists the ready-made interview and finds it with a typo', async ({ page }) => {
      await signInAsCoach(page);
      await page.goto('/assessments/forms');
      const tabs = page.getByRole('navigation', { name: 'Assessments sections' });
      await expect(tabs.getByRole('link', { name: 'Forms' })).toHaveAttribute('aria-current', 'page');
      const rows = page.getByTestId('form-row');
      await expect(rows.filter({ hasText: 'Initial client interview' }).first()).toContainText('Ready-made');
      await expect(rows.filter({ hasText: 'Initial client interview' }).first()).toContainText('4 sections · 33 questions');
      if (size === 'desktop') {
        await expect(page.getByRole('heading', { level: 2, name: 'Initial client interview' })).toBeVisible();
        await expect(page.getByText('33 questions · about 10 min for the client')).toBeVisible();
      }
      await audit(page, size);
      await shot(page, `qn1-library-${size}`);
      await page.getByRole('searchbox', { name: 'Search forms' }).fill('intervew');
      await expect(rows.filter({ hasText: 'Initial client interview' }).first()).toBeVisible();
      await page.getByRole('searchbox', { name: 'Search forms' }).fill('zzzz');
      await expect(page.getByText('No forms match')).toBeVisible();
    });

    test('the builder: a new form, a flagged Yes / No question, autosave, delete', async ({ page }) => {
      test.slow();
      await signInAsCoach(page);
      const workspaceId = await demoWorkspace(admin);
      await page.goto(`/assessments/forms/${await readyMadeId(workspaceId)}`);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Initial client interview');
      await expect(page.getByTestId('builder-question')).toHaveCount(6);
      await expect(page.getByText('All changes saved')).toBeVisible();
      await audit(page, size);
      await shot(page, `qn2-builder-${size}`);
      // Health & Lifestyle: the flagged questions and their follow-ups (QN4).
      await page.getByRole('button', { name: /^Health\s*16$/ }).or(page.getByRole('button', { name: /^Health & Lifestyle/ })).first().click();
      await expect(page.getByTestId('builder-question')).toHaveCount(16);
      await expect(page.getByTestId('builder-question').filter({ hasText: 'Any medical conditions?' })).toContainText('Flags Yes');
      await expect(page.getByTestId('builder-question').filter({ hasText: 'Where?' })).toContainText('If Yes');
      await shot(page, `qn4-health-${size}`);

      // A new form.
      await page.goto('/assessments/forms');
      await page.getByRole('button', { name: 'New form' }).click();
      await expect(page).toHaveURL(/\/forms\/[0-9a-f-]{36}$/);
      const id = page.url().split('/').pop()!;
      cleanup.push(() => admin.from('form_templates').delete().eq('id', id));
      const name = `Return after injury ${unique()}`;
      await page.getByRole('button', { name: /^Rename / }).click();
      await page.getByRole('textbox', { name: 'Form name' }).fill(name);
      await page.getByRole('textbox', { name: 'Form name' }).press('Enter');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      await page.getByRole('button', { name: '+ Question' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'New question' });
      await dialog.getByRole('textbox', { name: 'Question' }).fill('Any pain or limits right now?');
      await dialog.getByRole('radio', { name: 'Yes / No' }).click();
      await dialog.getByRole('switch', { name: 'Required' }).click();
      await dialog.getByRole('switch', { name: 'Flag for follow-up' }).click();
      await shot(page, `qn3-edit-question-${size}`);
      await dialog.getByRole('button', { name: 'Save' }).click();
      await expect(dialog).toBeHidden();
      const row = page.getByTestId('builder-question').filter({ hasText: 'Any pain or limits right now?' });
      await expect(row).toContainText('Yes / No');
      await expect(row).toContainText('Required');
      await expect(row).toContainText('Flags Yes');
      await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 10_000 });
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
      await expect(page.getByTestId('builder-question').filter({ hasText: 'Any pain or limits right now?' })).toContainText('Flags Yes');

      // Delete (asks first).
      await page.getByRole('button', { name: 'More for this form' }).click();
      await page.getByRole('menuitem', { name: 'Delete…' }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete form' }).click();
      await expect(page).toHaveURL(/\/forms$/, { timeout: 15_000 });
      await expect(page.getByTestId('form-row').filter({ hasText: name })).toHaveCount(0);
    });

    test('send a form with Undo, remind, and read a submitted one', async ({ page }) => {
      test.slow();
      const workspaceId = await demoWorkspace(admin);
      const vera = await freshClient(admin, workspaceId, 'Vera', 'Kim');
      cleanup.push(() => admin.auth.admin.deleteUser(vera));
      const templateId = await readyMadeId(workspaceId);
      await signInAsCoach(page);

      await page.goto(`/clients/${vera}/forms`);
      await expect(page.getByText('No forms sent yet.')).toBeVisible();
      await page.getByRole('button', { name: 'Send form' }).click();
      const dialog = page.getByRole('dialog', { name: 'Send a form' });
      await dialog.getByRole('radio', { name: /Initial client interview/ }).check();
      await dialog.getByRole('textbox', { name: 'Note' }).fill('Hi Vera, a few questions so I can plan your training. About 10 min.');
      await expect(dialog.getByText('Vera gets a push and a tile on Today.')).toBeVisible();
      await shot(page, `qn5-send-${size}`);
      await dialog.getByRole('button', { name: 'Send form' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Sent to Vera' })).toBeVisible();
      await expect(page.getByTestId('waiting-form')).toContainText('Not started');
      await shot(page, `qn5-sent-${size}`);
      await page.getByRole('button', { name: 'Undo' }).click();
      await expect(page.getByTestId('waiting-form')).toHaveCount(0);
      const queued = await admin.from('push_outbox').select('id').eq('user_id', vera).eq('type', 'form_request');
      expect(queued.data ?? []).toHaveLength(0);

      // Send for real, then Remind.
      await page.getByRole('button', { name: 'Send form' }).click();
      await page.getByRole('dialog', { name: 'Send a form' }).getByRole('button', { name: 'Send form' }).click();
      await expect(page.getByTestId('waiting-form')).toHaveCount(1);
      await page.getByTestId('waiting-form').getByRole('button', { name: 'Remind' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'Reminded Vera' })).toBeVisible();
      await audit(page, size);

      // A submitted form: flags first, highlighted rows, locked.
      const formId = await submittedForm(workspaceId, vera, templateId);
      await page.goto(`/clients/${vera}/forms/${formId}`);
      await expect(page.getByRole('heading', { name: 'Initial client interview', level: 2 })).toBeVisible();
      await expect(page.getByText('2 to follow up')).toBeVisible();
      await expect(page.getByRole('note')).toContainText('Medication · Ibuprofen some days');
      await expect(page.getByText('Locked')).toBeVisible();
      await expect(page.locator('[data-flagged]')).toHaveCount(2);
      await expect(page.getByText('Walking · Yoga · Other: “climbing twice a month”')).toBeVisible();
      await audit(page, size);
      await shot(page, `qn8-answers-${size}`, true);

      // Opening it marked it read, so a fresh one shows on Home until opened.
      const second = await submittedForm(workspaceId, vera, templateId);
      await page.goto('/home');
      const review = page.locator(`a[href="/clients/${vera}/forms/${second}"]`);
      await expect(review).toHaveText('Review');
      const attention = page.getByRole('listitem').filter({ has: review });
      await expect(attention).toContainText('Sent “Initial client interview”');
      await expect(attention).toContainText('2 to follow up');
      await shot(page, `qn8-home-${size}`);
    });
  });
}

// Bug: a template that was already sent could not be deleted ("Couldn't delete the form."). The forms keep their copy.
test.describe('desktop (1280): delete a used template', () => {
  test.use(SIZES[2]!.use);

  test('deleting a template that was sent keeps the client\'s filled form', async ({ page }) => {
    test.slow();
    const workspaceId = await demoWorkspace(admin);
    const ivy = await freshClient(admin, workspaceId, 'Ivy', 'Marsh');
    cleanup.push(() => admin.auth.admin.deleteUser(ivy));
    const name = `Weekly check-in ${unique()}`;
    const tpl = await admin
      .from('form_templates')
      .insert({
        workspace_id: workspaceId,
        name,
        doc: { v: 1, sections: [{ id: 's1', title: 'Week', questions: [{ id: 'q1', title: 'How was your week?', type: 'text', required: false }] }] },
      } as never)
      .select('id')
      .single();
    if (tpl.error) throw tpl.error;
    cleanup.push(() => admin.from('form_templates').delete().eq('id', tpl.data.id));
    const insert = (row: Record<string, unknown>) => admin.from('client_forms').insert(row as unknown as FormInsert).select('id').single();
    const filled = await insert({ workspace_id: workspaceId, client_id: ivy, template_id: tpl.data.id });
    const draft = await insert({ workspace_id: workspaceId, client_id: ivy, template_id: tpl.data.id });
    if (filled.error) throw filled.error;
    if (draft.error) throw draft.error;
    const a = await admin
      .from('client_form_answers')
      .insert({ form_id: filled.data.id, question_id: 'q1', value: { text: 'Slept well, trained three times.' } } as never);
    if (a.error) throw a.error;
    const s = await admin.from('client_forms').update({ status: 'submitted' }).eq('id', filled.data.id);
    if (s.error) throw s.error;

    await signInAsCoach(page);
    await page.goto(`/assessments/forms/${tpl.data.id}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await page.getByRole('button', { name: 'More for this form' }).click();
    await page.getByRole('menuitem', { name: 'Delete…' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete form' }).click();
    await expect(page).toHaveURL(/\/forms$/, { timeout: 15_000 });
    await expect(page.getByTestId('form-row').filter({ hasText: name })).toHaveCount(0);

    const left = await admin.from('client_forms').select('id, template_id, status').in('id', [filled.data.id, draft.data.id]);
    expect((left.data ?? []).map((f) => [f.template_id, f.status]).sort()).toEqual([
      [null, 'sent'],
      [null, 'submitted'],
    ]);
    // The filled form still reads on Ivy's page, from its own copy.
    await page.goto(`/clients/${ivy}/forms/${filled.data.id}`);
    await expect(page.getByRole('heading', { name, level: 2 })).toBeVisible();
    await expect(page.getByText('Slept well, trained three times.')).toBeVisible();
    await expect(page.getByText('Locked')).toBeVisible();
    await page.goto(`/clients/${ivy}/forms`);
    await expect(page.getByText(name).first()).toBeVisible();
  });
});
