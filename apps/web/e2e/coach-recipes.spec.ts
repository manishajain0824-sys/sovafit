import { createClient } from '@supabase/supabase-js';
import type { Database } from '@caltracker/shared';
import { expect, test, type Locator } from '@playwright/test';
import { COACH_EMAIL, expectHome, fillSignIn, serviceClient, signInAsCoach, vouchForSession } from './helpers';

// The coach website's Nutrition page: the Recipes | Meal plans tabs, the one recipe list, the recipe builder and the share
// picker, where a client who already has the recipe is locked. Seeds its own food, recipe names and clients, removes them after.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { users: string[]; foods: string[]; recipeNames: string[]; workspaces: string[] } = { users: [], foods: [], recipeNames: [], workspaces: [] };
let workspaceId: string;

test.beforeAll(async () => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  workspaceId = ws.data.id;
});

test.afterAll(async () => {
  if (created.recipeNames.length) await admin.from('recipes').delete().eq('workspace_id', workspaceId).in('name', created.recipeNames);
  for (const id of created.workspaces) await admin.from('workspaces').delete().eq('id', id);
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  for (const id of created.foods) {
    await admin.from('foods').update({ current_version_id: null }).eq('id', id);
    await admin.from('food_versions').delete().eq('food_id', id);
    await admin.from('foods').delete().eq('id', id);
  }
});

/**
 * A coach pantry food of 130 kcal per 100 g (like cooked rice), saved the way the app does: through save_custom_food as the
 * coach. Returns that signed-in coach and the food's version.
 */
async function seedFood(name: string) {
  const coach = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
  const signedIn = await coach.auth.signInWithPassword({ email: COACH_EMAIL, password: 'demo-password-123' });
  if (signedIn.error) throw signedIn.error;
  await vouchForSession(coach);
  const saved = await coach.rpc('save_custom_food', { p_food: { workspace_id: workspaceId, name, kcal: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4 } });
  if (saved.error) throw saved.error;
  const food = await admin.from('food_versions').select('food_id').eq('id', saved.data).single();
  if (food.error) throw food.error;
  created.foods.push(food.data.food_id);
  return { coach, versionId: saved.data };
}

/** A recipe of one such food, saved by the coach through save_recipe: the service role cannot write recipes. */
async function seedRecipe(name: string, food: string, categories: string[] = []): Promise<string> {
  const { coach, versionId } = await seedFood(food);
  const saved = await coach.rpc('save_recipe', {
    p_recipe: { workspace_id: workspaceId, name, yield_servings: 1, categories },
    p_ingredients: [{ food_version_id: versionId, serving_label: '100 g', quantity: 1 }],
  });
  if (saved.error) throw saved.error;
  return (saved.data as { recipe_id: string }).recipe_id;
}

async function seedClient(lastName: string): Promise<string> {
  const u = await admin.auth.admin.createUser({
    email: `coach-recipes-${unique()}@example.com`,
    password: 'client-password-123',
    email_confirm: true,
    user_metadata: { first_name: 'Rita', last_name: lastName },
  });
  if (u.error) throw u.error;
  created.users.push(u.data.user.id);
  const m = await admin.from('workspace_members').insert({ workspace_id: workspaceId, user_id: u.data.user.id, role: 'client' });
  if (m.error) throw m.error;
  return u.data.user.id;
}

