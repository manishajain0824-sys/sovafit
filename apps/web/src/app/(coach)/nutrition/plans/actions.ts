'use server';

import { revalidatePath } from 'next/cache';
import { findBannedWord, validateMealPlan, type MealPlanSlot, type PlanMacros } from '@caltracker/shared';
import { fail, failFor, type ActionFailure } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { dayTargetsValid, type DayTargetsPayload } from '@/lib/meal-plan-week';
import { toItemPayload, toPlanItems, toSavePlan, type BuilderItem, type NewItem } from '@/lib/meal-plan-builder';
import { createServerSupabase } from '@/lib/supabase/server';
import { FOOD_NOTES_COLUMNS } from '@/lib/food-notes-view';
import type { FoodNotesData } from '@/lib/nutrition';
import { calorieFigures, type CalorieFigures } from '@/lib/client-calories';
import { loadEnergy } from '@/lib/energy';
import { listAssignClients, type AssignClient } from '@/lib/meal-plans';
import { IsoDateSchema, type ErrorCode } from '@caltracker/shared';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const isUuid = (s: string) => new RegExp(`^${UUID}$`, 'i').test(s);
const isDate = (s: string) => IsoDateSchema.safeParse(s).success;
const SLOTS: readonly string[] = ['Breakfast', 'Lunch', 'Dinner', 'Snack'];

type DbError = { code?: string | null; message?: string | null; hint?: string | null } | null;

/** The plain code for a refusal of a meal plan function: 42501 not yours, 22023 bad details (banned_word hint = a word that is not allowed), 54000 too many. */
function planCode(error: NonNullable<DbError>, fallback: ErrorCode, where: string): ActionFailure {
  switch (error.code) {
    case '42501':
      return failFor(error, fallback === 'meal_plan_save_failed' ? 'meal_plan_not_found' : fallback, where);
    case '22023':
      return fail(error.hint === 'banned_word' ? 'meal_plan_word_not_allowed' : 'meal_plan_invalid', where);
    case '54000':
      return fail('meal_plan_limit_reached', where);
    default:
      return failFor(error, fallback, where);
  }
}

export type PlanInput = { id: string | null; name: string; note: string; cycleWeeks: number; items: BuilderItem[]; dayTargets?: DayTargetsPayload | Record<string, never> };
export type SavePlanOutcome = { ok: true; planId: string; versionId: string | null } | ActionFailure;

/** Saves a plan: new items make a new version (clients already on the plan keep theirs until it is assigned again). */
export async function saveMealPlan(input: PlanInput): Promise<SavePlanOutcome> {
  const { workspaceId } = await requireCoach(); // never trust a client-supplied workspace id
  const where = 'action:mealPlans.saveMealPlan';
  if (input.id !== null && !isUuid(input.id)) return fail('request_invalid', where);
  if (input.items.some((i) => i.refId !== null && !isUuid(i.refId))) return fail('request_invalid', where);
  const word = [input.name, input.note, ...input.items.map((i) => i.name)].some((t) => findBannedWord(t) !== null);
  if (word) return fail('meal_plan_word_not_allowed', where);
  const checked = validateMealPlan({ name: input.name, note: input.note, cycleWeeks: input.cycleWeeks, items: toPlanItems(input.items.filter((i) => i.week <= input.cycleWeeks)) });
  if (checked.errors.length > 0) return fail('meal_plan_invalid', where);
  if (!dayTargetsValid(input.dayTargets)) return fail('meal_plan_invalid', where);

  const supabase = await createServerSupabase();
  const p_plan = toSavePlan(workspaceId, { id: input.id, name: input.name, note: input.note, cycleWeeks: input.cycleWeeks, ...(input.dayTargets !== undefined ? { dayTargets: input.dayTargets } : {}) }, input.items);
  const { data, error } = await supabase.rpc('save_meal_plan', { p_plan: p_plan as never });
  if (error) return planCode(error, 'meal_plan_save_failed', where);
  const out = data as { plan_id: string; version_id: string | null } | null;
  revalidatePath('/nutrition/plans');
  return { ok: true, planId: out?.plan_id ?? input.id ?? '', versionId: out?.version_id ?? null };
}

