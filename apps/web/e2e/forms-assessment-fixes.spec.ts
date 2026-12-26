import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { demoWorkspace, freshClient, unique } from './assign-helpers';
import { WEB_URL, serviceClient, signInAsCoach } from './helpers';

// Luca's feedback (forms and assessment fixes), at iPhone (390), iPad (820) and desktop (1280):
// 1. "Who is it for?" has a clear "Someone else" row (a walk-in or trial: type their name); the search finds clients.
// 2. ‹ Forms (or Back on section 1) on a form being filled in asks "Leave this form?": Keep draft, Discard form (with 5 s of Undo), Keep filling in.
// 3. The assessment test screen: the how-to behind a ? next to the name; the scoring in two columns on iPad and desktop.
// FORMS_FIX_SHOTS=<dir> saves screenshots there, in dark and light (else only dark runs).

const admin = serviceClient();
const SHOTS = process.env.FORMS_FIX_SHOTS;
const THEMES = SHOTS ? (['dark', 'light'] as const) : (['dark'] as const);
const cleanup: (() => PromiseLike<unknown>)[] = [];
test.afterAll(async () => {
  for (const c of cleanup.reverse()) await c();
});

const SIZES = [
  { size: 'iphone', use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  { size: 'ipad', use: { viewport: { width: 820, height: 1180 }, isMobile: false, hasTouch: true } },
  { size: 'desktop', use: { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false } },
] as const;

async function shot(page: Page, name: string, fullPage = false) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
}

async function start(page: Page, theme: 'dark' | 'light') {
  await signInAsCoach(page);
  await page.context().addCookies([{ name: 'ct-theme', value: theme, url: WEB_URL }]);
}

const formCount = async (id: string) => (await admin.from('client_forms').select('id').eq('id', id)).data?.length ?? 0;