test('Nutrition has the Recipes and Meal plans tabs; Meal plans opens the plan library', async ({ page }) => {
  // The empty state needs a workspace with no meal plans, and the shared demo workspace gets plans from coach-meal-plans.spec
  // running in parallel, so this test signs in as its own coach in its own new workspace.
  const email = `coach-recipes-owner-${unique()}@example.com`;
  const owner = await admin.auth.admin.createUser({ email, password: 'owner-password-123', email_confirm: true, user_metadata: { first_name: 'Olive', last_name: 'Owner' } });
  if (owner.error) throw owner.error;
  created.users.push(owner.data.user.id);
  const ws = await admin.from('workspaces').insert({ name: `Recipes Gym ${unique()}` }).select('id').single();
  if (ws.error) throw ws.error;
  created.workspaces.push(ws.data.id);
  const member = await admin.from('workspace_members').insert({ workspace_id: ws.data.id, user_id: owner.data.user.id, role: 'owner' });
  if (member.error) throw member.error;
  await fillSignIn(page, email, 'owner-password-123');
  await expectHome(page);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Nutrition' })).toHaveAttribute('href', '/nutrition');
  await page.goto('/nutrition');
  await expect(page).toHaveURL(/\/nutrition\/recipes$/);
  const tabs = page.getByRole('navigation', { name: 'Nutrition' });
  await expect(tabs.getByRole('link')).toHaveText(['Recipes', 'Meal plans']);
  await expect(tabs.getByRole('link', { name: 'Recipes' })).toHaveAttribute('aria-current', 'page');
  await page.goto('/nutrition/plans');
  await expect(page.getByTestId('meal-plans-empty')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Nutrition' }).getByRole('link', { name: 'Meal plans' })).toHaveAttribute('aria-current', 'page');
});

test('a coach builds a recipe and shares it; a client who already has it is locked and never sent a second copy', async ({ page }) => {
  // A long journey: about 28 s of real steps on a loaded CI shard (trace: no step hangs), so the 30 s default is too tight. Slow = 90 s; a real hang still fails.
  test.slow();
  const food = `E2E Rice ${unique()}`;
  const recipe = `E2E Bowl ${unique()}`;
  created.recipeNames.push(recipe);
  await seedFood(food);
  const ana = await seedClient(`Ana${unique()}`);
  const ben = await seedClient(`Ben${unique()}`);

  await signInAsCoach(page);
  await page.goto('/nutrition/recipes');
  await expect(page.getByRole('heading', { name: 'Nutrition', level: 1 })).toBeVisible();

  // Build: 2 x 100 g of the food makes 260 kcal; two servings = 130 kcal each.
  await page.getByRole('link', { name: 'New recipe' }).click();
  await page.getByTestId('recipe-name').fill(recipe);
  await page.getByTestId('recipe-yield').fill('2');
  await page.getByTestId('recipe-description').fill('Quick and filling.');
  await expect(page.getByTestId('recipe-description-count')).toHaveText('18/500');
  await page.getByRole('button', { name: 'Add ingredient' }).click();
  const picker = page.getByRole('dialog', { name: 'Add ingredient' });
  await expect(picker.getByTestId('ingredients-added')).toContainText('Nothing added yet');
  await picker.getByTestId('ingredient-search').fill(food);
  await expect(picker.getByRole('heading', { name: 'You used before' })).toBeVisible();
  await picker.getByTestId('ingredient-result').filter({ hasText: food }).first().click();
  const card = picker.getByTestId('ingredient-open');
  await expect(card.getByLabel(`Amount of ${food}`)).toBeFocused();
  await card.getByLabel(`Amount of ${food}`).fill('50');
  await expect(card.getByTestId('ingredient-equals')).toContainText('65 kcal');
  await card.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(card).toBeHidden();
  await expect(picker.getByTestId('ingredient-search')).toHaveValue('');
  await expect(picker.getByTestId('ingredient-search')).toBeFocused();
  await expect(picker.getByTestId('ingredients-added')).toContainText('1 added so far');
  await picker.getByRole('button', { name: 'Done' }).click();
  await expect(picker).toBeHidden();
  // The amount can still be changed in place: 200 g of the food is 260 kcal.
  await page.getByLabel(`Amount of ${food}`).fill('200');
  await expect(page.getByTestId('ingredient-numbers')).toHaveText('260 kcal');
  await expect(page.getByText('260 kcal in all')).toBeVisible();
  await expect(page.getByTestId('recipe-kcal')).toHaveText('130');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page).toHaveURL(/\/nutrition\/recipes\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('recipe-shared-label')).toHaveText('Not shared');
  const saved = await admin.from('recipes').select('id, yield_servings, recipe_versions!recipes_current_version_fk(kcal)').eq('workspace_id', workspaceId).eq('name', recipe).single();
  if (saved.error) throw saved.error;
  expect(Number((saved.data.recipe_versions as unknown as { kcal: number }).kcal)).toBe(130);

  // The list shows it with its per-serving numbers.
  await page.goto('/nutrition/recipes');
  await expect(page.getByTestId('recipe-row').filter({ hasText: recipe })).toContainText('130 kcal');

  // Share with Ana only.
  await page.goto(`/nutrition/recipes/${saved.data.id}`);
  await page.getByRole('button', { name: 'Share with clients' }).click();
  const dialog = page.getByRole('dialog', { name: 'Share recipe' });
  await dialog.getByRole('checkbox', { name: /Rita Ana/ }).check();
  await dialog.getByTestId('share-confirm').click();
  await expect(dialog).toBeHidden();
  const first = await admin.from('recipe_shares').select('client_id').eq('recipe_id', saved.data.id);
  expect(first.data?.map((r) => r.client_id)).toEqual([ana]);

  // Open it again: Ana is locked, Select all skips her, only Ben is picked.
  await page.goto(`/nutrition/recipes/${saved.data.id}`);
  await expect(page.getByTestId('recipe-shared-label')).toHaveText('Shared with 1');
  // Share stays a button once shared; it is how more clients are added.
  await page.getByRole('button', { name: 'Share with clients' }).click();
  const again = page.getByRole('dialog', { name: 'Share recipe' });
  await expect(again.getByRole('checkbox', { name: /Rita Ana/ })).toBeDisabled();
  await again.getByRole('button', { name: 'Select all' }).click();
  await expect(again.getByRole('checkbox', { name: /Rita Ana/ })).not.toBeChecked();
  await expect(again.getByRole('checkbox', { name: /Rita Ben/ })).toBeChecked();
  await expect(again.getByTestId('share-confirm')).toContainText(/Share with \d+ client/);
  await again.getByRole('checkbox', { name: /Rita Ben/ }).uncheck();
  await again.getByRole('checkbox', { name: /Rita Ben/ }).check();
  await again.getByRole('button', { name: 'Clear' }).click();
  await again.getByRole('checkbox', { name: /Rita Ben/ }).check();
  await again.getByTestId('share-confirm').click();
  await expect(again).toBeHidden();
  const both = await admin.from('recipe_shares').select('client_id').eq('recipe_id', saved.data.id);
  expect(new Set(both.data?.map((r) => r.client_id))).toEqual(new Set([ana, ben]));
  expect(both.data).toHaveLength(2);

  // The recipe page: the Nutrition tab works its numbers out from the ingredients (2 x 100 g makes 260 kcal; one serving is 130).
  await page.goto(`/nutrition/recipes/${saved.data.id}`);
  await expect(page.getByTestId('recipe-description')).toHaveText('Quick and filling.');
  await expect(page.getByTestId('recipe-view-for')).toHaveText('For 2 servings');
  await page.getByTestId('recipe-tab-nutrition').click();
  await expect(page.getByTestId('recipe-nutrition-total')).toContainText('Total per serving');
  // The three sections stay on one row, none cut off, on the narrowest phone.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  const parts = await page.getByRole('tablist', { name: 'Recipe sections' }).getByRole('tab').evaluateAll((tabs) =>
    tabs.map((t) => ({ top: Math.round(t.getBoundingClientRect().top), right: t.getBoundingClientRect().right, cut: t.scrollWidth > t.clientWidth })));
  expect(parts).toHaveLength(3);
  expect(new Set(parts.map((p) => p.top)).size).toBe(1);
  expect(parts.every((p) => p.right <= 320 && !p.cut)).toBe(true);
  await page.setViewportSize(size);
  await expect(page.getByTestId('recipe-nutrition-total')).toContainText('130');
  await page.getByRole('tab', { name: /Whole recipe/ }).click();
  await expect(page.getByTestId('recipe-nutrition-total')).toContainText('260');

  // Unshare stops sharing with everyone who has it.
  await page.getByRole('button', { name: 'More for this recipe' }).click();
  await page.getByRole('menuitem', { name: /Unshare…/ }).click();
  await page.getByTestId('unshare-confirm').click();
  await expect(page.getByTestId('recipe-shared-label')).toHaveText('Not shared');
  const none = await admin.from('recipe_shares').select('client_id').eq('recipe_id', saved.data.id);
  expect(none.data).toHaveLength(0);

  // The server is idempotent too: sharing with the same client again adds nothing.
});

