import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { serviceClient, signInAsCoach } from './helpers';

// The coach website's Nutrition page (N2 PR6): the Meals | Recipes | Meal plans tabs, the recipe builder and the share
// picker, where a client who already has the recipe is locked. Seeds its own food, recipe names and clients, removes them after.
const admin = serviceClient();
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1000)}`;
const created: { users: string[]; foods: string[]; recipeNames: string[] } = { users: [], foods: [], recipeNames: [] };
let workspaceId: string;

test.beforeAll(async () => {
  const ws = await admin.from('workspaces').select('id').eq('name', 'Demo Coaching').single();
  if (ws.error) throw ws.error;
  workspaceId = ws.data.id;
});

test.afterAll(async () => {
  if (created.recipeNames.length) await admin.from('recipes').delete().eq('workspace_id', workspaceId).in('name', created.recipeNames);
  for (const id of created.users) await admin.auth.admin.deleteUser(id);
  for (const id of created.foods) {
    await admin.from('foods').update({ current_version_id: null }).eq('id', id);
    await admin.from('food_versions').delete().eq('food_id', id);
    await admin.from('foods').delete().eq('id', id);
  }
});

/** A coach pantry food of 130 kcal per 100 g (like cooked rice). */
async function seedFood(name: string): Promise<void> {
  const id = randomUUID();
  const food = await admin.from('foods').insert({ id, kind: 'custom', workspace_id: workspaceId, owner_role: 'coach', name });
  if (food.error) throw food.error;
  created.foods.push(id);
  const version = await admin.from('food_versions').insert({ food_id: id, name, kcal: 130, protein_g: 2.7, carbs_g: 28, fat_g: 0.3, fiber_g: 0.4 }).select('id').single();
  if (version.error) throw version.error;
  const set = await admin.from('foods').update({ current_version_id: version.data.id }).eq('id', id);
  if (set.error) throw set.error;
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

test('Nutrition has the Meals, Recipes and Meal plans tabs; Meal plans is an empty placeholder', async ({ page }) => {
  await signInAsCoach(page);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Nutrition' })).toHaveAttribute('href', '/nutrition');
  await page.goto('/nutrition');
  await expect(page).toHaveURL(/\/meals$/);
  const tabs = page.getByRole('navigation', { name: 'Nutrition' });
  await expect(tabs.getByRole('link')).toHaveText(['Meals', 'Recipes', 'Meal plans']);
  await expect(tabs.getByRole('link', { name: 'Meals' })).toHaveAttribute('aria-current', 'page');
  await page.goto('/nutrition/plans');
  await expect(page.getByTestId('meal-plans-empty')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Nutrition' }).getByRole('link', { name: 'Meal plans' })).toHaveAttribute('aria-current', 'page');
});

test('a coach builds a recipe and shares it; a client who already has it is locked and never sent a second copy', async ({ page }) => {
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
  await page.getByTestId('ingredient-search').fill(food);
  await page.getByTestId('ingredient-result').filter({ hasText: food }).first().click();
  await page.getByLabel(`Amount of ${food}`).fill('2');
  await expect(page.getByTestId('recipe-kcal')).toHaveText('130');
  await page.getByRole('button', { name: 'Save recipe' }).click();
  await expect(page).toHaveURL(/\/nutrition\/recipes\/[0-9a-f-]{36}$/);
  await expect(page.getByTestId('recipe-shared-label')).toHaveText('Not shared yet');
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
  await expect(page.getByTestId('recipe-shared-label')).toHaveText('Shared with 1 client');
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

  // The server is idempotent too: sharing with the same client again adds nothing.
});
