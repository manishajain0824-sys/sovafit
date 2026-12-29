// Server calls for client recipes (N2 PR7): my own recipes and the ones my coach shared with me. RLS decides what I see
// (own live recipes plus live coach recipes with a share row for me), so no filter beyond "not deleted" is needed here.
// The numbers a log stores are worked out by the server (add_meal_items); this file only reads and saves.
import { randomUUID } from 'expo-crypto';
import {
  foodFromVersionRow,
  type FoodVersionRow,
  type LoggableFood,
  RECIPE_PHOTO_BUCKET,
  clientShareTimes,
  coachMealPhotoPaths,
  isAlreadyUploaded,
  saveRecipeArgs,
  type RecipeFields,
  type RecipePhoto,
} from '@caltracker/shared';
import { compressRecipePhoto, PhotoError, type CompressedRecipePhoto } from './compress-photo';
import { FoodCallError } from './food-items-api';
import { VERSIONS_BY_ID_SELECT } from './food-queries';
import { isNetworkFailure, isNoSignal } from './network-failure';
import { RECIPE_COLUMNS, RECIPE_VERSION_COLUMNS, recipeFromRows, type RecipeItem } from './recipes-logic';
import { supabase } from './supabase';

const SIGNED_URL_SECONDS = 3600;

function toError(e: { code?: string | undefined; message?: string } | null | undefined): FoodCallError {
  return new FoodCallError(e?.code ?? null, isNetworkFailure(e), isNoSignal(e));
}

/** When I joined this workspace; null when unknown (the list then shows without it). */
async function fetchJoinedAt(userId: string, workspaceId: string): Promise<string | null> {
  const { data } = await supabase.from('workspace_members').select('created_at').eq('workspace_id', workspaceId).eq('user_id', userId).maybeSingle();
  return data?.created_at ?? null;
}

async function fetchRecipeShares(userId: string, workspaceId: string): Promise<{ id: string; at: string }[]> {
  const { data, error } = await supabase.from('recipe_shares').select('recipe_id, created_at').eq('client_id', userId).eq('workspace_id', workspaceId);
  if (error) throw toError(error);
  return data.map((s) => ({ id: s.recipe_id, at: s.created_at }));
}

/** Every recipe I can see, with its current version and (for coach recipes) when it became mine. */
export async function fetchRecipes(userId: string, workspaceId: string): Promise<RecipeItem[]> {
  const [recipes, shares, joinedAt] = await Promise.all([
    supabase.from('recipes').select(`${RECIPE_COLUMNS}, audience, shared_all_at` as const).eq('workspace_id', workspaceId).is('deleted_at', null).limit(500),
    fetchRecipeShares(userId, workspaceId),
    fetchJoinedAt(userId, workspaceId),
  ]);
  if (recipes.error) throw toError(recipes.error);
  const versionIds = recipes.data.flatMap((r) => (r.current_version_id ? [r.current_version_id] : []));
  const versions = versionIds.length === 0 ? { data: [], error: null } : await supabase.from('recipe_versions').select(RECIPE_VERSION_COLUMNS).in('id', versionIds);
  if (versions.error) throw toError(versions.error);
  const byVersion = new Map(versions.data.map((v) => [v.id, v]));
  const sharedAt = clientShareTimes(recipes.data, shares, joinedAt);
  return recipes.data.flatMap((r) => {
    const item = recipeFromRows(r, r.current_version_id ? byVersion.get(r.current_version_id) : undefined, sharedAt[r.id] ?? null);
    return item ? [item] : [];
  });
}

/** When each of my coach's Meals (quick recipes) became mine, by Meal id. */
export async function fetchMealShareTimes(userId: string, workspaceId: string): Promise<Record<string, string>> {
  const [meals, shares, joinedAt] = await Promise.all([
    supabase.from('coach_meals').select('id, audience, shared_all_at').eq('workspace_id', workspaceId).is('deleted_at', null).limit(500),
    supabase.from('coach_meal_shares').select('coach_meal_id, created_at').eq('client_id', userId).eq('workspace_id', workspaceId),
    fetchJoinedAt(userId, workspaceId),
  ]);
  if (meals.error) throw toError(meals.error);
  if (shares.error) throw toError(shares.error);
  return clientShareTimes(meals.data, shares.data.map((s) => ({ id: s.coach_meal_id, at: s.created_at })), joinedAt);
}

/** How many coach recipes (not Meals) are shared with me. */
export async function fetchCoachRecipeCount(workspaceId: string): Promise<number> {
  const { count, error } = await supabase
    .from('recipes')
    .select('id', { count: 'exact' })
    .eq('workspace_id', workspaceId)
    .eq('owner_role', 'coach')
    .is('deleted_at', null)
    .not('current_version_id', 'is', null)
    .limit(1);
  if (error) throw toError(error);
  return count ?? 0;
}

export type RecipeIngredientRow = { id: string; name: string; brand: string | null; servingLabel: string; quantity: number; grams: number; foodVersionId: string };

