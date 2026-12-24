import { expect, test, type Page } from '@playwright/test';
import { pickExercise, serviceClient, setRow, signInAsCoach } from './helpers';

// A deploy while the coach is mid-edit (Luca on /workouts/new, 2026-11-24): the page's server actions are gone, so its
// save fails with stale_deploy. The page then reloads itself once and puts the unsaved workout back
// (lib/page-draft.ts) instead of losing it.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: string[] = [];

test.afterAll(async () => {
  if (created.length) await admin.from('workouts').delete().in('name', created).is('client_id', null);
});

/** What Next 16 answers when a page from before a deploy calls a server action the new deploy doesn't have. */
/**
 * Like a real deploy, every server action of the page is refused (also the builder's own reads, such as the "+ Section"
 * menu loading its section types) until `times` saves were refused; a save is told apart by the workout name it sends.
 */
async function failActions(page: Page, path: RegExp, times: number, save: string): Promise<{ count: () => number }> {
  let n = 0;
  await page.route(path, (route) => {
    if (route.request().method() !== 'POST' || !route.request().headers()['next-action'] || n >= times) return route.continue();
    if ((route.request().postData() ?? '').includes(save)) n += 1;
    return route.fulfill({
      status: 409,
      headers: { 'content-type': 'text/plain', 'x-nextjs-action-not-found': '1' },
      body: 'Server Action unavailable.',
    });
  });
  return { count: () => n };
}

test('a save refused after a deploy reloads the builder and keeps the unsaved workout', async ({ page }) => {
  test.slow();
  const name = `Deploy draft ${unique()}`;
  created.push(name);
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill(name);
  await pickExercise(page, '+ Exercise', 'Barbell Squat');
  await setRow(page, 'Barbell Squat', 'set 1').getByLabel('Reps', { exact: true }).fill('8');

  // The browser's copy (localStorage, written a moment after the last edit) is there before the deploy, as when the coach
  // pauses before saving. It is keyed by this load's workout id, which the reloaded page's save keeps.
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sovafit:workout-draft:')).length))
    .toBe(1);

  // The deploy happens now: the next two saves are refused.
  const refused = await failActions(page, /\/workouts\/new$/, 2, name);
  // No "Leave page?" prompt: the page reloads by itself (Playwright would otherwise dismiss it, and the reload stop).
  const prompts: string[] = [];
  page.on('dialog', (d) => {
    prompts.push(d.type());
    void d.accept();
  });
  const reloaded = page.waitForEvent('load');
  await page.getByRole('button', { name: 'Save workout' }).click();
  await reloaded;
  expect(prompts).toEqual([]);
  expect(refused.count()).toBe(1);

  // Back, with what was typed.
  await expect(page.getByTestId('draft-restored')).toContainText('Restored your unsaved changes.');
  await expect(page.getByLabel('Workout name')).toHaveValue(name);
  await expect(setRow(page, 'Barbell Squat', 'set 1').getByLabel('Reps', { exact: true })).toHaveValue('8');

  // Refused again straight away: it doesn't reload in a loop, it asks the coach (and still keeps the draft).
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page.getByText('Sovafit was just updated.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Reload', exact: true })).toBeVisible();
  expect(refused.count()).toBe(2);
  await expect(page.getByLabel('Workout name')).toHaveValue(name);

  // Now it goes through, and nothing is kept any more.
  await page.getByRole('button', { name: 'Save workout' }).click();
  await expect(page).toHaveURL(/\/workouts\/[0-9a-f-]{36}$/);
  await expect(page.getByText('✓ Saved', { exact: true })).toBeVisible();
  // The copy kept in localStorage before the reload (under the first load's id, which the save kept) is gone too.
  await expect(page.getByTestId('local-draft-offer')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Restore unsaved changes' })).toHaveCount(0);
  const kept = await page.evaluate(() => [
    ...Object.keys(sessionStorage).filter((k) => k.startsWith('caltracker:page-draft:')),
    ...Object.keys(localStorage).filter((k) => k.startsWith('sovafit:workout-draft:')),
  ]);
  expect(kept).toEqual([]);
});

test('a reload after Discard does not bring old changes back', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/workouts/new');
  await page.getByLabel('Workout name').fill(`Discarded ${unique()}`);
  await page.getByRole('link', { name: 'Clients' }).first().click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Discard' }).click();
  await expect(page).toHaveURL(/\/clients$/);
  // Nothing kept once discarded.
  expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('caltracker:page-draft:')))).toEqual([]);
  // Back to the builder and reload straight away: still nothing comes back.
  await page.goBack();
  await expect(page).toHaveURL(/\/workouts\/new$/);
  await page.reload();
  await expect(page.getByLabel('Workout name')).toHaveValue('');
  await expect(page.getByTestId('draft-restored')).toHaveCount(0);
});

for (const size of [
  { name: 'phone', viewport: { width: 390, height: 844 } },
  { name: 'desktop', viewport: { width: 1280, height: 900 } },
]) {
  test.describe(size.name, () => {
    test.use({ viewport: size.viewport });
    test(`a reload with unsaved changes shows one note, and the other offer only when that copy differs (${size.name})`, async ({ page }) => {
      const name = `One note ${unique()}`;
      created.push(name);
      const w = await admin.from('workouts').insert({ workspace_id: '00000000-0000-4000-8000-0000000000a1', name }).select('id').single();
      if (w.error) throw w.error;
      page.on('dialog', (d) => void d.accept());
      await signInAsCoach(page);
      await page.goto(`/workouts/${w.data.id}`);
      const field = page.getByLabel('Workout name');
      const edited = `${name} edited`;
      created.push(edited);
      await field.fill(edited);
      const copy = () => page.evaluate((id) => localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith('sovafit:workout-draft:') && k.includes(id)) ?? '') ?? '', w.data.id);
      await expect.poll(copy).toContain(edited);

      await page.reload();
      await expect(page.getByTestId('draft-restored')).toBeVisible();
      await expect(field).toHaveValue(edited);
      await expect(page.getByTestId('local-draft-offer')).toHaveCount(0);

      // Another window left other changes in the browser's copy: still offered.
      await page.evaluate(
        ({ id, from, to }) => {
          const k = Object.keys(localStorage).find((x) => x.startsWith('sovafit:workout-draft:') && x.includes(id))!;
          localStorage.setItem(k, localStorage.getItem(k)!.replace(from, to));
        },
        { id: w.data.id, from: edited, to: `${name} other` },
      );
      // Longer than the page waits before it stores an edit (0.8 s): with nothing edited here, that copy stays.
      await page.waitForTimeout(1_200);
      expect(await copy()).toContain(`${name} other`);
      await page.reload();
      await expect(page.getByTestId('draft-restored')).toBeVisible();
      await expect(page.getByTestId('local-draft-offer')).toBeVisible();
      await expect(field).toHaveValue(edited);
      await page.getByRole('button', { name: 'Restore unsaved changes' }).click();
      await expect(field).toHaveValue(`${name} other`);
    });
  });
}
