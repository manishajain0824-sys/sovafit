import { expect, test } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';

// N4 PR3: a coach builds a meal plan (a choice of two lunches, a "client picks from recipe book" slot), sees the day
// total chip, assigns it to a client, and the client's Nutrition tab shows the plan. Seeds its own client and plan name.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { users: string[]; planNames: string[] } = { users: [], planNames: [] };
let workspaceId: string;

test.beforeAll(async () => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  workspaceId = ws.data.id;
});

test.afterAll(async () => {
  const plans = await admin.from('meal_plans').select('id').eq('workspace_id', workspaceId).in('name', created.planNames);
  const ids = (plans.data ?? []).map((p) => p.id);
  if (ids.length) {
    await admin.from('client_meal_plans').delete().in('plan_id', ids);
    await admin.from('meal_plans').update({ current_version_id: null }).in('id', ids);
    await admin.from('meal_plan_versions').delete().in('plan_id', ids);
    await admin.from('meal_plans').delete().in('id', ids);
  }
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
});

async function seedClient(): Promise<{ id: string; last: string }> {
  const last = `Plan${unique()}`;
  const u = await admin.auth.admin.createUser({ email: `coach-plans-${unique()}@example.com`, password: 'client-password-123', email_confirm: true, user_metadata: { first_name: 'Pia', last_name: last } });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return { id: u.data.user.id, last };
}

