'use server';

import { revalidatePath } from 'next/cache';
import {
  RECIPE_PHOTO_BUCKET,
  RECIPE_SEARCH_MAX_OFFSET,
  RECIPE_SEARCH_PAGE,
  parseRecipeFoodRows,
  foodFromVersionRow,
  isRateLimited,
  parseOpenedFood,
  parseRefRows,
  withLabelNumbers,
  parseSearchHits,
  recipeFieldProblems,
  saveRecipeArgs,
  type FoodHit,
  type FoodVersionRow,
  type LoggableFood,
  type RecipeCategory,
  type RecipeFoodHit,
  type RecipeLine,
  type RecipePhoto,
} from '@caltracker/shared';
import { fail, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';
import type { ErrorCode } from '@caltracker/shared';

export type RecipeInput = {
  /** Made in the browser (the photo's file names include it). */
  id: string;
  name: string;
  yieldServings: string;
  cookedWeightG: string;
  howTo: string;
  /** Optional short intro (blank = none, up to 500 characters). */
  description: string;
  categories: RecipeCategory[];
  prepMinutes: string;
  cookMinutes: string;
  ingredients: RecipeLine[];
  /** Already uploaded by the browser, or null for no photo. */
  photo: RecipePhoto | null;
  /** Old photo files the recipe no longer uses (deleted after it saves, best effort). */
  dropPaths: string[];
};

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const isUuid = (s: string) => new RegExp(`^${UUID}$`, 'i').test(s);
const MAX_SHARE_IDS = 200;

/** Files of this recipe: `{workspace}/{recipe}-{photo}.{webp|jpg}` (and the thumbnail). The database checks it again. */
function ownsFile(workspaceId: string, recipeId: string, path: string, thumb: boolean): boolean {
  if (!isUuid(workspaceId) || !isUuid(recipeId)) return false;
  const prefix = `${workspaceId}/${recipeId}-`;
  if (!path.startsWith(prefix)) return false;
  return new RegExp(`^${UUID}${thumb ? '-thumb' : ''}\\.(webp|jpg)$`).test(path.slice(prefix.length));
}

type DbError = { code?: string | null; message?: string | null } | null;

/** The plain code for a refusal of `save_recipe`: 42501 not yours, 22023 bad details, 23514 bad photo path, 54000 too many. */
function saveCode(error: NonNullable<DbError>): ErrorCode {
  if (isRateLimited(error)) return 'rate_limited';
  switch (error.code) {
    case '42501':
      return 'recipe_not_found';
    case '22023':
      return 'recipe_details_invalid';
    case '23514':
      return 'recipe_photo_failed';
    case '54000':
      return 'recipe_limit_reached';
    default:
      return 'recipe_save_failed';
  }
}

export type SaveRecipeOutcome = { ok: true; recipeId: string } | ActionFailure;

/** Creates or updates a coach recipe of this workspace. Same numbers = no new version (the database decides). Safe to repeat. */
export async function saveRecipe(input: RecipeInput): Promise<SaveRecipeOutcome> {
  const { workspaceId } = await requireCoach(); // never trust a client-supplied workspace id
  const where = 'action:recipes.saveRecipe';
  if (!isUuid(input.id) || input.ingredients.some((i) => !isUuid(i.foodVersionId))) return fail('request_invalid', where);
  if (typeof input.description !== 'string') return fail('request_invalid', where);
  if (recipeFieldProblems(input).length > 0) return fail('recipe_details_invalid', where);

  const p = input.photo;
  if (p) {
    const sizeOk = (n: number) => Number.isInteger(n) && n >= 1 && n <= 1600;
    const thumbOk = p.thumbPath === p.path.replace(/\.(webp|jpg)$/, '-thumb.$1');
    if (!ownsFile(workspaceId, input.id, p.path, false) || !thumbOk || !sizeOk(p.width) || !sizeOk(p.height)) return fail('recipe_photo_failed', where);
  }

  const supabase = await createServerSupabase();
  const { p_recipe, p_ingredients } = saveRecipeArgs(workspaceId, input.id, input, p);
  const { error } = await supabase.rpc('save_recipe', { p_recipe: p_recipe as never, p_ingredients: p_ingredients as never });
  if (error) return fail(saveCode(error), where);

  // Only this recipe's own old files (a forged list can't delete anything else).
  const drop = input.dropPaths.filter((d) => d !== p?.path && d !== p?.thumbPath && (ownsFile(workspaceId, input.id, d, false) || ownsFile(workspaceId, input.id, d, true)));
  if (drop.length > 0) {
    try {
      await supabase.storage.from(RECIPE_PHOTO_BUCKET).remove(drop);
    } catch {
      // best effort: a file left behind is private and harmless
    }
  }
  revalidatePath('/nutrition/recipes');
  return { ok: true, recipeId: input.id };
}

/** Removes a recipe: clients stop seeing it; meals they already logged from it keep their numbers. */
export async function deleteRecipe(id: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:recipes.deleteRecipe';
  if (!isUuid(id)) return fail('recipe_not_found', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('save_recipe', { p_recipe: { workspace_id: workspaceId, id, delete: true }, p_ingredients: [] });
  if (error) return fail(isRateLimited(error) ? 'rate_limited' : error.code === '42501' ? 'recipe_not_found' : 'recipe_remove_failed', where);
  revalidatePath('/nutrition/recipes');
  return { ok: true };
}

const asIds = (ids: readonly string[]): string[] | null => {
  const unique = [...new Set(ids)];
  return unique.length >= 1 && unique.length <= MAX_SHARE_IDS && unique.every(isUuid) ? unique : null;
};

export type ShareOutcome = { ok: true; count: number } | ActionFailure;

/** Shares a recipe with the picked clients. Idempotent per client and recipe: `count` is how many were new. */
export async function shareRecipe(recipeId: string, clientIds: string[]): Promise<ShareOutcome> {
  await requireCoach();
  const where = 'action:recipes.shareRecipe';
  const ids = asIds(clientIds);
  if (!isUuid(recipeId) || !ids) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('share_recipe', { p_recipe_id: recipeId, p_client_ids: ids });
  if (error) return fail(isRateLimited(error) ? 'rate_limited' : 'recipe_share_failed', where);
  revalidatePath(`/nutrition/recipes/${recipeId}`);
  return { ok: true, count: Number(data ?? 0) };
}

/** Stops sharing with the picked clients. Meals they already logged keep their numbers. */
export async function unshareRecipe(recipeId: string, clientIds: string[]): Promise<ShareOutcome> {
  await requireCoach();
  const where = 'action:recipes.unshareRecipe';
  const ids = asIds(clientIds);
  if (!isUuid(recipeId) || !ids) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('unshare_recipe', { p_recipe_id: recipeId, p_client_ids: ids });
  if (error) return fail(isRateLimited(error) ? 'rate_limited' : 'recipe_unshare_failed', where);
  revalidatePath(`/nutrition/recipes/${recipeId}`);
  return { ok: true, count: Number(data ?? 0) };
}

// ---- Ingredient search (the same sources as the phone: the coach's own foods, regional foods, USDA) ----------------

export type IngredientResults = { ok: true; foods: LoggableFood[]; usda: FoodHit[] } | ActionFailure;

const VERSION_COLUMNS = 'id, food_id, name, brand, kcal, protein_g, carbs_g, fat_g, fiber_g, sugar_g, sat_fat_g, sodium_mg, micros, servings';

/** Foods matching a name: the coach's pantry and regional foods (saved versions, ready to use), then USDA hits (opened when picked). */
export async function searchIngredients(q: string): Promise<IngredientResults> {
  const { workspaceId } = await requireCoach();
  const where = 'action:recipes.searchIngredients';
  const text = q.trim().slice(0, 60);
  if (text.length < 2) return { ok: true, foods: [], usda: [] };
  const supabase = await createServerSupabase();
  const like = `%${text.replace(/[%_\\,()]/g, ' ').trim()}%`;
  const [mine, refs, usda] = await Promise.all([
    supabase
      .from('foods')
      .select(`id, kind, food_versions!foods_current_version_fk(${VERSION_COLUMNS})`)
      .eq('kind', 'custom')
      .eq('workspace_id', workspaceId)
      .is('deleted_at', null)
      .ilike('name', like)
      .limit(10),
    supabase.rpc('search_ref_foods', { p_q: text, p_limit: 8 }),
    supabase.functions.invoke<unknown>('food-search', { body: { action: 'search', q: text } }),
  ]);
  if (mine.error && refs.error) return fail('ingredient_search_failed', where);
  const own: LoggableFood[] = [];
  for (const row of mine.data ?? []) {
    const v = row.food_versions as unknown as FoodVersionRow | null;
    if (v) own.push(foodFromVersionRow(v, 'custom'));
  }
  const found = refs.error ? [] : parseRefRows(refs.data);
  // Without these numbers (an error, or no answer in 3 seconds) the foods still show: sugar, saturated fat and sodium then stay not known, never 0.
  const label = found.length > 0 ? await supabase.from('food_versions').select('id, sugar_g, sat_fat_g, sodium_mg, micros').in('id', found.map((f) => f.versionId)).abortSignal(AbortSignal.timeout(3000)) : null;
  return { ok: true, foods: [...own, ...withLabelNumbers(found, label?.data ?? [])], usda: usda.error ? [] : parseSearchHits(usda.data) };
}

/** Saves one USDA food on the server so it has a version, and returns it ready to use as an ingredient. */
export async function openUsdaIngredient(fdcId: string): Promise<{ ok: true; food: LoggableFood } | ActionFailure> {
  await requireCoach();
  const where = 'action:recipes.openUsdaIngredient';
  if (!/^[0-9]{1,12}$/.test(fdcId)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const res = await supabase.functions.invoke<unknown>('food-search', { body: { action: 'open', fdcId: Number(fdcId) } });
  const food = res.error ? null : parseOpenedFood(res.data);
  return food ? { ok: true, food } : fail('ingredient_search_failed', where);
}

// ---- Ingredient search: the recipe form: you used before, everyday, more ------------------

export type RecipeSearchResults = { ok: true; hits: RecipeFoodHit[] } | ActionFailure;

/** One page of foods matching a name. Page 0 has all three groups; a later offset ("Show more") only "more". */
export async function searchRecipeFoods(q: string, offset = 0): Promise<RecipeSearchResults> {
  const { workspaceId } = await requireCoach();
  const where = 'action:recipes.searchRecipeFoods';
  if (!Number.isInteger(offset) || offset < 0 || offset > RECIPE_SEARCH_MAX_OFFSET) return fail('request_invalid', where);
  const text = q.trim().slice(0, 60);
  if (text.length < 2) return { ok: true, hits: [] };
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('search_recipe_foods', { p_workspace_id: workspaceId, p_q: text, p_offset: offset, p_limit: RECIPE_SEARCH_PAGE });
  if (error) return fail(isRateLimited(error) ? 'rate_limited' : 'ingredient_search_failed', where);
  return { ok: true, hits: parseRecipeFoodRows(data) };
}

/** Live USDA results for the same text, listed under "More foods" after our own rows. A failure just shows none. */
export async function searchUsdaFoods(q: string): Promise<{ ok: true; hits: FoodHit[] }> {
  await requireCoach();
  const text = q.trim().slice(0, 60);
  if (text.length < 2) return { ok: true, hits: [] };
  const supabase = await createServerSupabase();
  const res = await supabase.functions.invoke<unknown>('food-search', { body: { action: 'search', q: text } });
  return { ok: true, hits: res.error ? [] : parseSearchHits(res.data) };
}