/** Archives a plan: it leaves the library; clients already on it keep it until it ends. */
export async function archiveMealPlan(planId: string, name: string): Promise<{ ok: true } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:mealPlans.archiveMealPlan';
  if (!isUuid(planId)) return fail('meal_plan_not_found', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('save_meal_plan', { p_plan: { workspace_id: workspaceId, id: planId, name, archived: true } as never });
  if (error) return planCode(error, 'meal_plan_save_failed', where);
  revalidatePath('/nutrition/plans');
  return { ok: true };
}

export type AssignOutcome = { ok: true; assigned: number; shared: number; belowMinimum: number } | ActionFailure;

/** Assigns the plan's current version to the picked clients. Warnings (below minimum, off target) never block. */
export async function assignMealPlan(planId: string, clientIds: string[], startsOn: string, weeks: number): Promise<AssignOutcome> {
  await requireCoach();
  const where = 'action:mealPlans.assignMealPlan';
  const ids = [...new Set(clientIds)];
  if (!isUuid(planId) || ids.length < 1 || ids.length > 50 || !ids.every(isUuid) || !isDate(startsOn) || !Number.isInteger(weeks) || weeks < 1 || weeks > 26) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.rpc('assign_meal_plan', { p_plan_id: planId, p_client_ids: ids, p_starts_on: startsOn, p_weeks: weeks });
  if (error) return planCode(error, 'meal_plan_assign_failed', where);
  const out = data as { assignments?: { below_minimum?: string[] }[]; shared?: number } | null;
  const list = out?.assignments ?? [];
  revalidatePath('/nutrition/plans');
  revalidatePath('/clients', 'layout');
  return { ok: true, assigned: list.length, shared: Number(out?.shared ?? 0), belowMinimum: list.filter((a) => (a.below_minimum ?? []).length > 0).length };
}