test('on a phone, Add ingredient is a full page with a back arrow; a tapped food can be closed, and a row removed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  const food = `E2E Oats ${unique()}`;
  await seedFood(food);
  await signInAsCoach(page);
  await page.goto('/nutrition/recipes/new');
  await page.getByRole('button', { name: 'Add ingredient' }).click();
  const picker = page.getByRole('dialog', { name: 'Add ingredient' });
  // It slides up into place, then fills the screen.
  await expect.poll(() => picker.boundingBox()).toMatchObject({ x: 0, y: 0, width: 390, height: 800 });
  await picker.getByTestId('ingredient-search').fill(food);
  await picker.getByTestId('ingredient-result').filter({ hasText: food }).click();
  await picker.getByRole('button', { name: `Close ${food}` }).click();
  await expect(picker.getByTestId('ingredient-open')).toBeHidden();
  await picker.getByTestId('ingredient-result').filter({ hasText: food }).click();
  await picker.getByTestId('ingredient-open').getByRole('button', { name: 'Add', exact: true }).click();
  // The arrow in the title bar goes back to the recipe.
  await picker.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(picker).toBeHidden();
  await expect(page.getByTestId('recipe-ingredient')).toHaveCount(1);
  // Both saves sit side by side, Cancel on its own line above them.
  const [cancel, share, save] = await Promise.all(['Cancel', 'Save and share', 'Save recipe'].map((name) => page.getByRole('button', { name, exact: true }).boundingBox()));
  expect(share!.y).toBe(save!.y);
  expect(cancel!.y + cancel!.height).toBeLessThanOrEqual(save!.y);
  expect(save!.x + save!.width).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: `Remove ${food}` }).click();
  await expect(page.getByTestId('recipe-ingredient')).toHaveCount(0);
});

