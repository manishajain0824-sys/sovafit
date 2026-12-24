// Temporary calorie weeks for the coach web (Edit calories > Only some weeks, the Energy card's line). The rules live in
// packages/shared (temp-goal.ts, week-view.ts) and in the two database functions; here are the reads and the words.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  TEMP_GOAL_DB_COLUMNS,
  TEMP_GOAL_MAX_DAYS,
  WEEK_PLAN_DB_COLUMNS,
  addDays,
  clientFloorKcal,
  diffDays,
  formatIntakeProjection,
  groupNumber,
  intakeChangeOver,
  intakeProjection,
  localToday,
  planOn,
  tempGoalLowestKcal,
  tempGoalOf,
  weekPlanRecordOf,
  type Database,
  type IsoDate,
  type MacroTargets,
  type TempGoal,
  type TempGoalDbRow,
  type WeekPlan,
  type WeekPlanDbRow,
} from '@caltracker/shared';
import { validTimeZone } from '@/app/(coach)/clients/[clientId]/food-tab/week';
import type { CalorieFigures } from '@/lib/client-calories';
import { DEFAULT_WEEK_INPUTS, toWeekPlan } from '@/lib/meal-plan-week';

type Db = SupabaseClient<Database>;

/** One saved stretch, with the id Edit and Remove need. */
export type TempGoalRow = TempGoal & { id: string };
export const TEMP_ROW_COLUMNS = `id, ${TEMP_GOAL_DB_COLUMNS}`;
export function tempRowOf(r: TempGoalDbRow & { id: string }): TempGoalRow | null {
  const t = tempGoalOf(r);
  return t && { ...t, id: r.id };
}

/** The database has no such table yet (the web can be live before the migration): no stretches, not an error. */
export const tableMissing = (e: { code?: string } | null): boolean => e?.code === 'PGRST205' || e?.code === '42P01';

export type TempGoalsData = {
  /** The first day a stretch may start: the client's today, as the database counts it. */
  today: IsoDate;
  /** Stretches that are not over yet, earliest first. */
  rows: TempGoalRow[];
  /** The client's own minimum, at least 1,200. */
  floor: number;
  /** The client's normal goal and week plan now. */
  base: MacroTargets | null;
  plan: WeekPlan;
};

/**
 * The client's days as public.client_today counts them: the client's zone, else the coach's, else the day after UTC's
 * today (the latest date that can be today anywhere). `earliest` is the day it may still be for the client.
 */
export async function clientDays(supabase: Db, workspaceId: string, clientId: string): Promise<{ today: IsoDate; earliest: IsoDate }> {
  const members = await supabase.from('workspace_members').select('user_id, role').eq('workspace_id', workspaceId).in('role', ['owner', 'staff']);
  if (members.error) throw new Error(`Could not load the coaches: ${members.error.message}`);
  const rank = new Map<string, number>(members.data.map((m) => [m.user_id, m.role === 'owner' ? 1 : 2]));
  rank.set(clientId, 0);
  const { data, error } = await supabase.from('profiles').select('id, time_zone').in('id', [...rank.keys()]);
  if (error) throw new Error(`Could not load the time zone: ${error.message}`);
  const zone = [...data]
    .sort((a, b) => (rank.get(a.id) ?? 9) - (rank.get(b.id) ?? 9))
    .map((p) => (p.time_zone === 'UTC' ? null : validTimeZone(p.time_zone)))
    .find((z) => z !== null);
  const utc = localToday('UTC');
  return zone ? { today: localToday(zone), earliest: localToday(zone) } : { today: addDays(utc, 1), earliest: utc };
}

/** Everything "Only some weeks" shows. Read only, with the coach's own token (RLS). Throws when a read fails. */
export async function readTempGoals(supabase: Db, workspaceId: string, clientId: string): Promise<TempGoalsData> {
  const { today } = await clientDays(supabase, workspaceId, clientId);
  const [temps, target, plans] = await Promise.all([
    supabase.from('nutrition_temp_goals').select(TEMP_ROW_COLUMNS).eq('workspace_id', workspaceId).eq('client_id', clientId).gte('ends_on', today).order('starts_on'),
    supabase.from('nutrition_targets').select('calories, protein_g, carbs_g, fat_g, min_calories').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle(),
    supabase.from('nutrition_week_plans').select(WEEK_PLAN_DB_COLUMNS).eq('workspace_id', workspaceId).eq('client_id', clientId).lte('effective_from', today).order('effective_from', { ascending: false }).limit(1),
  ]);
  if (temps.error && !tableMissing(temps.error)) throw new Error(`Could not load the temporary goals: ${temps.error.message}`);
  if (target.error) throw new Error(`Could not load the goal: ${target.error.message}`);
  if (plans.error) throw new Error(`Could not load the weekly plan: ${plans.error.message}`);
  const n = (v: number | string | null): number | null => (v === null ? null : Number(v));
  const t = target.data;
  return {
    today,
    rows: ((temps.data ?? []) as unknown as (TempGoalDbRow & { id: string })[]).flatMap((r) => tempRowOf(r) ?? []),
    floor: clientFloorKcal(n(t?.min_calories ?? null)),
    base: t ? { calories: n(t.calories), protein: n(t.protein_g), carbs: n(t.carbs_g), fat: n(t.fat_g) } : null,
    plan: planOn(((plans.data ?? []) as unknown as WeekPlanDbRow[]).flatMap((r) => weekPlanRecordOf(r) ?? []), today),
  };
}