/** The recipe's ingredient list (the current one), in order. */
export async function fetchRecipeIngredients(recipeId: string): Promise<RecipeIngredientRow[]> {
  const { data, error } = await supabase
    .from('recipe_ingredients')
    .select('id, name, brand, serving_label, quantity, grams, food_version_id')
    .eq('recipe_id', recipeId)
    .order('position');
  if (error) throw toError(error);
  return data.map((r) => ({ id: r.id, name: r.name, brand: r.brand, servingLabel: r.serving_label, quantity: Number(r.quantity), grams: Number(r.grams), foodVersionId: r.food_version_id }));
}

/** When my coach shared recipes and Meals with me, newest first (the bell reads this; no push). */
export async function fetchShareTimes(userId: string, workspaceId: string): Promise<string[]> {
  const [recipes, shares, joinedAt, meals] = await Promise.all([
    supabase.from('recipes').select('id, audience, shared_all_at').eq('workspace_id', workspaceId).eq('owner_role', 'coach').is('deleted_at', null).limit(500),
    fetchRecipeShares(userId, workspaceId),
    fetchJoinedAt(userId, workspaceId),
    // Meals that cannot be read must not silence the recipes.
    fetchMealShareTimes(userId, workspaceId).catch((): Record<string, string> => ({})),
  ]);
  if (recipes.error) throw toError(recipes.error);
  const times = [...Object.values(clientShareTimes(recipes.data, shares, joinedAt)), ...Object.values(meals)];
  return times.sort((a, b) => Date.parse(b) - Date.parse(a));
}

/** Short-lived links to recipe photos, by path. Missing ones are left out (a plain tile shows). */
export async function recipePhotoUrls(paths: string[]): Promise<Record<string, string>> {
  if (paths.length === 0) return {};
  const { data, error } = await supabase.storage.from(RECIPE_PHOTO_BUCKET).createSignedUrls(paths, SIGNED_URL_SECONDS);
  if (error || !data) return {};
  const out: Record<string, string> = {};
  for (const item of data) if (item.path && item.signedUrl) out[item.path] = item.signedUrl;
  return out;
}

async function uploadFile(path: string, uri: string, contentType: string): Promise<void> {
  let body: ArrayBuffer;
  try {
    body = await (await fetch(uri)).arrayBuffer();
  } catch {
    throw new PhotoError("Couldn't read the photo. Please try again.");
  }
  const { error } = await supabase.storage.from(RECIPE_PHOTO_BUCKET).upload(path, body, { contentType, upsert: false });
  if (error && !isAlreadyUploaded(error)) throw new PhotoError("Couldn't upload the photo. Please try again.");
}

/** Uploads a compressed photo (full and thumbnail) under a new name and returns what save_recipe needs. */
export async function uploadRecipePhoto(workspaceId: string, recipeId: string, c: CompressedRecipePhoto): Promise<RecipePhoto> {
  const paths = coachMealPhotoPaths(workspaceId, recipeId, randomUUID(), c.ext);
  const type = c.ext === 'webp' ? 'image/webp' : 'image/jpeg';
  await uploadFile(paths.path, c.fullUri, type);
  await uploadFile(paths.thumbPath, c.thumbUri, type);
  return { path: paths.path, thumbPath: paths.thumbPath, width: c.width, height: c.height };
}

export { compressRecipePhoto };

/** Saves (or makes) my own recipe. `dropPaths` are old photo files to delete once the save worked. */
export async function saveMyRecipe(args: { workspaceId: string; id: string; fields: RecipeFields; photo: RecipePhoto | null; dropPaths: string[] }): Promise<void> {
  const { p_recipe, p_ingredients } = saveRecipeArgs(args.workspaceId, args.id, args.fields, args.photo);
  const { error } = await supabase.rpc('save_recipe', { p_recipe: p_recipe as never, p_ingredients: p_ingredients as never });
  if (error) throw toError(error);
  if (args.dropPaths.length > 0) await supabase.storage.from(RECIPE_PHOTO_BUCKET).remove(args.dropPaths).catch(() => undefined);
}

/** Removes my own recipe (meals I already logged keep their numbers). */
export async function deleteMyRecipe(workspaceId: string, id: string): Promise<void> {
  const { error } = await supabase.rpc('save_recipe', { p_recipe: { workspace_id: workspaceId, id, delete: true } as never, p_ingredients: [] as never });
  if (error) throw toError(error);
}

/** The foods behind a recipe's ingredient lines (by saved food version), for editing: their numbers and servings. */
export async function fetchIngredientFoods(versionIds: string[]): Promise<Map<string, LoggableFood>> {
  const out = new Map<string, LoggableFood>();
  if (versionIds.length === 0) return out;
  const { data, error } = await supabase.from('food_versions').select(VERSIONS_BY_ID_SELECT).in('id', versionIds);
  if (error) throw toError(error);
  for (const row of data) {
    const v = row as unknown as FoodVersionRow & { foods: { kind: 'usda' | 'off' | 'custom' | 'ref'; source_id: string | null } | null };
    out.set(v.id, foodFromVersionRow(v, v.foods?.kind ?? 'usda', undefined, v.foods?.source_id));
  }
  return out;
}