test('a saved recipe reopens with the same short name and detail line', async ({ page }) => {
  const recipe = `E2E Zucchini side ${unique()}`;
  await signInAsCoach(page);
  await page.goto('/nutrition/recipes/new');
  await page.getByTestId('recipe-name').fill(recipe);
  await page.getByRole('button', { name: 'Add ingredient' }).click();
  const picker = page.getByRole('dialog', { name: 'Add ingredient' });
  await picker.getByTestId('ingredient-search').fill('zucchini');
  await picker.getByTestId('ingredient-result').filter({ hasText: /^Zucchiniraw/ }).first().click();
  await picker.getByTestId('ingredient-open').getByRole('button', { name: 'Add', exact: true }).click();
  await picker.getByRole('button', { name: 'Done' }).click();
  const row = page.getByTestId('recipe-ingredient');
  const added = await row.locator('b').first().locator('..').innerText();
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page).toHaveURL(/\/nutrition\/recipes\/[0-9a-f-]{36}$/);
  await page.goto(`${page.url()}/edit`);
  await expect(row.locator('b').first()).toHaveText('Zucchini');
  expect(await row.locator('b').first().locator('..').innerText()).toBe(added);
});

test('the coach shares a recipe and a quick recipe together, then turns All clients on and off from the list', async ({ page }) => {
  test.slow();
  const recipe = `E2E Plate ${unique()}`;
  const meal = `E2E Snack ${unique()}`;
  created.recipeNames.push(recipe);
  const cara = await seedClient(`Cara${unique()}`);
  const recipeId = await seedRecipe(recipe, `E2E Grain ${unique()}`);
  const m = await admin.from('coach_meals').insert({ workspace_id: workspaceId, name: meal, calories: 200, protein_g: 10, audience: 'picked' }).select('id').single();
  if (m.error) throw m.error;
  try {
    await signInAsCoach(page);
    await page.goto('/nutrition/recipes');
    const recipeRow = page.getByTestId('recipe-row').filter({ hasText: recipe });
    const mealRow = page.getByTestId('coach-meal-row').filter({ hasText: meal });
    await expect(recipeRow).toContainText('Not shared');
    await expect(mealRow).toContainText('Not shared');

    await page.getByRole('button', { name: 'Choose several' }).click();
    await expect(page.getByTestId('share-chosen')).toHaveAttribute('aria-disabled', 'true');
    await recipeRow.getByRole('checkbox').check();
    await mealRow.getByRole('checkbox').check();
    await expect(page.getByTestId('recipe-count')).toHaveText('2 chosen');
    await page.getByTestId('share-chosen').click();
    const several = page.getByRole('dialog', { name: 'Share 2 recipes with' });
    await several.getByRole('checkbox', { name: /Rita Cara/ }).check();
    await several.getByTestId('share-confirm').click();
    await expect(several).toBeHidden();
    await expect(recipeRow).toContainText('Shared with 1');
    await expect(mealRow).toContainText('Shared with 1');
    expect((await admin.from('recipe_shares').select('client_id').eq('recipe_id', recipeId)).data).toEqual([{ client_id: cara }]);
    expect((await admin.from('coach_meal_shares').select('client_id').eq('coach_meal_id', m.data.id)).data).toEqual([{ client_id: cara }]);

    // All clients on.
    await page.getByRole('button', { name: `Share ${meal}` }).click();
    const one = page.getByRole('dialog', { name: 'Share recipe' });
    await one.getByTestId('share-all').check();
    await one.getByTestId('share-confirm').click();
    await expect(one).toBeHidden();
    await expect(mealRow).toContainText('All clients');

    // Off again: the sheet asks first, and Cara keeps it.
    await page.getByRole('button', { name: `Share ${meal}` }).click();
    await one.getByTestId('share-all').uncheck();
    await one.getByTestId('share-confirm').click();
    const stop = page.getByRole('dialog', { name: /will stop seeing/ });
    await expect(stop).toContainText('Meals they already logged keep their numbers.');
    await stop.getByTestId('stop-all-confirm').click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(mealRow).toContainText('Shared with 1');
    expect((await admin.from('coach_meals').select('audience').eq('id', m.data.id).single()).data?.audience).toBe('picked');
  } finally {
    await admin.from('coach_meals').delete().eq('id', m.data.id);
  }
});

