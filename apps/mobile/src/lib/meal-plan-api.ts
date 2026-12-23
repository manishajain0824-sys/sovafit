// N4 PR4: reads the client's meal plan (RLS: only my own assignment, its version and day changes) and calls the plan RPCs
// (log_planned_item, swap_planned_item, pick_from_recipe_book, clear_meal_plan_choice, meal_plan_recipe_book). All of them need a
// signal. Swap and Pick only store the client's choice; log_planned_item logs it.
// Plan versions never change, so a version's items are kept in memory once read.
import type { IsoDate } from '@caltracker/shared';
import { FoodCallError } from './food-items-api';
import { cachedMedia, rememberMedia } from './recipe-media-cache';
import { recipePhotoUrls } from './recipes-api';
import { ITEM_COLUMNS, bookFromRow, recipeMediaFromRows, type RecipeMedia, choiceFromRow, itemFromRow, overrideFromRow, type BookRecipe, type ChoiceRow, type EatenRow, type ItemRow, type MobilePlanItem, type OverrideRow, type PlanData } from './meal-plan-logic';
import { isNetworkFailure, isNoSignal } from './network-failure';
import { supabase } from './supabase';

function toError(e: { code?: string | undefined; message?: string } | null | undefined): FoodCallError {
  return new FoodCallError(e?.code ?? null, isNetworkFailure(e), isNoSignal(e));
}

const versionItems = new Map<string, MobilePlanItem[]>();

/** Picture link and minutes for the recipe items of a plan. Best effort: any failure leaves the plain text layout. */
export async function fetchRecipeMedia(userId: string, versionIds: string[], now: number = Date.now()): Promise<Record<string, RecipeMedia>> {
  const ids = [...new Set(versionIds)];
  const out: Record<string, RecipeMedia> = {};
  const missing: string[] = [];
  for (const id of ids) {
    const hit = cachedMedia(userId, id, now);
    if (hit) out[id] = hit;
    else missing.push(id);
  }
  if (missing.length === 0) return out;
  try {
    // recipes has two links to recipe_versions (this version's recipe, and the recipe's current version): name the first.
    const { data, error } = await supabase.from('recipe_versions').select('id, recipe_id, recipes!recipe_versions_recipe_id_fkey(photo_thumb_path, prep_minutes, cook_minutes)').in('id', missing);
    if (error || !data) return out;
    const rows = recipeMediaFromRows(data);
    const urls = await recipePhotoUrls([...new Set(Object.values(rows).flatMap((m) => (m.thumbPath ? [m.thumbPath] : [])))]);
    for (const [id, m] of Object.entries(rows)) {
      const media = { photoUrl: m.thumbPath ? (urls[m.thumbPath] ?? null) : null, minutes: m.minutes, recipeId: m.recipeId };
      out[id] = media;
      // A photo that failed to sign is not remembered, so the next read tries again.
      if (!m.thumbPath || media.photoUrl) rememberMedia(userId, id, media, now);
    }
  } catch {
    // keep what the cache gave
  }
  return out;
}

/**
 * My plan around `day`: the assignment covering that day (an early-ended one still covers its days) with its items and
 * the coach's day changes and my own swap / pick choices for the Monday-first week of `from`..`to`. Null when no plan covers the day.
 */
