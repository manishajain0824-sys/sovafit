import type { SupabaseClient } from '@supabase/supabase-js';
import { localToday, startOfWeek, addDays, cleanWording, type ActivityLevel, type FeedbackWording, type BmrMethod, type Database, type GoalDirection, type IsoDate, type MacroPreset, type NutritionGoal, type Sex } from '@caltracker/shared';
import { validTimeZone } from '@/app/(coach)/clients/[clientId]/food-tab/week';
import type { EnergyData } from '@/lib/energy';
import { FOOD_NOTES_COLUMNS, type FoodNotesRow } from '@/lib/food-notes-view';
import { loadClientMealPlan, type ClientMealPlan } from '@/lib/meal-plan-client';
import type { WeekPlanRow } from '@/lib/week-plan-editor';
import { loadAutomationSettings } from '@/lib/automations';
import { reminderOf, type Reminder } from '@/lib/reminder-setting';

// N1 nutrition reads (migration 20261208700000): the macro calculator's prefill, the client's Nutrition tab (coach's
// calculation vs active goal, goal history) and the bell's goal-change lines. All with the coach's own token: RLS keeps
// them to the coach's workspace.

type Db = SupabaseClient<Database>;
const n = (v: number | string | null | undefined): number | null => (v === null || v === undefined ? null : Number(v));

export type MacroPrefill = {
  /** The newest InBody scan's values (kg, %), with its date and id. */
  scan: { id: string; measuredOn: string; weightKg: number | null; bodyFatPct: number | null; leanMassKg: number | null; heightCm: number | null } | null;
  /** Sex, age, height and activity from the client's last calculation (the profile has none of these yet). */
  last: { sex: Sex; age: number | null; heightCm: number | null; activity: ActivityLevel; direction: GoalDirection; rateLbPerWeek: number; preset: MacroPreset; createdAt: string } | null;
  active: (NutritionGoal & { minCalories: number | null; updatedAt: string }) | null;
  /** Whether the active goal's last change was the client's own. */
  activeByClient: boolean;
};

/** Height (cm) from InBody's BMI and weight: BMI = kg / m². Null without both. */
export function heightFromBmi(weightKg: number | null, bmi: number | null): number | null {
  if (weightKg === null || bmi === null || bmi <= 0) return null;
  return Math.round(Math.sqrt(weightKg / bmi) * 1000) / 10;
}