test('a coach builds a plan with a choice and a recipe-book slot, assigns it, and sees it on the client', async ({ page }) => {
  // A long journey: about 28 s of real steps on a loaded CI shard (trace: no step hangs), so the 30 s default is too tight. Slow = 90 s; a real hang still fails.
  test.slow();
  const name = `E2E Plan ${unique()}`;
  created.planNames.push(name);
  const client = await seedClient();

  await signInAsCoach(page);
  await page.goto('/nutrition/plans');
  await page.getByRole('link', { name: 'New meal plan' }).click();
  await page.getByTestId('plan-name').fill(name);
  // A template (no client yet) has Daily calories; the day targets and ticks work from it.
  await page.getByTestId('plan-daily').fill('800');

  // Monday lunch: a quick line, then a second option offered as a choice.
  await page.getByTestId('cell-1-Lunch').click();
  const add = page.getByRole('region', { name: 'Add lunch' });
  await add.getByRole('tab', { name: 'Quick line' }).click();
  await add.getByTestId('line-name').fill('Chicken wrap');
  await add.getByTestId('line-kcal').fill('780');
  await add.getByTestId('line-add').click();
  await add.getByRole('tab', { name: 'Recipes' }).click();
  await add.getByTestId('let-choose').click();
  await add.getByTestId('offer-choice').check();
  await add.getByRole('tab', { name: 'Quick line' }).click();
  await add.getByTestId('line-name').fill('Tuna salad');
  await add.getByTestId('line-kcal').fill('600');
  await add.getByTestId('line-add').click();
  await expect(page.getByTestId('cell-1-Lunch')).toContainText('Choose 1');
  await page.getByRole('dialog').getByLabel('Close').click();

  // Only the first option counts: 780 against 800 is within 3 % (drawing v7: the Calories row shows a green tick and 20, no words).
  await expect(page.getByTestId('total-num-1')).toHaveText('780');
  await expect(page.getByTestId('cellkcal-1-Lunch')).toHaveText('780');
  await expect(page.getByTestId('diff-kcal-1')).toHaveAttribute('data-kind', 'meets');
  await expect(page.getByTestId('diff-kcal-1')).toBeVisible();
  await expect(page.getByTestId('mark-1')).toBeHidden();
  await expect(page.getByTestId('total-num-2')).toHaveText('0');

  // Tuesday snack: a recipe-book slot with a budget.
  await page.getByTestId('cell-2-Snack').click();
  const book = page.getByRole('region', { name: 'Add snack' });
  await book.getByTestId('let-choose').click();
  await book.getByTestId('book-toggle').check();
  await book.getByTestId('book-kcal').fill('250');
  await book.getByTestId('book-add').click();
  await page.getByRole('dialog').getByLabel('Close').click();
  await expect(page.getByTestId('cell-2-Snack')).toContainText('Recipe book');

  // For: pick the client, so Save saves the plan and assigns it in one go (Save and assign to Pia).
  await page.getByTestId('plan-for').fill(client.last);
  await page.getByTestId('plan-for-match').first().click();
  await page.getByTestId('plan-save').click();
  await expect(page).toHaveURL(/\/nutrition\/plans$/);
  const saved = await admin.from('meal_plans').select('id, current_version_id').eq('workspace_id', workspaceId).eq('name', name).single();
  if (saved.error) throw saved.error;
  const items = await admin.from('meal_plan_items').select('kind, name, alt_group').eq('version_id', saved.data.current_version_id!);
  expect(items.data).toHaveLength(3);
  expect(items.data?.filter((i) => i.alt_group !== null)).toHaveLength(2);
  expect(items.data?.map((i) => i.kind).sort()).toEqual(['pick', 'quick', 'quick']);

  // The plan landed on the client (Save and assign ran S1 then S2).
  const assigned = await admin.from('client_meal_plans').select('client_id, status').eq('plan_id', saved.data.id);
  expect(assigned.data).toEqual([{ client_id: client.id, status: 'active' }]);

  // Edit mode: the client is in For again and the status reads "All changes saved".
  await page.goto(`/nutrition/plans/${saved.data.id}`);
  await expect(page.getByTestId('plan-status')).toHaveText('All changes saved');

  // The client's Nutrition tab: the plan card, the grid and the key.
  await page.goto(`/clients/${client.id}/nutrition`);
  await expect(page.getByTestId('meal-plan-name')).toContainText(name);
  await expect(page.getByTestId('plan-vs-eaten')).toBeVisible();
  await expect(page.getByTestId('plan-swaps')).toContainText('No swaps this week');

  // Edit a day: pick a meal from the plan (listed before any search) for this client only.
  await page.getByTestId('meal-plan-edit-day').click();
  const edit = page.getByRole('dialog', { name: 'Edit a day' });
  await edit.getByTestId('edit-day-meal').check();
  await expect(edit.getByTestId('edit-day-pick').first()).toBeVisible();
  await edit.getByTestId('edit-day-search-open').click();
  await expect(edit.getByTestId('edit-day-search')).toBeVisible();
  await edit.getByTestId('edit-day-pick').filter({ hasText: 'Tuna salad' }).click();
  await edit.getByTestId('edit-day-save').click();
  await expect(edit).toBeHidden();
  const asg = await admin.from('client_meal_plans').select('id').eq('plan_id', saved.data.id).single();
  const days = await admin.from('client_meal_plan_days').select('slot, items').eq('assignment_id', asg.data!.id);
  expect(days.data).toHaveLength(1);
  expect(JSON.stringify(days.data![0]!.items)).toContain('Tuna salad');

  // The Training calendar names the plan over the days on screen.
  await page.goto(`/clients/${client.id}/training`);
  await expect(page.getByTestId('calendar-plan-bar').first()).toContainText(name);
});

test('a coach saves a Zigzag template with Daily calories (no client)', async ({ page }) => {
  const name = `E2E Template ${unique()}`;
  created.planNames.push(name);
  await signInAsCoach(page);
  await page.goto('/nutrition/plans/new');
  await page.getByTestId('plan-name').fill(name);
  await page.getByTestId('plan-daily').fill('2000');
  await page.getByTestId('cell-1-Lunch').click();
  const add = page.getByRole('region', { name: 'Add lunch' });
  await add.getByRole('tab', { name: 'Quick line' }).click();
  await add.getByTestId('line-name').fill('Dal and rice');
  await add.getByTestId('line-kcal').fill('640');
  await add.getByTestId('line-add').click();
  await page.getByRole('dialog').getByLabel('Close').click();
  await expect(page.getByTestId('plan-save')).toHaveText('Save plan');
  await page.getByTestId('plan-save').click();
  await expect(page).toHaveURL(/\/nutrition\/plans$/);

  // Opened again, it still has the Daily calories and the two higher days.
  const saved = await admin.from('meal_plans').select('id').eq('workspace_id', workspaceId).eq('name', name).single();
  if (saved.error) throw saved.error;
  await page.goto(`/nutrition/plans/${saved.data.id}`);
  await expect(page.getByTestId('plan-daily')).toHaveValue('2,000');
  await expect(page.getByTestId('week-line')).toContainText('2 higher days');
});

