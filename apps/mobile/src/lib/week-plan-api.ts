// N3: reads the coach's weekly plan for the signed-in client. Read-only: RLS lets a client read their own
// nutrition_week_plans rows, their sent calculations, their message wording (nutrition_feedback_wording) and their own workouts; there is no write path here.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TEMP_GOAL_DB_COLUMNS, WEEK_PLAN_DB_COLUMNS, addDays, cleanWording, tempGoalOf, weekPlanRecordOf, type IsoDate, type TempGoal, type TempGoalDbRow, type WeekPlanDbRow, type WeekPlanRecord } from '@caltracker/shared';
import { foodCachePrefix } from './device-cache-keys';
import { supabase } from './supabase';
import { EMPTY_PLAN_STATE, parsePlanCache, type FeedbackState, type PlanState } from './week-plan-logic';

/** Under the food prefix, so Sign out forgets it with the rest of the food copy. */
const planKey = (userId: string, workspaceId: string) => `${foodCachePrefix(userId)}weekplan.${workspaceId}`;

export async function readPlanCache(userId: string, workspaceId: string): Promise<PlanState> {
  try {
    return parsePlanCache(await AsyncStorage.getItem(planKey(userId, workspaceId)));
  } catch {
    return EMPTY_PLAN_STATE;
  }
}

export async function writePlanCache(userId: string, workspaceId: string, s: PlanState): Promise<void> {
  try {
    await AsyncStorage.setItem(planKey(userId, workspaceId), JSON.stringify(s));
  } catch {
    // the copy is a convenience
  }
}

/** The client's saved plans (newest first) and the coach's minimum kcal. Throws when offline. */
export async function fetchWeekPlans(userId: string, workspaceId: string): Promise<{ records: WeekPlanRecord[]; minCalories: number | null }> {
  const plans = await supabase
    .from('nutrition_week_plans')
    .select(WEEK_PLAN_DB_COLUMNS)
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .order('effective_from', { ascending: false })
    .limit(50);
  if (plans.error) throw new Error(plans.error.message);
  const records = (plans.data as WeekPlanDbRow[]).flatMap((r) => weekPlanRecordOf(r) ?? []);
  const t = await supabase.from('nutrition_targets').select('min_calories').eq('client_id', userId).eq('workspace_id', workspaceId).maybeSingle();
  if (t.error) throw new Error(t.error.message);
  const min = t.data?.min_calories ?? null;
  return { records, minCalories: min === null ? null : Number(min) };
}

/** The table is not in this database yet (the app is ahead of its migration): then no stretch can exist. */
const tableMissing = (e: { code?: string }): boolean => e.code === 'PGRST205' || e.code === '42P01';

/**
 * The client's temporary calorie weeks from `since` on (their own rows only, by RLS). A failed read is tried once more,
 * then throws: the caller keeps its saved copy and must mark it offline, or a stretch would be missing with no sign.
 */
export async function fetchTempGoals(userId: string, workspaceId: string, since: IsoDate): Promise<TempGoal[]> {
  const read = () =>
    supabase
      .from('nutrition_temp_goals')
      .select(TEMP_GOAL_DB_COLUMNS)
      .eq('client_id', userId)
      .eq('workspace_id', workspaceId)
      .gte('ends_on', since)
      .order('starts_on')
      .limit(500);
  let { data, error } = await read();
  if (error && !tableMissing(error)) ({ data, error } = await read());
  if (error) {
    if (tableMissing(error)) return [];
    throw new Error(error.message);
  }
  return (data as TempGoalDbRow[]).flatMap((r) => tempGoalOf(r) ?? []);
}

/** Dates in the Mon-Sun week from `monday` with a scheduled workout (program or one-off). Throws when offline. */
export async function fetchTrainingWeek(userId: string, workspaceId: string, monday: IsoDate): Promise<IsoDate[]> {
  const { data, error } = await supabase
    .from('workouts')
    .select('scheduled_on')
    .eq('client_id', userId)
    .eq('workspace_id', workspaceId)
    .gte('scheduled_on', monday)
    .lte('scheduled_on', addDays(monday, 6));
  if (error) throw new Error(error.message);
  return [...new Set(data.flatMap((r) => (r.scheduled_on ? [r.scheduled_on] : [])))];
}

/**
 * N3 PR5: the coach's message switches (per plan row), the goal direction (latest sent calculation: lose / maintain /
 * gain) and any wording edits. All read-only under RLS. Throws when offline.
 */
export async function fetchFeedbackState(userId: string, workspaceId: string): Promise<FeedbackState> {
  const [sw, calc, wording] = await Promise.all([
    supabase.from('nutrition_week_plans').select('effective_from, hints_on, positive_on').eq('client_id', userId).eq('workspace_id', workspaceId).order('effective_from', { ascending: false }).limit(50),
    supabase.from('nutrition_calculations').select('direction').eq('client_id', userId).eq('workspace_id', workspaceId).eq('sent', true).order('created_at', { ascending: false }).limit(1).maybeSingle(),
    supabase.from('nutrition_feedback_wording').select('lines').eq('client_id', userId).eq('workspace_id', workspaceId).maybeSingle(),
  ]);
  for (const r of [sw, calc, wording]) if (r.error) throw new Error(r.error.message);
  const d = calc.data?.direction;
  return {
    switches: (sw.data ?? []).map((r) => ({ effectiveFrom: r.effective_from, hintsOn: r.hints_on, positiveOn: r.positive_on })),
    direction: d === 'lose' || d === 'maintain' || d === 'gain' ? d : null,
    wording: cleanWording(wording.data?.lines),
  };
}
