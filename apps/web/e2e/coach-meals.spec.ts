import { randomUUID } from 'node:crypto';
import { devices, expect, test } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';

// The coach website's quick recipes (coach Meals) in the one recipe list, and their own pages: a new one, edit, remove,
// with how often clients logged each. Each test seeds its own meals (unique names) and removes them afterwards.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { meals: string[]; users: string[]; names: string[] } = { meals: [], users: [], names: [] };
/** A meal name this file uses (seeded or typed into the form), so afterAll removes only this file's meals. */
const track = (name: string) => {
  created.names.push(name);
  return name;
};
let workspaceId: string;

test.beforeAll(async () => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  workspaceId = ws.data.id;
});

test.afterAll(async () => {
  // Deleting a client removes their meals; then the coach meals can go.
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  if (created.meals.length) await admin.from('coach_meals').delete().in('id', created.meals);
  // Only this file's meals (by name): other workers' tests may still be using their own "E2E …" meals.
  if (created.names.length) {
    const left = await admin.from('coach_meals').select('id, photo_path, photo_thumb_path').eq('workspace_id', workspaceId).in('name', created.names);
    const files = (left.data ?? []).flatMap((m) => [m.photo_path, m.photo_thumb_path].filter((p): p is string => p !== null));
    if (files.length) await admin.storage.from('coach-meal-photos').remove(files);
    await admin.from('coach_meals').delete().eq('workspace_id', workspaceId).in('name', created.names);
  }
});

async function seedCoachMeal(name: string, kcal: number): Promise<string> {
  const id = randomUUID();
  const r = await admin.from('coach_meals').insert({ id, workspace_id: workspaceId, name, calories: kcal, protein_g: 35, carbs_g: 52, fat_g: 11 });
  if (r.error) throw r.error;
  created.meals.push(id);
  return id;
}