/** Ends an assignment after `lastDay` (past days keep what was planned). */
export async function endMealPlan(assignmentId: string, lastDay: string): Promise<{ ok: true } | ActionFailure> {
  await requireCoach();
  const where = 'action:mealPlans.endMealPlan';
  if (!isUuid(assignmentId) || !isDate(lastDay)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('end_meal_plan', { p_assignment_id: assignmentId, p_last_day: lastDay });
  if (error) return planCode(error, 'meal_plan_end_failed', where);
  revalidatePath('/clients', 'layout');
  return { ok: true };
}

export type DayChange =
  | { mode: 'reset' }
  | { mode: 'clear' }
  | ({ mode: 'quick'; name: string } & PlanMacros)
  | { mode: 'item'; item: NewItem };

/** The coach's change to one meal of one day for one client: back to the plan, nothing planned, or one quick line, or one recipe, coach meal or food (the server reads its numbers). */
export async function setMealPlanDay(assignmentId: string, day: string, slot: MealPlanSlot, change: DayChange): Promise<{ ok: true } | ActionFailure> {
  await requireCoach();
  const where = 'action:mealPlans.setMealPlanDay';
  if (!isUuid(assignmentId) || !isDate(day) || !SLOTS.includes(slot)) return fail('request_invalid', where);
  let p_items: unknown;
  if (change.mode === 'reset') p_items = null;
  else if (change.mode === 'clear') p_items = [];
  else if (change.mode === 'item') {
    const it = change.item;
    if (it.kind === 'pick') return fail('request_invalid', where);
    if (it.kind === 'quick') {
      const name = it.name.trim();
      if (name === '' || name.length > 40) return fail('meal_plan_invalid', where);
      if (findBannedWord(name) !== null) return fail('meal_plan_word_not_allowed', where);
    } else if (!it.refId || !isUuid(it.refId)) return fail('request_invalid', where);
    p_items = [toItemPayload(it, 0)];
  } else {
    const name = change.name.trim();
    if (name === '' || name.length > 40) return fail('meal_plan_invalid', where);
    if (findBannedWord(name) !== null) return fail('meal_plan_word_not_allowed', where);
    p_items = [{ kind: 'quick', position: 0, name, kcal: change.kcal, protein: change.protein, carbs: change.carbs, fat: change.fat }];
  }
  const supabase = await createServerSupabase();
  const { error } = await supabase.rpc('set_meal_plan_day', { p_assignment_id: assignmentId, p_day: day, p_slot: slot, p_items: p_items as never });
  if (error) return planCode(error, 'meal_plan_day_failed', where);
  revalidatePath('/clients', 'layout');
  return { ok: true };
}

// ---- Sources for "Add to <meal>" (foods come from searchIngredients in the recipes actions) --------------------------

export type PlanSources = { ok: true; recipes: NewItem[]; coachMeals: NewItem[] } | ActionFailure;

/** The coach's recipes (1 serving each) and coach meals matching a name, as ready-to-add plan items. */
export async function searchPlanSources(q: string): Promise<PlanSources> {
  const { workspaceId } = await requireCoach();
  const where = 'action:mealPlans.searchPlanSources';
  const text = q.trim().slice(0, 60);
  const supabase = await createServerSupabase();
  const like = `%${text.replace(/[%_\\,()]/g, ' ').trim()}%`;
  const [recipes, meals] = await Promise.all([
    supabase
      .from('recipes')
      .select('id, name, recipe_versions!recipes_current_version_fk(id, kcal, protein_g, carbs_g, fat_g)')
      .eq('workspace_id', workspaceId)
      .eq('owner_role', 'coach')
      .is('deleted_at', null)
      .ilike('name', like)
      .order('updated_at', { ascending: false })
      .limit(12),
    supabase.from('coach_meals').select('id, name, calories, protein_g, carbs_g, fat_g').eq('workspace_id', workspaceId).is('deleted_at', null).ilike('name', like).order('name').limit(12),
  ]);
  if (recipes.error && meals.error) return fail('ingredient_search_failed', where);
  const recipeItems: NewItem[] = [];
  for (const r of recipes.data ?? []) {
    const v = r.recipe_versions as unknown as { id: string; kcal: number | string; protein_g: number | string; carbs_g: number | string; fat_g: number | string } | null;
    if (v) recipeItems.push({ kind: 'recipe', refId: v.id, servingLabel: '1 serving', quantity: 1, name: r.name, kcal: Number(v.kcal), protein: Number(v.protein_g), carbs: Number(v.carbs_g), fat: Number(v.fat_g) });
  }
  const mealItems: NewItem[] = (meals.data ?? []).map((m) => ({
    kind: 'coach_meal' as const,
    refId: m.id,
    servingLabel: null,
    quantity: null,
    name: m.name,
    kcal: Number(m.calories ?? 0),
    protein: Number(m.protein_g ?? 0),
    carbs: Number(m.carbs_g ?? 0),
    fat: Number(m.fat_g ?? 0),
  }));
  return { ok: true, recipes: recipeItems, coachMeals: mealItems };
}

/** BMR, maintenance and weight for the plan page's calories card. Read only, with the coach's own token (RLS). */
export async function loadClientCalories(clientId: string): Promise<{ ok: true; figures: CalorieFigures } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:mealPlans.loadClientCalories';
  if (!isUuid(clientId)) return fail('request_invalid', where);
  try {
    const supabase = await createServerSupabase();
    return { ok: true, figures: calorieFigures(await loadEnergy(supabase, workspaceId, clientId)) };
  } catch (e) {
    return failFor({ message: e instanceof Error ? e.message : String(e) }, 'request_invalid', where);
  }
}

/** One client's row again (her weekly plan included) for the plan page's Try again. Read only, the coach's own token (RLS). */
export async function loadHersFor(clientId: string): Promise<{ ok: true; client: AssignClient } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:mealPlans.loadHersFor';
  if (!isUuid(clientId)) return fail('request_invalid', where);
  try {
    const c = (await listAssignClients(workspaceId)).find((x) => x.id === clientId);
    return c && c.hersFailed !== true ? { ok: true, client: c } : fail('request_invalid', where);
  } catch (e) {
    return failFor({ message: e instanceof Error ? e.message : String(e) }, 'request_invalid', where);
  }
}

/** The client's Food notes for the calories card. Read only; opening them marks them seen from the page (markFoodNotesSeen). */
export async function loadFoodNotesFor(clientId: string): Promise<{ ok: true; notes: FoodNotesData | null } | ActionFailure> {
  const { workspaceId } = await requireCoach();
  const where = 'action:mealPlans.loadFoodNotesFor';
  if (!isUuid(clientId)) return fail('request_invalid', where);
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.from('client_food_notes').select(FOOD_NOTES_COLUMNS).eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle();
  if (error) return failFor(error, 'food_notes_load_failed', where);
  return { ok: true, notes: data ? { row: data, updatedAt: data.updated_at, seen: data.coach_seen_at !== null } : null };
}
