// Server reads for N4 meal plans (coach web). Writes go through the definer functions (nutrition/plans/actions.ts).
// RLS keeps every read to the coach's own workspace; a past client's plan is still readable for history.
import { createServerSupabase } from '@/lib/supabase/server';
import { addDays, isoWeekday, localToday, type IsoDate, type WeekPlan } from '@caltracker/shared';
import { validTimeZone } from '@/app/(coach)/clients/[clientId]/food-tab/week';
import { loadBilling } from '@/lib/billing-read';
import { planInEffect, planRowOf } from '@/lib/nutrition';
import { planFromRow } from '@/lib/week-plan-editor';
import { itemsFromRows, type BuilderItem, type DayTotalsMap } from '@/lib/meal-plan-builder';
import type { PlanRun } from '@/lib/meal-plan-week';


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

export type PlanRunOf = { planId: string; name: string; startsOn: IsoDate; endsOn: IsoDate };
export type AssignClient = { id: string; name: string; firstName: string; calories: number | null; protein: number | null; carbs: number | null; fat: number | null; minCalories: number | null; onPlan: string | null; /** The plan she is on (running or upcoming): to tell "another plan" from this one. */ onPlanId?: string | null; /** Every active or upcoming run she has (any plan). */ runs?: PlanRunOf[]; /** Billing paused her: she cannot be assigned a plan. */ paused?: true; hers: HerWeek; /** Her weekly plan (or her workout days) could not be read: `hers` is a placeholder and must never be used as her real plan. */ hersFailed?: true };
/** Her own weekly plan in force today, what her row keeps (hints, positive wording, note), and her scheduled workout days this week (Mon to Sun). */
export type HerWeek = { plan: WeekPlan; hintsOn: boolean; positiveOn: boolean; note: string; trainingDays: IsoDate[]; weekOf: IsoDate; /** Her own today (her time zone): where her weekly plan change starts. */ today: IsoDate };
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
  /** The coach's saved Weekly plan choices for the current version (day_targets); null = none saved. */
  dayTargets: unknown;
  /** Clients on this plan now (active runs), for the For field in edit mode. */
  runs: PlanRun[];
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
  const [version, items, runs, saved] = await Promise.all([
    versionId ? supabase.from('meal_plan_versions').select('totals').eq('id', versionId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    versionId ? supabase.from('meal_plan_items').select(ITEM_COLUMNS).eq('version_id', versionId).limit(400) : Promise.resolve({ data: [], error: null }),
    supabase.from('client_meal_plans').select('client_id, starts_on, ends_on').eq('workspace_id', workspaceId).eq('plan_id', id).eq('status', 'active').gte('ends_on', addDays(new Date().toISOString().slice(0, 10), -1)).limit(200),
    versionId ? supabase.from('meal_plan_version_day_targets').select('targets').eq('version_id', versionId).maybeSingle() : Promise.resolve({ data: null, error: null }),
  ]);
  if (version.error) throw new Error(`Could not load the meal plan: ${version.error.message}`);
  if (runs.error) throw new Error(`Could not load who is on the plan: ${runs.error.message}`);
  if (saved.error) throw new Error(`Could not load the plan's day targets: ${saved.error.message}`);
  if (items.error) throw new Error(`Could not load the meal plan items: ${items.error.message}`);
  const clients = await listAssignClients(workspaceId);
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
    dayTargets: saved.data?.targets ?? null,
    runs: (runs.data ?? []).map((r) => ({ clientId: r.client_id, startsOn: r.starts_on, endsOn: r.ends_on })),
    clients,
  };
}

/**
 * The workspace's clients with their goal (kcal and grams) and the plan each is on now: the choices of "For".
 * Every read must work: a failed one throws (the page shows its error) instead of looking like "No goal set". The one exception is her weekly plan and workout days: those mark every client `hersFailed` so the page can offer Try again.
 * "Today" and the week are each client's own (her time zone), the same day her app and save_nutrition_week_plan use.
 */