async function seedLoggedBy(coachMealId: string) {
  const u = await admin.auth.admin.createUser({
    email: `coach-meals-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Mia', last_name: `Meals${unique()}` },
  });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  const meal = await admin.from('meals').insert({
    workspace_id: workspaceId,
    client_id: u.data.user.id,
    eaten_on: new Intl.DateTimeFormat('en-CA').format(new Date()),
    name: 'Logged',
    calories: 450,
    coach_meal_id: coachMealId,
  });
  if (meal.error) throw meal.error;
}

test('the recipe list shows quick recipes and who has them; a meal page says how often it was logged', async ({ page }) => {
  const logged = track(`E2E Oats ${unique()}`);
  const fresh = track(`E2E Chili ${unique()}`);
  const loggedId = await seedCoachMeal(logged, 450);
  await seedCoachMeal(fresh, 490);
  await seedLoggedBy(loggedId);

  await signInAsCoach(page);
  // The menu links to Nutrition (its first tab is Recipes). Opened by address rather than by a click: a <Link> click that lands while Next is still
  // prefetching that page can leave the router stuck on Home (Next 16 bug, vercel/next.js#100436; seen in CI right
  // after /home loads). This test is about the list, not the menu.
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Nutrition' })).toHaveAttribute('href', '/nutrition');
  // The old Meals address leads to the one recipe list.
  await page.goto('/meals');
  await expect(page).toHaveURL(/\/nutrition\/recipes$/);
  await expect(page.getByRole('heading', { name: 'Nutrition', level: 1 })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Nutrition' }).getByRole('link', { name: 'Recipes' })).toHaveAttribute('aria-current', 'page');

  const loggedRow = page.getByTestId('coach-meal-row').filter({ hasText: logged });
  await expect(loggedRow).toContainText('450 kcal · 35 g protein');
  await expect(loggedRow).toContainText('All clients');
  const freshRow = page.getByTestId('coach-meal-row').filter({ hasText: fresh });
  await expect(freshRow).toContainText('490 kcal');

  // How often it was logged is on the meal's page.
  await loggedRow.click();
  const detail = page.getByTestId('coach-meal-detail');
  await expect(detail.getByRole('heading', { level: 1, name: logged })).toBeVisible();
  await expect(detail).toContainText('Logged 1 time');
  // Before any client logs it, the page says nothing about logging (no "Not logged yet" noise).
  await detail.getByRole('link', { name: 'Back to Recipes' }).click();
  await freshRow.click();
  await expect(detail.getByRole('heading', { level: 1, name: fresh })).toBeVisible();
  await expect(detail).not.toContainText('logged', { ignoreCase: true });
});

test('the coach adds a meal with a photo, edits it and removes it', async ({ page }) => {
  const name = track(`E2E Turkey chili ${unique()}`.slice(0, 40));
  await signInAsCoach(page);
  await page.goto('/nutrition/recipes');
  await page.getByRole('button', { name: 'New recipe' }).click();
  await page.getByRole('menuitem', { name: 'Quick recipe' }).click();
  await expect(page).toHaveURL(/\/meals\/new$/);

  const form = page.getByRole('form', { name: 'Quick recipe' });
  await form.getByLabel('Name').fill(name);
  await form.getByTestId('coach-meal-photo-input').setInputFiles('e2e/fixtures/meal.jpg');
  await expect(form.getByRole('img', { name: 'Meal photo' })).toBeVisible();
  await form.getByLabel('Calories (kcal)').fill('490');
  await form.getByLabel('Protein (g)').fill('45');
  await form.getByLabel('Carbs (g)').fill('38');
  await form.getByLabel('Fat (g)').fill('14');
  await form.getByLabel('Ingredients').fill('500 g turkey mince\n1 tin beans');
  await form.getByLabel('How to make it').fill('Brown the mince, add the rest, simmer 20 minutes.');
  await form.getByRole('button', { name: 'Save recipe' }).click();

  // Saved: the meal's own read-only page.
  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}$/);
  const detail = page.getByTestId('coach-meal-detail');
  await expect(detail.getByRole('heading', { level: 1, name })).toBeVisible();
  await expect(detail).toContainText('490 kcal');
  await expect(detail).toContainText('500 g turkey mince');
  // In the recipe list, for all clients.
  await detail.getByRole('link', { name: 'Back to Recipes' }).click();
  await expect(page).toHaveURL(/\/nutrition\/recipes$/);
  const row = page.getByTestId('coach-meal-row').filter({ hasText: name });
  await expect(row).toContainText('490 kcal · 45 g protein');
  await expect(row).toContainText('All clients');
  await expect(row.getByRole('img', { name: `${name} photo` })).toBeVisible();
  const saved = await admin.from('coach_meals').select('id, photo_path, photo_width').eq('name', name).single();
  expect(saved.data?.photo_path).toMatch(new RegExp(`^${workspaceId}/${saved.data?.id}-[0-9a-f-]{36}\\.(webp|jpg)$`));
  expect(saved.data?.photo_width).toBe(80);

  // Edit. Save shows only once something changed.
  await row.click();
  await detail.getByRole('link', { name: 'Edit' }).click();
  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}\/edit$/);
  const edit = page.getByRole('form', { name: 'Edit meal' });
  await expect(edit.getByRole('status')).toHaveText('All changes saved');
  await expect(edit.getByRole('button', { name: 'Save', exact: true })).toHaveCount(0);
  await edit.getByLabel('Calories (kcal)').fill('500');
  await expect(edit.getByRole('status')).toHaveText('Unsaved changes');
  const beforeSave = await edit.getByLabel('Name').elementHandle();
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  // The saved meal is in once the fields are drawn again from it (the form is keyed by the saved version). Typing
  // before that is wiped. The list beside the form used to show this; it is now a page of its own.
  await beforeSave.waitForElementState('hidden');
  await expect(edit.getByRole('status')).toHaveText('All changes saved');
  await expect(edit.getByLabel('Calories (kcal)')).toHaveValue('500');

  // A name that's too long is refused with a message.
  await edit.getByLabel('Name').fill('x'.repeat(41));
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(edit.getByText('Keep the name to 40 characters.')).toBeVisible();
  await edit.getByLabel('Name').fill(name);
  // Remove is never beside Save: it is on the meal's page, in ⋯.
  await expect(edit.getByRole('button', { name: /Remove meal/ })).toHaveCount(0);
  await edit.getByRole('link', { name: `Back to ${name}` }).click();
  // The list has the new numbers.
  await detail.getByRole('link', { name: 'Back to Recipes' }).click();
  await expect(row).toContainText('500 kcal · 45 g protein');
  await row.click();

  // Remove.
  await detail.getByRole('button', { name: 'More for this meal' }).click();
  await page.getByRole('menuitem', { name: 'Remove meal…' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText("Clients won't see it any more. Meals they already logged stay.");
  await dialog.getByRole('button', { name: 'Remove meal' }).click();
  await expect(page).toHaveURL(/\/nutrition\/recipes$/);
  await expect(page.getByTestId('coach-meal-row').filter({ hasText: name })).toHaveCount(0);
  const gone = await admin.from('coach_meals').select('deleted_at').eq('name', name).single();
  expect(gone.data?.deleted_at).not.toBeNull();
});

test('Cancel leaves the meal form, asking "Discard changes?" only after typing', async ({ page }) => {
  await signInAsCoach(page);
  await page.goto('/meals/new');
  const form = page.getByRole('form', { name: 'Quick recipe' });
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(page).toHaveURL(/\/nutrition\/recipes$/);

  await page.goto('/meals/new');
  await form.getByLabel('Name').fill(track(`E2E Unsaved ${unique()}`));
  await form.getByRole('button', { name: 'Cancel' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Discard changes?' });
  await expect(dialog).toContainText('Discard changes?');
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/meals\/new$/);
  await expect(form.getByLabel('Name')).not.toHaveValue('');

  await form.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('alertdialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Discard' }).click();
  await expect(page).toHaveURL(/\/nutrition\/recipes$/);
});

test('the recipe search finds a quick recipe despite a typo and keeps the text in the address', async ({ page }) => {
  const tag = unique();
  const wanted = track(`E2E Lentil soup ${tag}`);
  const other = track(`E2E Banana bread ${tag}`);
  await seedCoachMeal(wanted, 320);
  await seedCoachMeal(other, 410);
  await signInAsCoach(page);
  await page.goto('/nutrition/recipes');
  const rows = page.getByTestId('coach-meal-row');
  const search = page.getByRole('searchbox', { name: 'Search recipes' });
  await expect(rows.filter({ hasText: other })).toBeVisible();
  await search.fill(`lentl ${tag}`);
  await expect(rows.filter({ hasText: wanted })).toBeVisible();
  await expect(rows.filter({ hasText: other })).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]q=lentl/);
  // The text is kept when a meal opens, and in its edit form.
  await rows.filter({ hasText: wanted }).click();
  const detail = page.getByTestId('coach-meal-detail');
  await expect(detail.getByRole('heading', { level: 1, name: wanted })).toBeVisible();
  await detail.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByRole('form', { name: 'Edit meal' }).getByLabel('Name')).toHaveValue(wanted);
  await expect(page).toHaveURL(/\/edit\?q=lentl/);

  // Done goes back to the meal, then the list, with the search still typed in.
  await page.getByRole('form', { name: 'Edit meal' }).getByRole('link', { name: 'Done' }).click();
  await expect(page).toHaveURL(/\/meals\/[0-9a-f-]{36}\?q=lentl/);
  await detail.getByRole('link', { name: 'Back to Recipes' }).click();
  await expect(page).toHaveURL(/\/nutrition\/recipes\?q=lentl/);
  await expect(search).toHaveValue(`lentl ${tag}`);
  await expect(rows.filter({ hasText: other })).toHaveCount(0);
  // The old list address keeps the search too.
  await page.goto(`/meals?q=${encodeURIComponent(`lentl ${tag}`)}`);
  await expect(page).toHaveURL(/\/nutrition\/recipes\?q=lentl/);
  await expect(search).toHaveValue(`lentl ${tag}`);
  await expect(rows.filter({ hasText: other })).toHaveCount(0);
});

// Phones: a meal opens full screen from the recipe list.
test.describe('on an iPhone', () => {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { defaultBrowserType, ...iphone13 } = devices['iPhone 13'];
  test.use({ ...iphone13 });

  test('a tap on a meal opens its page full screen; Edit has Save in a bottom bar; ⋯ removes it', async ({ page }) => {
    test.slow();
    const name = track(`E2E Phone wrap ${unique()}`.slice(0, 40));
    const id = await seedCoachMeal(name, 520);
    await signInAsCoach(page);
    await page.goto('/nutrition/recipes');
    const row = page.getByTestId('coach-meal-row').filter({ hasText: name });
    await expect(row).toContainText('520 kcal');
    await row.click();

    await expect(page).toHaveURL(new RegExp(`/meals/${id}$`));
    const detail = page.getByTestId('coach-meal-detail');
    await expect(detail.getByRole('heading', { level: 1, name })).toBeVisible();
    // Full screen: the list is gone; "‹ Recipes" is at the top.
    await expect(page.getByRole('list', { name: 'Recipes' })).toBeHidden();
    await expect(detail.getByRole('link', { name: 'Back to Recipes' })).toBeInViewport();

    await detail.getByRole('link', { name: 'Edit' }).click();
    const form = page.getByRole('form', { name: 'Edit meal' });
    await expect(form.getByLabel('Name')).toHaveValue(name);
    // The bottom bar replaces the tab bar.
    await expect(page.getByRole('navigation', { name: 'Tabs' })).toBeHidden();
    await expect(form.getByRole('link', { name: 'Done' })).toBeInViewport({ ratio: 1 });
    await form.getByLabel('Calories (kcal)').fill('530');
    await expect(form.getByRole('button', { name: 'Save', exact: true })).toBeInViewport({ ratio: 1 });
    await form.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(form.getByRole('status')).toHaveText('All changes saved');
    await expect(form.getByRole('status')).toBeInViewport();
    await expect.poll(async () => (await admin.from('coach_meals').select('calories').eq('id', id).single()).data?.calories).toBe(530);

    await form.getByRole('link', { name: 'Done' }).click();
    await expect(page).toHaveURL(new RegExp(`/meals/${id}$`));
    await expect(detail).toContainText('530 kcal');
    await detail.getByRole('link', { name: 'Back to Recipes' }).click();
    await expect(page).toHaveURL(/\/nutrition\/recipes$/);
    await expect(page.getByRole('heading', { name: 'Nutrition', level: 1 })).toBeVisible();

    // The phone's Back gesture works too: open again, go back.
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/meals/${id}$`));
    await page.goBack();
    await expect(page).toHaveURL(/\/nutrition\/recipes$/);
    await expect(row).toBeVisible();

    await row.click();
    await detail.getByRole('button', { name: 'More for this meal' }).click();
    await page.getByRole('menuitem', { name: 'Remove meal…' }).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('Remove “');
    await dialog.getByRole('button', { name: 'Remove meal' }).click();
    await expect(page).toHaveURL(/\/nutrition\/recipes$/);
    await expect(page.getByTestId('coach-meal-row').filter({ hasText: name })).toHaveCount(0);
  });

  test('‹ Recipes goes back to the search the coach had typed', async ({ page }) => {
    const tag = unique();
    const wanted = track(`E2E Phone oats ${tag}`);
    const other = track(`E2E Phone toast ${tag}`);
    await seedCoachMeal(wanted, 300);
    await seedCoachMeal(other, 250);
    await signInAsCoach(page);
    await page.goto(`/nutrition/recipes?q=${encodeURIComponent(`oats ${tag}`)}`);
    const rows = page.getByTestId('coach-meal-row');
    await expect(rows.filter({ hasText: other })).toHaveCount(0);
    await rows.filter({ hasText: wanted }).click();
    const detail = page.getByTestId('coach-meal-detail');
    await expect(detail.getByRole('heading', { level: 1, name: wanted })).toBeVisible();
    await detail.getByRole('link', { name: 'Back to Recipes' }).click();
    await expect(page).toHaveURL(/\/nutrition\/recipes\?q=oats/);
    await expect(page.getByRole('searchbox', { name: 'Search recipes' })).toHaveValue(`oats ${tag}`);
    await expect(rows.filter({ hasText: wanted })).toBeVisible();
    await expect(rows.filter({ hasText: other })).toHaveCount(0);
  });

  test('+ New, Quick recipe opens an empty full-screen form, and Back leaves it', async ({ page }) => {
    await signInAsCoach(page);
    await page.goto('/nutrition/recipes');
    await page.getByRole('button', { name: 'New recipe' }).click();
    await page.getByRole('menuitem', { name: 'Quick recipe' }).click();
    await expect(page).toHaveURL(/\/meals\/new$/);
    const form = page.getByRole('form', { name: 'Quick recipe' });
    await expect(form.getByLabel('Name')).toHaveValue('');
    await expect(form.getByLabel('Name')).toBeInViewport();
    // Can't save yet, and says why; still reachable in the bottom bar.
    const saveButton = form.getByRole('button', { name: 'Save recipe' });
    await expect(saveButton).toBeInViewport({ ratio: 1 });
    await expect(saveButton).toHaveAttribute('aria-disabled', 'true');
    await expect(saveButton).toHaveAccessibleDescription('Give the meal a name first');
    await expect(page.getByRole('list', { name: 'Recipes' })).toBeHidden();

    // Back with something typed asks first, like Cancel.
    await form.getByLabel('Name').fill(track(`E2E Unsaved ${unique()}`));
    // The phone's own Back asks too, and Keep editing stays on the form.
    await page.goBack();
    await page.getByRole('alertdialog', { name: 'Discard changes?' }).getByRole('button', { name: 'Keep editing' }).click();
    await expect(page).toHaveURL(/\/meals\/new$/);
    await expect(form.getByLabel('Name')).not.toHaveValue('');
    await form.getByRole('link', { name: 'Back to Recipes' }).click();
    const dialog = page.getByRole('alertdialog', { name: 'Discard changes?' });
    await expect(dialog).toContainText('Discard changes?');
    await dialog.getByRole('button', { name: 'Discard' }).click();
    await expect(page).toHaveURL(/\/nutrition\/recipes$/);
    await expect(page.getByRole('heading', { name: 'Nutrition', level: 1 })).toBeVisible();
  });
});
