import { expect, test } from '@playwright/test';
import { deleteCoach, newCoachWithClient, signInAs, unique } from './assign-helpers';
import { serviceClient } from './helpers';

// Temporary calorie weeks: a coach gives a client other calories for two weeks, sees them on the Nutrition and Food tabs,
// and removes them again. The normal goal never changes. Its own coach and client, so no other test's rows are touched.
const admin = serviceClient();

test('a coach plans other calories for some weeks and removes them; the normal goal stays', async ({ page }) => {
  test.slow();
  const c = await newCoachWithClient(admin, 'Weeks');
  const user = await admin.auth.admin.createUser({ email: `weeks-${unique()}@example.com`, password: 'client-password-123', email_confirm: true, user_metadata: { first_name: 'Priya', last_name: 'Weeks' } });
  if (user.error) throw user.error;
  const id = user.data.user.id;
  const stretches = async () => (await admin.from('nutrition_temp_goals').select('label, calories, pattern').eq('client_id', id)).data;
  try {
    for (const r of [
      await admin.from('workspace_members').insert({ workspace_id: c.workspaceId, user_id: id, role: 'client' }),
      // The browser and the client share a day, so "today" is the same on every screen.
      await admin.from('profiles').update({ time_zone: await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone).then((z) => (z === 'UTC' ? 'Etc/GMT' : z)) }).eq('id', id),
      await admin.from('nutrition_targets').insert({ workspace_id: c.workspaceId, client_id: id, calories: 1900, protein_g: 120, carbs_g: 220, fat_g: 60 }),
      await admin.from('meals').insert({ workspace_id: c.workspaceId, client_id: id, eaten_on: await page.evaluate(() => new Intl.DateTimeFormat('en-CA').format(new Date())), eaten_at: new Date().toISOString(), name: 'Paneer bowl', calories: 2100 }),
    ]) if (r.error) throw r.error;

    await signInAs(page, c.email);
    await page.goto(`/nutrition/plans/new?assign=${id}`);
    await page.getByTestId('edit-calories').click();
    await page.getByTestId('applies-some').click();
    await expect(page.getByTestId('stretch-length')).toHaveText('14 days');
    await page.getByTestId('stretch-label').fill('Holiday');
    await page.getByTestId('stretch-goal').fill('2300');
    await page.getByTestId('stretch-save').click();
    await expect(page.getByTestId('stretch-row')).toContainText('2,300 kcal');
    expect(await stretches()).toEqual([{ label: 'Holiday', calories: 2300, pattern: 'linear' }]);

    // The same days are taken now: a second stretch over them can't be saved.
    await page.getByTestId('applies-some').click();
    const taken = await page.getByTestId('stretch-from').getAttribute('min');
    await page.getByTestId('stretch-goal').fill('2000');
    await page.getByTestId('stretch-from').fill(taken!);
    await expect(page.getByText('These dates overlap another stretch.')).toBeVisible();
    await expect(page.getByTestId('stretch-save')).toBeDisabled();

    // Food compares today with the stretch, and keeps showing the normal goal as the target.
    await expect(async () => { await page.goto(`/clients/${id}/food`); }).toPass();
    await expect(page.getByText('/ 2,300 kcal').first()).toBeVisible();
    await expect(page.getByTestId('food-targets-line')).toContainText('1,900 kcal');
    await expect(page.getByTestId('food-stretch-tag')).toContainText(/^Holiday · until \d{1,2} \w{3}$/);
    await expect(page.getByText('Normal targets')).toBeVisible();

    await expect(async () => { await page.goto(`/clients/${id}/nutrition`); }).toPass();
    await expect(page.getByTestId('energy-stretch')).toContainText('Holiday');
    await page.getByTestId('energy-stretch-edit').click();
    await expect(page.getByTestId('stretch-from')).toBeDisabled(); // it started today
    // Locked fields look locked, and the calories card keeps its tint outside the meal plan page.
    const bg = (id: string, prop: 'backgroundColor' | 'backgroundImage') => page.getByTestId(id).evaluate((e, p) => getComputedStyle(e)[p], prop);
    const grey = await bg('stretch-plan', 'backgroundColor');
    for (const id of ['stretch-from', 'stretch-label', 'stretch-goal']) expect(await bg(id, 'backgroundColor')).toBe(grey);
    expect(await bg('stretch-to', 'backgroundColor')).not.toBe(grey);
    expect(await page.locator('dialog [class*="bmrBlock"]').first().evaluate((e) => getComputedStyle(e).backgroundImage)).toContain('gradient');
    await page.getByTestId('stretch-remove').click();
    await page.getByTestId('stretch-remove-yes').click();
    await expect(page.getByTestId('stretch-row')).toHaveCount(0);
    expect(await stretches()).toEqual([]);
    const goal = await admin.from('nutrition_targets').select('calories').eq('client_id', id).single();
    expect(goal.data?.calories).toBe(1900);
  } finally {
    await admin.auth.admin.deleteUser(id);
    await deleteCoach(admin, c);
  }
});