for (const { size, use } of SIZES) {
  for (const theme of THEMES) {
    test.describe(`${size} ${theme}`, () => {
      test.use(use);

      test('someone else by name; leave a form: keep the draft, discard with Undo, discard for real', async ({ page }) => {
        test.slow();
        const person = `Kai Trial${unique().slice(-5)}`;
        const workspaceId = await demoWorkspace(admin);
        cleanup.push(() => admin.from('client_forms').delete().eq('workspace_id', workspaceId).eq('person_name', person));
        await start(page, theme);

        await page.goto('/assessments/forms');
        await page.getByTestId('form-row').filter({ hasText: 'Initial client interview' }).first().getByRole('button', { name: /^More for/ }).click();
        await page.getByRole('menuitem', { name: 'Fill in myself' }).click();
        const who = page.getByRole('dialog', { name: 'Who is it for?' });
        await expect(who.getByRole('searchbox', { name: 'Find a client' })).toBeVisible();
        const someone = who.getByRole('radio', { name: /Someone else/ });
        await expect(someone).not.toBeChecked();
        await shot(page, `1-who-${size}-${theme}`);
        await someone.check();
        await who.getByRole('textbox', { name: 'Name' }).fill(person);
        await shot(page, `1-who-someone-else-${size}-${theme}`);
        await who.getByRole('button', { name: 'Start' }).click();
        await expect(page).toHaveURL(/\/forms\/filled\/[0-9a-f-]{36}$/);
        const formId = page.url().split('/').pop()!;
        await expect(page.getByText(person)).toBeVisible();
        await page.getByRole('group', { name: 'Main goal' }).getByRole('checkbox', { name: 'Get stronger' }).click();
        await expect(page.getByText('Saved', { exact: true })).toBeVisible({ timeout: 10_000 });

        // Back on section 1 › Keep draft: back to Filled, still there.
        await page.getByRole('button', { name: 'Back', exact: true }).click();
        const leave = page.getByRole('alertdialog', { name: 'Leave this form?' });
        await expect(leave).toContainText(/You've answered 1 of \d+ questions\./);
        await shot(page, `2-leave-${size}-${theme}`);
        await leave.getByRole('button', { name: 'Keep filling in' }).click();
        await expect(leave).toHaveCount(0);
        await expect(page).toHaveURL(new RegExp(`/forms/filled/${formId}$`));
        await page.getByRole('button', { name: 'Back', exact: true }).click();
        await leave.getByRole('button', { name: 'Keep draft' }).click();
        await expect(page).toHaveURL(/\/forms\?view=filled$/);
        const row = page.getByTestId('filled-row').filter({ hasText: person });
        await expect(row).toBeVisible();

        // Discard, then Undo: the form is kept and opens again.
        await row.first().click();
        await expect(page).toHaveURL(new RegExp(`/forms/filled/${formId}$`));
        await page.getByRole('button', { name: 'Back', exact: true }).click();
        await leave.getByRole('button', { name: 'Discard form' }).click();
        await expect(page).toHaveURL(/\/forms\?view=filled$/);
        const toast = page.getByRole('status').filter({ hasText: 'Form discarded' });
        await expect(toast).toBeVisible();
        await expect(row).toHaveCount(0);
        await shot(page, `2-discarded-toast-${size}-${theme}`);
        await toast.getByRole('button', { name: 'Undo' }).click();
        await expect(page).toHaveURL(new RegExp(`/forms/filled/${formId}$`));
        await expect(page.getByRole('group', { name: 'Main goal' }).getByRole('checkbox', { name: 'Get stronger' })).toHaveAttribute('aria-checked', 'true');
        expect(await formCount(formId)).toBe(1);

        // Discard for real: gone once the toast is done, with its answers.
        // "…" › Discard form discards at once (same 5 s of Undo).
        await page.getByRole('button', { name: 'Form options' }).click();
        await page.getByRole('menuitem', { name: 'Discard form' }).click();
        await expect(toast).toBeVisible();
        expect(await formCount(formId)).toBe(1);
        await expect(toast).toHaveCount(0, { timeout: 10_000 });
        await expect.poll(() => formCount(formId), { timeout: 10_000 }).toBe(0);
        expect((await admin.from('client_form_answers').select('form_id').eq('form_id', formId)).data).toEqual([]);
        await expect(row).toHaveCount(0);
      });

      test('assessment test: how-to behind ?, scoring in the width', async ({ page }) => {
        test.slow();
        const workspaceId = await demoWorkspace(admin);
        const clientId = await freshClient(admin, workspaceId, 'Mira', `Lund${unique().slice(-5)}`);
        cleanup.push(() => admin.auth.admin.deleteUser(clientId));
        await start(page, theme);
        await page.goto(`/clients/${clientId}/limitations`);
        await page.getByRole('button', { name: 'Start Initial' }).click();
        const pick = page.getByRole('dialog', { name: 'Initial · pick tests' });
        await pick.getByRole('checkbox', { name: 'Overhead squat', exact: true }).check();
        await pick.getByRole('checkbox', { name: 'Shoulder mobility', exact: true }).check();
        await pick.getByRole('button', { name: 'Start · 2 tests' }).click();
        await page.getByRole('dialog', { name: 'Before the tests' }).getByRole('button', { name: 'Start tests' }).click();
        await expect(page.getByRole('heading', { level: 1, name: 'Overhead squat' })).toBeVisible();

        // Not on the screen until asked for.
        await expect(page.getByText('Squat slowly a few times')).toHaveCount(0);
        const help = page.getByRole('button', { name: 'How to run Overhead squat' });
        const box = await help.boundingBox();
        expect(box!.width).toBeGreaterThanOrEqual(44);
        expect(box!.height).toBeGreaterThanOrEqual(44);
        await shot(page, `3-test-${size}-${theme}`, true);
        await help.click();
        const howTo = page.getByRole('dialog', { name: 'How to run it' });
        await expect(howTo.getByText('Squat slowly a few times')).toBeVisible();
        await expect(howTo.getByText('Front: feet, knees, hips · Side: trunk, arms, head')).toBeVisible();
        await shot(page, `3-test-howto-${size}-${theme}`);
        if (size === 'iphone') {
          await howTo.getByRole('button', { name: 'Close' }).click();
        } else {
          // Tap anywhere else closes it.
          await page.getByText(/test 1 of 2/).click();
        }
        await expect(howTo).toHaveCount(0);

        // Two columns on iPad and desktop (Turn out beside Heels lift), one on iPhone; the region label spans both.
        const turnOut = await page.getByText('Turn out', { exact: true }).boundingBox();
        const heels = await page.getByText('Heels lift', { exact: true }).boundingBox();
        if (size === 'iphone') expect(heels!.y).toBeGreaterThan(turnOut!.y + 40);
        else {
          expect(Math.abs(heels!.y - turnOut!.y)).toBeLessThan(4);
          expect(heels!.x).toBeGreaterThan(turnOut!.x + 200);
        }
        expect(await page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
        await expect(page.getByRole('button', { name: 'Skip test' })).toBeVisible();
        await expect(page.getByRole('button', { name: 'Next test' })).toBeVisible();
      });
    });
  }
}