test('phone: an error while typing in Extra does not move the box, and the tap that leaves it still lands', async ({ page }) => {
  await signInAsCoach(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/nutrition/plans/new');
  await page.getByTestId('plan-daily').fill('2000');
  await page.getByRole('button', { name: 'Zigzag', exact: true }).or(page.getByRole('radio', { name: 'Zigzag', exact: true })).first().click();
  await page.getByTestId('extra-toggle').click();
  const protein = page.getByTestId('extra-protein');
  const top = () => protein.evaluate((e) => Math.round(e.getBoundingClientRect().top + window.scrollY));
  await protein.fill('35');
  const before = await top();
  await protein.press('End');
  await page.keyboard.type('0');
  await expect(page.locator('p').filter({ hasText: '0 to 300 g' }).first()).toBeVisible();
  await page.waitForTimeout(600); // longer than the 0.4 s hold
  expect(await top()).toBe(before);
  await expect(protein).toBeFocused();
  // Leaving the box: the strip day that was tapped is chosen, and only then the box goes under the strip (18b).
  await page.getByTestId('strip-1').click({ delay: 80 });
  await expect(page.getByTestId('strip-1')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(top).toBeGreaterThan(before);
});

// A key on the closed Copy week list only moves the choice; Enter or a pick copies. The page tells them apart by time, so
// this runs with a slowed CPU, and with a page that stalls for 400 ms between the key and the list's own change.
for (const stall of [0, 400]) {
  test(`Copy week on a slow computer: a key only moves the choice, Enter and a pick copy (page stalls ${stall} ms)`, async ({ page }) => {
    test.slow(); // the CPU is slowed on purpose
    await signInAsCoach(page);
    await page.goto('/nutrition/plans/new');
    await page.getByTestId('plan-cycle').selectOption('4');
    await page.getByTestId('cell-1-Lunch').click();
    const add = page.getByRole('region', { name: 'Add lunch' });
    await add.getByRole('tab', { name: 'Quick line' }).click();
    await add.getByTestId('line-name').fill('Lentil soup');
    await add.getByTestId('line-kcal').fill('400');
    await add.getByTestId('line-add').click();
    await page.getByRole('dialog').getByLabel('Close').click();

    // A Mac opens the list on an arrow key, so there a letter moves the choice instead.
    const key = (await page.evaluate(() => navigator.platform)).startsWith('Mac') ? 'w' : 'ArrowDown';
    await page.evaluate((ms) => {
      if (ms) window.addEventListener('keydown', () => { const end = performance.now() + ms; while (performance.now() < end); });
    }, stall);
    await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: 6 });
    const copy = page.getByTestId('copy-week');
    const lunch = page.getByTestId('cell-1-Lunch');

    await copy.focus();
    await page.keyboard.press(key);
    await expect(copy).toHaveValue('2');
    await page.getByTestId('week-2').click();
    await expect(page.getByLabel('Copy week 2 to')).toBeVisible();
    await expect(lunch).not.toContainText('Lentil soup');

    await page.getByTestId('week-1').click();
    await copy.focus();
    await page.keyboard.press(key);
    await expect(copy).toHaveValue('2');
    await page.keyboard.press('Enter');
    await page.getByTestId('week-2').click();
    await expect(lunch).toContainText('Lentil soup');

    // Picked from the list a second after a key: a pick, so it copies at once.
    await page.getByTestId('week-1').click();
    await copy.focus();
    await page.keyboard.press(key);
    await expect(copy).toHaveValue('2');
    await page.waitForTimeout(1_000); // the time between the key and the pick is what is tested
    await copy.selectOption('3');
    await page.getByTestId('week-3').click();
    await expect(lunch).toContainText('Lentil soup');
  });
}