export async function fetchPlanData(userId: string, workspaceId: string, day: IsoDate, from: IsoDate = day, to: IsoDate = day): Promise<PlanData | null> {
  const a = await supabase
    .from('client_meal_plans')
    .select('id, version_id, starts_on, ends_on, meal_plans(name), meal_plan_versions(cycle_weeks)')
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .lte('starts_on', day)
    .gte('ends_on', day)
    .order('starts_on', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (a.error) throw toError(a.error);
  if (!a.data) return null;
  const row = a.data;
  let items = versionItems.get(row.version_id);
  const [fetched, overrides, choices] = await Promise.all([
    items ? Promise.resolve(null) : supabase.from('meal_plan_items').select(ITEM_COLUMNS).eq('version_id', row.version_id).limit(400),
    supabase.from('client_meal_plan_days').select('day, slot, cleared, items').eq('assignment_id', row.id).gte('day', from).lte('day', to),
    supabase.from('client_meal_plan_choices').select('day, slot, kind, plan_item_id, item, picks').eq('assignment_id', row.id).gte('day', from).lte('day', to),
  ]);
  if (fetched) {
    if (fetched.error) throw toError(fetched.error);
    items = (fetched.data as unknown as ItemRow[]).flatMap((r) => itemFromRow(r) ?? []);
    versionItems.set(row.version_id, items);
  }
  if (overrides.error) throw toError(overrides.error);
  if (choices.error) throw toError(choices.error);
  const media = await fetchRecipeMedia(userId, (items ?? []).flatMap((i) => (i.recipeVersionId ? [i.recipeVersionId] : [])));
  return {
    media,
    assignment: {
      id: row.id,
      name: (row.meal_plans as unknown as { name: string } | null)?.name ?? 'Meal plan',
      versionId: row.version_id,
      cycleWeeks: (row.meal_plan_versions as unknown as { cycle_weeks: number } | null)?.cycle_weeks ?? 1,
      startsOn: row.starts_on,
      endsOn: row.ends_on,
    },
    items: items ?? [],
    overrides: (overrides.data as unknown as OverrideRow[]).flatMap((o) => overrideFromRow(o) ?? []),
    choices: (choices.data as unknown as ChoiceRow[]).flatMap((c) => choiceFromRow(c) ?? []),
  };
}

/** My meals from `from` to `to` (a meal belongs to its own eaten_on day). */
export async function fetchEatenRows(userId: string, workspaceId: string, from: IsoDate, to: IsoDate = from): Promise<EatenRow[]> {
  const { data, error } = await supabase
    .from('meals')
    .select('id, name, eaten_at, eaten_on, meal_type, calories, protein_g, carbs_g, fat_g, plan_item_id, meal_items(name, position)')
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .gte('eaten_on', from)
    .lte('eaten_on', to)
    .order('eaten_at')
    .order('id');
  if (error) throw toError(error);
  return data.map((m) => ({ id: m.id, name: m.name, eatenAt: m.eaten_at, eatenOn: m.eaten_on, mealType: m.meal_type, planItemId: m.plan_item_id, itemNames: [...m.meal_items].sort((a, b) => a.position - b.position).map((i) => i.name), kcal: Number(m.calories ?? 0), protein: Number(m.protein_g ?? 0), carbs: Number(m.carbs_g ?? 0), fat: Number(m.fat_g ?? 0) }));
}

/**
 * "Log this": logs the slot's choice (a swap: its chosen meal's id; picks: the pick item's id) or the planned meal, for `day`
 * at the meal's usual time (the server picks it). Today or past only. Always sends `slot`. `mealId` repeats safely.
 */
export async function logPlannedItem(a: { mealId: string; assignmentId: string; day: IsoDate; itemId: string; slot: string }): Promise<void> {
  const { error } = await supabase.rpc('log_planned_item', { p_meal_id: a.mealId, p_assignment_id: a.assignmentId, p_day: a.day, p_plan_item_id: a.itemId, p_slot: a.slot });
  if (error) throw toError(error);
}

/** "Swap": choose another meal of the plan for this day and slot (saved, nothing logged; the coach gets one bell line). Any day of the plan. */
export async function swapPlannedItem(a: { assignmentId: string; day: IsoDate; slot: string; itemId: string }): Promise<void> {
  const { error } = await supabase.rpc('swap_planned_item', { p_assignment_id: a.assignmentId, p_day: a.day, p_slot: a.slot, p_plan_item_id: a.itemId });
  if (error) throw toError(error);
}

/** Confirm picks for one recipe-book slot (saved, nothing logged). Any day of the plan; a repeat replaces the earlier picks. */
export async function pickFromBook(a: { assignmentId: string; day: IsoDate; itemId: string; picks: { recipe_id: string; servings: number }[] }): Promise<void> {
  const { error } = await supabase.rpc('pick_from_recipe_book', { p_assignment_id: a.assignmentId, p_day: a.day, p_plan_item_id: a.itemId, p_picks: a.picks });
  if (error) throw toError(error);
}

/** Undo: back to what the coach planned for this day and slot. No choice is fine. */
export async function clearPlanChoice(a: { assignmentId: string; day: IsoDate; slot: string }): Promise<void> {
  const { error } = await supabase.rpc('clear_meal_plan_choice', { p_assignment_id: a.assignmentId, p_day: a.day, p_slot: a.slot });
  if (error) throw toError(error);
}

export async function fetchRecipeBook(assignmentId: string): Promise<BookRecipe[]> {
  const { data, error } = await supabase.rpc('meal_plan_recipe_book', { p_assignment_id: assignmentId });
  if (error) throw toError(error);
  return data.map((r) => bookFromRow(r as never));
}
