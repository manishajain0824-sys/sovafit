// Server reads for N4 meal plans (coach web). Writes go through the definer functions (nutrition/plans/actions.ts).
// RLS keeps every read to the coach's own workspace; a past client's plan is still readable for history.
import { createServerSupabase } from '@/lib/supabase/server';
import { itemsFromRows, type BuilderItem, type DayTotalsMap } from '@/lib/meal-plan-builder';
import { clientToday } from '@/app/(coach)/planner/day-swap';

type Supabase = Awaited<ReturnType<typeof createServerSupabase>>;

/** The date at UTC-12, the earliest that can be today anywhere: a safe lower bound before the per-client check. */
export function earliestToday(now: Date): string {
  return new Date(now.getTime() - 12 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * The assignments still running today on each client's own clock (client_today: their zone, else the workspace
 * coach's, else UTC + 1), so a plan that ended yesterday in India no longer shows active while UTC is a day behind.
 */
export function onPlanNow<T extends { client_id: string; ends_on: string }>(
  rows: readonly T[],
  zoneOf: ReadonlyMap<string, string | null | undefined>,
  staffZones: readonly (string | null | undefined)[],
  now: Date,
): T[] {
  return rows.filter((r) => r.ends_on >= clientToday([zoneOf.get(r.client_id), ...staffZones], now));
}

/** Active assignments of the workspace that still run today for their client (see onPlanNow). */
async function currentAssignments<T extends { client_id: string; ends_on: string }>(supabase: Supabase, workspaceId: string, columns: string): Promise<T[]> {
  const now = new Date();
  const [rows, staff] = await Promise.all([
    supabase.from('client_meal_plans').select(columns).eq('workspace_id', workspaceId).eq('status', 'active').gte('ends_on', earliestToday(now)).limit(5000),
    supabase.from('workspace_members').select('user_id, role').eq('workspace_id', workspaceId).in('role', ['owner', 'staff']),
  ]);
  if (rows.error) throw new Error(`Could not load meal plan assignments: ${rows.error.message}`);
  // Built from a column string, so supabase-js cannot infer the row shape; the callers name it.
  const assigned = rows.data as unknown as T[];
  if (assigned.length === 0) return [];
  const staffIds = [...(staff.data ?? [])].sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner')).map((m) => m.user_id);
  const profiles = await supabase.from('profiles').select('id, time_zone').in('id', [...new Set([...assigned.map((a) => a.client_id), ...staffIds])]);
  if (profiles.error) throw new Error(`Could not load time zones: ${profiles.error.message}`);
  const zoneOf = new Map(profiles.data.map((p) => [p.id, p.time_zone]));
  return onPlanNow(assigned, zoneOf, staffIds.map((id) => zoneOf.get(id)), now);
}


export type ListedPlan = { id: string; name: string; cycleWeeks: number; note: string; clients: number; updatedAt: string };

/** The workspace's meal plans (not archived), newest edited first, with how many clients are on each now. */
export async function listMealPlans(workspaceId: string): Promise<ListedPlan[]> {
  const supabase = await createServerSupabase();
  const [plans, using] = await Promise.all([
    supabase.from('meal_plans').select('id, name, note, cycle_weeks, updated_at').eq('workspace_id', workspaceId).is('archived_at', null).order('updated_at', { ascending: false }).limit(500),
    currentAssignments<{ plan_id: string; client_id: string; ends_on: string }>(supabase, workspaceId, 'plan_id, client_id, ends_on'),
  ]);
  if (plans.error) throw new Error(`Could not load meal plans: ${plans.error.message}`);
  const clients = new Map<string, Set<string>>();
  for (const a of using) clients.set(a.plan_id, (clients.get(a.plan_id) ?? new Set()).add(a.client_id));
  return plans.data.map((p) => ({ id: p.id, name: p.name, note: p.note, cycleWeeks: p.cycle_weeks, clients: clients.get(p.id)?.size ?? 0, updatedAt: p.updated_at }));
}

export type AssignClient = { id: string; name: string; firstName: string; calories: number | null; minCalories: number | null; onPlan: string | null };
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
  const [version, items, members, targets, active] = await Promise.all([
    versionId ? supabase.from('meal_plan_versions').select('totals').eq('id', versionId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    versionId ? supabase.from('meal_plan_items').select(ITEM_COLUMNS).eq('version_id', versionId).limit(400) : Promise.resolve({ data: [], error: null }),
    supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client'),
    supabase.from('nutrition_targets').select('client_id, calories, min_calories').eq('workspace_id', workspaceId),
    currentAssignments<{ client_id: string; ends_on: string; meal_plans: unknown }>(supabase, workspaceId, 'client_id, ends_on, meal_plans(name)'),
  ]);
  if (version.error) throw new Error(`Could not load the meal plan: ${version.error.message}`);
  if (items.error) throw new Error(`Could not load the meal plan items: ${items.error.message}`);
  const ids = (members.data ?? []).map((m) => m.user_id);
  const profiles = ids.length > 0 ? await supabase.from('profiles').select('id, full_name, first_name').in('id', ids) : { data: [], error: null };
  const target = new Map((targets.data ?? []).map((t) => [t.client_id, t]));
  const onPlan = new Map(active.map((a) => [a.client_id, (a.meal_plans as { name: string } | null)?.name ?? null]));
  const clients: AssignClient[] = (profiles.data ?? [])
    .map((p) => ({
      id: p.id,
      name: p.full_name || 'Client',
      firstName: p.first_name || (p.full_name || '').split(' ')[0] || '',
      calories: target.get(p.id)?.calories == null ? null : Number(target.get(p.id)!.calories),
      minCalories: target.get(p.id)?.min_calories == null ? null : Number(target.get(p.id)!.min_calories),
      onPlan: onPlan.get(p.id) ?? null,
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