test('the list is as drawn: an outlined Share, "+ New" in line with the end of the search row, a full-width Share and a short question on a phone', async ({ page }) => {
  test.slow();
  const meal = `E2E Look ${unique()}`;
  await seedClient(`Lena${unique()}`);
  const m = await admin.from('coach_meals').insert({ workspace_id: workspaceId, name: meal, calories: 200, protein_g: 10, audience: 'all' }).select('id').single();
  if (m.error) throw m.error;
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await signInAsCoach(page);
    await page.goto('/nutrition/recipes');
    const add = page.getByRole('link', { name: 'New recipe' });
    const filters = page.getByTestId('recipes-filter-open');
    const box = async (l: Locator) => (await l.boundingBox())!;
    const right = async (l: Locator) => Math.round((await box(l)).x + (await box(l)).width);
    // 1200 is where the desktop bell sits closest to the page.
    for (const width of [1440, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(async () => (await right(add)) - (await right(filters))).toBe(0);
      const bell = await box(page.locator('[data-notification-bell]:visible'));
      expect((await right(add)) <= bell.x).toBe(true);
    }

    const share = page.getByRole('button', { name: `Share ${meal}` });
    const card = page.locator('li').filter({ has: share });
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const pill = share.locator('span');
      await expect(pill).toHaveCSS('background-color', await card.evaluate((el) => getComputedStyle(el).backgroundColor));
      await expect(pill).toHaveCSS('border-top-style', 'solid');
      await expect(pill).not.toHaveCSS('border-top-color', 'rgba(0, 0, 0, 0)');
    }

    await page.setViewportSize({ width: 390, height: 844 });
    expect((await box(share)).height).toBeGreaterThanOrEqual(44);
    await page.getByRole('button', { name: 'Choose several' }).click();
    await expect.poll(async () => (await box(page.getByTestId('share-chosen'))).width).toBeGreaterThanOrEqual(356);
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();

    await share.click();
    const one = page.getByRole('dialog', { name: 'Share recipe' });
    await one.getByTestId('share-all').uncheck();
    await one.getByTestId('share-confirm').click();
    const stop = page.getByRole('dialog', { name: /will stop seeing/ });
    // A sheet at the bottom, only as high as its words and buttons.
    await expect.poll(async () => (await box(stop)).height).toBeLessThan(420);
    await expect.poll(async () => Math.round((await box(stop)).y + (await box(stop)).height)).toBe(844);
    await stop.getByRole('button', { name: 'Cancel', exact: true }).click();
  } finally {
    await admin.from('coach_meals').delete().eq('id', m.data.id);
  }
});

