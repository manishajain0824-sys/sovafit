// N4 meal plan reads that run in the browser too (the client page's tabs load with the coach's own token): no server-only imports here.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  addDays,
  localToday,
  plannedVsEaten,
  planDay,
  planWeekDates,
  type Database,
  type DayComparison,
  type IsoDate,
  type MealPlanSlot,
  type PlanItem,
  type PlanOverride,
} from '@caltracker/shared';
import { validTimeZone } from '@/app/(coach)/clients/[clientId]/food-tab/week';
import type { NewItem, PlanRow } from '@/lib/meal-plan-builder';

type Db = SupabaseClient<Database>;
const ITEM_COLUMNS = 'id, week, day, slot, position, alt_group, kind, food_version_id, recipe_version_id, coach_meal_id, serving_label, quantity, name, kcal, protein_g, carbs_g, fat_g';

// ---- The client's Nutrition tab -----------------------------------------------------------------------------------

export type ClientPlanAssignment = { id: string; planId: string; planName: string; cycleWeeks: number; startsOn: IsoDate; endsOn: IsoDate };
/** A client's swap within the plan (their choice for that day and meal, any day of the plan); `eaten` is null until logged. */
export type PlanSwap = { date: IsoDate; slot: MealPlanSlot; planned: string; chosen: string; eaten: string | null; /** This coach's bell line for the swap (null when none), and whether it is still unread. */ noteId: string | null; unread: boolean };
export type ClientMealPlan = {
  today: IsoDate;
  assignment: ClientPlanAssignment | null;
  /** The Monday-first week holding today: planned vs eaten per day and meal. Empty with no assignment. */
  week: DayComparison[];
  swaps: PlanSwap[];
  /** Planned item names per day and meal (for the grid's hover text). */
  names: Record<string, string>;
  /** The plan's own meals (recipes, coach meals, foods, quick lines), same meal first when picked: "Edit a day" offers them before a search. */
  planMeals: PlanMeal[];
};
export type PlanMeal = { slot: MealPlanSlot; item: NewItem };

type OverrideRow = { day: string; slot: string; cleared: boolean; items: unknown };
type ChoiceRow = { id: string; day: string; slot: string; kind: string; plan_item_id: string; item: unknown };
type OverrideItem = { id: string; position: number; alt_group: number | null; name: string; kcal: number | string; protein: number | string; carbs: number | string; fat: number | string };

/** The coach's bell lines by swap (plan choice id): the line to mark read, and whether it is still unread. */
export function indexSwapNotes(rows: { id: string; plan_choice_id: string | null; read_at: string | null }[]): Map<string, { id: string; unread: boolean }> {
  const out = new Map<string, { id: string; unread: boolean }>();
  for (const r of rows) if (r.plan_choice_id) out.set(r.plan_choice_id, { id: r.id, unread: r.read_at === null });
  return out;
}

