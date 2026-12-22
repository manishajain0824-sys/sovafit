// Server reads for N4 meal plans (coach web). Writes go through the definer functions (nutrition/plans/actions.ts).
// RLS keeps every read to the coach's own workspace; a past client's plan is still readable for history.
import { createServerSupabase } from '@/lib/supabase/server';
import { itemsFromRows, type BuilderItem, type DayTotalsMap } from '@/lib/meal-plan-builder';


export type ListedPlan = { id: string; name: string; cycleWeeks: number; note: string; clients: number; updatedAt: string };

/** The workspace's meal plans (not archived), newest edited first, with how many clients are on each now. */
export async function listMealPlans(workspaceId: string): Promise<ListedPlan[]> {
  const supabase = await createServerSupabase();
  const today = new Date().toISOString().slice(0, 10);
  const [plans, using] = await Promise.all([
    supabase.from('meal_plans').select('id, name, note, cycle_weeks, updated_at').eq('workspace_id', workspaceId).is('archived_at', null).order('updated_at', { ascending: false }).limit(500),
    supabase.from('client_meal_plans').select('plan_id, client_id').eq('workspace_id', workspaceId).eq('status', 'active').gte('ends_on', today).limit(5000),
  ]);
  if (plans.error) throw new Error(`Could not load meal plans: ${plans.error.message}`);
  const clients = new Map<string, Set<string>>();
  for (const a of using.data ?? []) clients.set(a.plan_id, (clients.get(a.plan_id) ?? new Set()).add(a.client_id));
  return plans.data.map((p) => ({ id: p.id, name: p.name, note: p.note, cycleWeeks: p.cycle_weeks, clients: clients.get(p.id)?.size ?? 0, updatedAt: p.updated_at }));
}

export type AssignClient = { id: string; name: string; firstName: string; calories: number | null; minCalories: number | null; onPlan: string | null; timeZone: string };
export type PlanDetail = {
  id: string;
  name: string;
  note: string;
  cycleWeeks: number;
  updatedAt: string;
  items: BuilderItem[];
  /** Per "week-day": the saved version's day totals (what assign compares with each client's target). */
  totals: DayTotalsMap;
  /** Names of the coach recipes in the saved version: they are shared with the clients you assign the plan to. */
  recipes: string[];
  clients: AssignClient[];
};

const ITEM_COLUMNS = 'id, week, day, slot, position, alt_group, kind, food_version_id, recipe_version_id, coach_meal_id, serving_label, quantity, name, kcal, protein_g, carbs_g, fat_g';

/** One plan with its current version's items, and the clients (with their targets) it can be assigned to. */
export async function getMealPlan(workspaceId: string, id: string): Promise<PlanDetail | null> {
  const supabase = await createServerSupabase();
  const plan = await supabase.from('meal_plans').select('id, name, note, cycle_weeks, updated_at, current_version_id').eq('id', id).eq('workspace_id', workspaceId).is('archived_at', null).maybeSingle();
  if (plan.error) throw new Error(`Could not load the meal plan: ${plan.error.message}`);
  if (!plan.data) return null;
  const versionId = plan.data.current_version_id;
  const today = new Date().toISOString().slice(0, 10);
  const [version, items, members, targets, active] = await Promise.all([
    versionId ? supabase.from('meal_plan_versions').select('totals').eq('id', versionId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    versionId ? supabase.from('meal_plan_items').select(ITEM_COLUMNS).eq('version_id', versionId).limit(400) : Promise.resolve({ data: [], error: null }),
    supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client'),
    supabase.from('nutrition_targets').select('client_id, calories, min_calories').eq('workspace_id', workspaceId),
    supabase.from('client_meal_plans').select('client_id, meal_plans(name)').eq('workspace_id', workspaceId).eq('status', 'active').gte('ends_on', today),
  ]);
  if (version.error) throw new Error(`Could not load the meal plan: ${version.error.message}`);
  if (items.error) throw new Error(`Could not load the meal plan items: ${items.error.message}`);
  const ids = (members.data ?? []).map((m) => m.user_id);
  const profiles = ids.length > 0 ? await supabase.from('profiles').select('id, full_name, first_name, time_zone').in('id', ids) : { data: [], error: null };
  const target = new Map((targets.data ?? []).map((t) => [t.client_id, t]));
  const onPlan = new Map((active.data ?? []).map((a) => [a.client_id, (a.meal_plans as unknown as { name: string } | null)?.name ?? null]));
  const clients: AssignClient[] = (profiles.data ?? [])
    .map((p) => ({
      id: p.id,
      name: p.full_name || 'Client',
      firstName: p.first_name || (p.full_name || '').split(' ')[0] || '',
      calories: target.get(p.id)?.calories == null ? null : Number(target.get(p.id)!.calories),
      minCalories: target.get(p.id)?.min_calories == null ? null : Number(target.get(p.id)!.min_calories),
      onPlan: onPlan.get(p.id) ?? null,
      timeZone: p.time_zone || 'UTC',
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const built = itemsFromRows(items.data);
  return {
    id: plan.data.id,
    name: plan.data.name,
    note: plan.data.note,
    cycleWeeks: plan.data.cycle_weeks,
    updatedAt: plan.data.updated_at,
    items: built,
    totals: (version.data?.totals ?? {}) as DayTotalsMap,
    recipes: [...new Set(built.filter((i) => i.kind === 'recipe').map((i) => i.name))],
    clients,
  };
}