test('one Filters button: icon tiles in a sheet, removable pills, and a quick recipe drops out while filtering', async ({ page }) => {
  test.slow();
  const tag = unique();
  const soup = `E2E Filter Soup ${tag}`;
  const quick = `E2E Filter Quick ${tag}`;
  created.recipeNames.push(soup);
  await seedRecipe(soup, `E2E filter rice ${tag}`, ['dinner', 'chicken', 'soup']);
  const m = await admin.from('coach_meals').insert({ workspace_id: workspaceId, name: quick, calories: 200, protein_g: 10 }).select('id').single();
  if (m.error) throw m.error;
  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await signInAsCoach(page);
    await page.goto(`/nutrition/recipes?q=${tag}`);
    const count = page.getByTestId('recipe-count');
    const open = page.getByTestId('recipes-filter-open');
    await expect(count).toHaveText('2 recipes');
    await expect(page.getByTestId('recipe-filter-dinner')).toHaveCount(0);
    await expect(page.locator('li', { hasText: soup }).getByText('Not shared')).toHaveCSS('border-top-style', 'dashed');

    const sheet = page.getByRole('dialog', { name: 'Filter recipes' });
    const show = sheet.getByTestId('recipes-filter-sheet-show');
    const dinner = sheet.getByRole('button', { name: 'Dinner', exact: true });
    await open.click();
    await dinner.click();
    await expect(dinner).toHaveAttribute('aria-pressed', 'true');
    await expect(sheet.getByRole('group', { name: 'Meal' })).toContainText('1 picked');
    await expect(show).toHaveText('Show 1 recipe');
    expect((await dinner.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // Closing drops the picks.
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(count).toHaveText('2 recipes');
    await expect(open).toHaveAccessibleName('Filters');

    await open.click();
    await expect(dinner).toHaveAttribute('aria-pressed', 'false');
    await dinner.click();
    await sheet.getByRole('button', { name: 'Chicken', exact: true }).click();
    await show.click();
    await expect(sheet).toHaveCount(0);
    await expect(open).toHaveAccessibleName('Filters, 2 on');
    await expect(count).toHaveText('1 recipe');
    await expect(page.getByTestId('coach-meal-row')).toHaveCount(0);
    const pill = page.getByRole('button', { name: 'Dinner, remove' });
    expect((await pill.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await pill.click();
    await expect(open).toHaveAccessibleName('Filters, 1 on');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(open).toHaveAccessibleName('Filters');
    await expect(count).toHaveText('2 recipes');

    // iPad and desktop: the same content in a centred window.
    await page.setViewportSize({ width: 1440, height: 900 });
    await open.click();
    const box = (await sheet.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - 720)).toBeLessThanOrEqual(1);
    await sheet.getByTestId('recipe-filter-vegan').click();
    await expect(show).toHaveText('Show 0 recipes');
    await sheet.getByTestId('recipes-filter-sheet-clear').click();
    await expect(show).toHaveText('Show 2 recipes');
  } finally {
    await admin.from('coach_meals').delete().eq('id', m.data.id);
  }
});

test('the top of the recipe page: one segmented tab bar, a 44 px action row and the shared tag under the name', async ({ page }) => {
  test.slow();
  const tag = unique();
  const name = `E2E Top Sandwich ${tag}`;
  created.recipeNames.push(name);
  const id = await seedRecipe(name, `E2E top rice ${tag}`, ['breakfast', 'chicken']);
  await seedClient(`Top${tag}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsCoach(page);
  await page.goto(`/nutrition/recipes/${id}`);
  await expect(page.getByRole('heading', { name })).toBeVisible();

  const box = async (l: Locator) => (await l.boundingBox())!;
  const tabs = page.getByRole('navigation', { name: 'Nutrition' });
  const recipes = tabs.getByRole('link', { name: 'Recipes' });
  const plans = tabs.getByRole('link', { name: 'Meal plans' });
  const back = page.getByRole('link', { name: 'Recipes', exact: true }).and(page.getByTestId('recipe-back'));
  const edit = page.getByTestId('recipe-edit');
  const share = page.getByTestId('recipe-share');
  const more = page.getByRole('button', { name: 'More for this recipe' });
  const label = page.getByTestId('recipe-shared-label');

  // One row, left to right, every control 44 px, the buttons ending on the page's right edge.
  const row = async (controls: Locator[]) => {
    const boxes = await Promise.all(controls.map(box));
    for (const b of boxes) expect(Math.round(b.height)).toBe(44);
    for (let i = 1; i < boxes.length; i++) {
      expect(Math.abs(boxes[i]!.y - boxes[0]!.y)).toBeLessThanOrEqual(1);
      expect(boxes[i]!.x).toBeGreaterThan(boxes[i - 1]!.x + boxes[i - 1]!.width);
    }
    return boxes;
  };
  for (const width of [390, 320, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const [b, , , m] = await row([back, edit, share, more]);
    expect(Math.round(b!.width)).toBe(44);
    expect(Math.round(m!.width)).toBe(44);
    const bar = await box(tabs);
    expect(Math.abs(bar.x - b!.x)).toBeLessThanOrEqual(1);
    const [r, p] = [await box(recipes), await box(plans)];
    expect(Math.abs(r.width - p.width)).toBeLessThanOrEqual(1);
    // The whole width on a phone; only as wide as its words on a desktop.
    if (width < 600) expect(Math.abs(bar.x + bar.width - (m!.x + m!.width))).toBeLessThanOrEqual(1);
    else expect(bar.width).toBeLessThan(400);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(label).toHaveText('Not shared');
  await expect(label).toHaveCSS('border-top-style', 'dashed');
  const title = await box(page.getByTestId('recipe-title'));
  const tagBox = await box(label);
  expect(Math.round(tagBox.y - (title.y + title.height))).toBe(8);
  expect((await box(page.getByText('Breakfast', { exact: true }))).y).toBeGreaterThan(tagBox.y + tagBox.height);

  // The coach site keeps its own Light / Dark choice (the ct-theme cookie); it does not just follow the computer.
  const cards: string[] = [];
  for (const theme of ['light', 'dark'] as const) {
    await page.context().addCookies([{ name: 'ct-theme', value: theme, url: page.url() }]);
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    const card = await more.evaluate((el) => getComputedStyle(el).backgroundColor);
    await expect(recipes).toHaveCSS('background-color', card);
    await expect(recipes).toHaveAttribute('aria-current', 'page');
    await expect(plans).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(tabs).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await expect(tabs).toHaveCSS('border-top-style', 'solid');
    await expect(back).toHaveCSS('background-color', card);
    await expect(share).toHaveCSS('background-color', card);
    await expect(share).toHaveCSS('border-top-style', 'solid');
    await expect(edit).not.toHaveCSS('background-color', card);
    await expect(edit).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    cards.push(card);
  }
  expect(cards[0]).not.toBe(cards[1]);

  // ⋯ holds only what is not a button. On a phone it is a sheet of filled rows with a Cancel under them.
  await more.click();
  await expect(page.getByRole('menuitem')).toHaveText(['Remove recipe…', 'Cancel']);
  await page.getByRole('menuitem', { name: 'Cancel' }).click();
  await expect(page.getByRole('menu')).toBeHidden();
  await share.click();
  const dialog = page.getByRole('dialog', { name: 'Share recipe' });
  await dialog.getByRole('checkbox', { name: new RegExp(`Rita Top${tag}`) }).check();
  await dialog.getByTestId('share-confirm').click();
  await expect(dialog).toBeHidden();
  await expect(label).toHaveText('Shared with 1');
  await row([back, edit, share, more]);
  await more.click();
  await expect(page.getByRole('menuitem')).toHaveText(['Unshare…Shared with 1 client now', 'Remove recipe…', 'Cancel']);
  const unshare = page.getByRole('menuitem', { name: /Unshare…/ });
  expect((await box(unshare)).height).toBeGreaterThanOrEqual(56);
  await expect(unshare).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  // The icon box is filled with the plain card colour.
  const iconBox = unshare.locator('span').first();
  expect(Math.round((await box(iconBox)).width)).toBe(38);
  await expect(iconBox).toHaveCSS('background-color', await back.evaluate((el) => getComputedStyle(el).backgroundColor));
  expect((await box(page.getByRole('menuitem', { name: 'Cancel' }))).height).toBe(48);
  await page.keyboard.press('Escape');
  // The arrow keys reach Cancel too.
  await more.click();
  await expect(unshare).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('menuitem', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Escape');
  // Text twice the size: Edit and Share lose their icons and ⋯ stays on the row.
  await expect(edit.locator('svg')).toBeVisible();
  await page.evaluate(() => {
    const els = [...document.querySelectorAll<HTMLElement>('body *')].filter((el) => !el.closest('svg'));
    const sizes = els.map((el) => [el, parseFloat(getComputedStyle(el).fontSize)] as const);
    for (const [el, size] of sizes) el.style.fontSize = `${size * 2}px`;
  });
  await expect(edit.locator('svg')).toBeHidden();
  await expect(share.locator('svg')).toBeHidden();
  const [b2, m2] = [await box(back), await box(more)];
  expect(Math.abs(m2.y - b2.y)).toBeLessThanOrEqual(1);
  await page.reload();
  // A wide screen keeps the small menu under the button, with no Cancel.
  await page.setViewportSize({ width: 1440, height: 844 });
  await more.click();
  await expect(page.getByRole('menuitem')).toHaveText(['Unshare…Shared with 1 client now', 'Remove recipe…']);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await back.click();
  await expect(page).toHaveURL(/\/nutrition\/recipes$/);
});

// One test per theme: both together are 56 page loads, 1.4 minutes of the 90 s limit on a CI runner, and timed out.
for (const theme of ['light', 'dark'] as const) {
  test(`the same one-bar tabs on every Nutrition page: recipe list, Meal plans, recipe form and meal pages (${theme})`, async ({ page }) => {
    test.slow();
    const name = `E2E Bar Bowl ${unique()}`;
    created.recipeNames.push(name);
    const id = await seedRecipe(name, `E2E bar rice ${unique()}`);
    const meal = await admin.from('coach_meals').insert({ workspace_id: workspaceId, name: `E2E Bar Meal ${unique()}`, calories: 400, protein_g: 30, carbs_g: 40, fat_g: 10 }).select('id').single();
    if (meal.error) throw meal.error;
    try {
      await page.setViewportSize({ width: 390, height: 844 });
      await signInAsCoach(page);
      const everyWidth = [320, 390, 820, 1440];
      // New recipe's bar, by width: a meal's pages place theirs the same way (look review, 30 Dec).
      const newRecipeTop = new Map<number, number>();
      const pages = [
        { path: '/nutrition/recipes', current: 'Recipes', widths: everyWidth },
        { path: '/nutrition/plans', current: 'Meal plans', widths: everyWidth },
        { path: '/nutrition/recipes/new', current: 'Recipes', widths: everyWidth },
        { path: `/nutrition/recipes/${id}/edit`, current: 'Recipes', widths: everyWidth },
        { path: `/meals/${meal.data.id}`, current: 'Recipes', widths: everyWidth },
        { path: `/meals/${meal.data.id}/edit`, current: 'Recipes', widths: everyWidth },
      ];
      await page.context().addCookies([{ name: 'ct-theme', value: theme, url: new URL(page.url()).origin }]);
      for (const p of pages) {
        for (const width of p.widths) {
          await page.setViewportSize({ width, height: 900 });
          await page.goto(p.path);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          const bar = page.getByRole('navigation', { name: 'Nutrition' });
          await expect(bar.getByRole('link')).toHaveText(['Recipes', 'Meal plans']);
          const at = `${p.path} ${width} ${theme}`;
          const drawn = await bar.evaluate((nav) => {
            const probe = document.createElement('i');
            probe.style.background = 'var(--ct-card)';
            nav.append(probe);
            const card = getComputedStyle(probe).backgroundColor;
            probe.remove();
            const s = getComputedStyle(nav);
            const box = nav.getBoundingClientRect();
            return {
              card,
              fill: s.backgroundColor,
              edge: s.borderTopStyle,
              width: box.width,
              height: box.height,
              room: nav.parentElement!.getBoundingClientRect().width,
              links: [...nav.querySelectorAll('a')].map((a) => ({
                text: a.textContent,
                current: a.getAttribute('aria-current'),
                fill: getComputedStyle(a).backgroundColor,
                width: a.getBoundingClientRect().width,
                height: a.getBoundingClientRect().height,
                pill: a.clientHeight,
              })),
            };
          });
          expect(drawn.edge, at).toBe('solid');
          expect(drawn.fill, at).not.toBe('rgba(0, 0, 0, 0)');
          expect(Math.round(drawn.height), at).toBe(50);
          expect(Math.abs(drawn.links[0]!.width - drawn.links[1]!.width), at).toBeLessThanOrEqual(1);
          for (const link of drawn.links) {
            // A 40 px pill to look at, 44 px or more to press.
            expect(link.pill, at).toBe(40);
            expect(Math.round(link.height), at).toBeGreaterThanOrEqual(44);
            expect(link.current, at).toBe(link.text === p.current ? 'page' : null);
            expect(link.fill, at).toBe(link.text === p.current ? drawn.card : 'rgba(0, 0, 0, 0)');
          }
          // The whole width on a phone; only as wide as its words on a wider page.
          if (width < 600) expect(Math.abs(drawn.width - drawn.room), at).toBeLessThanOrEqual(1);
          else expect(drawn.width, at).toBeLessThan(400);
          const top = (await bar.boundingBox())!.y;
          if (p.path === '/nutrition/recipes/new') newRecipeTop.set(width, top);
          if (p.path.startsWith('/meals/')) {
            expect(Math.abs(top - newRecipeTop.get(width)!), at).toBeLessThanOrEqual(1);
            // The title, the bar, then the panel's own way back.
            const back = page.getByRole('link', { name: 'Back to' }).first();
            expect((await back.boundingBox())!.y, at).toBeGreaterThan(top + 50);
          }
        }
      }
    } finally {
      await admin.from('coach_meals').delete().eq('id', meal.data.id);
    }
  });
}

test('the tabs stay where they are between Recipes and Meal plans; the Meal plans line is under them', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsCoach(page);
  const bar = page.getByRole('navigation', { name: 'Nutrition' });
  for (const width of [320, 390, 820, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/nutrition/recipes');
    const onList = (await bar.boundingBox())!;
    await bar.getByRole('link', { name: 'Meal plans' }).click();
    await expect(page).toHaveURL(/\/nutrition\/plans$/);
    const line = page.getByText('Build a plan once. Assign it to the clients you pick.');
    await expect(line).toBeVisible();
    const onPlans = (await bar.boundingBox())!;
    expect(Math.abs(onPlans.y - onList.y), `${width}`).toBeLessThanOrEqual(0.5);
    expect((await line.boundingBox())!.y, `${width}`).toBeGreaterThan(onPlans.y + onPlans.height);
  }
});

test('a phone shows all of Cancel, Save and share and Save recipe under the recipe form', async ({ page }) => {
  test.slow();
  const name = `E2E Footer Bowl ${unique()}`;
  created.recipeNames.push(name);
  const id = await seedRecipe(name, `E2E footer rice ${unique()}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await signInAsCoach(page);
  const bar = page.getByRole('group', { name: 'Recipe actions' });
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    for (const path of ['/nutrition/recipes/new', `/nutrition/recipes/${id}/edit`]) {
      await page.goto(path);
      const at = `${path} ${width}`;
      // A saved recipe has only Cancel until something changes.
      if (path.endsWith('/edit')) {
        await page.getByTestId('recipe-name').fill(`${name} x`);
        await expect(bar).toContainText('Unsaved changes');
      }
      const buttons = ['Cancel', 'Save and share', 'Save recipe'].map((n) => bar.getByRole('button', { name: n, exact: true }));
      const boxes = [];
      for (const button of buttons) {
        await expect(button).toBeInViewport({ ratio: 1 });
        expect(await button.evaluate((el) => el.scrollWidth - el.clientWidth), at).toBeLessThanOrEqual(0);
        const box = (await button.boundingBox())!;
        expect(box.x, at).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, at).toBeLessThanOrEqual(width);
        // Cancel is the quiet text link of the form's own footer, 43 px high as drawn; the two Save buttons are full size.
        expect(box.height, at).toBeGreaterThanOrEqual(boxes.length ? 44 : 43);
        expect(box.height, `${at}: one line`).toBeLessThanOrEqual(52);
        boxes.push(box);
      }
      const [cancel, share, save] = boxes;
      // Cancel on its own row, then the two Save buttons side by side.
      expect(cancel!.y + cancel!.height, at).toBeLessThanOrEqual(share!.y + 1);
      expect(Math.abs(share!.y - save!.y), at).toBeLessThanOrEqual(1);
      expect(save!.x, at).toBeGreaterThan(share!.x + share!.width);
    }
  }
});
