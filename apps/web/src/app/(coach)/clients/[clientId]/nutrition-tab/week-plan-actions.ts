'use server';

import { revalidatePath } from 'next/cache';
import { GOAL_MAX_GRAMS, GOAL_MAX_KCAL, IsoDateSchema, WEEK_PATTERNS, type Database, type IsoDate, type NutritionGoal, type WeekPlan } from '@caltracker/shared';
import { type ActionFailure, fail, failFor } from '@/lib/action-result';
import { requireCoach } from '@/lib/auth';
import { createServerSupabase } from '@/lib/supabase/server';

// N3: save the client's weekly pattern (migration 20261213100000). The workspace is always requireCoach()'s. The
// database re-checks the bounds and who may write; the client never can.

type PlanJson = Database['public']['Functions']['save_nutrition_week_plan']['Args']['p_plan'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SaveWeekPlanInput = {
  clientId: string;
  /** The day the plan starts: today in the client's time zone. Days before it keep the plan they had. */
  effectiveFrom: IsoDate;
  plan: WeekPlan;
  hintsOn: boolean;
  positiveOn: boolean;
  note: string;
  /** The daily calories and grams, only when the coach changed them: saved with the plan, both or neither (20261231200000). */
  goal: NutritionGoal | null;
};
export type SaveWeekPlanOutcome = { ok: true; id: string } | ActionFailure;

/** The database answered with an error, so its transaction wrote nothing. A lost connection says nothing either way. */
const rolledBack = (code: string | undefined): boolean => Boolean(code) && !/^(08|57P)/.test(code as string);

const inRange = (n: unknown, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max;
const validGoal = (g: unknown): boolean => {
  if (g === null) return true;
  if (typeof g !== 'object') return false;
  const { calories, protein, carbs, fat } = g as Record<string, unknown>;
  return inRange(calories, GOAL_MAX_KCAL) && [protein, carbs, fat].every((n) => inRange(n, GOAL_MAX_GRAMS));
};

export async function saveWeekPlan(input: SaveWeekPlanInput): Promise<SaveWeekPlanOutcome> {
  const { workspaceId } = await requireCoach();
  const where = 'action:nutrition.saveWeekPlan';
  const ok =
    typeof input === 'object' && input !== null && typeof input.clientId === 'string' && UUID.test(input.clientId) &&
    IsoDateSchema.safeParse(input.effectiveFrom).success &&
    typeof input.plan === 'object' && input.plan !== null && WEEK_PATTERNS.includes(input.plan.pattern) &&
    typeof input.hintsOn === 'boolean' && typeof input.positiveOn === 'boolean' &&
    typeof input.note === 'string' && input.note.length <= 280 && validGoal(input.goal);
  if (!ok) return fail('week_plan_invalid', where);
  // E5: the mode and the picked dates travel as their own RPC params (the database checks them); p_plan stays the grams.
  const zig = input.plan.pattern === 'zigzag' ? input.plan : null;
  const highDaysFrom = zig?.highDaysFrom ?? 'weekdays';
  const manualHighDates = highDaysFrom === 'manual' ? [...(zig?.manualHighDates ?? [])] : [];
  if (!['weekdays', 'scheduled', 'manual'].includes(highDaysFrom) || manualHighDates.length > 24 || !manualHighDates.every((d) => IsoDateSchema.safeParse(d).success)) return fail('week_plan_invalid', where);
  const planJson: Record<string, unknown> = { ...(zig ?? input.plan) };
  delete planJson.highDaysFrom;
  delete planJson.manualHighDates;
  const supabase = await createServerSupabase();
  const args = {
    p_workspace_id: workspaceId,
    p_client_id: input.clientId,
    p_effective_from: input.effectiveFrom,
    p_plan: planJson as unknown as PlanJson,
    p_high_days_from: highDaysFrom,
    p_manual_high_dates: manualHighDates,
    p_hints_on: input.hintsOn,
    p_positive_on: input.positiveOn,
    p_note: input.note.trim(),
  };
  const { goal } = input;
  const { data, error } = goal
    ? await supabase.rpc('save_nutrition_goal_and_week_plan', { ...args, p_goal: { calories: goal.calories, protein: goal.protein, carbs: goal.carbs, fat: goal.fat } })
    : await supabase.rpc('save_nutrition_week_plan', args);
  if (error || !data) {
    const code =
      error?.hint === 'macro_below_zero' ? 'week_plan_invalid'
      : error?.hint === 'no_base_goal' ? 'week_plan_no_goal'
      : error?.code === '42501' ? 'week_plan_client_removed'
      : error?.code === '22023' ? 'week_plan_invalid'
      : goal && rolledBack(error?.code) ? 'daily_calories_save_failed'
      : 'week_plan_save_failed';
    return failFor(error, code, where);
  }
  revalidatePath('/clients/[clientId]/nutrition', 'page');
  revalidatePath('/clients/[clientId]/food', 'page');
  return { ok: true, id: (data as { id: string }).id };
}
