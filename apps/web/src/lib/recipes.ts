// Server reads for the coach's recipes (N2 PR 6). Writes go through the save_recipe / share_recipe functions (nutrition/recipes/actions.ts).
import { RECIPE_PHOTO_BUCKET, foodFromVersionRow, normalizeRecipeCategories, parseRecipeFoodNames, type RecipeAudience, type RecipeCategory, type FoodVersionRow, type RecipeFoodName, type RecipeFormIngredient, type RecipePhoto, type ShareClient } from '@caltracker/shared';
import { createServerSupabase } from '@/lib/supabase/server';

const SIGNED_FOR_S = 3600;
const VERSION_COLUMNS = 'id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, micros, servings';

export type ListedRecipe = {
  id: string;
  name: string;
  perServing: { kcal: number; protein: number } | null;
  audience: RecipeAudience;
  categories: RecipeCategory[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  thumbUrl: string | null;
  updatedAt: string;
};

async function signed(paths: string[]): Promise<Record<string, string>> {
  const urls: Record<string, string> = {};
  if (paths.length === 0) return urls;
  const supabase = await createServerSupabase();
  const { data } = await supabase.storage.from(RECIPE_PHOTO_BUCKET).createSignedUrls(paths, SIGNED_FOR_S);
  for (const item of data ?? []) if (item.path && item.signedUrl) urls[item.path] = item.signedUrl;
  return urls;
}

/** The workspace's live coach recipes, newest edited first, with per-serving numbers and who each is for. */
export async function listRecipes(workspaceId: string): Promise<ListedRecipe[]> {
  const supabase = await createServerSupabase();
  const recipes = await supabase
    .from('recipes')
    .select('id, name, audience, categories, prep_minutes, cook_minutes, photo_thumb_path, updated_at, recipe_versions!recipes_current_version_fk(kcal, protein_g)')
    .eq('workspace_id', workspaceId)
    .eq('owner_role', 'coach')
    .is('deleted_at', null)
    .order('updated_at', { ascending: false })
    .limit(2000);
  if (recipes.error) throw new Error(`Could not load recipes: ${recipes.error.message}`);
  const urls = await signed(recipes.data.map((r) => r.photo_thumb_path).filter((p): p is string => p !== null));
  return recipes.data.map((r) => {
    const v = r.recipe_versions as unknown as { kcal: number | string; protein_g: number | string } | null;
    return {
      id: r.id,
      name: r.name,
      perServing: v ? { kcal: Number(v.kcal), protein: Number(v.protein_g) } : null,
      audience: r.audience === 'all' ? 'all' : 'picked',
      categories: normalizeRecipeCategories(r.categories),
      prepMinutes: r.prep_minutes,
      cookMinutes: r.cook_minutes,
      thumbUrl: r.photo_thumb_path ? (urls[r.photo_thumb_path] ?? null) : null,
      updatedAt: r.updated_at,
    };
  });
}

export type RecipeDetail = {
  id: string;
  name: string;
  yieldServings: number;
  cookedWeightG: number | null;
  howTo: string;
  description: string | null;
  categories: RecipeCategory[];
  prepMinutes: number | null;
  cookMinutes: number | null;
  photo: (RecipePhoto & { url: string | null }) | null;
  updatedAt: string;
  ingredients: RecipeFormIngredient[];
  /** Each ingredient's short name and detail line as the search shows them, by food version id. */
  foodNames: Record<string, RecipeFoodName>;
  clients: ShareClient[];
  sharedAt: Record<string, string>;
  audience: RecipeAudience;
};

/** One live coach recipe with its ingredients (current food versions) and every client, flagged when they already have it. */
export async function getRecipe(workspaceId: string, id: string): Promise<RecipeDetail | null> {
  const supabase = await createServerSupabase();
  const [recipe, lines, shares, members] = await Promise.all([
    supabase
      .from('recipes')
      .select('id, name, audience, yield_servings, cooked_weight_g, how_to, description, categories, prep_minutes, cook_minutes, photo_path, photo_thumb_path, photo_width, photo_height, updated_at')
      .eq('id', id)
      .eq('workspace_id', workspaceId)
      .eq('owner_role', 'coach')
      .is('deleted_at', null)
      .maybeSingle(),
    supabase
      .from('recipe_ingredients')
      .select(`position, serving_label, quantity, food_version_id, food_versions(${VERSION_COLUMNS}, foods!food_versions_food_id_fkey(kind, source_id))`)
      .eq('recipe_id', id)
      .order('position'),
    supabase.from('recipe_shares').select('client_id, created_at').eq('recipe_id', id),
    supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client'),
  ]);
  if (recipe.error) throw new Error(`Could not load the recipe: ${recipe.error.message}`);
  if (!recipe.data) return null;
  if (lines.error) throw new Error(`Could not load the ingredients: ${lines.error.message}`);
  if (shares.error) throw new Error(`Could not load who has the recipe: ${shares.error.message}`);
  if (members.error) throw new Error(`Could not load who has the recipe: ${members.error.message}`);

  const r = recipe.data;
  const ingredients: RecipeFormIngredient[] = [];
  for (const l of lines.data) {
    const v = l.food_versions as unknown as (FoodVersionRow & { foods: { kind: 'usda' | 'off' | 'custom' | 'ref'; source_id: string | null } | null }) | null;
    if (!v) continue;
    const food = foodFromVersionRow(v, v.foods?.kind ?? 'usda', undefined, v.foods?.source_id);
    ingredients.push({ foodVersionId: l.food_version_id, snapshot: food.snapshot, servingLabel: l.serving_label, quantity: Number(l.quantity) });
  }

  // The short names are only for reading: without them the recipe still opens, with names split from the full name.
  const versionIds = [...new Set(ingredients.map((i) => i.foodVersionId))];
  const names = versionIds.length > 0 ? await supabase.rpc('recipe_food_names', { p_workspace_id: workspaceId, p_version_ids: versionIds }) : null;

  const sharedAt: Record<string, string> = {};
  for (const s of shares.data) sharedAt[s.client_id] = s.created_at;
  const ids = members.data.map((m) => m.user_id);
  const profiles = ids.length > 0 ? await supabase.from('profiles').select('id, full_name').in('id', ids) : { data: [], error: null };
  if (profiles.error) throw new Error(`Could not load who has the recipe: ${profiles.error.message}`);
  const clients = profiles.data
    .map((p) => ({ id: p.id, name: p.full_name || 'Client', hasIt: p.id in sharedAt }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const urls = await signed([r.photo_path, r.photo_thumb_path].filter((p): p is string => p !== null));
  return {
    id: r.id,
    name: r.name,
    yieldServings: Number(r.yield_servings),
    cookedWeightG: r.cooked_weight_g === null ? null : Number(r.cooked_weight_g),
    howTo: r.how_to,
    description: r.description,
    categories: normalizeRecipeCategories(r.categories),
    prepMinutes: r.prep_minutes,
    cookMinutes: r.cook_minutes,
    photo: r.photo_path && r.photo_thumb_path ? { path: r.photo_path, thumbPath: r.photo_thumb_path, width: r.photo_width ?? 0, height: r.photo_height ?? 0, url: urls[r.photo_path] ?? null } : null,
    updatedAt: r.updated_at,
    ingredients,
    foodNames: names && !names.error ? parseRecipeFoodNames(names.data) : {},
    clients,
    sharedAt,
    audience: r.audience === 'all' ? 'all' : 'picked',
  };
}