// ---- words ----

/** "24 Dec". */
export const dayMonth = (iso: IsoDate): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
/** "24 Dec – 6 Jan"; one day is only "24 Dec". */
export const stretchRange = (s: { startsOn: IsoDate; endsOn: IsoDate }): string => (s.startsOn === s.endsOn ? dayMonth(s.startsOn) : `${dayMonth(s.startsOn)} – ${dayMonth(s.endsOn)}`);
/** "Holiday · 24 Dec – 6 Jan · 2,300 kcal" (the drawer's list and the Energy card). A line breaks after a dot or the dates' dash, never inside a date. */
export const stretchLine = (s: TempGoal): string => [s.label, stretchRange(s).replace(/(\d) /g, '$1\u00a0').replace(' –', '\u00a0–'), `${groupNumber(s.targets.calories ?? 0)}\u00a0kcal`].filter(Boolean).join('\u00a0· ');
/** What a question calls it: its label, else its dates. */
export const stretchName = (s: Pick<TempGoal, 'label' | 'startsOn' | 'endsOn'>): string => s.label ?? stretchRange(s);
/** "these 2 weeks", "this week", "these 10 days", "this day". */
export function spanWords(days: number): string {
  if (days === 1) return 'this day';
  if (days % 7 === 0) return days === 7 ? 'this week' : `these ${days / 7} weeks`;
  return `these ${days} days`;
}

const SHORT_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** "Zigzag · High days Sat + Sun"; null for Linear, which has nothing to add. */
export function stretchPlanCaption(plan: WeekPlan): string | null {
  if (plan.pattern !== 'zigzag') return null;
  if (plan.highDaysFrom === 'scheduled') return 'Zigzag · High days = workout days';
  return `Zigzag · High days ${[...plan.highDays].sort((a, b) => a - b).map((d) => SHORT_DAYS[d - 1]).join(' + ')}`;
}

// ---- the form ----

/** The zigzag a stretch gets: the client's own (workout days stay workout days, hand-picked weeks give their weekdays), else a new plan's defaults. */
export function stretchZigzag(own: WeekPlan): WeekPlan {
  const from = own.pattern === 'zigzag' ? own : toWeekPlan(DEFAULT_WEEK_INPUTS);
  if (from.pattern !== 'zigzag') return from;
  return { pattern: 'zigzag', highDays: from.highDays, extra: from.extra, ...(from.highDaysFrom === 'scheduled' ? { highDaysFrom: 'scheduled' as const } : {}) };
}

export type DatesProblem = 'empty' | 'start' | 'length' | null;
/** What is wrong with the two dates; null = fine. The database checks the same. */
export function datesProblem(from: string, to: string, today: IsoDate): DatesProblem {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return 'empty';
  if (from < today || from > addDays(today, 366)) return 'start';
  return to < from || diffDays(from, to) + 1 > TEMP_GOAL_MAX_DAYS ? 'length' : null;
}

/** The other stretch that shares a day with these dates, or null. */
export const clashOf = (rows: readonly TempGoalRow[], from: IsoDate, to: IsoDate, ownId: string | null): TempGoalRow | null =>
  rows.find((r) => r.id !== ownId && r.startsOn <= to && r.endsOn >= from) ?? null;

export type StretchWords = {
  /** The projection; null without maintenance or a goal. */
  intake: { weekly: string; change: string | null; chip: string | null } | null;
  /** Under the goal field. The minimum looks at the lowest day, not at the average. */
  warnings: string[];
  belowMinimum: boolean;
};

export const belowMinimumText = (floor: number): string => `Below the recommended minimum of ${groupNumber(floor)} kcal a day. You can still save it.`;

export function stretchWords(p: { kcal: number; plan: WeekPlan; base: MacroTargets | null; from: IsoDate; to: IsoDate; floor: number; figures: CalorieFigures | null }): StretchWords {
  const days = diffDays(p.from, p.to) + 1;
  const lowest = tempGoalLowestKcal({
    startsOn: p.from, endsOn: p.to, label: null, plan: p.plan,
    targets: { calories: p.kcal, protein: p.base?.protein ?? null, carbs: p.base?.carbs ?? null, fat: p.base?.fat ?? null },
  });
  const belowMinimum = (lowest ?? p.kcal) < p.floor;
  const f = p.figures;
  const proj = f && intakeProjection({ goalKcal: p.kcal, maintenanceKcal: f.maintenance, weightKg: f.weightKg, unit: f.unit });
  // The minimum has its own line here, with the client's own number.
  const text = f && proj ? formatIntakeProjection({ ...proj, belowMinimum: false }, { weightKg: f.weightKg, unit: f.unit, verb: 'save it' }) : null;
  return {
    intake: f && proj && text
      ? { weekly: text.weekly, change: proj.direction === 'hold' || f.maintenance === null ? null : `${intakeChangeOver({ goalKcal: p.kcal, maintenanceKcal: f.maintenance, days, unit: f.unit })} ${f.unit} in ${spanWords(days)}`, chip: proj.chip }
      : null,
    warnings: [...(text?.warnings ?? []), ...(belowMinimum ? [belowMinimumText(p.floor)] : [])],
    belowMinimum,
  };
}
