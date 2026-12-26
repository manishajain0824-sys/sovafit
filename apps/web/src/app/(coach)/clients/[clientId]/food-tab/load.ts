import type { SupabaseClient } from '@supabase/supabase-js';
import { MEAL_PHOTO_BUCKET, WEEK_PLAN_DB_COLUMNS, addDays, clientFloorKcal, dayTargetView, weekDays, weekPlanRecordOf, type Database, type IsoDate, type MacroTargets, type MealMacros, type TempGoal, type TempGoalDbRow, type WeekPlanDbRow } from '@caltracker/shared';
import { TEMP_ROW_COLUMNS, tableMissing, tempRowOf } from '@/lib/temp-goals';

export type CoachMeal = {
  id: string;
  eatenAt: string;
  eatenOn: IsoDate;
  mealType?: string | null;
  name: string | null;
  note: string;
  macros: MealMacros;
  photo: { full: string; thumb: string | undefined; width: number | undefined; height: number | undefined } | null;
};
export type FoodWeek = {
  targets: MacroTargets | null;
  /** Days of temporary calorie weeks, with their own targets; every other day has `targets`. */
  dayTargets: Record<IsoDate, MacroTargets>;
  /** The temporary calorie weeks that touch this week. */
  stretches: TempGoal[];
  meals: CoachMeal[];
  /** Whether the client has logged any meal at all (in any week): without one the tab shows a single message. */
  everLogged: boolean;
};

const SIGNED_FOR_S = 3600;
const num = (v: number | null): number | null => (v === null ? null : Number(v));

/**
 * One week (Monday to Sunday, by the client's own day) of a client's meals, with short-lived links to their photos,
 * and the client's targets. RLS lets only the coach of the workspace read them (a past client's too).
 */
export async function loadFoodWeek(supabase: SupabaseClient<Database>, workspaceId: string, clientId: string, monday: IsoDate): Promise<FoodWeek> {
  const [meals, targets, temps, plans] = await Promise.all([
    supabase
      .from('meals')
      .select('id, eaten_at, eaten_on, meal_type, name, note, calories, protein_g, carbs_g, fat_g, photo_path, photo_thumb_path, photo_width, photo_height')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .gte('eaten_on', monday)
      .lte('eaten_on', addDays(monday, 6))
      .order('eaten_at'),
    supabase
      .from('nutrition_targets')
      .select('calories, protein_g, carbs_g, fat_g, min_calories')
      .eq('workspace_id', workspaceId)
      .eq('client_id', clientId)
      .maybeSingle(),
    supabase.from('nutrition_temp_goals').select(TEMP_ROW_COLUMNS).eq('workspace_id', workspaceId).eq('client_id', clientId).lte('starts_on', addDays(monday, 6)).gte('ends_on', monday),
    supabase.from('nutrition_week_plans').select(WEEK_PLAN_DB_COLUMNS).eq('workspace_id', workspaceId).eq('client_id', clientId).lte('effective_from', addDays(monday, 6)).order('effective_from', { ascending: false }).limit(50),
  ]);
  if (meals.error) throw new Error(`Could not load meals: ${meals.error.message}`);
  if (targets.error) throw new Error(`Could not load targets: ${targets.error.message}`);
  if (temps.error && !tableMissing(temps.error)) throw new Error(`Could not load the temporary goals: ${temps.error.message}`);
  if (plans.error) throw new Error(`Could not load the weekly plan: ${plans.error.message}`);
  const records = ((plans.data ?? []) as unknown as WeekPlanDbRow[]).flatMap((r) => weekPlanRecordOf(r) ?? []);
  const stretches = ((temps.data ?? []) as unknown as (TempGoalDbRow & { id: string })[]).flatMap((r) => tempRowOf(r) ?? []);
  let training = new Set<IsoDate>();
  // Only a zigzag on workout days, or Training / rest, needs to know which days those are.
  const needsWorkouts = (p: { pattern: string; highDaysFrom?: string }) => p.pattern === 'training_rest' || (p.pattern === 'zigzag' && (p.highDaysFrom === 'scheduled' || p.highDaysFrom === 'manual'));
  if (stretches.some((t) => needsWorkouts(t.plan)) || records.some((r) => needsWorkouts(r.plan))) {
    const planned = await supabase.from('workouts').select('scheduled_on').eq('workspace_id', workspaceId).eq('client_id', clientId).gte('scheduled_on', monday).lte('scheduled_on', addDays(monday, 6));
    if (planned.error) throw new Error(`Could not load the scheduled workouts: ${planned.error.message}`);
    training = new Set(planned.data.flatMap((w) => w.scheduled_on ?? []));
  }
  // The one rule for "the target on this date" (shared with the phone): a temporary calorie week, else the weekly plan in
  // effect that day, else the plain goal. A day the plain goal covers is left out, so the tab falls back to `targets`.
  const base = targets.data ? { calories: num(targets.data.calories), protein: num(targets.data.protein_g), carbs: num(targets.data.carbs_g), fat: num(targets.data.fat_g) } : null;
  const floor = clientFloorKcal(num(targets.data?.min_calories ?? null));
  const dayTargets: Record<IsoDate, MacroTargets> = {};
  for (const day of weekDays(monday)) {
    const view = dayTargetView(base, records, day, training, floor, stretches);
    if ((view.stretch || view.kind !== null) && view.targets) dayTargets[day] = view.targets;
  }

  // Only asked when this week is empty: one row id, no meal details.
  let everLogged = meals.data.length > 0;
  if (!everLogged) {
    const any = await supabase.from('meals').select('id').eq('workspace_id', workspaceId).eq('client_id', clientId).limit(1);
    if (any.error) throw new Error(`Could not load meals: ${any.error.message}`);
    everLogged = any.data.length > 0;
  }

  const paths = meals.data.flatMap((m) => [m.photo_path, m.photo_thumb_path].filter((p): p is string => p !== null));
  const urls: Record<string, string> = {};
  if (paths.length > 0) {
    const { data } = await supabase.storage.from(MEAL_PHOTO_BUCKET).createSignedUrls(paths, SIGNED_FOR_S);
    for (const item of data ?? []) if (item.path && item.signedUrl) urls[item.path] = item.signedUrl;
  }

  return {
    everLogged,
    dayTargets,
    stretches,
    targets: base,
    meals: meals.data.map((m) => {
      const full = m.photo_path ? urls[m.photo_path] : undefined;
      return {
        id: m.id,
        eatenAt: m.eaten_at,
        eatenOn: m.eaten_on,
        mealType: m.meal_type,
        name: m.name,
        note: m.note,
        macros: { calories: num(m.calories), protein: num(m.protein_g), carbs: num(m.carbs_g), fat: num(m.fat_g) },
        photo: full
          ? { full, thumb: m.photo_thumb_path ? urls[m.photo_thumb_path] : undefined, width: m.photo_width ?? undefined, height: m.photo_height ?? undefined }
          : null,
      };
    }),
  };
}