export async function loadMacroPrefill(supabase: Db, workspaceId: string, clientId: string): Promise<MacroPrefill> {
  const [scan, last, active, lastChange] = await Promise.all([
    supabase
      .from('body_measurements')
      .select('id, measured_on, body_measurement_values (metric_key, value)')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .order('measured_on', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('nutrition_calculations')
      .select('sex, age, height_cm, activity, direction, rate_lb_week, preset, created_at')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from('nutrition_targets')
      .select('calories, protein_g, carbs_g, fat_g, min_calories, updated_at')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .maybeSingle(),
    supabase
      .from('nutrition_goal_changes')
      .select('changed_by_role')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  for (const r of [scan, last, active, lastChange]) if (r.error) throw new Error(`Could not load the client's numbers: ${r.error.message}`);
  const values = new Map((scan.data?.body_measurement_values ?? []).map((v) => [v.metric_key, Number(v.value)]));
  const weightKg = values.get('weight_kg') ?? null;
  return {
    scan: scan.data
      ? {
          id: scan.data.id,
          measuredOn: scan.data.measured_on,
          weightKg,
          bodyFatPct: values.get('body_fat_pct') ?? null,
          leanMassKg: values.get('lbm_kg') ?? null,
          heightCm: heightFromBmi(weightKg, values.get('bmi') ?? null),
        }
      : null,
    last: last.data
      ? {
          sex: last.data.sex as Sex,
          age: last.data.age,
          heightCm: n(last.data.height_cm),
          activity: last.data.activity as ActivityLevel,
          direction: last.data.direction as GoalDirection,
          rateLbPerWeek: Number(last.data.rate_lb_week),
          preset: last.data.preset as MacroPreset,
          createdAt: last.data.created_at,
        }
      : null,
    active:
      active.data && active.data.calories !== null
        ? {
            calories: Number(active.data.calories),
            protein: n(active.data.protein_g) ?? 0,
            carbs: n(active.data.carbs_g) ?? 0,
            fat: n(active.data.fat_g) ?? 0,
            minCalories: n(active.data.min_calories),
            updatedAt: active.data.updated_at,
          }
        : null,
    activeByClient: lastChange.data?.changed_by_role === 'client',
  };
}

export type GoalNumbers = { calories: number | null; protein: number | null; carbs: number | null; fat: number | null };
export type GoalChangeKind = 'calculation' | 'coach_edit' | 'client_edit' | 'restore';
export type GoalHistoryRow = {
  id: string;
  createdAt: string;
  kind: GoalChangeKind;
  byRole: 'coach' | 'client';
  byName: string;
  before: GoalNumbers | null;
  after: GoalNumbers;
  note: string;
  review: 'kept' | 'restored' | 'replaced' | null;
  /** The calculation's method and goal, for "Katch-McArdle · lose 1 lb/wk". */
  calculation: { method: BmrMethod; direction: GoalDirection; rateLbPerWeek: number } | null;
};
export type NutritionTabData = {
  active: (GoalNumbers & { minCalories: number | null }) | null;
  /** The coach's newest numbers (last coach change), to compare with the active goal. */
  coach: (GoalNumbers & { at: string; kind: GoalChangeKind }) | null;
  history: GoalHistoryRow[];
  /** The client edit waiting for the coach, if any. */
  pendingChangeId: string | null;
  /** N3: every weekly plan the coach saved (newest first). None = Linear. */
  plans: WeekPlanRow[];
  /** N3 PR5: this client's edited hint / praise lines (any subset; missing = wording B). */
  wording: FeedbackWording;
  /** E7: the "remind the client the next morning" switch (existing missed_session automation); off unless the coach turned it on. */
  reminder: Reminder;
  /** The client's current week (Mon-Sun, in their time zone) and its scheduled workouts: what Training / rest follows. */
  week: { today: IsoDate; monday: IsoDate; workouts: { date: IsoDate; name: string }[] };
  /** Energy loop E4: the Energy card's rows (loaded beside the tab's own reads; null until then or when they failed). */
  energy: EnergyData | null;
  /** N4: the client's assigned meal plan with this week's planned vs eaten (none = no plan). */
  mealPlan: ClientMealPlan;
  /** The client's Food notes (read only), or null when none were sent. */
  foodNotes: FoodNotesData | null;
  /** True when the Food notes read failed: only that card shows an error, the rest of the tab still renders. */
  foodNotesError: boolean;
};
export type FoodNotesData = { row: FoodNotesRow; updatedAt: string; seen: boolean };

const PLAN_COLUMNS =
  'id, effective_from, pattern, high_days, high_days_from, manual_high_dates, extra_protein_g, extra_carbs_g, extra_fat_g, train_protein_g, train_carbs_g, train_fat_g, rest_protein_g, rest_carbs_g, rest_fat_g, training_calories, training_protein_g, training_carbs_g, training_fat_g, rest_calories, rest_override_protein_g, rest_override_carbs_g, rest_override_fat_g, hints_on, positive_on, note, created_at, updated_by';

type PlanDbRow = Database['public']['Tables']['nutrition_week_plans']['Row'];
const grams = (p: number | string | null, c: number | string | null, f: number | string | null) =>
  p === null || c === null || f === null ? null : { protein: Number(p), carbs: Number(c), fat: Number(f) };
const whole = (cal: number | string | null, p: number | string | null, c: number | string | null, f: number | string | null) =>
  cal === null || p === null || c === null || f === null ? null : { calories: Number(cal), protein: Number(p), carbs: Number(c), fat: Number(f) };

export function planRowOf(r: PlanDbRow, byName: string): WeekPlanRow {
  return {
    id: r.id,
    effectiveFrom: r.effective_from,
    pattern: r.pattern as WeekPlanRow['pattern'],
    highDays: r.high_days,
    highDaysFrom: (r.high_days_from === 'scheduled' || r.high_days_from === 'manual' ? r.high_days_from : 'weekdays'),
    manualHighDates: r.manual_high_dates ?? [],
    extra: grams(r.extra_protein_g, r.extra_carbs_g, r.extra_fat_g),
    train: grams(r.train_protein_g, r.train_carbs_g, r.train_fat_g),
    rest: grams(r.rest_protein_g, r.rest_carbs_g, r.rest_fat_g),
    trainingTarget: whole(r.training_calories, r.training_protein_g, r.training_carbs_g, r.training_fat_g),
    restTarget: whole(r.rest_calories, r.rest_override_protein_g, r.rest_override_carbs_g, r.rest_override_fat_g),
    hintsOn: r.hints_on,
    positiveOn: r.positive_on,
    note: r.note,
    createdAt: r.created_at,
    byName,
  };
}

/** The plan in effect on `day`: the newest row starting on or before it. None = Linear. */
export function planInEffect(plans: readonly WeekPlanRow[], day: IsoDate): WeekPlanRow | null {
  return plans.filter((p) => p.effectiveFrom <= day).sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? 1 : -1))[0] ?? null;
}

type CalcEmbed = { method: string; direction: string; rate_lb_week: number };

const goalOf = (c: number | string | null, p: number | string | null, cb: number | string | null, f: number | string | null): GoalNumbers => ({
  calories: n(c),
  protein: n(p),
  carbs: n(cb),
  fat: n(f),
});

export async function loadNutritionTab(supabase: Db, workspaceId: string, clientId: string): Promise<NutritionTabData> {
  const [active, changes, planRows, profile, wording, reminderRows, foodNotes] = await Promise.all([
    supabase.from('nutrition_targets').select('calories, protein_g, carbs_g, fat_g, min_calories').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle(),
    supabase
      .from('nutrition_goal_changes')
      .select(
        'id, created_at, kind, changed_by, changed_by_role, note, review, old_calories, old_protein_g, old_carbs_g, old_fat_g, new_calories, new_protein_g, new_carbs_g, new_fat_g, nutrition_calculations (method, direction, rate_lb_week)',
      )
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .limit(50),
    supabase.from('nutrition_week_plans').select(PLAN_COLUMNS).eq('workspace_id', workspaceId).eq('client_id', clientId).order('effective_from', { ascending: false }).limit(50),
    supabase.from('profiles').select('time_zone').eq('id', clientId).maybeSingle(),
    supabase.from('nutrition_feedback_wording').select('lines').eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle(),
    // E7: the next-morning reminder is the existing 'missed_session' automation (client's own row, else all clients').
    loadAutomationSettings(supabase, workspaceId, clientId),
    supabase.from('client_food_notes').select(FOOD_NOTES_COLUMNS).eq('workspace_id', workspaceId).eq('client_id', clientId).maybeSingle(),
  ]);
  if (wording.error) throw new Error(`Could not load the message wording: ${wording.error.message}`);
  if (profile.error) throw new Error(`Could not load the client's time zone: ${profile.error.message}`);
  if (planRows.error) throw new Error(`Could not load weekly plans: ${planRows.error.message}`);
  if (active.error) throw new Error(`Could not load goals: ${active.error.message}`);
  if (changes.error) throw new Error(`Could not load goal history: ${changes.error.message}`);
  const today = localToday(validTimeZone(profile.data?.time_zone) ?? undefined);
  const monday = startOfWeek(today);
  const workoutRows = await supabase
    .from('workouts')
    .select('scheduled_on, name')
    .eq('workspace_id', workspaceId)
    .eq('client_id', clientId)
    .gte('scheduled_on', monday)
    .lte('scheduled_on', addDays(monday, 13))
    .order('scheduled_on');
  if (workoutRows.error) throw new Error(`Could not load the week's workouts: ${workoutRows.error.message}`);
  const planData = planRows.data as unknown as PlanDbRow[];
  const people = [...new Set([...changes.data.flatMap((c) => (c.changed_by ? [c.changed_by] : [])), ...planData.flatMap((p) => (p.updated_by ? [p.updated_by] : []))])];
  const names = people.length > 0 ? await supabase.from('profiles').select('id, first_name, last_name').in('id', people) : { data: [], error: null };
  if (names.error) throw new Error(`Could not load names: ${names.error.message}`);
  const nameOf = new Map((names.data ?? []).map((p) => [p.id, `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim()]));

  const history: GoalHistoryRow[] = changes.data.map((c) => {
    // The embedded calculation (many-to-one): one row or null; typed by hand, the generated embed type is loose.
    const embedded = c.nutrition_calculations as unknown as CalcEmbed | CalcEmbed[] | null;
    const calc = Array.isArray(embedded) ? (embedded[0] ?? null) : embedded;
    return {
      id: c.id,
      createdAt: c.created_at,
      kind: c.kind as GoalChangeKind,
      byRole: c.changed_by_role as 'coach' | 'client',
      byName: (c.changed_by && nameOf.get(c.changed_by)) || (c.changed_by_role === 'client' ? 'Client' : 'Coach'),
      before: c.old_calories === null && c.old_protein_g === null && c.old_carbs_g === null && c.old_fat_g === null ? null : goalOf(c.old_calories, c.old_protein_g, c.old_carbs_g, c.old_fat_g),
      after: goalOf(c.new_calories, c.new_protein_g, c.new_carbs_g, c.new_fat_g),
      note: c.note,
      review: c.review as GoalHistoryRow['review'],
      calculation: calc ? { method: calc.method as BmrMethod, direction: calc.direction as GoalDirection, rateLbPerWeek: Number(calc.rate_lb_week) } : null,
    };
  });
  const coachRow = history.find((h) => h.byRole === 'coach') ?? null;
  const mealPlan = await loadClientMealPlan(supabase, workspaceId, clientId, profile.data?.time_zone);
  return {
    active: active.data ? { ...goalOf(active.data.calories, active.data.protein_g, active.data.carbs_g, active.data.fat_g), minCalories: n(active.data.min_calories) } : null,
    coach: coachRow ? { ...coachRow.after, at: coachRow.createdAt, kind: coachRow.kind } : null,
    history,
    pendingChangeId: history.find((h) => h.kind === 'client_edit' && h.review === null)?.id ?? null,
    wording: cleanWording(wording.data?.lines),
    reminder: reminderOf(reminderRows, clientId),
    plans: planData.map((p) => planRowOf(p, (p.updated_by && nameOf.get(p.updated_by)) || 'Coach')),
    energy: null,
    week: { today, monday, workouts: workoutRows.data.flatMap((w) => (w.scheduled_on ? [{ date: w.scheduled_on, name: w.name }] : [])) },
    mealPlan,
    foodNotesError: foodNotes.error !== null,
    foodNotes: !foodNotes.error && foodNotes.data ? { row: foodNotes.data, updatedAt: foodNotes.data.updated_at, seen: foodNotes.data.coach_seen_at !== null } : null,
  };
}
