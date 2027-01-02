// Shopping list (screen 6). Reads the week's plan and what it points at (recipe versions, their ingredients, coach meals:
// all readable by the client under the existing RLS), and reads and writes the client's own shopping_lists /
// shopping_list_items / shopping_list_recipes rows directly under RLS (client-only; a coach gets no rows).
import { addDays, type EntryBookRef, type IsoDate, type NewOwnItem, type RecipeEntry, type ShoppingRecipe } from '@caltracker/shared';
import { FoodCallError } from './food-items-api';
import { fetchPlanData } from './meal-plan-api';
import type { PlanData } from './meal-plan-logic';
import { isNetworkFailure, isNoSignal } from './network-failure';
import type { ShoppingItemRow, ShoppingListRow } from './shopping-logic';
import { supabase } from './supabase';

function toError(e: { code?: string | undefined; message?: string } | null | undefined): FoodCallError {
  return new FoodCallError(e?.code ?? null, isNetworkFailure(e), isNoSignal(e));
}

const LIST_COLUMNS = 'id, kind, name, week_start, created_at';
const ITEM_COLUMNS = 'id, list_id, source, name, amount, plan_key, checked, created_at';

/** The plan that covers any day of the week from `monday` (the latest one starting in or before it), with that week's changes. */
export async function fetchWeekPlan(userId: string, workspaceId: string, monday: IsoDate): Promise<PlanData | null> {
  const sunday = addDays(monday, 6);
  const a = await supabase
    .from('client_meal_plans')
    .select('starts_on')
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .lte('starts_on', sunday)
    .gte('ends_on', monday)
    .order('starts_on', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (a.error) throw toError(a.error);
  if (!a.data) return null;
  const day = a.data.starts_on > monday ? a.data.starts_on : monday;
  return fetchPlanData(userId, workspaceId, day, monday, sunday);
}

/** Recipe versions (by id) with their recipes' current ingredients and yield, and coach meals' ingredient text (by id). Unreadable ones are left out. */
export async function fetchShoppingSources(versionIds: string[], coachMealIds: string[]): Promise<{ recipes: Record<string, ShoppingRecipe>; coachMeals: Record<string, string> }> {
  const [versions, meals] = await Promise.all([
    versionIds.length ? supabase.from('recipe_versions').select('id, recipe_id, total_grams, yield_servings, kcal').in('id', versionIds) : null,
    coachMealIds.length ? supabase.from('coach_meals').select('id, ingredients').in('id', coachMealIds) : null,
  ]);
  if (versions?.error) throw toError(versions.error);
  if (meals?.error) throw toError(meals.error);
  const vrows = versions?.data ?? [];
  const recipeIds = [...new Set(vrows.map((v) => v.recipe_id))];
  const cur = recipeIds.length ? await supabase.from('recipes').select('id, yield_servings, current:recipe_versions!recipes_current_version_fk(kcal, yield_servings)').in('id', recipeIds) : null;
  if (cur?.error) throw toError(cur.error);
  // The recipe's current version comes embedded in the same read (recipes.current_version_id), so no extra round trip.
  const curOf = new Map((cur?.data ?? []).map((r) => [r.id, r]));
  const ing = recipeIds.length ? await supabase.from('recipe_ingredients').select('recipe_id, name, grams, serving_label, position').in('recipe_id', recipeIds).order('position').limit(60 * recipeIds.length) : null;
  if (ing?.error) throw toError(ing.error);
  const recipes: Record<string, ShoppingRecipe> = {};
  for (const v of vrows) {
    const current = curOf.get(v.recipe_id);
    const currentVersion = current?.current ?? null;
    recipes[v.id] = {
      totalGrams: Number(v.total_grams),
      yieldServings: Number(v.yield_servings),
      plannedKcal: Number(v.kcal),
      currentYieldServings: current ? Number(current.yield_servings) : Number(v.yield_servings),
      ...(currentVersion ? { currentKcal: Number(currentVersion.kcal) } : {}),
      ingredients: (ing?.data ?? []).filter((i) => i.recipe_id === v.recipe_id).map((i) => ({ name: i.name, grams: Number(i.grams), servingLabel: i.serving_label })),
    };
  }
  const coachMeals: Record<string, string> = {};
  for (const m of meals?.data ?? []) coachMeals[m.id] = m.ingredients;
  return { recipes, coachMeals };
}

/** My own lists in this workspace and this week's plan list (if it was ever written to), with their items. */
export async function fetchMyLists(userId: string, workspaceId: string, monday: IsoDate): Promise<{ lists: ShoppingListRow[]; items: ShoppingItemRow[] }> {
  const l = await supabase
    .from('shopping_lists')
    .select(LIST_COLUMNS)
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .or(`kind.eq.own,week_start.eq.${monday}`)
    .order('created_at');
  if (l.error) throw toError(l.error);
  const lists = l.data as ShoppingListRow[];
  if (lists.length === 0) return { lists, items: [] };
  const i = await supabase.from('shopping_list_items').select(ITEM_COLUMNS).in('list_id', lists.map((x) => x.id)).limit(200 * lists.length);
  if (i.error) throw toError(i.error);
  return { lists, items: i.data as ShoppingItemRow[] };
}

/** The week's plan list row, made on the first write (a second phone making it at the same moment is fine: read it back). */
export async function ensurePlanList(userId: string, workspaceId: string, monday: IsoDate): Promise<ShoppingListRow> {
  const ins = await supabase.from('shopping_lists').insert({ client_id: userId, workspace_id: workspaceId, kind: 'plan', week_start: monday }).select(LIST_COLUMNS).single();
  if (!ins.error) return ins.data as ShoppingListRow;
  if (ins.error.code !== '23505') throw toError(ins.error);
  const got = await supabase.from('shopping_lists').select(LIST_COLUMNS).eq('client_id', userId).eq('workspace_id', workspaceId).eq('kind', 'plan').eq('week_start', monday).single();
  if (got.error) throw toError(got.error);
  return got.data as ShoppingListRow;
}

export async function createList(userId: string, workspaceId: string, name: string): Promise<ShoppingListRow> {
  const { data, error } = await supabase.from('shopping_lists').insert({ client_id: userId, workspace_id: workspaceId, kind: 'own', name: name.trim() }).select(LIST_COLUMNS).single();
  if (error) throw toError(error);
  return data as ShoppingListRow;
}

export async function renameList(id: string, name: string): Promise<void> {
  const { error } = await supabase.from('shopping_lists').update({ name: name.trim() }).eq('id', id);
  if (error) throw toError(error);
}

export async function deleteList(id: string): Promise<void> {
  const { error } = await supabase.from('shopping_lists').delete().eq('id', id);
  if (error) throw toError(error);
}

/** Ticks a plan line: updates its saved row, or saves one (a row saved meanwhile by another phone is updated instead). */
export async function tickPlanLine(listId: string, planKey: string, name: string, checked: boolean): Promise<ShoppingItemRow> {
  const ins = await supabase.from('shopping_list_items').insert({ list_id: listId, source: 'plan', plan_key: planKey, name, checked }).select(ITEM_COLUMNS).single();
  if (!ins.error) return ins.data as ShoppingItemRow;
  if (ins.error.code !== '23505') throw toError(ins.error);
  const up = await supabase.from('shopping_list_items').update({ checked }).eq('list_id', listId).eq('plan_key', planKey).select(ITEM_COLUMNS).single();
  if (up.error) throw toError(up.error);
  return up.data as ShoppingItemRow;
}

export async function updateItem(id: string, patch: { checked?: boolean; amount?: string | null }): Promise<void> {
  const { error } = await supabase.from('shopping_list_items').update(patch).eq('id', id);
  if (error) throw toError(error);
}

export async function deleteItem(id: string): Promise<void> {
  const { error } = await supabase.from('shopping_list_items').delete().eq('id', id);
  if (error) throw toError(error);
}

/** Add items: one insert, so all of them are added or none. */
export async function addOwnItems(rows: NewOwnItem[]): Promise<ShoppingItemRow[]> {
  const { data, error } = await supabase.from('shopping_list_items').insert(rows).select(ITEM_COLUMNS);
  if (error) throw toError(error);
  return data as ShoppingItemRow[];
}

/** A recipe on a list, as saved: only "recipe X at N servings". */
export type ListRecipe = RecipeEntry & { listId: string };
export type EntryRecipes = { book: EntryBookRef[]; versions: Record<string, ShoppingRecipe> };

/**
 * The added recipes as they are now: name, current version and ingredients. Read by recipe id, so it needs no meal plan.
 * A recipe the client can no longer read is left out.
 */
export async function fetchEntryRecipes(recipeIds: readonly string[]): Promise<EntryRecipes> {
  if (recipeIds.length === 0) return { book: [], versions: {} };
  const r = await supabase.from('recipes').select('id, name, current_version_id').in('id', [...recipeIds]).is('deleted_at', null);
  if (r.error) throw toError(r.error);
  const book = r.data.flatMap((x) => (x.current_version_id ? [{ recipeId: x.id, versionId: x.current_version_id, name: x.name }] : []));
  const { recipes } = await fetchShoppingSources(book.map((b) => b.versionId), []);
  return { book, versions: recipes };
}

/** The recipes on the given lists, and what their lines are worked out from. */
export async function fetchListRecipes(listIds: readonly string[]): Promise<EntryRecipes & { entries: ListRecipe[] }> {
  if (listIds.length === 0) return { entries: [], book: [], versions: {} };
  const { data, error } = await supabase.from('shopping_list_recipes').select('list_id, recipe_id, servings').in('list_id', [...listIds]).order('created_at');
  if (error) throw toError(error);
  const entries = data.map((x) => ({ listId: x.list_id, recipeId: x.recipe_id, servings: Number(x.servings) }));
  return { entries, ...(await fetchEntryRecipes([...new Set(entries.map((e) => e.recipeId))])) };
}

/** Adds a recipe to a list, or replaces its servings; in the same transaction the ticks of `untick` (its lines) are cleared. */
export async function setListRecipe(listId: string, recipeId: string, servings: number, untick: readonly string[]): Promise<void> {
  const { error } = await supabase.rpc('set_shopping_recipe', { p_list: listId, p_recipe: recipeId, p_servings: servings, p_untick: [...untick] });
  if (error) throw toError(error);
}

export async function removeListRecipe(listId: string, recipeId: string): Promise<void> {
  const { error } = await supabase.from('shopping_list_recipes').delete().eq('list_id', listId).eq('recipe_id', recipeId);
  if (error) throw toError(error);
}