/** What the coach sees for the client's current week: the plan's days against what the client logged. */
export async function loadClientMealPlan(supabase: Db, workspaceId: string, clientId: string, zoneRaw: string | null | undefined): Promise<ClientMealPlan> {
  const zone = validTimeZone(zoneRaw) ?? undefined;
  const today = localToday(zone);
  const empty: ClientMealPlan = { today, assignment: null, week: [], swaps: [], names: {}, planMeals: [] };
  const a = await supabase
    .from('client_meal_plans')
    .select('id, plan_id, version_id, starts_on, ends_on, meal_plans(name), meal_plan_versions(cycle_weeks)')
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .eq('status', 'active')
    .gte('ends_on', today)
    .order('starts_on')
    .limit(1)
    .maybeSingle();
  if (a.error) throw new Error(`Could not load the meal plan: ${a.error.message}`);
  if (!a.data) return empty;
  const dates = planWeekDates(today);
  const [items, overrides, choices, meals] = await Promise.all([
    supabase.from('meal_plan_items').select(ITEM_COLUMNS).eq('version_id', a.data.version_id).limit(400),
    supabase.from('client_meal_plan_days').select('day, slot, cleared, items').eq('assignment_id', a.data.id).gte('day', dates[0]!).lte('day', dates[6]!),
    supabase.from('client_meal_plan_choices').select('id, day, slot, kind, plan_item_id, item').eq('assignment_id', a.data.id).eq('kind', 'swap').gte('day', dates[0]!).lte('day', dates[6]!),
    supabase
      .from('meals')
      .select('eaten_at, eaten_on, meal_type, name, calories, protein_g, carbs_g, fat_g, plan_item_id')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .gte('eaten_on', addDays(dates[0]!, -1))
      .lte('eaten_on', addDays(dates[6]!, 1))
      .order('eaten_at'),
  ]);
  if (items.error) throw new Error(`Could not load the meal plan: ${items.error.message}`);
  if (overrides.error) throw new Error(`Could not load the day changes: ${overrides.error.message}`);
  if (choices.error) throw new Error(`Could not load the client's swaps: ${choices.error.message}`);
  if (meals.error) throw new Error(`Could not load meals: ${meals.error.message}`);

  const rows = items.data as unknown as PlanRow[];
  const cycleWeeks = (a.data.meal_plan_versions as unknown as { cycle_weeks: number } | null)?.cycle_weeks ?? 1;
  const planItems: PlanItem[] = rows.map((r) => ({ id: r.id, week: r.week, day: r.day, slot: r.slot as MealPlanSlot, position: r.position, name: r.name, altGroup: r.alt_group, kcal: Number(r.kcal), protein: Number(r.protein_g), carbs: Number(r.carbs_g), fat: Number(r.fat_g) }));
  const planItemIds = new Set(planItems.map((i) => i.id));
  const ovr: PlanOverride[] = (overrides.data as unknown as OverrideRow[]).map((o) => {
    const list = (Array.isArray(o.items) ? (o.items as OverrideItem[]) : []).map((i): PlanItem => {
      planItemIds.add(i.id);
      return { id: i.id, week: 1, day: 1, slot: o.slot as MealPlanSlot, position: i.position, name: i.name, altGroup: i.alt_group, kcal: Number(i.kcal), protein: Number(i.protein), carbs: Number(i.carbs), fat: Number(i.fat) };
    });
    return { day: o.day, slot: o.slot as MealPlanSlot, ...(o.cleared ? { cleared: true } : { items: list }) };
  });
  const swapRows = choices.data as unknown as ChoiceRow[];
  // The coach's own bell lines for these swaps (RLS shows only the caller's): the swap card's unread dot and Mark read.
  const notes = new Map<string, { id: string; unread: boolean }>();
  if (swapRows.length > 0) {
    const n = await supabase.from('coach_notifications').select('id, plan_choice_id, read_at').eq('client_id', clientId).eq('kind', 'meal_plan_swapped').in('plan_choice_id', swapRows.map((c) => c.id)).limit(50);
    if (n.error) throw new Error(`Could not load the swap notifications: ${n.error.message}`);
    for (const [k, v] of indexSwapNotes(n.data ?? [])) notes.set(k, v);
  }
  for (const c of swapRows) planItemIds.add(c.plan_item_id);
  const version = { id: a.data.version_id, cycleWeeks, items: planItems };
  const assignment = { id: a.data.id, startsOn: a.data.starts_on, endsOn: a.data.ends_on };
  const eaten = meals.data.map((m) => ({ eatenAt: m.eaten_at, eatenOn: m.eaten_on, mealType: m.meal_type, name: m.name, planItemId: m.plan_item_id, kcal: Number(m.calories ?? 0), protein: Number(m.protein_g ?? 0), carbs: Number(m.carbs_g ?? 0), fat: Number(m.fat_g ?? 0) }));

  const names: Record<string, string> = {};
  const swaps: PlanSwap[] = [];
  const week = dates.map((date) => {
    const day = planDay(version, assignment, ovr, date);
    for (const s of day.slots) if (s.items[0]) names[`${date}|${s.slot}`] = s.items.map((i) => i.name).join(' or ');
    const mine = eaten.filter((m) => m.eatenOn === date);
    const cmp = plannedVsEaten(day, mine, planItemIds, zone);
    for (const s of cmp.slots) {
      const choice = swapRows.find((c) => c.day === date && c.slot === s.slot);
      if (!choice && s.state !== 'swapped') continue;
      const slotMeals = mine.filter((m) => m.planItemId && planItemIds.has(m.planItemId));
      const chosenName = (choice?.item as { name?: string } | null)?.name ?? slotMeals[0]?.name ?? 'Another meal in the plan';
      const note = choice ? notes.get(choice.id) : undefined;
      const logged = choice ? mine.find((m) => m.planItemId === choice.plan_item_id) : slotMeals[0];
      swaps.push({ date, slot: s.slot, planned: names[`${date}|${s.slot}`] ?? '', chosen: chosenName, eaten: logged ? (logged.name ?? chosenName) : null, noteId: note?.id ?? null, unread: note?.unread ?? false });
    }
    return cmp;
  });
  return {
    today,
    assignment: { id: a.data.id, planId: a.data.plan_id, planName: (a.data.meal_plans as unknown as { name: string } | null)?.name ?? 'Meal plan', cycleWeeks, startsOn: a.data.starts_on, endsOn: a.data.ends_on },
    week,
    swaps,
    names,
    planMeals: planMealsOf(rows),
  };
}

export type PlanSpan = { name: string; startsOn: IsoDate; endsOn: IsoDate; cycleWeeks: number };

/** The client's meal plans that ran or run (newest first), for the thin "Meal plan" bar on the calendar. */
export async function loadMealPlanSpans(supabase: Db, workspaceId: string, clientId: string): Promise<PlanSpan[]> {
  const { data, error } = await supabase
    .from('client_meal_plans')
    .select('starts_on, ends_on, meal_plans(name), meal_plan_versions(cycle_weeks)')
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .order('starts_on', { ascending: false })
    .limit(40);
  if (error) throw new Error(`Could not load meal plans: ${error.message}`);
  return data
    .filter((r) => r.ends_on >= r.starts_on)
    .map((r) => ({
      name: (r.meal_plans as unknown as { name: string } | null)?.name ?? 'Meal plan',
      startsOn: r.starts_on,
      endsOn: r.ends_on,
      cycleWeeks: (r.meal_plan_versions as unknown as { cycle_weeks: number } | null)?.cycle_weeks ?? 1,
    }));
}

/** Each distinct meal of the plan that can be chosen again (not a recipe-book slot), with the slot it is planned in. */
export function planMealsOf(rows: readonly PlanRow[]): PlanMeal[] {
  const seen = new Set<string>();
  const out: PlanMeal[] = [];
  for (const r of rows) {
    if (r.kind === 'pick') continue;
    const refId = r.kind === 'food' ? r.food_version_id : r.kind === 'recipe' ? r.recipe_version_id : r.kind === 'coach_meal' ? r.coach_meal_id : null;
    const key = `${r.kind}|${refId ?? r.name}|${r.quantity ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      slot: r.slot as MealPlanSlot,
      item: { kind: r.kind as NewItem['kind'], refId, servingLabel: r.serving_label, quantity: r.quantity === null ? null : Number(r.quantity), name: r.name, kcal: Number(r.kcal), protein: Number(r.protein_g), carbs: Number(r.carbs_g), fat: Number(r.fat_g) },
    });
    if (out.length >= 40) break;
  }
  return out;
}