export async function listAssignClients(workspaceId: string): Promise<AssignClient[]> {
  const supabase = await createServerSupabase();
  const members = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'client');
  if (members.error) throw new Error(`Could not load clients: ${members.error.message}`);
  const ids = (members.data ?? []).map((m) => m.user_id);
  if (ids.length === 0) return [];
  const utcToday = new Date().toISOString().slice(0, 10);
  // Paused clients (billing, only while it is enforced) are listed but cannot be picked. One read whatever the client count; a failed read lists nobody as paused (the server still refuses).
  const billing = await loadBilling(supabase, workspaceId).catch(() => null);
  const [profiles, targets, active, pausedRows] = await Promise.all([
    supabase.from('profiles').select('id, full_name, first_name, time_zone').in('id', ids),
    supabase.from('nutrition_targets').select('client_id, calories, protein_g, carbs_g, fat_g, min_calories').eq('workspace_id', workspaceId).in('client_id', ids),
    supabase.from('client_meal_plans').select('client_id, plan_id, starts_on, ends_on, meal_plans(name)').eq('workspace_id', workspaceId).eq('status', 'active').gte('ends_on', addDays(utcToday, -1)).in('client_id', ids),
    billing?.enforced && billing.paused > 0 ? supabase.from('paused_clients').select('user_id').eq('workspace_id', workspaceId).in('user_id', ids) : Promise.resolve({ data: [], error: null }),
  ]);
  const pausedIds = new Set(pausedRows.error ? [] : (pausedRows.data ?? []).map((r) => r.user_id));
  for (const r of [profiles, targets, active]) if (r.error) throw new Error(`Could not load clients: ${r.error.message}`);
  const zones = new Map((profiles.data ?? []).map((p) => [p.id, validTimeZone(p.time_zone) ?? undefined]));
  const todayOf = (clientId: string): IsoDate => localToday(zones.get(clientId));
  // A FIXED number of reads whatever the client count (Cloudflare Workers allow about 50 requests a page load): batched with in(...),
  // paged 1,000 rows at a time (the API's cap), newest first, until every client has her plan in force. Normally one read each.
  const PAGE = 1000;
  const maxToday = addDays(utcToday, 1);
  const monday = new Map(ids.map((id) => [id, addDays(todayOf(id), 1 - isoWeekday(todayOf(id)))]));
  const mondays = [...monday.values()].sort();
  const planRows = new Map<string, ReturnType<typeof planRowOf>[]>(ids.map((id) => [id, []]));
  const inForce = new Set<string>();
  // Her weekly plan or workout days failing to read must not look like "she has no plan" (Linear): the page shows Try again for her.
  let hersFailed = false;
  for (let from = 0; inForce.size < ids.length; from += PAGE) {
    const page = await supabase.from('nutrition_week_plans').select('*').eq('workspace_id', workspaceId).in('client_id', ids).lte('effective_from', maxToday).order('effective_from', { ascending: false }).order('client_id').range(from, from + PAGE - 1);
    if (page.error) { hersFailed = true; break; }
    for (const r of page.data ?? []) {
      const cid = r.client_id;
      if (r.effective_from > todayOf(cid)) continue;
      planRows.get(cid)?.push(planRowOf(r, ''));
      inForce.add(cid);
    }
    if ((page.data ?? []).length < PAGE) break;
  }
  const trainingByClient = new Map<string, IsoDate[]>(ids.map((id) => [id, []]));
  for (let from = 0; ; from += PAGE) {
    const page = await supabase.from('workouts').select('client_id, scheduled_on').eq('workspace_id', workspaceId).in('client_id', ids).gte('scheduled_on', mondays[0]!).lte('scheduled_on', addDays(mondays[mondays.length - 1]!, 6)).order('scheduled_on').order('client_id').range(from, from + PAGE - 1);
    if (page.error) { hersFailed = true; break; }
    for (const w of page.data ?? []) {
      const m = monday.get(w.client_id as string);
      if (w.scheduled_on && m && w.scheduled_on >= m && w.scheduled_on <= addDays(m, 6)) trainingByClient.get(w.client_id as string)?.push(w.scheduled_on);
    }
    if ((page.data ?? []).length < PAGE) break;
  }
  const week = ids.map((clientId) => {
    const today = todayOf(clientId);
    const row = planInEffect(planRows.get(clientId) ?? [], today);
    const hers: HerWeek = { plan: row ? planFromRow(row) : { pattern: 'linear' }, hintsOn: row?.hintsOn ?? false, positiveOn: row?.positiveOn ?? true, note: row?.note ?? '', trainingDays: trainingByClient.get(clientId) ?? [], weekOf: monday.get(clientId)!, today };
    return [clientId, hers] as const;
  });
  const hersById = new Map(week);
  const target = new Map((targets.data ?? []).map((t) => [t.client_id, t]));
  const onPlan = new Map((active.data ?? []).map((a) => [a.client_id, (a.meal_plans as unknown as { name: string } | null)?.name ?? null]));
  // Every run (not one per client): assigning ends each other-plan run it overlaps, so the page must see them all.
  const runsOf = new Map<string, PlanRunOf[]>();
  for (const a of active.data ?? []) runsOf.set(a.client_id, [...(runsOf.get(a.client_id) ?? []), { planId: a.plan_id, name: (a.meal_plans as unknown as { name: string } | null)?.name ?? '', startsOn: a.starts_on, endsOn: a.ends_on }]);
  const onPlanId = new Map((active.data ?? []).map((a) => [a.client_id, a.plan_id as string | null]));
  const num = (v: unknown) => (v == null ? null : Number(v));
  return (profiles.data ?? [])
    .map((p) => {
      const t = target.get(p.id);
      return {
        id: p.id,
        name: p.full_name || 'Client',
        firstName: p.first_name || (p.full_name || '').split(' ')[0] || '',
        calories: num(t?.calories),
        protein: num(t?.protein_g),
        carbs: num(t?.carbs_g),
        fat: num(t?.fat_g),
        minCalories: num(t?.min_calories),
        onPlan: onPlan.get(p.id) ?? null,
        onPlanId: onPlanId.get(p.id) ?? null,
        runs: runsOf.get(p.id) ?? [],
        ...(pausedIds.has(p.id) ? { paused: true as const } : {}),
        hers: hersById.get(p.id)!,
        ...(hersFailed ? { hersFailed: true as const } : {}),
      };
    })
    .sort((x, y) => x.name.localeCompare(y.name));
}
