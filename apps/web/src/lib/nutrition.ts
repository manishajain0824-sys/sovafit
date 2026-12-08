import type { SupabaseClient } from '@supabase/supabase-js';
import type { ActivityLevel, BmrMethod, Database, GoalDirection, MacroPreset, NutritionGoal, Sex } from '@caltracker/shared';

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
};

type CalcEmbed = { method: string; direction: string; rate_lb_week: number };

const goalOf = (c: number | string | null, p: number | string | null, cb: number | string | null, f: number | string | null): GoalNumbers => ({
  calories: n(c),
  protein: n(p),
  carbs: n(cb),
  fat: n(f),
});

export async function loadNutritionTab(supabase: Db, workspaceId: string, clientId: string): Promise<NutritionTabData> {
  const [active, changes] = await Promise.all([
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
  ]);
  if (active.error) throw new Error(`Could not load goals: ${active.error.message}`);
  if (changes.error) throw new Error(`Could not load goal history: ${changes.error.message}`);
  const people = [...new Set(changes.data.flatMap((c) => (c.changed_by ? [c.changed_by] : [])))];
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
  return {
    active: active.data ? { ...goalOf(active.data.calories, active.data.protein_g, active.data.carbs_g, active.data.fat_g), minCalories: n(active.data.min_calories) } : null,
    coach: coachRow ? { ...coachRow.after, at: coachRow.createdAt, kind: coachRow.kind } : null,
    history,
    pendingChangeId: history.find((h) => h.kind === 'client_edit' && h.review === null)?.id ?? null,
  };
}
